import {
  BOM_MATCH_CONFIDENCE_THRESHOLD,
  BOM_MATCH_MAX_CANDIDATES,
  type BomCatalogueCandidate,
  type BomExtractionResult,
  type BomLineItem,
} from '@forethread/shared-types';

import {
  buildCatalogueIndex,
  matchLineToIndex,
  rankCandidates,
  type BomLineMatch,
  type CatalogueIndex,
  type CatalogueMaterial,
} from './doc-intelligence.match';

/**
 * AI catalogue matching for BOM lines.
 *
 * Word overlap alone cannot tell a part from its sibling: "Cover Peak 90D
 * Int.Rsr 150W 300R" and "BEND COVER 90D 150W 300R" share most of their words
 * but are different parts. So matching runs in two stages:
 *
 *  1. Shortlist — the word-overlap scorer picks the few catalogue materials
 *     closest to each line (the catalogue is far too large to show the model).
 *  2. Judge — Gemini reads the line and its shortlist and says which candidate,
 *     if any, is the same item, and how sure it is.
 *
 * A line whose best candidate is a word-for-word match is settled without the
 * model. A line the model rejects every candidate for is left unmatched with
 * no suggestion: the part is probably not in the catalogue, and offering a
 * look-alike is what led reviewers to link rows to the wrong material.
 *
 * Everything here is pure; the service owns the Gemini call and falls back to
 * the word-overlap matcher for any line the AI pass could not cover.
 */

/** How many shortlisted candidates the model sees per line. */
export const AI_MATCH_SHORTLIST_SIZE = 8;

/** Lowest word-overlap score worth showing the model. */
export const AI_MATCH_SHORTLIST_FLOOR = 0.25;

/** Lines judged per Gemini call. */
export const AI_MATCH_BATCH_SIZE = 40;

/** A BOM line waiting for the model's verdict, with its shortlist. */
export interface AiMatchLine {
  /** Index of the line in `bom.items`. */
  index: number;
  description: string;
  candidates: BomCatalogueCandidate[];
}

/** The model's verdict on one line. */
export interface AiMatchVerdict {
  /** Index of the line in `bom.items`. */
  index: number;
  /** Position of the chosen candidate in the line's shortlist; null = none is the same item. */
  candidate: number | null;
  /** 0–1: how sure the model is that the chosen candidate is the same item. */
  confidence: number;
}

/** What the planner decided without the model, plus what still needs judging. */
export interface AiMatchPlan {
  index: CatalogueIndex;
  /** Lines settled without the model, keyed by line index. */
  settled: Map<number, BomLineMatch>;
  /** Lines the model must judge. */
  pending: AiMatchLine[];
}

const NO_MATCH: BomLineMatch = {
  matchedMaterialId: null,
  matchedMaterialName: null,
  matchConfidence: null,
  matchCandidates: [],
};

/**
 * Split a BOM's lines into those settled without the model (blank, nothing
 * similar in the catalogue, or a word-for-word match) and those to judge.
 */
export function planAiMatch(bom: BomExtractionResult, catalogue: CatalogueMaterial[]): AiMatchPlan {
  const index = buildCatalogueIndex(catalogue);
  const settled = new Map<number, BomLineMatch>();
  const pending: AiMatchLine[] = [];

  bom.items.forEach((item, i) => {
    const description = item.description?.trim() ?? '';
    if (!description) {
      settled.set(i, { ...NO_MATCH });
      return;
    }
    const candidates = rankCandidates(
      description,
      index,
      AI_MATCH_SHORTLIST_SIZE,
      AI_MATCH_SHORTLIST_FLOOR,
    );
    const best = candidates[0];
    if (!best) {
      settled.set(i, { ...NO_MATCH });
    } else if (best.confidence === 1) {
      // Same words as the catalogue name — nothing for the model to add.
      settled.set(i, {
        matchedMaterialId: best.materialId,
        matchedMaterialName: best.name,
        matchConfidence: 1,
        matchCandidates: candidates.slice(0, BOM_MATCH_MAX_CANDIDATES),
      });
    } else {
      pending.push({ index: i, description, candidates });
    }
  });

  return { index, settled, pending };
}

/** Cut the pending lines into batches of {@link AI_MATCH_BATCH_SIZE}. */
export function batchAiMatchLines(lines: AiMatchLine[]): AiMatchLine[][] {
  const batches: AiMatchLine[][] = [];
  for (let i = 0; i < lines.length; i += AI_MATCH_BATCH_SIZE) {
    batches.push(lines.slice(i, i + AI_MATCH_BATCH_SIZE));
  }
  return batches;
}

/**
 * Prompt for one batch. Lines and candidates are numbered from 1 within the
 * batch; candidate 0 means "none of these".
 */
