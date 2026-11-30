import {
  BOM_MATCH_CANDIDATE_FLOOR,
  BOM_MATCH_CONFIDENCE_THRESHOLD,
  BOM_MATCH_MAX_CANDIDATES,
  type BomCatalogueCandidate,
  type BomExtractionResult,
  type BomLineItem,
} from '@forethread/shared-types';

/**
 * Catalogue → BOM matching (FOR — Epic 5).
 *
 * After a BOM is extracted we score every line's free-text description against
 * the public material catalogue and attach the best match (+ alternatives) with
 * a 0–1 confidence. Lines at or above {@link BOM_MATCH_CONFIDENCE_THRESHOLD} are
 * auto-matched; the rest are surfaced for manual resolution in the review table.
 *
 * This is the word-overlap matcher, and the one in use. An AI matcher exists
 * behind BOM_AI_MATCH_ENABLED (off by default; see doc-intelligence.ai-match.ts):
 * when on, Gemini judges each line's shortlisted candidates and this matcher
 * only covers the lines the AI pass could not.
 *
 * The scorer is the same token-based family already shipped for vendor-quote
 * matching (`matchExtractedQuote.descriptionSimilarity`), but aggregated with a
 * Sørensen–Dice coefficient instead of an overlap coefficient: Dice penalises
 * length mismatch, so a short/generic BOM line ("cement") does not score a
 * misleading 1.0 against a specific SKU ("cement bag 50kg"). That calibration
 * matters here because the 0.85 auto-match threshold is applied to the score.
 */

export interface CatalogueMaterial {
  id: string;
  name: string;
  /**
   * Optional catalogue attributes. When supplied (the service reads them from
   * the Material row), they ride along onto each {@link BomCatalogueCandidate}
   * so the review row + match-picker can render them without a second fetch.
   */
  uom?: string | null;
  category?: string | null;
  subCategory?: string | null;
  description?: string | null;
  imageUrl?: string | null;
}

/** Matching fields the scorer contributes to a {@link BomLineItem}. */
export type BomLineMatch = Pick<
  BomLineItem,
  'matchedMaterialId' | 'matchedMaterialName' | 'matchConfidence' | 'matchCandidates'
>;

const UNMATCHED: BomLineMatch = {
  matchedMaterialId: null,
  matchedMaterialName: null,
  matchConfidence: null,
  matchCandidates: [],
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Tokenise a description: lowercase, replace punctuation with spaces, split on
 * whitespace, and drop single-character tokens (matches the quote matcher).
 */
export function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/gu, ' ')
    .split(/\s+/u)
    .filter((token) => token.length > 1);
}

/**
 * Token Sørensen–Dice similarity of two descriptions, in [0, 1].
 * 1 = same token set; 0 = disjoint (or either side has no usable tokens).
 */
