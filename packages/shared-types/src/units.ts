/**
 * The fixed list of units (FOR-411, ADR-0021). A Catalogue Item's Base Unit and
 * a Supplier Listing's selling unit are both taken from it.
 *
 * Dependency-free, so it is safe on both the server and in the browser.
 *
 * The spelling aliases below are repeated in SQL by migration
 * 20261211130000_unit_list_pack_quantity, which mapped the values stored
 * before the list existed. A backend test keeps the two in step.
 */

export type UnitKind = 'count' | 'length' | 'area' | 'volume' | 'weight' | 'pack';

export interface UnitDefinition {
  /** What is stored and sent over the API. */
  code: string;
  /** The unit's name in full, for menus. */
  name: string;
  kind: UnitKind;
}

export const UNITS = [
  { code: 'ea', name: 'Each', kind: 'count' },
  { code: 'pair', name: 'Pair', kind: 'count' },
  { code: 'set', name: 'Set', kind: 'count' },
  { code: 'kit', name: 'Kit', kind: 'count' },
  { code: 'm', name: 'Metre', kind: 'length' },
  { code: 'mm', name: 'Millimetre', kind: 'length' },
  { code: 'cm', name: 'Centimetre', kind: 'length' },
  { code: 'ft', name: 'Foot', kind: 'length' },
  { code: 'm2', name: 'Square metre', kind: 'area' },
  { code: 'm3', name: 'Cubic metre', kind: 'volume' },
  { code: 'l', name: 'Litre', kind: 'volume' },
  { code: 'ml', name: 'Millilitre', kind: 'volume' },
  { code: 'gal', name: 'Gallon', kind: 'volume' },
  { code: 'kg', name: 'Kilogram', kind: 'weight' },
  { code: 'g', name: 'Gram', kind: 'weight' },
  { code: 't', name: 'Tonne', kind: 'weight' },
  { code: 'pack', name: 'Pack', kind: 'pack' },
  { code: 'box', name: 'Box', kind: 'pack' },
  { code: 'carton', name: 'Carton', kind: 'pack' },
  { code: 'bag', name: 'Bag', kind: 'pack' },
  { code: 'roll', name: 'Roll', kind: 'pack' },
  { code: 'reel', name: 'Reel', kind: 'pack' },
  { code: 'drum', name: 'Drum', kind: 'pack' },
  { code: 'coil', name: 'Coil', kind: 'pack' },
  { code: 'length', name: 'Length', kind: 'pack' },
  { code: 'sheet', name: 'Sheet', kind: 'pack' },
  { code: 'strip', name: 'Strip', kind: 'pack' },
  { code: 'card', name: 'Card', kind: 'pack' },
  { code: 'jar', name: 'Jar', kind: 'pack' },
  { code: 'can', name: 'Can', kind: 'pack' },
  { code: 'pail', name: 'Pail', kind: 'pack' },
  { code: 'tube', name: 'Tube', kind: 'pack' },
  { code: 'bottle', name: 'Bottle', kind: 'pack' },
  { code: 'bundle', name: 'Bundle', kind: 'pack' },
  { code: 'pallet', name: 'Pallet', kind: 'pack' },
  { code: 'block', name: 'Block', kind: 'pack' },
] as const satisfies readonly UnitDefinition[];

export type UnitCode = (typeof UNITS)[number]['code'];

export const UNIT_CODES: readonly UnitCode[] = UNITS.map((u) => u.code);

const UNIT_BY_CODE: ReadonlyMap<string, UnitDefinition> = new Map(UNITS.map((u) => [u.code, u]));

/**
 * Other spellings of a unit, in lower case, and the unit each one means. Kept
 * to spellings that can only mean that unit: anything else stays as typed and
 * is fixed by hand.
 */
