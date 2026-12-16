import type { MaterialAttributeDto } from '@forethread/shared-types';

import { compareAttributes, compareValues } from '../material-attribute-match';

describe('compareValues', () => {
  it.each([
    ['2.5 mm²', '2.5 mm²', 'same'],
    ['White', 'white', 'same'],
    ['2.5 mm²', '4 mm²', 'different'],
    ['White', 'Black', 'different'],
    // Nominal voltages and converted sizes.
    ['230 V', '240 V', 'same'],
    ['220-240 V', '240 V', 'same'],
    ['24 V', '240 V', 'different'],
    ['1200 mm', '1220 mm', 'same'],
    ['1200 mm', '1320 mm', 'different'],
    // A setting range is only the same as itself.
    ['9-13 A', '12-18 A', 'different'],
    ['2 x 5 W', '10 W', 'unclear'],
    ['2 x 5 W', '5 W', 'unclear'],
    ['2 x 5 W', '20 W', 'different'],
    // One side only says less.
    ['Galvanised', 'Hot dip galvanised', 'unclear'],
    ['Cat 6', 'Cat 6A', 'different'],
  ])('%s against %s is %s', (a, b, relation) => {
    expect(compareValues(a, b)).toBe(relation);
    expect(compareValues(b, a)).toBe(relation);
  });
});

describe('compareAttributes', () => {
  const list = (values: Record<string, [MaterialAttributeDto['level'], string | null]>) =>
    Object.entries(values).map(([name, [level, value]]) => ({ name, level, value }));

  it('sorts what must match into agreed, conflicting and unknown', () => {
    const a = list({
      Colour: ['MUST', 'White'],
      'Rated current': ['MUST', '10 A'],
      'Number of gangs': ['MUST', '1'],
      'IP rating': ['COMPARE', 'IP54'],
      'Surface finish': ['INFO', 'Matt'],
    });
    const b = list({
      Colour: ['MUST', 'White'],
      'Rated current': ['MUST', '15 A'],
      'Number of gangs': ['MUST', null],
      'IP rating': ['COMPARE', 'IP66'],
      'Surface finish': ['INFO', 'Gloss'],
    });

    expect(compareAttributes(a, b)).toEqual({
      agreed: ['Colour'],
      conflicts: ['Rated current'],
      unknown: ['Number of gangs'],
      differences: ['IP rating'],
    });
  });

  it("leaves out a maker's own range name", () => {
    const series = (value: string) => list({ 'Product series or range': ['MUST', value] });

    expect(compareAttributes(series('Iconic'), series('Excel Life'))).toEqual({
      agreed: [],
      conflicts: [],
      unknown: [],
      differences: [],
    });
  });
});