export function tokenSimilarity(a: string, b: string): number {
  const ta = new Set(tokenize(a));
  const tb = new Set(tokenize(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let intersection = 0;
  for (const token of ta) if (tb.has(token)) intersection += 1;
  return (2 * intersection) / (ta.size + tb.size);
}

/**
 * The catalogue with every name tokenised once. A catalogue can hold tens of
 * thousands of materials and each BOM line is scored against all of them, so
 * re-tokenising every name for every line would dominate the run.
 */
export interface CatalogueIndex {
  entries: Array<{ material: CatalogueMaterial; tokens: Set<string> }>;
}

export function buildCatalogueIndex(catalogue: CatalogueMaterial[]): CatalogueIndex {
  return {
    entries: catalogue.map((material) => ({ material, tokens: new Set(tokenize(material.name)) })),
  };
}

/** A scored candidate carrying the catalogue attributes the review UI renders. */
export function toCandidate(
  material: CatalogueMaterial,
  confidence: number,
): BomCatalogueCandidate {
  const candidate: BomCatalogueCandidate = {
    materialId: material.id,
    name: material.name,
    confidence,
  };
  // Carry the catalogue attributes the review row + match-picker render,
  // but only when the caller supplied them (unit fixtures pass {id, name}).
  if (material.uom !== undefined) candidate.uom = material.uom;
  if (material.category !== undefined) candidate.category = material.category;
  if (material.subCategory !== undefined) candidate.subCategory = material.subCategory;
  if (material.description !== undefined) candidate.description = material.description;
  if (material.imageUrl !== undefined) candidate.imageUrl = material.imageUrl;
  return candidate;
}

/**
 * The catalogue materials most similar to a description, best first: every
 * material scoring at least `floor`, cut to `limit`. Ties break by name so
 * the output is deterministic.
 */
export function rankCandidates(
  description: string,
  index: CatalogueIndex,
  limit: number,
  floor: number,
): BomCatalogueCandidate[] {
  const tokens = new Set(tokenize(description));
  if (tokens.size === 0) return [];
  const scored: Array<{ material: CatalogueMaterial; confidence: number }> = [];
  for (const entry of index.entries) {
    if (entry.tokens.size === 0) continue;
    let intersection = 0;
    for (const token of tokens) if (entry.tokens.has(token)) intersection += 1;
    if (intersection === 0) continue;
    const confidence = round2((2 * intersection) / (tokens.size + entry.tokens.size));
    if (confidence >= floor) scored.push({ material: entry.material, confidence });
  }
  return scored
    .sort((x, y) => y.confidence - x.confidence || x.material.name.localeCompare(y.material.name))
    .slice(0, limit)
    .map(({ material, confidence }) => toCandidate(material, confidence));
}

/** Decide a line's match outcome from its ranked word-overlap candidates. */
function matchFromCandidates(candidates: BomCatalogueCandidate[]): BomLineMatch {
  const best = candidates[0];
  if (best && best.confidence >= BOM_MATCH_CONFIDENCE_THRESHOLD) {
    return {
      matchedMaterialId: best.materialId,
      matchedMaterialName: best.name,
      matchConfidence: best.confidence,
      matchCandidates: candidates,
    };
  }
  return {
    matchedMaterialId: null,
    matchedMaterialName: null,
    matchConfidence: null,
    matchCandidates: candidates,
  };
}

/** {@link matchLineToCatalogue} against a prebuilt index. */
export function matchLineToIndex(description: string, index: CatalogueIndex): BomLineMatch {
  if (!description || description.trim().length === 0) return { ...UNMATCHED };
  return matchFromCandidates(
    rankCandidates(description, index, BOM_MATCH_MAX_CANDIDATES, BOM_MATCH_CANDIDATE_FLOOR),
  );
}

/**
 * Score one BOM description against the catalogue and decide the match outcome.
 * Returns the top {@link BOM_MATCH_MAX_CANDIDATES} candidates at or above
 * {@link BOM_MATCH_CANDIDATE_FLOOR}; auto-selects the best only when it clears
 * {@link BOM_MATCH_CONFIDENCE_THRESHOLD}.
 */
export function matchLineToCatalogue(
  description: string,
  catalogue: CatalogueMaterial[],
): BomLineMatch {
  return matchLineToIndex(description, buildCatalogueIndex(catalogue));
}

/**
 * Annotate every line of an extracted BOM with its catalogue match. Pure: the
 * caller supplies the catalogue (the service reads PUBLIC materials from the
 * DB). Returns a new result; the input is not mutated.
 *
 * Every extracted line is preserved here — the obvious ones are auto-matched
 * and the rest carry `matchCandidates` for the user to resolve in the review
 * table. Lines that are still unmatched after review are dropped later, at the
 * confirm/proceed step ({@link dropUnmatchedBomLines}), not at extraction.
 */
export function annotateBomWithMatches(
  bom: BomExtractionResult,
  catalogue: CatalogueMaterial[],
): BomExtractionResult {
  if (!Array.isArray(bom.items) || bom.items.length === 0) return bom;
  const index = buildCatalogueIndex(catalogue);
  return {
    ...bom,
    items: bom.items.map((item) => ({
      ...item,
      ...matchLineToIndex(item.description, index),
    })),
  };
}

/**
 * Keep catalogue matches unique within a BOM: a material may be matched to one
 * line only. When several lines were matched to the same material, the line
 * with the highest confidence keeps it (the earliest line on a tie) and the
 * others go back to unmatched. Their candidates are kept — the review screen
 * never offers a material another line holds, so they fall through to their
 * next free candidate, or to "no match". Returns a new result.
 */
export function enforceUniqueMatches(bom: BomExtractionResult): BomExtractionResult {
  if (!Array.isArray(bom.items) || bom.items.length === 0) return bom;
  const winner = new Map<string, number>();
  bom.items.forEach((item, index) => {
    const materialId = item.matchedMaterialId;
    if (!materialId) return;
    const held = winner.get(materialId);
    if (
      held === undefined ||
      (item.matchConfidence ?? 0) > (bom.items[held].matchConfidence ?? 0)
    ) {
      winner.set(materialId, index);
    }
  });
  return {
    ...bom,
    items: bom.items.map((item, index) =>
      item.matchedMaterialId && winner.get(item.matchedMaterialId) !== index
        ? { ...item, matchedMaterialId: null, matchedMaterialName: null, matchConfidence: null }
        : item,
    ),
  };
}

/**
 * Drop every BOM line that is still unmatched (no `matchedMaterialId`). Applied
 * when the user proceeds past the review table (confirm): by then the obvious
 * lines were auto-matched and the user has had the chance to manually match the
 * rest, so anything left without a catalogue material is discarded before the
 * BOM moves downstream. Returns a new result; the input is not mutated.
 */
export function dropUnmatchedBomLines(bom: BomExtractionResult): BomExtractionResult {
  if (!Array.isArray(bom.items) || bom.items.length === 0) return bom;
  return {
    ...bom,
    items: bom.items.filter(
      (item) => item.matchedMaterialId !== null && item.matchedMaterialId !== undefined,
    ),
  };
}
