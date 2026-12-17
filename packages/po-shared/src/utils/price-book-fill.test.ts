import type { PriceBookItemPriceDto } from '@forethread/api-client';
import { describe, expect, it } from 'vitest';

import { EMPTY_LINE_ITEM } from '../schemas/create-po.schema';

import {
  confirmConversion,
  isEditedPrice,
  planLine,
  priceChange,
  undoConversion,
} from './price-book-fill';

const line = (patch: Partial<typeof EMPTY_LINE_ITEM> = {}) => ({
  ...EMPTY_LINE_ITEM,
  materialName: 'Twin and earth cable 2.5mm',
  materialId: 'm-cable',
  unitOfMeasure: 'm',
  quantityOrdered: 250,
  ...patch,
});

const price = (patch: Partial<PriceBookItemPriceDto> = {}): PriceBookItemPriceDto => ({
  materialId: 'm-cable',
  status: 'PRICED',
  price: '120.00',
  sellingUnit: 'drum',
  baseUnit: 'm',
  packQuantity: '100',
  supplierCode: 'CBL-100',
  ...patch,
});

describe('planLine (FOR-422)', () => {
  it('fills a line in the unit the price is per', () => {
    const plan = planLine(
      line({ unitOfMeasure: 'ea' }),
      price({ sellingUnit: 'ea', baseUnit: 'ea', packQuantity: '1', price: '4.50' }),
    );
    expect(plan).toEqual({ hint: { kind: 'filled', price: 4.5, unit: 'ea' }, price: 4.5 });
  });

  it('reads a line unit typed another way ("Mtrs" is m)', () => {
    const plan = planLine(
      line({ unitOfMeasure: 'Mtrs' }),
      price({ sellingUnit: 'm', packQuantity: '1' }),
    );
    expect(plan.price).toBe(120);
  });

  it('offers the pack conversion and fills nothing until the buyer confirms', () => {
    const plan = planLine(line(), price());
    expect(plan.price).toBeNull();
    expect(plan.hint).toEqual({
      kind: 'convert',
      price: 120,
      needed: 250,
      baseUnit: 'm',
      sellingUnit: 'drum',
      packQuantity: 100,
      packs: 3,
      covered: 300,
    });
  });

  it('says why a line has no price', () => {
    expect(planLine(line(), price({ status: 'NO_PRICE_BOOK', price: null })).hint).toMatchObject({
      kind: 'none',
      reason: 'NO_PRICE_BOOK',
    });
    expect(
      planLine(line(), price({ status: 'NO_PACK_QUANTITY', packQuantity: null })),
    ).toMatchObject({
      hint: { kind: 'none', reason: 'NO_PACK_QUANTITY', sellingUnit: 'drum', baseUnit: 'm' },
      price: null,
    });
    expect(planLine(line({ materialId: '' }), undefined).hint).toEqual({
      kind: 'none',
      reason: 'NO_ITEM',
    });
    expect(planLine(line({ unitOfMeasure: 'kg' }), price()).hint).toMatchObject({
      reason: 'OTHER_UNIT',
    });
  });

  it('leaves quoted and bulk-order lines, empty lines and loading lines alone', () => {
    expect(planLine(line({ quoteLineItemId: 'q-1' }), price())).toEqual({ hint: null });
    expect(planLine(line({ bulkOrderLineItemId: 'b-1' }), price())).toEqual({ hint: null });
    expect(planLine(line({ materialName: '' }), price())).toEqual({ hint: null });
    expect(planLine(line(), undefined)).toEqual({ hint: null });
  });
});

describe('priceChange', () => {
  const filled = { hint: null, price: 120 };

  it('fills an empty price and follows the book while the buyer has not typed over it', () => {
    expect(priceChange(line(), filled, false)).toEqual({ unitPrice: 120, priceBookPrice: 120 });
    expect(priceChange(line({ unitPrice: 100, priceBookPrice: 100 }), filled, false)).toEqual({
      unitPrice: 120,
      priceBookPrice: 120,
    });
    expect(priceChange(line({ unitPrice: 120, priceBookPrice: 120 }), filled, false)).toBeNull();
  });

  it('keeps a price the buyer typed, unless they chose to replace theirs', () => {
    const typed = line({ unitPrice: 99, priceBookPrice: 120 });
    expect(isEditedPrice(typed)).toBe(true);
    expect(priceChange(typed, filled, false)).toBeNull();
    expect(priceChange(typed, filled, true)).toEqual({ unitPrice: 120, priceBookPrice: 120 });
    // Typed before any book price was there.
    expect(priceChange(line({ unitPrice: 50 }), filled, false)).toBeNull();
  });

  it('takes away only a price a book put in when the new book has none', () => {
    const noPrice = { hint: null, price: null };
    expect(priceChange(line({ unitPrice: 120, priceBookPrice: 120 }), noPrice, false)).toEqual({
      unitPrice: 0,
      priceBookPrice: undefined,
    });
    expect(priceChange(line({ unitPrice: 50 }), noPrice, false)).toBeNull();
    expect(priceChange(line(), noPrice, false)).toBeNull();
    expect(priceChange(line({ unitPrice: 50 }), noPrice, true)).toEqual({
      unitPrice: 0,
      priceBookPrice: undefined,
    });
  });

  it('never changes a quoted or bulk-order price', () => {
    expect(priceChange(line({ unitPrice: 9, quoteLineItemId: 'q-1' }), filled, true)).toBeNull();
    expect(
      priceChange(line({ unitPrice: 9, bulkOrderLineItemId: 'b-1' }), filled, true),
    ).toBeNull();
  });
});

describe('confirmConversion / undoConversion', () => {
  it('orders in the supplier unit at the pack price, and goes back to the metres asked for', () => {
    const hint = planLine(line(), price()).hint;
    if (hint?.kind !== 'convert') throw new Error('expected a conversion');

    const converted = { ...line(), ...confirmConversion(line(), hint) };
    expect(converted).toMatchObject({
      quantityOrdered: 3,
      unitOfMeasure: 'drum',
      unitPrice: 120,
      priceBookPrice: 120,
      baseQuantity: 250,
      baseUnit: 'm',
    });
    // Converted, the line is now in the unit the price is per.
    expect(planLine(converted, price()).hint).toMatchObject({ kind: 'filled', unit: 'drum' });

    expect(undoConversion(converted)).toEqual({
      quantityOrdered: 250,
      unitOfMeasure: 'm',
      baseQuantity: undefined,
      baseUnit: undefined,
    });
    expect(undoConversion(line())).toBeNull();
  });
});
