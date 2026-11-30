import { describe, expect, it } from 'vitest';

import {
  BULK_ACCEPT_MIN_CONFIDENCE,
  acceptStrongSuggestion,
  acceptSuggestion,
  hasStrongSuggestion,
  strongSuggestionCount,
  dismissSuggestion,
  emptyRow,
  isRowEmpty,
  pendingSuggestion,
  pendingSuggestionCount,
  realRows,
  rowsFromBomItems,
  rowsFromExtraction,
  rowsToBomResult,
  rowsToCreateItems,
  unmatchedCount,
  unmatchedRows,
  type BomDraftRow,
} from './bom-draft';

const extraction = {
  title: 'Site BOM',
  projectName: 'Downtown',
  currency: 'AUD',
  notes: null,
  items: [
    {
      description: 'Portland Cement Type I',
      quantity: 50,
      unit: 'bag',
      targetPrice: null,
      notes: null,
      matchedMaterialId: 'mat-1',
      matchedMaterialName: 'Portland Cement Type I',
      matchConfidence: 0.86,
      matchCandidates: [
        {
          materialId: 'mat-1',
          name: 'Portland Cement Type I',
          confidence: 0.86,
          category: 'Cement & Concrete',
          subCategory: 'Bagged',
        },
      ],
    },
    {
      description: 'Mystery widget',
      quantity: null,
      unit: null,
      targetPrice: null,
      notes: null,
      matchedMaterialId: null,
      matchedMaterialName: null,
      matchConfidence: null,
      matchCandidates: [],
    },
  ],
};

function matchedRow(overrides: Partial<BomDraftRow> = {}): BomDraftRow {
  return {
    ...emptyRow(),
    materialName: 'Cement',
    description: 'Cement 25kg',
    uom: 'bag',
    quantity: '50',
    matchedMaterialId: 'mat-1',
    matchedMaterialName: 'Portland Cement Type I',
    matchConfidence: 0.86,
    ...overrides,
  };
}

