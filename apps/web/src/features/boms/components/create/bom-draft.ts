import type { BomItemDto, CreateBomItemInput } from '@forethread/api-client';
import {
  isBomExtractionResult,
  type BomCatalogueCandidate,
  type BomExtractionResult,
  type BomLineItem,
} from '@forethread/shared-types/client';

/**
 * Editable state of one review-table row (Step 2 of the Create BOM wizard).
 * Quantity is kept as the raw input string so partial entries ("12.") don't
 * fight the keyboard.
 */
export interface BomDraftRow {
  materialName: string;
  description: string;
  uom: string;
  quantity: string;
  category: string;
  materialType: string;
  matchedMaterialId: string | null;
  matchedMaterialName: string | null;
  /**
   * Catalogue image of the matched material — display only. Never sent:
   * `rowsToCreateItems` and `rowsToBomResult` build their payloads field by
   * field and leave it out.
   */
  matchedImageUrl?: string | null;
  /** Auto/candidate similarity score; null once the user picked manually. */
  matchConfidence: number | null;
  candidates: BomCatalogueCandidate[];
  /** Resolved by hand this session (manual pick / created material) — blue row tint. */
  manuallyResolved: boolean;
  /** The user ignored this row's suggestion; it is no longer offered. */
  suggestionDismissed?: boolean;
}

/** First value that is a non-blank string, else ''. */
export function firstNonEmpty(...values: (string | undefined | null)[]): string {
  for (const value of values) {
    if (value && value.trim() !== '') return value;
  }
  return '';
}

export function emptyRow(): BomDraftRow {
  return {
    materialName: '',
    description: '',
    uom: '',
    quantity: '',
    category: '',
    materialType: '',
    matchedMaterialId: null,
    matchedMaterialName: null,
    matchConfidence: null,
    candidates: [],
    manuallyResolved: false,
  };
}

/** True when the user hasn't typed anything into the row (trailing add-row). */
export function isRowEmpty(row: BomDraftRow): boolean {
  return (
    row.materialName.trim() === '' &&
    row.description.trim() === '' &&
    row.quantity.trim() === '' &&
    row.uom.trim() === '' &&
    row.matchedMaterialId === null
  );
}

function rowFromLineItem(item: BomLineItem): BomDraftRow {
  const candidates = item.matchCandidates ?? [];
  // Only high-confidence lines arrive matched (matchedMaterialId set by the
  // extractor). A lower-confidence line arrives with ranked suggestions and
  // stays unmatched: its top suggestion is shown as pending until the user
  // accepts or ignores it (see pendingSuggestion). A line with no candidates
  // at all is simply unmatched.
  const matchedMaterialId = item.matchedMaterialId ?? null;
  const source = matchedMaterialId
    ? candidates.find((candidate) => candidate.materialId === matchedMaterialId)
    : undefined;
  return {
    materialName: item.description,
    description: item.description,
    uom: item.unit ?? '',
    quantity: item.quantity !== null && item.quantity !== undefined ? String(item.quantity) : '',
    // Category / Material type come from the matched catalogue material; blank
    // until the line has one.
    category: source?.category ?? '',
    materialType: source?.subCategory ?? '',
    matchedMaterialId,
    matchedMaterialName: matchedMaterialId
      ? (item.matchedMaterialName ?? source?.name ?? null)
      : null,
    matchedImageUrl: source?.imageUrl ?? null,
    matchConfidence: matchedMaterialId
      ? (item.matchConfidence ?? source?.confidence ?? null)
      : null,
    candidates,
    manuallyResolved: false,
  };
}

/**
 * How many rows each catalogue material is matched to. A catalogue material may
 * be matched to ONE row of a BOM only, so this is what tells a row which
 * materials are already taken.
 */
export type MatchUsage = ReadonlyMap<string, number>;

export function matchUsage(rows: BomDraftRow[]): Map<string, number> {
  const usage = new Map<string, number>();
  for (const row of rows) {
    if (row.matchedMaterialId) {
      usage.set(row.matchedMaterialId, (usage.get(row.matchedMaterialId) ?? 0) + 1);
    }
  }
  return usage;
}

/** Another row is already matched to this material, so `row` may not take it. */
export function isTakenByAnotherRow(
  usage: MatchUsage,
  row: BomDraftRow,
  materialId: string,
): boolean {
  const own = row.matchedMaterialId === materialId ? 1 : 0;
  return (usage.get(materialId) ?? 0) - own > 0;
}

