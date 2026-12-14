import type { PriceBookItemPriceDto, PriceBookLineStatus } from '@forethread/api-client';
import { normalizeUnit, suggestPacks } from '@forethread/shared-types/client';

import type { FormValues } from '../schemas/create-po.schema';

/**
 * Filling PO lines from the company's Price Book (FOR-422). Pure, so the rules
 * are tested without a form.
 *
 * A line is filled only when the Price Book's price is per the line's own unit.
 * A line in the item's Base Unit, priced per one of the supplier's packs, is
 * offered the conversion ("250 m needed, sold per 100 m drum, 3 drums = 300 m")
 * and is changed only when the buyer confirms it: nothing is rounded up behind
 * their back. Lines bought from an approved quote or drawn from a bulk order
 * keep their agreed price: the Price Book never replaces it.
 */

type Line = FormValues['lineItems'][number];

/** Why a line was not filled, as the line says it. */
export type PriceHintReason = Exclude<PriceBookLineStatus, 'PRICED'> | 'NO_ITEM' | 'OTHER_UNIT';

export type PriceHint =
  | { kind: 'filled'; price: number; unit: string }
  | {
      kind: 'convert';
      price: number;
      needed: number;
      baseUnit: string;
      sellingUnit: string;
      packQuantity: number;
      packs: number;
      covered: number;
    }
  | {
      kind: 'none';
      reason: PriceHintReason;
      /** The supplier's unit, for the reasons that name it. */
      sellingUnit?: string | null;
      /** The item's Base Unit, for the reasons that name it. */
      baseUnit?: string | null;
    };

/** What the Price Book says the line's price should be: a number, or no price. */
export interface LinePlan {
  hint: PriceHint | null;
  /** undefined: leave the price alone; null: no Price Book price for this line. */
  price?: number | null;
}

/** A line whose price comes from somewhere the Price Book must not override. */
export function hasAgreedPrice(line: Partial<Line> | undefined): boolean {
  return Boolean(line?.quoteLineItemId || line?.bulkOrderLineItemId);
}

/** The buyer typed this price: it is not one the Price Book put in. */
export function isEditedPrice(line: Partial<Line> | undefined): boolean {
  if (!line || hasAgreedPrice(line)) return false;
  const price = Number(line.unitPrice);
  if (!Number.isFinite(price) || price === 0) return false;
  return line.priceBookPrice === undefined || line.priceBookPrice !== price;
}

/**
 * The plan for one line, given its item's price from the chosen vendor's book
 * (`undefined` while it loads).
 */
export function planLine(
  line: Partial<Line> | undefined,
  price: PriceBookItemPriceDto | undefined,
): LinePlan {
  if (!line?.materialName || hasAgreedPrice(line)) return { hint: null };
  if (!line.materialId) return { hint: { kind: 'none', reason: 'NO_ITEM' } };
  if (!price) return { hint: null };

  if (price.status !== 'PRICED' || price.price === null) {
    return {
      hint: {
        kind: 'none',
        reason: price.status === 'PRICED' ? 'NO_PRICE' : price.status,
        sellingUnit: price.sellingUnit,
        baseUnit: price.baseUnit,
      },
      price: null,
    };
  }

  const amount = Number(price.price);
  const lineUnit = normalizeUnit(line.unitOfMeasure);
  const sellingUnit = price.sellingUnit ?? '';
  if (lineUnit !== null && lineUnit === sellingUnit) {
    return { hint: { kind: 'filled', price: amount, unit: sellingUnit }, price: amount };
  }

  const packQuantity = Number(price.packQuantity);
  if (lineUnit !== null && lineUnit === price.baseUnit) {
    const needed = Number(line.quantityOrdered);
    const packs = suggestPacks(needed, packQuantity);
    return {
      hint: {
        kind: 'convert',
        price: amount,
        needed: Number.isFinite(needed) ? needed : 0,
        baseUnit: price.baseUnit,
        sellingUnit,
        packQuantity,
        packs: packs?.packs ?? 0,
        covered: packs?.covered ?? 0,
      },
      price: null,
    };
  }

  return {
    hint: { kind: 'none', reason: 'OTHER_UNIT', sellingUnit, baseUnit: price.baseUnit },
    price: null,
  };
}

/**
 * The fields to change on a line to follow its plan. A price the buyer typed
 * stays unless `overwrite` (they chose to replace their prices); a price the
 * Price Book put in follows the book. Returns null when nothing changes.
 */
export function priceChange(
  line: Partial<Line> | undefined,
  plan: LinePlan,
  overwrite: boolean,
): Pick<Line, 'unitPrice' | 'priceBookPrice'> | null {
  if (!line || plan.price === undefined || hasAgreedPrice(line)) return null;
  if (isEditedPrice(line) && !overwrite) return null;

  if (plan.price === null) {
    // Only a price that came from a book is taken away.
    if (line.priceBookPrice === undefined && !overwrite) return null;
    if (Number(line.unitPrice) === 0 && line.priceBookPrice === undefined) return null;
    return { unitPrice: 0, priceBookPrice: undefined };
  }
  if (Number(line.unitPrice) === plan.price && line.priceBookPrice === plan.price) return null;
  return { unitPrice: plan.price, priceBookPrice: plan.price };
}

/**
 * Confirming a conversion: the line is ordered in the supplier's selling unit,
 * at the pack price, and remembers the Base Unit quantity it was asked for so
 * a change of vendor can put it back.
 */
export function confirmConversion(
  line: Partial<Line>,
  hint: Extract<PriceHint, { kind: 'convert' }>,
): Pick<
  Line,
  'quantityOrdered' | 'unitOfMeasure' | 'unitPrice' | 'priceBookPrice' | 'baseQuantity' | 'baseUnit'
> {
  return {
    quantityOrdered: hint.packs,
    unitOfMeasure: hint.sellingUnit,
    unitPrice: hint.price,
    priceBookPrice: hint.price,
    baseQuantity: Number(line.quantityOrdered),
    baseUnit: line.unitOfMeasure ?? hint.baseUnit,
  };
}

/**
 * A line converted to one supplier's packs goes back to the Base Unit quantity
 * it was asked for when the vendor or branch changes: the new supplier may sell
 * in other packs. Null when the line was never converted.
 */
export function undoConversion(
  line: Partial<Line> | undefined,
): Pick<Line, 'quantityOrdered' | 'unitOfMeasure' | 'baseQuantity' | 'baseUnit'> | null {
  if (!line || line.baseQuantity === undefined || !line.baseUnit) return null;
  return {
    quantityOrdered: line.baseQuantity,
    unitOfMeasure: line.baseUnit,
    baseQuantity: undefined,
    baseUnit: undefined,
  };
}
