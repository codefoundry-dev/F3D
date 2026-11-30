import type { BomExtractionResult } from '@forethread/shared-types';

import {
  AI_MATCH_BATCH_SIZE,
  applyAiMatch,
  batchAiMatchLines,
  buildAiMatchPrompt,
  matchFromVerdict,
  parseAiMatchResponse,
  planAiMatch,
  type AiMatchLine,
} from '../doc-intelligence.ai-match';
import type { CatalogueMaterial } from '../doc-intelligence.match';

const CATALOGUE: CatalogueMaterial[] = [
  { id: 'm-bend-cover', name: 'SCL 12B BEND COVER 90D 150W 300R' },
  { id: 'm-ladder-4m', name: 'SCL 12B LADDER 150W HDG 4M' },
  { id: 'm-ladder-6m', name: 'SCL 12B LADDER 150W HDG 6M' },
  { id: 'm-cement', name: 'Cement Bag 50kg' },
];

const line = (description: string) => ({
  description,
  quantity: 1,
  unit: null,
  targetPrice: null,
  notes: null,
});

const bomOf = (...descriptions: string[]): BomExtractionResult => ({
  title: null,
  projectName: null,
  currency: null,
  notes: null,
  items: descriptions.map(line),
});

describe('planAiMatch', () => {
  it('settles a word-for-word match without the model', () => {
    const plan = planAiMatch(bomOf('cement bag 50KG'), CATALOGUE);
    expect(plan.pending).toEqual([]);
    expect(plan.settled.get(0)).toMatchObject({
      matchedMaterialId: 'm-cement',
      matchedMaterialName: 'Cement Bag 50kg',
      matchConfidence: 1,
    });
  });

  it('settles blank lines and lines with nothing similar as unmatched, with no suggestion', () => {
    const plan = planAiMatch(bomOf('   ', 'Mystery widget type Z'), CATALOGUE);
    expect(plan.pending).toEqual([]);
    for (const i of [0, 1]) {
      expect(plan.settled.get(i)).toEqual({
        matchedMaterialId: null,
        matchedMaterialName: null,
        matchConfidence: null,
        matchCandidates: [],
      });
    }
  });

  it('sends a look-alike line to the model with its shortlist, best first', () => {
    const plan = planAiMatch(
      bomOf('Cover Peak 30D 4/70 90D Int.Rsr 150W 300R 1.6HDG c/w Hk.N&W'),
      CATALOGUE,
    );
    expect(plan.settled.size).toBe(0);
    expect(plan.pending).toHaveLength(1);
    expect(plan.pending[0].index).toBe(0);
    expect(plan.pending[0].candidates[0].materialId).toBe('m-bend-cover');
  });
});

describe('batchAiMatchLines', () => {
  it('cuts the lines into batches of the batch size', () => {
    const lines: AiMatchLine[] = Array.from({ length: AI_MATCH_BATCH_SIZE * 2 + 1 }, (_, i) => ({
      index: i,
      description: `line ${i}`,
      candidates: [],
    }));
    const batches = batchAiMatchLines(lines);
    expect(batches.map((b) => b.length)).toEqual([AI_MATCH_BATCH_SIZE, AI_MATCH_BATCH_SIZE, 1]);
    expect(batchAiMatchLines([])).toEqual([]);
  });
});

describe('buildAiMatchPrompt', () => {
  it('numbers lines and candidates from 1 and tells the model 0 means none', () => {
    const prompt = buildAiMatchPrompt([
      {
        index: 7,
        description: 'Ladder 4/70 Eq-T 150W',
        candidates: [
          { materialId: 'a', name: 'SCL 12B LADDER 150W HDG 4M', confidence: 0.5 },
          { materialId: 'b', name: 'SCL 12B TEE 150W', confidence: 0.4 },
        ],
      },
    ]);
    expect(prompt).toContain('LINE 1: Ladder 4/70 Eq-T 150W');
    expect(prompt).toContain('   1. SCL 12B LADDER 150W HDG 4M');
    expect(prompt).toContain('   2. SCL 12B TEE 150W');
    expect(prompt).toContain('answer candidate 0');
    // The line's position in the BOM is not what the model is asked to echo.
    expect(prompt).not.toContain('LINE 7');
  });
});