export function buildAiMatchPrompt(batch: AiMatchLine[]): string {
  const blocks = batch.map((line, i) => {
    const options = line.candidates.map((c, j) => `   ${j + 1}. ${c.name}`).join('\n');
    return `LINE ${i + 1}: ${line.description}\n${options}`;
  });
  return [
    'You match lines of a construction bill of materials to items in a materials catalogue.',
    'Each LINE below is followed by numbered catalogue candidates. For every line decide whether one candidate is THE SAME ITEM as the line.',
    '',
    'The same item means the same product: the same kind of part, the same product series or model, and the same key attributes (type or shape, angle, width, length, radius, size, rating, material and finish).',
    'Wording may differ: a manufacturer or brand name, abbreviations ("Int.Rsr" = internal riser, "Ext.Rsr" = external riser, "HDG" = hot dip galvanised, "c/w" = complete with), word order, and listed accessories do not make it a different item.',
    'It is NOT the same item when:',
    '- the kind of part differs (a cover is not a ladder, a bend is not a riser, an internal riser is not an external riser, a tee is not a straight);',
    '- any stated key attribute differs (150W vs 300W, 4M vs 6M, 45D vs 90D, galvanised vs stainless);',
    '- both state a product series, model or load-class designation and they differ (a "4/70" ladder is not a "12B" or "20B" ladder). Such codes identify the product; they are not decoration.',
    'Many lines have no matching item in the catalogue. Sharing words is not enough: when no candidate is the same item, answer candidate 0. Never pick the closest look-alike.',
    '',
    'For every line return: "line" (the LINE number), "candidate" (the number of the matching candidate, or 0 for none) and "confidence" (0 to 1, how sure you are that the chosen candidate is the same item; use 0 when candidate is 0).',
    'Use 0.9 or more only when the kind of part, the series or model, and every stated attribute agree.',
    'Use 0.5 to 0.65 when the kind of part and the attributes agree but one side leaves out the series, model or another key attribute, so it is a plausible match a person should confirm.',
    'Return one entry per line, in order.',
    '',
    blocks.join('\n\n'),
  ].join('\n');
}

/** Gemini `responseSchema` for {@link buildAiMatchPrompt}. */
export const AI_MATCH_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    matches: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          line: { type: 'integer' },
          candidate: { type: 'integer' },
          confidence: { type: 'number' },
        },
        required: ['line', 'candidate', 'confidence'],
        propertyOrdering: ['line', 'candidate', 'confidence'],
      },
    },
  },
  required: ['matches'],
};

/**
 * Read the model's answer for one batch. Defensive: anything that does not name
 * a real line and a real candidate (or 0) is dropped, so that line falls back
 * to the word-overlap matcher rather than trusting a malformed verdict.
 */
export function parseAiMatchResponse(raw: unknown, batch: AiMatchLine[]): AiMatchVerdict[] {
  const matches = (raw as { matches?: unknown } | null)?.matches;
  if (!Array.isArray(matches)) return [];
  const verdicts = new Map<number, AiMatchVerdict>();
  for (const entry of matches) {
    if (!entry || typeof entry !== 'object') continue;
    const { line, candidate, confidence } = entry as Record<string, unknown>;
    if (typeof line !== 'number' || !Number.isInteger(line)) continue;
    const target = batch[line - 1];
    if (!target || verdicts.has(target.index)) continue;
    if (typeof candidate !== 'number' || !Number.isInteger(candidate)) continue;
    if (candidate < 0 || candidate > target.candidates.length) continue;
    const score =
      typeof confidence === 'number' && Number.isFinite(confidence)
        ? Math.min(1, Math.max(0, confidence))
        : 0;
    verdicts.set(target.index, {
      index: target.index,
      candidate: candidate === 0 ? null : candidate - 1,
      confidence: candidate === 0 ? 0 : Math.round(score * 100) / 100,
    });
  }
  return [...verdicts.values()];
}

/** Turn one line's verdict into its match fields. */
export function matchFromVerdict(line: AiMatchLine, verdict: AiMatchVerdict): BomLineMatch {
  if (verdict.candidate === null) return { ...NO_MATCH };
  const picked = line.candidates[verdict.candidate];
  if (!picked) return { ...NO_MATCH };

  // The model's pick leads, scored with the model's confidence. The runners-up
  // stay as alternatives for the picker; their word-overlap score is capped
  // just under the pick so no screen ranks a look-alike above it.
  const ceiling = Math.max(0, Math.round((verdict.confidence - 0.01) * 100) / 100);
  const others = line.candidates
    .filter((c) => c.materialId !== picked.materialId)
    .slice(0, BOM_MATCH_MAX_CANDIDATES - 1)
    .map((c) => ({ ...c, confidence: Math.min(c.confidence, ceiling) }));
  const matchCandidates = [{ ...picked, confidence: verdict.confidence }, ...others];

  if (verdict.confidence >= BOM_MATCH_CONFIDENCE_THRESHOLD) {
    return {
      matchedMaterialId: picked.materialId,
      matchedMaterialName: picked.name,
      matchConfidence: verdict.confidence,
      matchCandidates,
    };
  }
  // Unsure: leave it for the reviewer, with the model's pick as the suggestion.
  return {
    matchedMaterialId: null,
    matchedMaterialName: null,
    matchConfidence: null,
    matchCandidates,
  };
}

/**
 * Assemble the annotated BOM. Each line takes, in order: what the planner
 * settled, else the model's verdict, else (the model gave none — a failed or
 * malformed batch) the word-overlap match.
 */
export function applyAiMatch(
  bom: BomExtractionResult,
  plan: AiMatchPlan,
  verdicts: AiMatchVerdict[],
): BomExtractionResult {
  const verdictByLine = new Map(verdicts.map((v) => [v.index, v]));
  const pendingByLine = new Map(plan.pending.map((l) => [l.index, l]));
  return {
    ...bom,
    items: bom.items.map((item, i): BomLineItem => {
      const settled = plan.settled.get(i);
      if (settled) return { ...item, ...settled };
      const line = pendingByLine.get(i);
      const verdict = verdictByLine.get(i);
      if (line && verdict) return { ...item, ...matchFromVerdict(line, verdict) };
      return { ...item, ...matchLineToIndex(item.description, plan.index) };
    }),
  };
}
