import type { MaterialAttributeDto } from '@forethread/shared-types';

type AttributeValue = Pick<MaterialAttributeDto, 'name' | 'level' | 'value'>;

/**
 * Compares the attributes of two products of one Material Type.
 *
 * A value that only one side states says nothing: supplier names leave a lot
 * out. Two stated values that differ say the products differ, so the comparison
 * is careful to call a difference only what is one: "230 V" and "240 V" are the
 * same supply, and "Stainless steel" does not contradict "Stainless steel 316".
 */

export interface AttributeComparison {
  /** "Must match" attributes both sides state, with the same value. */
  agreed: string[];
  /** "Must match" attributes both sides state, with different values. */
  conflicts: string[];
  /** The type's "Must match" attributes that at least one side leaves out. */
  unknown: string[];
  /** Attributes worth comparing, but not required to match, that differ. */
  differences: string[];
}

export type ValueRelation = 'same' | 'different' | 'unclear';

/**
 * Attributes that name the maker's own range. Two makers' products never share
 * one, so it says nothing about whether one can stand in for the other.
 */
const MAKER_BOUND = new Set([
  'Product series or range',
  'Maker model number',
  'Product name or code',
]);

/** Units whose nominal figures differ a little for the same thing. */
const TOLERANCE: Record<string, number> = { V: 0.05, kV: 0.05, mm: 0.02, lm: 0.05 };

interface Range {
  low: number;
  high: number;
  unit: string;
}

/** "240 V", "220-240 V" and "380/415 V" as a range with a unit. */
function toRange(value: string): Range | null {
  const match = value.match(/^(\d+(?:\.\d+)?)(?:\s?[-/]\s?(\d+(?:\.\d+)?))?\s(\S+)$/);
  if (!match) return null;
  const figures = [Number(match[1]), Number(match[2] ?? match[1])];
  return { low: Math.min(...figures), high: Math.max(...figures), unit: match[3] };
}

/** "2 x 5 W" as 2 lamps of 5 W. */
function toLamps(value: string): { count: number; watts: number } | null {
  const match = value.match(/^(?:(\d+) x )?(\d+(?:\.\d+)?) W$/);
  return match ? { count: Number(match[1] ?? 1), watts: Number(match[2]) } : null;
}

export function compareValues(a: string, b: string): ValueRelation {
  const [x, y] = [a.trim().toLowerCase(), b.trim().toLowerCase()];
  if (x === y) return 'same';

  const [lampsA, lampsB] = [toLamps(a), toLamps(b)];
  if (lampsA && lampsB && lampsA.count !== lampsB.count) {
    // "10 W" may be the two lamps together, or a fitting with one lamp.
    const total = lampsA.count * lampsA.watts === lampsB.count * lampsB.watts;
    const perLamp = lampsA.watts === lampsB.watts;
    return total || perLamp ? 'unclear' : 'different';
  }

  const [rangeA, rangeB] = [toRange(a), toRange(b)];
  if (rangeA && rangeA.unit === rangeB?.unit) {
    const tolerance = TOLERANCE[rangeA.unit] ?? 0;
    // A range of settings, such as an overload's, is only the same as itself.
    if (!Object.hasOwn(TOLERANCE, rangeA.unit)) return 'different';
    return rangeA.low <= rangeB.high * (1 + tolerance) &&
      rangeB.low <= rangeA.high * (1 + tolerance)
      ? 'same'
      : 'different';
  }

  // "Galvanised" and "Hot dip galvanised": one only says less. Figures are not
  // words: "Cat 6" is not a shorter "Cat 6A".
  const [shorter, longer] = x.length < y.length ? [x, y] : [y, x];
  const words = new Set(longer.split(/[\s/]+/));
  if (!/\d/.test(shorter) && shorter.split(/[\s/]+/).every((word) => words.has(word))) {
    return 'unclear';
  }
  return 'different';
}

/** Compare two attribute lists of one type. */
export function compareAttributes(
  a: readonly AttributeValue[],
  b: readonly AttributeValue[],
): AttributeComparison {
  const values = new Map(b.map((attribute) => [attribute.name, attribute.value]));
  const result: AttributeComparison = { agreed: [], conflicts: [], unknown: [], differences: [] };
  for (const { name, level, value } of a) {
    if (level === 'INFO' || MAKER_BOUND.has(name)) continue;
    const other = values.get(name);
    const relation = value && other ? compareValues(value, other) : 'unclear';
    if (level === 'COMPARE') {
      if (relation === 'different') result.differences.push(name);
    } else if (relation === 'same') result.agreed.push(name);
    else if (relation === 'different') result.conflicts.push(name);
    else result.unknown.push(name);
  }
  return result;
}