/**
 * The row shares its catalogue match with another row. Never produced by the
 * review screen itself (it refuses a taken material); it shows up on BOMs saved
 * before matches had to be unique, and must be resolved before saving.
 */
export function hasDuplicateMatch(row: BomDraftRow, usage: MatchUsage): boolean {
  return !!row.matchedMaterialId && (usage.get(row.matchedMaterialId) ?? 0) > 1;
}

/** How many rows share their catalogue match with another row. */
export function duplicateMatchCount(rows: BomDraftRow[]): number {
  const usage = matchUsage(rows);
  return rows.filter((row) => hasDuplicateMatch(row, usage)).length;
}

/**
 * The suggestion waiting for the user's decision on this row: the best-ranked
 * candidate of a line that is not matched and whose suggestion has not been
 * ignored. Null when there is nothing to accept or ignore.
 *
 * With `usage`, candidates already matched to another row are skipped — a
 * taken material is never offered.
 */
export function pendingSuggestion(
  row: BomDraftRow,
  usage?: MatchUsage,
): BomCatalogueCandidate | null {
  if (isRowEmpty(row) || row.matchedMaterialId || row.suggestionDismissed) return null;
  if (!usage) return row.candidates[0] ?? null;
  return row.candidates.find((candidate) => !usage.get(candidate.materialId)) ?? null;
}

/** How many rows have a suggestion waiting to be accepted or ignored. */
export function pendingSuggestionCount(rows: BomDraftRow[]): number {
  const usage = matchUsage(rows);
  return rows.filter((row) => pendingSuggestion(row, usage) !== null).length;
}

/** Match the row to its pending suggestion (no-op without one). */
export function acceptSuggestion(row: BomDraftRow, usage?: MatchUsage): BomDraftRow {
  const suggestion = pendingSuggestion(row, usage);
  if (!suggestion) return row;
  return {
    ...row,
    matchedMaterialId: suggestion.materialId,
    matchedMaterialName: suggestion.name,
    matchedImageUrl: suggestion.imageUrl ?? null,
    // The score is kept so the confidence badge still shows how sure the
    // matcher was about a suggestion the user accepted.
    matchConfidence: suggestion.confidence,
    uom: firstNonEmpty(row.uom, suggestion.uom),
    category: firstNonEmpty(suggestion.category, row.category),
    materialType: firstNonEmpty(suggestion.subCategory, row.materialType),
  };
}

/**
 * Lowest score "Accept strong suggestions" will accept in bulk. Below it the
 * top candidate is usually a different part with a similar name (a riser cover
 * suggested for a bend cover), which happens whenever the real part is not in
 * the catalogue. Those stay pending: the reviewer accepts them one by one,
 * picks another material, or creates the missing one.
 */
export const BULK_ACCEPT_MIN_CONFIDENCE = 0.7;

/** The row's pending suggestion is strong enough to accept in bulk. */
export function hasStrongSuggestion(row: BomDraftRow, usage?: MatchUsage): boolean {
  const suggestion = pendingSuggestion(row, usage);
  return suggestion !== null && suggestion.confidence >= BULK_ACCEPT_MIN_CONFIDENCE;
}

/**
 * Accept every strong pending suggestion, keeping matches unique: rows are
 * taken strongest first, and once a material is matched the other rows that
 * were offered it move on to their next free candidate (accepted only if that
 * one is strong too).
 */
export function acceptStrongSuggestions(rows: BomDraftRow[]): BomDraftRow[] {
  const next = [...rows];
  const usage = matchUsage(next);
  const score = (row: BomDraftRow) => pendingSuggestion(row, usage)?.confidence ?? 0;
  const order = next
    .map((_, index) => index)
    .filter((index) => hasStrongSuggestion(next[index], usage))
    .sort((a, b) => score(next[b]) - score(next[a]) || a - b);
  for (const index of order) {
    if (!hasStrongSuggestion(next[index], usage)) continue;
    const accepted = acceptSuggestion(next[index], usage);
    next[index] = accepted;
    if (accepted.matchedMaterialId) {
      usage.set(accepted.matchedMaterialId, (usage.get(accepted.matchedMaterialId) ?? 0) + 1);
    }
  }
  return next;
}

/** How many rows "Accept strong suggestions" would match. */
export function strongSuggestionCount(rows: BomDraftRow[]): number {
  const before = rows.filter((row) => row.matchedMaterialId).length;
  return acceptStrongSuggestions(rows).filter((row) => row.matchedMaterialId).length - before;
}