describe('parseAiMatchResponse', () => {
  const batch: AiMatchLine[] = [
    {
      index: 10,
      description: 'A',
      candidates: [
        { materialId: 'a1', name: 'A1', confidence: 0.6 },
        { materialId: 'a2', name: 'A2', confidence: 0.5 },
      ],
    },
    {
      index: 11,
      description: 'B',
      candidates: [{ materialId: 'b1', name: 'B1', confidence: 0.5 }],
    },
    {
      index: 12,
      description: 'C',
      candidates: [{ materialId: 'c1', name: 'C1', confidence: 0.5 }],
    },
  ];

  it('maps batch line numbers and 1-based candidates back to BOM lines', () => {
    expect(
      parseAiMatchResponse(
        {
          matches: [
            { line: 1, candidate: 2, confidence: 0.93 },
            { line: 2, candidate: 0, confidence: 0.8 },
          ],
        },
        batch,
      ),
    ).toEqual([
      { index: 10, candidate: 1, confidence: 0.93 },
      // "none" carries no confidence.
      { index: 11, candidate: null, confidence: 0 },
    ]);
  });

  it('drops entries that do not name a real line and candidate', () => {
    const verdicts = parseAiMatchResponse(
      {
        matches: [
          { line: 9, candidate: 1, confidence: 0.9 }, // no such line
          { line: 1, candidate: 3, confidence: 0.9 }, // no such candidate
          { line: 2, candidate: -1, confidence: 0.9 },
          { line: 2, candidate: 1.5, confidence: 0.9 },
          { line: '3', candidate: 1, confidence: 0.9 },
          null,
          'junk',
          { line: 3, candidate: 1, confidence: 'high' }, // unreadable score → 0
        ],
      },
      batch,
    );
    expect(verdicts).toEqual([{ index: 12, candidate: 0, confidence: 0 }]);
  });

  it('keeps the first verdict for a line and clamps the score to 0–1', () => {
    expect(
      parseAiMatchResponse(
        {
          matches: [
            { line: 1, candidate: 1, confidence: 7 },
            { line: 1, candidate: 2, confidence: 0.2 },
          ],
        },
        batch,
      ),
    ).toEqual([{ index: 10, candidate: 0, confidence: 1 }]);
  });

  it('returns nothing for a payload without a matches array', () => {
    expect(parseAiMatchResponse({}, batch)).toEqual([]);
    expect(parseAiMatchResponse(null, batch)).toEqual([]);
    expect(parseAiMatchResponse({ matches: 'x' }, batch)).toEqual([]);
  });
});

describe('matchFromVerdict', () => {
  const pending: AiMatchLine = {
    index: 0,
    description: 'Ladder 150W 6M HDG',
    candidates: [
      { materialId: 'm-4m', name: 'LADDER 150W HDG 4M', confidence: 0.75 },
      { materialId: 'm-6m', name: 'LADDER 150W HDG 6M', confidence: 0.75 },
      { materialId: 'm-x', name: 'LADDER 300W HDG 6M', confidence: 0.5 },
      { materialId: 'm-y', name: 'LADDER 450W HDG 6M', confidence: 0.5 },
    ],
  };

  it('auto-matches a confident pick even when word overlap ranked it second', () => {
    const match = matchFromVerdict(pending, { index: 0, candidate: 1, confidence: 0.95 });
    expect(match).toMatchObject({
      matchedMaterialId: 'm-6m',
      matchedMaterialName: 'LADDER 150W HDG 6M',
      matchConfidence: 0.95,
    });
    // The pick leads; runners-up are kept, up to the candidate cap.
    expect(match.matchCandidates?.map((c) => c.materialId)).toEqual(['m-6m', 'm-4m', 'm-x']);
    expect(match.matchCandidates?.[0].confidence).toBe(0.95);
  });

  it('leaves an unsure pick unmatched, offered as the suggestion at the model score', () => {
    const match = matchFromVerdict(pending, { index: 0, candidate: 1, confidence: 0.6 });
    expect(match.matchedMaterialId).toBeNull();
    expect(match.matchConfidence).toBeNull();
    expect(match.matchCandidates?.[0]).toMatchObject({ materialId: 'm-6m', confidence: 0.6 });
    // No runner-up outranks the model's pick.
    expect(match.matchCandidates?.slice(1).every((c) => c.confidence < 0.6)).toBe(true);
  });

  it('offers nothing when the model says no candidate is the same item', () => {
    expect(matchFromVerdict(pending, { index: 0, candidate: null, confidence: 0 })).toEqual({
      matchedMaterialId: null,
      matchedMaterialName: null,
      matchConfidence: null,
      matchCandidates: [],
    });
  });
});

describe('applyAiMatch', () => {
  it('combines settled lines, model verdicts, and the word-overlap fallback', () => {
    const bom = bomOf(
      'Cement Bag 50kg', // settled: exact
      'Cover Peak 30D 4/70 90D Int.Rsr 150W 300R', // model: none
      'Ladder 150W HDG 6M', // model: confident pick
      'SCL 12B LADDER 150W HDG', // no verdict → word-overlap fallback
    );
    const plan = planAiMatch(bom, CATALOGUE);
    expect(plan.pending.map((l) => l.index)).toEqual([1, 2, 3]);
    const sixMetre = plan.pending[1].candidates.findIndex((c) => c.materialId === 'm-ladder-6m');

    const result = applyAiMatch(bom, plan, [
      { index: 1, candidate: null, confidence: 0 },
      { index: 2, candidate: sixMetre, confidence: 0.92 },
    ]);

    expect(result.items[0]).toMatchObject({ matchedMaterialId: 'm-cement', matchConfidence: 1 });
    expect(result.items[1]).toMatchObject({ matchedMaterialId: null, matchCandidates: [] });
    expect(result.items[2]).toMatchObject({
      matchedMaterialId: 'm-ladder-6m',
      matchConfidence: 0.92,
    });
    // Fallback: the word-overlap matcher's own outcome for that line.
    expect(result.items[3].matchedMaterialId).toBe('m-ladder-4m');
    expect(result.items[3].matchConfidence).toBeGreaterThanOrEqual(0.85);
    // The input is not mutated.
    expect(bom.items[0]).not.toHaveProperty('matchedMaterialId');
  });
});
