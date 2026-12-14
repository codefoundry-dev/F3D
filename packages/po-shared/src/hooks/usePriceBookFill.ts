import {
  lookupPriceBookPrices,
  queryKeys,
  type PriceBookItemPriceDto,
  type PriceBookLookupDto,
} from '@forethread/api-client';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWatch, type UseFormReturn } from 'react-hook-form';

import type { FormValues } from '../schemas/create-po.schema';
import {
  confirmConversion,
  hasAgreedPrice,
  isEditedPrice,
  planLine,
  priceChange,
  undoConversion,
  type PriceHint,
} from '../utils/price-book-fill';

type Line = FormValues['lineItems'][number];

/** Asked when the vendor or branch changes and the buyer has typed prices. */
export interface PriceBookRefillPrompt {
  editedCount: number;
  replace: () => void;
  keep: () => void;
}

export interface PriceBookFill {
  /** What a line says about its Price Book price; null when nothing applies. */
  hintFor: (index: number) => PriceHint | null;
  /** Order the line in the supplier's packs, as its hint suggests. */
  confirmConversion: (index: number) => void;
  /** Set while the buyer is asked whether to replace the prices they typed. */
  refillPrompt: PriceBookRefillPrompt | null;
}

interface Options {
  form: UseFormReturn<FormValues>;
  /** Off in change mode: an issued PO keeps the prices it was issued with. */
  enabled: boolean;
}

/**
 * Fills PO lines from the company's Price Book for the chosen vendor and
 * branch (FOR-422). See `utils/price-book-fill` for the rules.
 *
 * Lives with the form, not the line-items step, so a vendor changed on step 1
 * is seen even while step 2 is not on screen.
 */
export function usePriceBookFill({ form, enabled }: Options): PriceBookFill {
  const { control, getValues, setValue } = form;
  const vendorId = useWatch({ control, name: 'vendorId' }) ?? '';
  const branchId = useWatch({ control, name: 'vendorBranchId' }) ?? '';
  const lines = useWatch({ control, name: 'lineItems' });

  const materialIds = useMemo(() => {
    const ids = new Set<string>();
    for (const line of lines ?? []) {
      if (line?.materialName && line.materialId && !hasAgreedPrice(line)) ids.add(line.materialId);
    }
    return [...ids].sort();
  }, [lines]);

  const query = useQuery({
    queryKey: queryKeys.priceBooks.linePrices({ vendorId, branchId, materialIds }),
    queryFn: () =>
      lookupPriceBookPrices({
        targets: [{ vendorId, branchId: branchId || null }],
        materialIds,
      }),
    enabled: enabled && Boolean(vendorId) && materialIds.length > 0,
    staleTime: 60_000,
    // While a newly added item loads, the lines already priced keep their
    // prices; another vendor's answer is never carried over.
    placeholderData: (previous: PriceBookLookupDto | undefined) =>
      previous?.targets[0]?.vendorId === vendorId &&
      (previous.targets[0]?.branchId ?? '') === branchId
        ? previous
        : undefined,
  });

  const priceOf = useMemo(
    () =>
      new Map<string, PriceBookItemPriceDto>(
        (query.data?.targets[0]?.items ?? []).map((item) => [item.materialId, item]),
      ),
    [query.data],
  );

  const setLine = useCallback(
    (index: number, patch: Partial<Line>) => {
      for (const [key, value] of Object.entries(patch)) {
        setValue(`lineItems.${index}.${key}` as never, value as never, { shouldDirty: true });
      }
    },
    [setValue],
  );

  // ── A change of vendor or branch ────────────────────────────────────────
  const targetKey = `${vendorId}|${branchId}`;
  const previousKey = useRef<string | null>(null);
  const [decision, setDecision] = useState<'ask' | 'replace' | null>(null);
  const [editedCount, setEditedCount] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const previous = previousKey.current;
    previousKey.current = targetKey;
    if (previous === null || previous === targetKey) return;

    const current = getValues('lineItems') ?? [];
    current.forEach((line, index) => {
      const undo = undoConversion(line);
      if (undo) setLine(index, undo);
    });
    // The first vendor picked replaces no other book's prices: nothing to ask.
    const hadVendor = previous.split('|')[0] !== '';
    const edited = current.filter((line) => isEditedPrice(line)).length;
    if (hadVendor && vendorId && edited > 0) {
      setEditedCount(edited);
      setDecision('ask');
    } else {
      setDecision(null);
    }
  }, [enabled, targetKey, vendorId, getValues, setLine]);

  // ── Following the book ──────────────────────────────────────────────────
  const fresh = query.isSuccess && !query.isPlaceholderData;
  useEffect(() => {
    if (!enabled || decision === 'ask') return;
    const current = getValues('lineItems') ?? [];
    const overwrite = decision === 'replace';

    current.forEach((line, index) => {
      // No vendor: a price a book put in no longer has a book behind it.
      const plan = vendorId
        ? planLine(line, line?.materialId ? priceOf.get(line.materialId) : undefined)
        : { hint: null, price: line?.priceBookPrice !== undefined ? null : undefined };
      const change = priceChange(line, plan, overwrite);
      if (change) setLine(index, change);
    });
    // Replacing is a one-off answer: once the new book has been applied (or
    // could not be read), later edits are the buyer's again.
    if (overwrite && (fresh || query.isError || materialIds.length === 0)) setDecision(null);
  }, [
    enabled,
    decision,
    vendorId,
    priceOf,
    lines,
    fresh,
    query.isError,
    materialIds,
    getValues,
    setLine,
  ]);

  const hintFor = useCallback(
    (index: number): PriceHint | null => {
      if (!enabled || !vendorId) return null;
      const line = lines?.[index];
      return planLine(line, line?.materialId ? priceOf.get(line.materialId) : undefined).hint;
    },
    [enabled, vendorId, lines, priceOf],
  );

  const confirm = useCallback(
    (index: number) => {
      const line = getValues(`lineItems.${index}`);
      const hint = hintFor(index);
      if (!line || hint?.kind !== 'convert' || hint.packs < 1) return;
      setLine(index, confirmConversion(line, hint));
    },
    [getValues, hintFor, setLine],
  );

  const refillPrompt = useMemo<PriceBookRefillPrompt | null>(
    () =>
      decision === 'ask'
        ? {
            editedCount,
            replace: () => setDecision('replace'),
            keep: () => setDecision(null),
          }
        : null,
    [decision, editedCount],
  );

  return { hintFor, confirmConversion: confirm, refillPrompt };
}