export const UNIT_ALIASES: Readonly<Record<string, UnitCode>> = {
  each: 'ea',
  pc: 'ea',
  pcs: 'ea',
  piece: 'ea',
  pieces: 'ea',
  unit: 'ea',
  units: 'ea',
  no: 'ea',
  nos: 'ea',
  item: 'ea',
  items: 'ea',
  pairs: 'pair',
  pr: 'pair',
  prs: 'pair',
  sets: 'set',
  kits: 'kit',
  mtr: 'm',
  mtrs: 'm',
  meter: 'm',
  meters: 'm',
  metre: 'm',
  metres: 'm',
  lm: 'm',
  'lin m': 'm',
  'lin.m': 'm',
  millimetre: 'mm',
  millimetres: 'mm',
  millimeter: 'mm',
  millimeters: 'mm',
  centimetre: 'cm',
  centimetres: 'cm',
  centimeter: 'cm',
  centimeters: 'cm',
  foot: 'ft',
  feet: 'ft',
  sqm: 'm2',
  'sq.m': 'm2',
  'sq m': 'm2',
  'm²': 'm2',
  cbm: 'm3',
  'cu.m': 'm3',
  'cu m': 'm3',
  'm³': 'm3',
  lt: 'l',
  ltr: 'l',
  ltrs: 'l',
  litre: 'l',
  litres: 'l',
  liter: 'l',
  liters: 'l',
  mls: 'ml',
  millilitre: 'ml',
  millilitres: 'ml',
  milliliter: 'ml',
  milliliters: 'ml',
  gallon: 'gal',
  gallons: 'gal',
  kgs: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  gm: 'g',
  gms: 'g',
  gram: 'g',
  grams: 'g',
  ton: 't',
  tons: 't',
  tonne: 't',
  tonnes: 't',
  packs: 'pack',
  pk: 'pack',
  pkt: 'pack',
  pkts: 'pack',
  packet: 'pack',
  packets: 'pack',
  boxes: 'box',
  bx: 'box',
  cartons: 'carton',
  ctn: 'carton',
  ctns: 'carton',
  bags: 'bag',
  rolls: 'roll',
  rl: 'roll',
  reels: 'reel',
  drums: 'drum',
  coils: 'coil',
  lengths: 'length',
  len: 'length',
  lgth: 'length',
  sheets: 'sheet',
  sht: 'sheet',
  strips: 'strip',
  cards: 'card',
  jars: 'jar',
  cans: 'can',
  pails: 'pail',
  tubes: 'tube',
  bottles: 'bottle',
  btl: 'bottle',
  bundles: 'bundle',
  bdl: 'bundle',
  pallets: 'pallet',
  plt: 'pallet',
  blocks: 'block',
};

export function isUnitCode(value: unknown): value is UnitCode {
  return typeof value === 'string' && UNIT_BY_CODE.has(value);
}

/**
 * The spelling a unit is compared by: trimmed, lower case, inner spaces
 * collapsed and one trailing full stop dropped ("Ea." reads as "ea").
 */
export function unitSpellingKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/gu, ' ').replace(/\.$/u, '');
}

/**
 * The unit a typed value means, or null when it is not on the list under any
 * known spelling ("Mtr" is `m`, "4ft" is nothing).
 */
export function normalizeUnit(raw: string | null | undefined): UnitCode | null {
  if (raw === null || raw === undefined) return null;
  const key = unitSpellingKey(String(raw));
  if (key.length === 0) return null;
  if (isUnitCode(key)) return key;
  return UNIT_ALIASES[key] ?? null;
}

/** "Metre (m)" for a listed unit; the stored text for anything else. */
export function unitLabel(code: string | null | undefined): string {
  if (!code) return '';
  const unit = UNIT_BY_CODE.get(code);
  if (!unit) return code;
  return unit.name.toLowerCase() === unit.code ? unit.name : `${unit.name} (${unit.code})`;
}

export type ListingConversion =
  | {
      known: true;
      /** How many Base Units one selling unit holds. */
      baseUnitsPerSellingUnit: number;
      /** The listing sells in the item's Base Unit itself. */
      sameUnit: boolean;
    }
  | { known: false };

/**
 * How one of a supplier's selling units converts to the item's Base Unit. It is
 * known when the listing sells in the Base Unit itself, or carries a Pack
 * Quantity; both units must be on the list. Without it a price in the selling
 * unit cannot be compared or filled into a line in the Base Unit.
 */
export function listingConversion(input: {
  baseUnit: string | null | undefined;
  sellingUnit: string | null | undefined;
  packQuantity: number | null | undefined;
}): ListingConversion {
  const { baseUnit, sellingUnit, packQuantity } = input;
  if (!isUnitCode(baseUnit) || !isUnitCode(sellingUnit)) return { known: false };
  if (sellingUnit === baseUnit) {
    return { known: true, baseUnitsPerSellingUnit: 1, sameUnit: true };
  }
  if (typeof packQuantity === 'number' && Number.isFinite(packQuantity) && packQuantity > 0) {
    return { known: true, baseUnitsPerSellingUnit: packQuantity, sameUnit: false };
  }
  return { known: false };
}

/** Whole selling units that cover a needed quantity (FOR-422). */
export interface PackSuggestion {
  /** Whole selling units that cover the needed quantity. */
  packs: number;
  /** Base Units those packs hold. */
  covered: number;
}

/**
 * The whole number of selling units that covers a quantity in the Base Unit
 * ("250 m needed, 100 m drums": 3 drums = 300 m). A suggestion for the buyer to
 * confirm: an order is never rounded up without them seeing it. Null when the
 * quantity or the pack size is not a positive number.
 */
export function suggestPacks(needed: number, packQuantity: number): PackSuggestion | null {
  if (!Number.isFinite(needed) || needed <= 0) return null;
  if (!Number.isFinite(packQuantity) || packQuantity <= 0) return null;
  // Floating point: 0.3 / 0.1 is 2.9999999999999996, which must stay 3 packs.
  const exact = Math.round((needed / packQuantity) * 1e6) / 1e6;
  const packs = Math.ceil(exact);
  return { packs, covered: Math.round(packs * packQuantity * 1e4) / 1e4 };
}
