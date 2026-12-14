import { readFileSync } from 'fs';
import { join } from 'path';

import {
  isUnitCode,
  listingConversion,
  normalizeUnit,
  suggestPacks,
  UNIT_ALIASES,
  UNIT_CODES,
  unitLabel,
} from '@forethread/shared-types';

describe('suggestPacks (FOR-422)', () => {
  it('rounds up to whole packs and says what they hold', () => {
    expect(suggestPacks(250, 100)).toEqual({ packs: 3, covered: 300 });
    expect(suggestPacks(300, 100)).toEqual({ packs: 3, covered: 300 });
    expect(suggestPacks(1, 2.5)).toEqual({ packs: 1, covered: 2.5 });
  });

  it('is not thrown off by floating point', () => {
    expect(suggestPacks(0.3, 0.1)).toEqual({ packs: 3, covered: 0.3 });
  });

  it('is null for a quantity or a pack size that is not positive', () => {
    expect(suggestPacks(0, 100)).toBeNull();
    expect(suggestPacks(10, 0)).toBeNull();
    expect(suggestPacks(Number.NaN, 100)).toBeNull();
  });
});

describe('the fixed unit list (FOR-411)', () => {
  describe('normalizeUnit', () => {
    it.each([
      ['m', 'm'],
      ['M', 'm'],
      ['mtr', 'm'],
      ['Mtr.', 'm'],
      ['metre', 'm'],
      ['  Metres ', 'm'],
      ['EA', 'ea'],
      ['each', 'ea'],
      ['Each.', 'ea'],
      ['pcs', 'ea'],
      ['SQ  M', 'm2'],
      ['m²', 'm2'],
      ['Drums', 'drum'],
      ['foot', 'ft'],
      ['gallons', 'gal'],
    ])('reads %p as %p', (typed, unit) => {
      expect(normalizeUnit(typed)).toBe(unit);
    });

    it.each(['4ft', '100m drum', 'hogshead', '', '   ', null, undefined])(
      'finds no unit for %p',
      (typed) => {
        expect(normalizeUnit(typed)).toBeNull();
      },
    );
  });

  it('knows its own codes and nothing else', () => {
    expect(isUnitCode('m')).toBe(true);
    expect(isUnitCode('M')).toBe(false);
    expect(isUnitCode('metre')).toBe(false);
    expect(isUnitCode(null)).toBe(false);
    expect(new Set(UNIT_CODES).size).toBe(UNIT_CODES.length);
  });

  it('never lists a spelling that is itself a unit, and every spelling leads to a unit', () => {
    for (const [spelling, code] of Object.entries(UNIT_ALIASES)) {
      expect(isUnitCode(spelling)).toBe(false);
      expect(isUnitCode(code)).toBe(true);
      expect(spelling).toBe(spelling.toLowerCase().trim());
    }
  });

  it('labels a unit by name and code, and leaves an unknown value as it is', () => {
    expect(unitLabel('m')).toBe('Metre (m)');
    expect(unitLabel('ea')).toBe('Each (ea)');
    expect(unitLabel('drum')).toBe('Drum');
    expect(unitLabel('4ft')).toBe('4ft');
    expect(unitLabel(null)).toBe('');
  });

  describe('listingConversion', () => {
    it('is known from the Pack Quantity', () => {
      expect(listingConversion({ baseUnit: 'm', sellingUnit: 'drum', packQuantity: 100 })).toEqual({
        known: true,
        baseUnitsPerSellingUnit: 100,
        sameUnit: false,
      });
    });

    it('is one for one when the listing sells in the Base Unit', () => {
      expect(listingConversion({ baseUnit: 'm', sellingUnit: 'm', packQuantity: null })).toEqual({
        known: true,
        baseUnitsPerSellingUnit: 1,
        sameUnit: true,
      });
    });

    it.each([
      ['no Pack Quantity', { baseUnit: 'm', sellingUnit: 'drum', packQuantity: null }],
      ['no selling unit', { baseUnit: 'm', sellingUnit: null, packQuantity: 100 }],
      ['a Base Unit off the list', { baseUnit: '4ft', sellingUnit: 'drum', packQuantity: 100 }],
      ['a selling unit off the list', { baseUnit: 'm', sellingUnit: 'hogshead', packQuantity: 1 }],
      ['a zero Pack Quantity', { baseUnit: 'm', sellingUnit: 'drum', packQuantity: 0 }],
    ])('is not known with %s', (_case, input) => {
      expect(listingConversion(input)).toEqual({ known: false });
    });
  });

  // The migration that mapped the units stored before the list existed repeats
  // the spellings in SQL. It must agree with the list the application uses.
  describe('migration 20261211130000_unit_list_pack_quantity', () => {
    const sql = readFileSync(
      join(
        __dirname,
        '../../../prisma/migrations/20261211130000_unit_list_pack_quantity/migration.sql',
      ),
      'utf8',
    );
    const inserted = new Map<string, string>();
    for (const match of sql.matchAll(/\('((?:[^']|'')+)', '([^']+)'\)/gu)) {
      inserted.set(match[1].replace(/''/gu, "'"), match[2]);
    }

    it('maps every unit to itself and every spelling to its unit, and nothing more', () => {
      const expected = new Map<string, string>([
        ...UNIT_CODES.map((code): [string, string] => [code, code]),
        ...Object.entries(UNIT_ALIASES),
      ]);
      expect(Object.fromEntries(inserted)).toEqual(Object.fromEntries(expected));
    });
  });
});