describe('bom-draft', () => {
  it('maps a completed extraction into editable rows', () => {
    const rows = rowsFromExtraction(extraction);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      materialName: 'Portland Cement Type I',
      description: 'Portland Cement Type I',
      uom: 'bag',
      quantity: '50',
      matchedMaterialId: 'mat-1',
      matchConfidence: 0.86,
      // Auto-matched line inherits the matched catalogue material's category and
      // material type (its sub-category).
      category: 'Cement & Concrete',
      materialType: 'Bagged',
    });
    expect(rows[1].matchedMaterialId).toBeNull();
    expect(rows[1].candidates).toEqual([]);
    // An unmatched line has no catalogue material to draw attributes from.
    expect(rows[1].category).toBe('');
    expect(rows[1].materialType).toBe('');
  });

  it('fills an auto-matched row category and material type from the matched candidate, not the top one', () => {
    const [row] = rowsFromExtraction({
      ...extraction,
      items: [
        {
          description: 'Rebar 12mm',
          quantity: 200,
          unit: 'm',
          targetPrice: null,
          notes: null,
          matchedMaterialId: 'mat-steel',
          matchedMaterialName: 'Reinforcing Bar 12mm',
          matchConfidence: 0.9,
          matchCandidates: [
            // Highest-confidence candidate is NOT the matched one — the row must
            // take the attributes of the candidate keyed by matchedMaterialId.
            {
              materialId: 'mat-other',
              name: 'Rebar Tie Wire',
              confidence: 0.95,
              category: 'Fixings',
              subCategory: 'Wire',
            },
            {
              materialId: 'mat-steel',
              name: 'Reinforcing Bar 12mm',
              confidence: 0.9,
              category: 'Steel',
              subCategory: 'Reinforcement',
            },
          ],
        },
      ],
    });
    expect(row.category).toBe('Steel');
    expect(row.materialType).toBe('Reinforcement');
  });

  it('keeps a low-confidence suggestion pending instead of matching the line', () => {
    const [row] = rowsFromExtraction({
      ...extraction,
      items: [
        {
          description: '90 bend',
          quantity: 10,
          unit: null,
          targetPrice: null,
          notes: null,
          // Below the auto-match threshold: the extractor leaves it unmatched
          // with ranked suggestions. The top one is offered, not applied.
          matchedMaterialId: null,
          matchedMaterialName: null,
          matchConfidence: null,
          matchCandidates: [
            {
              materialId: 'mat-bend',
              name: '12B Bend 90 150W SS316',
              confidence: 0.62,
              category: 'Pipe Fittings',
              subCategory: 'Bends',
            },
            {
              materialId: 'mat-2',
              name: 'Other',
              confidence: 0.5,
              category: 'Misc',
              subCategory: 'X',
            },
          ],
        },
      ],
    });
    expect(row.matchedMaterialId).toBeNull();
    expect(row.matchedMaterialName).toBeNull();
    expect(row.matchConfidence).toBeNull();
    expect(row.category).toBe('');
    expect(unmatchedCount([row])).toBe(1);
    expect(pendingSuggestion(row)?.materialId).toBe('mat-bend');
    expect(pendingSuggestionCount([row, emptyRow()])).toBe(1);

    // Accepting applies the top suggestion and keeps its score.
    const accepted = acceptSuggestion(row);
    expect(accepted).toMatchObject({
      matchedMaterialId: 'mat-bend',
      matchedMaterialName: '12B Bend 90 150W SS316',
      matchConfidence: 0.62,
      category: 'Pipe Fittings',
      materialType: 'Bends',
      manuallyResolved: false,
    });
    expect(pendingSuggestion(accepted)).toBeNull();

    // Ignoring leaves the line unmatched with nothing left to offer.
    const dismissed = dismissSuggestion(row);
    expect(dismissed.matchedMaterialId).toBeNull();
    expect(pendingSuggestion(dismissed)).toBeNull();
    expect(unmatchedCount([dismissed])).toBe(1);
  });

  it('bulk-accepts only suggestions at or above the strong-match floor', () => {
    const withTop = (confidence: number): BomDraftRow => ({
      ...emptyRow(),
      materialName: 'Cover Peak 90D Int.Rsr',
      candidates: [{ materialId: 'mat-x', name: 'Bend Cover 90D', confidence }],
    });
    const weak = withTop(BULK_ACCEPT_MIN_CONFIDENCE - 0.01);
    const strong = withTop(BULK_ACCEPT_MIN_CONFIDENCE);

    expect(hasStrongSuggestion(weak)).toBe(false);
    expect(hasStrongSuggestion(strong)).toBe(true);
    expect(strongSuggestionCount([weak, strong, emptyRow()])).toBe(1);
    // A weak suggestion survives the bulk accept untouched, still pending.
    expect(acceptStrongSuggestion(weak)).toBe(weak);
    expect(pendingSuggestion(weak)?.materialId).toBe('mat-x');
    expect(acceptStrongSuggestion(strong).matchedMaterialId).toBe('mat-x');
    // The reviewer can still accept the weak one deliberately.
    expect(acceptSuggestion(weak).matchedMaterialId).toBe('mat-x');
  });

  it('leaves rows without a pending suggestion untouched on accept / ignore', () => {
    const matched = { ...emptyRow(), materialName: 'Steel', matchedMaterialId: 'm1' };
    const bare = { ...emptyRow(), materialName: 'Mystery' };
    for (const row of [matched, bare, emptyRow()]) {
      expect(acceptSuggestion(row)).toBe(row);
      expect(dismissSuggestion(row)).toBe(row);
    }
  });

  it('leaves a line with no candidates unmatched', () => {
    const [row] = rowsFromExtraction({
      ...extraction,
      items: [
        {
          description: 'Mystery widget',
          quantity: 1,
          unit: null,
          targetPrice: null,
          notes: null,
          matchedMaterialId: null,
          matchedMaterialName: null,
          matchConfidence: null,
          matchCandidates: [],
        },
      ],
    });
    expect(row.matchedMaterialId).toBeNull();
    expect(row.category).toBe('');
    expect(row.materialType).toBe('');
  });

  it('leaves category and material type blank when the matched candidate carries neither', () => {
    const [row] = rowsFromExtraction({
      ...extraction,
      items: [
        {
          description: 'Generic widget',
          quantity: 1,
          unit: 'ea',
          targetPrice: null,
          notes: null,
          matchedMaterialId: 'mat-x',
          matchedMaterialName: 'Widget',
          matchConfidence: 0.88,
          matchCandidates: [{ materialId: 'mat-x', name: 'Widget', confidence: 0.88 }],
        },
      ],
    });
    expect(row.category).toBe('');
    expect(row.materialType).toBe('');
  });

  it('returns no rows for a malformed result', () => {
    expect(rowsFromExtraction({ nope: true })).toEqual([]);
    expect(rowsFromExtraction(null)).toEqual([]);
  });

  it('ignores the empty trailing row when counting unmatched lines', () => {
    const rows = [
      matchedRow(),
      matchedRow({ matchedMaterialId: null, matchedMaterialName: null }),
      emptyRow(),
    ];
    expect(unmatchedCount(rows)).toBe(1);
    expect(realRows(rows)).toHaveLength(2);
  });

  it('lists the unmatched rows and sends them without a catalogue match', () => {
    const matched = {
      ...emptyRow(),
      materialName: 'Steel Bar',
      matchedMaterialId: 'm1',
      matchedMaterialName: 'Steel Bar',
    };
    const unmatched = { ...emptyRow(), materialName: 'Ladder 4/70', quantity: '6' };
    const rows = [matched, unmatched, emptyRow()];

    expect(unmatchedRows(rows)).toEqual([unmatched]);
    const items = rowsToCreateItems(rows);
    expect(items).toHaveLength(2);
    expect(items[0].matchedMaterialId).toBe('m1');
    expect(items[1]).toMatchObject({ materialName: 'Ladder 4/70', quantity: 6 });
    expect(items[1].matchedMaterialId).toBeUndefined();
  });

  it('treats a row with only whitespace as empty', () => {
    const row = { ...emptyRow(), materialName: '   ' };
    expect(isRowEmpty(row)).toBe(true);
  });

  it('maps rows to the create payload, dropping empties and indexing sortOrder', () => {
    const rows = [
      matchedRow(),
      emptyRow(),
      matchedRow({ materialName: '', description: 'Fallback name', quantity: 'abc' }),
    ];
    const items = rowsToCreateItems(rows);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      materialName: 'Cement',
      matchedMaterialId: 'mat-1',
      quantity: 50,
      sortOrder: 0,
    });
    // Falls back to the description when the name is blank; invalid quantity is dropped.
    expect(items[1]).toMatchObject({
      materialName: 'Fallback name',
      quantity: undefined,
      sortOrder: 1,
    });
  });

  it('carries the matched candidate image onto the row for display (FOR-402)', () => {
    const rows = rowsFromExtraction({
      ...extraction,
      items: [
        {
          ...extraction.items[0],
          matchCandidates: [
            { ...extraction.items[0].matchCandidates[0], imageUrl: 'https://cdn.test/cement.png' },
          ],
        },
        extraction.items[1],
      ],
    });
    expect(rows[0].matchedImageUrl).toBe('https://cdn.test/cement.png');
    expect(rows[1].matchedImageUrl).toBeNull();
  });

  it('carries a saved BOM item image onto the edit row (FOR-402)', () => {
    const rows = rowsFromBomItems([
      {
        id: 'i1',
        materialName: 'Cement',
        matchedMaterialId: 'mat-1',
        matchedMaterialName: 'Portland Cement Type I',
        imageUrl: 'https://cdn.test/cement.png',
        description: null,
        uom: 'bag',
        quantity: 5,
        category: null,
        materialType: null,
        matchConfidence: null,
        sortOrder: 0,
      },
      {
        id: 'i2',
        materialName: 'Sand',
        matchedMaterialId: 'mat-2',
        matchedMaterialName: 'Sand',
        description: null,
        uom: null,
        quantity: null,
        category: null,
        materialType: null,
        matchConfidence: null,
        sortOrder: 1,
      },
    ]);
    expect(rows[0].matchedImageUrl).toBe('https://cdn.test/cement.png');
    expect(rows[1].matchedImageUrl).toBeNull();
  });

  it('never sends the display-only image in the create / update payload (FOR-402)', () => {
    const rows = [matchedRow({ matchedImageUrl: 'https://cdn.test/cement.png' })];
    const items = rowsToCreateItems(rows);
    expect(items[0]).not.toHaveProperty('matchedImageUrl');
    expect(items[0]).not.toHaveProperty('imageUrl');
    expect(JSON.stringify(items)).not.toContain('cdn.test');

    const result = rowsToBomResult(rows, extraction);
    expect(result.items[0]).not.toHaveProperty('matchedImageUrl');
    expect(result.items[0]).not.toHaveProperty('imageUrl');
  });

  it('round-trips rows into the canonical extraction result for confirmation', () => {
    const rows = [matchedRow(), emptyRow()];
    const result = rowsToBomResult(rows, extraction);
    expect(result.title).toBe('Site BOM');
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      description: 'Cement',
      quantity: 50,
      unit: 'bag',
      matchedMaterialId: 'mat-1',
    });
  });
});