/** A copy of the row for "Duplicate row": same line, but unmatched — the
 * original keeps the catalogue match, which only one row may hold. */
export function duplicateOf(row: BomDraftRow): BomDraftRow {
  return {
    ...row,
    matchedMaterialId: null,
    matchedMaterialName: null,
    matchedImageUrl: null,
    matchConfidence: null,
    manuallyResolved: false,
  };
}

/**
 * Ignore the row's pending suggestion (no-op without one). The line stays
 * unmatched and can still be matched from the catalogue search.
 */
export function dismissSuggestion(row: BomDraftRow, usage?: MatchUsage): BomDraftRow {
  return pendingSuggestion(row, usage) ? { ...row, suggestionDismissed: true } : row;
}

/** Map a completed BOM extraction result into editable review rows. */
export function rowsFromExtraction(result: unknown): BomDraftRow[] {
  if (!isBomExtractionResult(result)) return [];
  return result.items.map(rowFromLineItem);
}

/**
 * Map a saved BOM's persisted items into editable review rows (US 5.02 Edit
 * BOM). Saved items are already resolved to a catalogue material, so there are
 * no ranked candidates to carry; an item with a blank match falls back to
 * unmatched so the edit table flags it like the create wizard.
 */
export function rowsFromBomItems(items: BomItemDto[]): BomDraftRow[] {
  return [...items]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((item) => ({
      materialName: item.materialName,
      description: item.description ?? '',
      uom: item.uom ?? '',
      quantity: item.quantity !== null && item.quantity !== undefined ? String(item.quantity) : '',
      category: item.category ?? '',
      materialType: item.materialType ?? '',
      matchedMaterialId: item.matchedMaterialId ?? null,
      matchedMaterialName: item.matchedMaterialName,
      matchedImageUrl: item.matchedMaterialId ? (item.imageUrl ?? null) : null,
      matchConfidence: item.matchConfidence,
      candidates: [],
      manuallyResolved: false,
    }));
}

function parseQuantity(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const numeric = Number(trimmed.replace(/[,\s]/gu, ''));
  if (!Number.isFinite(numeric) || numeric < 0) return undefined;
  return numeric;
}

/** Non-empty rows, in display order. */
export function realRows(rows: BomDraftRow[]): BomDraftRow[] {
  return rows.filter((row) => !isRowEmpty(row));
}

/** Real rows with no catalogue match, in display order. */
export function unmatchedRows(rows: BomDraftRow[]): BomDraftRow[] {
  return realRows(rows).filter((row) => !row.matchedMaterialId);
}

/**
 * How many rows have no catalogue match. They don't block saving — the user is
 * asked to confirm, and the lines are saved unmatched.
 */
export function unmatchedCount(rows: BomDraftRow[]): number {
  return unmatchedRows(rows).length;
}

/** Map the reviewed rows to the POST /boms payload. */
export function rowsToCreateItems(rows: BomDraftRow[]): CreateBomItemInput[] {
  return realRows(rows).map((row, index) => ({
    materialName: row.materialName.trim() || row.description.trim(),
    matchedMaterialId: row.matchedMaterialId ?? undefined,
    description: row.description.trim() || undefined,
    uom: row.uom.trim() || undefined,
    quantity: parseQuantity(row.quantity),
    category: row.category.trim() || undefined,
    materialType: row.materialType.trim() || undefined,
    matchConfidence: row.matchConfidence ?? undefined,
    sortOrder: index,
  }));
}

/**
 * Map the reviewed rows back into the canonical extraction-result shape, used
 * to confirm the source doc extraction with the user's final edits (keeps
 * "RFQ from BOM" and the extraction history consistent with the saved BOM).
 */
export function rowsToBomResult(
  rows: BomDraftRow[],
  base?: BomExtractionResult | null,
): BomExtractionResult {
  return {
    title: base?.title ?? null,
    projectName: base?.projectName ?? null,
    currency: base?.currency ?? null,
    notes: base?.notes ?? null,
    items: realRows(rows).map((row) => ({
      description: row.materialName.trim() || row.description.trim(),
      quantity: parseQuantity(row.quantity) ?? null,
      unit: row.uom.trim() || null,
      targetPrice: null,
      notes: null,
      matchedMaterialId: row.matchedMaterialId,
      matchedMaterialName: row.matchedMaterialName,
      matchConfidence: row.matchConfidence,
      matchCandidates: row.candidates,
    })),
  };
}
