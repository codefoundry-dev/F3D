import {
  type MaterialAttributeDto,
  type SupplierListingCandidateDto,
  type SupplierListingCandidateReason,
  UNITS,
} from '@forethread/shared-types';

import { type AttributeComparison, compareAttributes } from './material-attribute-match';
import { type AttributeSource, readMaterialAttributes } from './material-attributes';

/**
 * Matching a Supplier Listing to its Catalogue Item (FOR-414, ADR-0021).
 *
 * A Catalogue Item is one manufacturer's product, identified by manufacturer
 * plus manufacturer part number. So matching runs in three layers:
 *
 *  1. Sure — the same barcode, or the same manufacturer and part number. Plain
 *     code, no model. Only this layer attaches a listing on its own.
 *  2. Scored — everything else gets candidate items with a 0–1 confidence from
 *     the manufacturer, the part number and the words of the name.
 *  3. Judged — where the score rests on the words alone, a low-cost model reads
 *     the listing and its shortlist and says which candidate is the same
 *     product. Its answer changes a score; it never attaches anything.
 *
 * A product from a different manufacturer is never the same item. Where it is
 * very similar it is kept as a Suggested Alternative candidate instead. That
 * rule is applied in code after the model answers, not left to the model.
 *
 * The attributes of an item's Material Type back the words up in layer 2: a
 * size, rating or kind that both sides state and that differs rules a
 * look-alike out, for the model and for alternatives too. Attributes never
 * attach a listing: they are read from text, and can be misread.
 *
 * Everything here is pure; the service owns the database and the model call.
 */

// ── What the matcher reads ────────────────────────────────────────────────────

export interface MatchListing {
  id: string;
  supplierId: string;
  supplierCode: string;
  productName: string | null;
  manufacturer: string | null;
  manufacturerPartNumber: string | null;
  barcode: string | null;
  sellingUnit: string | null;
}

export interface MatchItem {
  id: string;
  name: string;
  /** The item's manufacturer, or its brand when no manufacturer is recorded. */
  manufacturer: string | null;
  manufacturerPartNumber: string | null;
  barcode: string | null;
  /** With `subCategory`, the item's Material Type: it says which attributes the item has. */
  categoryName: string;
  subCategory: string | null;
  /** Read for attributes the name leaves out. */
  description: string | null;
  /** Attribute values a super admin checked, used instead of what the text states. */
  checked?: AttributeSource['checked'];
}

// ── Thresholds ────────────────────────────────────────────────────────────────

/** A part number shorter than this is too easily shared to identify a product. */
export const PART_NUMBER_MIN_LENGTH = 3;
/** A part number must be at least this long to be looked for inside a name. */
export const PART_IN_NAME_MIN_LENGTH = 5;
/** Lowest score kept as a same-item candidate. */
export const CANDIDATE_FLOOR = 0.5;
/** Word similarity a short or all-digit supplier code needs beside it to count. */
export const CODE_NAME_FLOOR = 0.3;
/** Lowest word similarity kept as a Suggested Alternative candidate. */
export const ALTERNATIVE_FLOOR = 0.7;
/**
 * Word similarity enough for an alternative when both sides state every
 * attribute that must match, and all of them agree.
 */
export const ALTERNATIVE_ATTRIBUTES_FLOOR = 0.6;
/** Attributes that must agree before they can stand in for the figures in the names. */
export const ALTERNATIVE_MIN_AGREED = 2;
/**
 * Word similarity two items of different Material Types need: names this close
 * are one kind of product filed under two types.
 */
export const ALTERNATIVE_OTHER_TYPE_FLOOR = 0.85;
/** Same-item candidates kept per listing. */
export const MAX_CANDIDATES = 5;
/** Suggested Alternative candidates kept per listing. */
export const MAX_ALTERNATIVES = 3;
/** Items compared in full per listing, after the word shortlist. */
export const SHORTLIST_SIZE = 20;
/** Candidates the model sees per listing. */
export const AI_SHORTLIST_SIZE = 6;
/** Listings judged per model call. */
export const AI_BATCH_SIZE = 30;
/** A score at or above this is strong enough without the model. */
export const AI_SKIP_ABOVE = 0.8;
/** Below this, nothing on the shortlist is close enough to be worth a model call. */
export const AI_JUDGE_FLOOR = 0.4;

const SCORE = {
  /** Two sure signals point at different items, or the item's slot is taken. */
  conflict: 0.95,
  /** Same barcode, but the two sides name different manufacturers. */
  barcodeOtherManufacturer: 0.9,
  /** Same part number; one side does not name its manufacturer. */
  partNumber: 0.85,
  /** One side's part number is written in the other side's name. */
  partInName: 0.8,
  /** The supplier's own code is the item's part number. */
  supplierCodeIsPart: 0.7,
  /** Most a part number is worth when a stated attribute says otherwise. */
  attributeConflict: 0.6,
} as const;

// ── Normalising ───────────────────────────────────────────────────────────────

/** A part number with spacing, case and punctuation removed: "750-880/040 001" → "750880040001". */
export function normalizePartNumber(raw: string | null | undefined): string {
  return (raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * A barcode as its digits, without leading zeros, so a 12-digit UPC and the
 * same code written as a 13-digit EAN compare equal. Anything that is not 8 to
 * 14 digits is not a barcode.
 */
export function normalizeBarcode(raw: string | null | undefined): string | null {
  const digits = (raw ?? '').replace(/[\s-]/g, '');
  if (!/^\d{8,14}$/.test(digits)) return null;
  const trimmed = digits.replace(/^0+/, '');
  return trimmed.length >= 6 ? trimmed : null;
}

/** Words that say what kind of company it is, not which company. */
const COMPANY_WORDS = new Set([
  'pty',
  'ltd',
  'limited',
  'inc',
  'incorporated',
  'llc',
  'plc',
  'gmbh',
  'ag',
  'corp',
  'corporation',
  'co',
  'company',
  'group',
  'the',
]);

/**
 * A manufacturer's name reduced to what identifies it: lower case, no
 * punctuation, no "Pty Ltd". "Clipsal by Schneider Electric" is Clipsal: the
 * name before "by" is the brand the product is sold under.
 */
export function normalizeManufacturer(raw: string | null | undefined): string {
  const lowered = (raw ?? '').toLowerCase();
  const brand = lowered.split(/\s+by\s+/)[0];
  return brand
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((word) => word.length > 0 && !COMPANY_WORDS.has(word))
    .join(' ');
}

export type ManufacturerRelation = 'same' | 'different' | 'unknown';

/**
 * Compares two normalised manufacturer names. `unknown` when either side names
 * none. One name that starts with the whole of the other is the same maker
 * written longer: "wago" and "wago terminals", "schneider" and "schneider
 * electric".
 */
export function compareManufacturers(a: string, b: string): ManufacturerRelation {
  if (!a || !b) return 'unknown';
  if (a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `)) return 'same';
  return 'different';
}

/**
 * The words of a product name. Decimals are kept whole ("2.5mm" is not
 * "5mm"), and a single character is kept only when it is a digit.
 */
export function nameTokens(raw: string | null | undefined): string[] {
  return (raw ?? '')
    .toLowerCase()
    .replace(/²/g, '2')
    .replace(/³/g, '3')
    .replace(/[^a-z0-9.]+/g, ' ')
    .split(' ')
    .map((token) => token.replace(/^\.+|\.+$/g, ''))
    .filter((token) => token.length > 1 || /^\d$/.test(token));
}

function dice(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared += 1;
  return (2 * shared) / (a.size + b.size);
}

/**
 * True when two names state the same figures: every word with a digit in it
 * ("35a", "4", "440v") is on both sides. Two products that differ in a rating
 * or a size are not alternatives, however alike their other words.
 */
function sameFigures(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  const figures = (tokens: ReadonlySet<string>) => [...tokens].filter((t) => /\d/.test(t));
  const fa = figures(a);
  const fb = figures(b);
  return fa.length === fb.length && fa.every((token) => b.has(token));
}

/** Colour words a product name states (white, black, grey…). */
const COLOUR_WORDS = new Set([
  'white',
  'black',
  'grey',
  'gray',
  'red',
  'blue',
  'green',
  'yellow',
  'orange',
  'purple',
  'violet',
  'brown',
  'pink',
  'beige',
  'cream',
  'silver',
  'gold',
  'chrome',
  'bronze',
  'brass',
  'copper',
  'clear',
  'transparent',
  'ash',
  'charcoal',
  'ivory',
  'navy',
  'teal',
  'magenta',
]);

/**
 * True unless both names state a colour and the colours differ: a white and a
 * black switch are two products, however alike their other words.
 */
function sameColours(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  const colours = (tokens: ReadonlySet<string>) =>
    [...tokens].filter((t) => COLOUR_WORDS.has(t)).map((c) => (c === 'gray' ? 'grey' : c));
  const ca = colours(a);
  const cb = colours(b);
  if (ca.length === 0 || cb.length === 0) return true;
  return ca.length === cb.length && ca.every((c) => cb.includes(c));
}

/** The two names describe the same kind of product: same figures, same colours. */
function sameKeyAttributes(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  return sameFigures(a, b) && sameColours(a, b);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** True when the part number can identify a product on its own terms. */
function usablePart(part: string): boolean {
  return part.length >= PART_NUMBER_MIN_LENGTH;
}

/**
 * True when the part number is distinctive enough to look for inside a name: a
 * short or all-digit one ("16940") turns up in names by chance.
 */
function findablePart(part: string): boolean {
  return part.length >= PART_IN_NAME_MIN_LENGTH && /[A-Z]/.test(part) && /\d/.test(part);
}

/**
 * True unless each name states a figure the other does not: "5X20mm 8A" and
 * "5 X 20mm 250V 8A" agree as far as both go, "4000K" and "5000K" do not.
 */
function figuresAgree(a: Prepared, b: Prepared): boolean {
  const figures = (entry: Prepared) =>
    new Set(
      [...entry.descriptive].flatMap((token) => token.match(/\d+(?:\.\d+)?/g) ?? []).map(Number),
    );
  const [x, y] = [figures(a), figures(b)];
  return [...x].every((n) => y.has(n)) || [...y].every((n) => x.has(n));
}

/** No comparison: the item has no Material Type, or the type has no attributes. */
const NOT_COMPARED: AttributeComparison = {
  agreed: [],
  conflicts: [],
  unknown: [],
  differences: [],
};

/**
 * True when one product can be suggested in place of the other. A stated
 * attribute that must match and differs always rules it out. Otherwise the names
 * must state the same figures and colours. Names where one says more than the
 * other still pass when every attribute that must match is known and agrees, and
 * nothing else that both state differs.
 */
function canStandIn(
  similarity: number,
  a: Prepared,
  b: Prepared,
  attributes: AttributeComparison,
): boolean {
  if (attributes.conflicts.length > 0) return false;
  if (similarity >= ALTERNATIVE_FLOOR && sameKeyAttributes(a.descriptive, b.descriptive)) {
    return true;
  }
  return (
    similarity >= ALTERNATIVE_ATTRIBUTES_FLOOR &&
    attributes.agreed.length >= ALTERNATIVE_MIN_AGREED &&
    attributes.unknown.length === 0 &&
    attributes.differences.length === 0 &&
    figuresAgree(a, b) &&
    sameColours(a.descriptive, b.descriptive)
  );
}

// ── The catalogue, indexed ────────────────────────────────────────────────────

interface IndexedItem {
  item: MatchItem;
  manufacturer: string;
  part: string;
  barcode: string | null;
  tokens: Set<string>;
  /** The name's words without the manufacturer's name and the part number. */
  descriptive: Set<string>;
  /** The name's words with punctuation removed, to find a part number in. */
  compact: Set<string>;
}

interface Prepared {
  manufacturer: string;
  part: string;
  barcode: string | null;
  tokens: Set<string>;
  descriptive: Set<string>;
  compact: Set<string>;
}

function prepare(
  name: string | null,
  manufacturer: string | null,
  partNumber: string | null,
  barcode: string | null,
): Prepared {
  const mfr = normalizeManufacturer(manufacturer);
  const part = normalizePartNumber(partNumber);
  const tokens = nameTokens(name);
  // Both the words and the name's space-separated pieces, so "FSW-12220" is
  // found whole as well as in its two halves.
  const compact = new Set(
    [...tokens, ...(name ?? '').split(/\s+/)]
      .map((piece) => normalizePartNumber(piece))
      .filter(Boolean),
  );
  // The maker's name, or a short form of it ("4C" for 4Cabling), says nothing
  // about what the product is.
  const makerWords = mfr.split(' ').filter(Boolean);
  const namesMaker = (token: string) =>
    makerWords.some((word) => word === token || (token.length >= 2 && word.startsWith(token)));
  const descriptive = new Set(
    tokens.filter((token) => !namesMaker(token) && normalizePartNumber(token) !== part),
  );
  return {
    manufacturer: mfr,
    part,
    barcode: normalizeBarcode(barcode),
    tokens: new Set(tokens),
    descriptive,
    compact,
  };
}

/**
 * The Master Catalogue held for matching: by barcode, by manufacturer and part
 * number, by part number alone, and by the words of each name.
 */
export class CatalogueMatchIndex {
  private readonly items: IndexedItem[] = [];
  private readonly byBarcode = new Map<string, number[]>();
  private readonly byPart = new Map<string, number[]>();
  private readonly byToken = new Map<string, number[]>();
  /** Read when first asked for: a listing is compared with a few items only. */
  private readonly attributes = new Map<number, MaterialAttributeDto[]>();

  constructor(items: MatchItem[] = []) {
    for (const item of items) this.add(item);
  }

  get size(): number {
    return this.items.length;
  }

  add(item: MatchItem): void {
    const prepared = prepare(
      item.name,
      item.manufacturer,
      item.manufacturerPartNumber,
      item.barcode,
    );
    const position = this.items.length;
    this.items.push({ item, ...prepared });
    const push = (map: Map<string, number[]>, key: string | null) => {
      if (!key) return;
      const list = map.get(key);
      if (list) list.push(position);
      else map.set(key, [position]);
    };
    push(this.byBarcode, prepared.barcode);
    if (usablePart(prepared.part)) push(this.byPart, prepared.part);
    for (const token of prepared.tokens) push(this.byToken, token);
  }

  /** @internal */
  at(position: number): IndexedItem {
    return this.items[position];
  }

  /** @internal The item's attributes, as its name and description state them. */
  attributesAt(position: number): MaterialAttributeDto[] {
    let attributes = this.attributes.get(position);
    if (!attributes) {
      attributes = readMaterialAttributes(this.items[position].item);
      this.attributes.set(position, attributes);
    }
    return attributes;
  }

  /** @internal */
  withBarcode(barcode: string | null): number[] {
    return barcode ? (this.byBarcode.get(barcode) ?? []) : [];
  }

  /** @internal The items with this part number from this manufacturer. */
  withIdentity(manufacturer: string, part: string): number[] {
    if (!manufacturer) return [];
    return this.withPart(part).filter(
      (position) =>
        compareManufacturers(manufacturer, this.items[position].manufacturer) === 'same',
    );
  }

  /** @internal */
  withPart(part: string): number[] {
    return usablePart(part) ? (this.byPart.get(part) ?? []) : [];
  }

  /**
   * @internal The items sharing the most words with the name, best first. A
   * word carried by more than `maxItems` items is skipped: it says little about
   * which item is meant, and reading its whole list for every item is slow.
   */
  nearestByName(tokens: ReadonlySet<string>, limit: number, maxItems = Infinity): number[] {
    if (tokens.size === 0) return [];
    const shared = new Map<number, number>();
    for (const token of tokens) {
      const positions = this.byToken.get(token) ?? [];
      if (positions.length > maxItems) continue;
      for (const position of positions) {
        shared.set(position, (shared.get(position) ?? 0) + 1);
      }
    }
    return [...shared.entries()]
      .map(([position, count]) => ({
        position,
        score: (2 * count) / (tokens.size + this.items[position].tokens.size),
      }))
      .sort((x, y) => y.score - x.score || x.position - y.position)
      .slice(0, limit)
      .map((entry) => entry.position);
  }
}

// ── Layer 1: sure matches ─────────────────────────────────────────────────────

export type SureMatch =
  | { kind: 'ATTACH'; materialId: string; method: 'BARCODE' | 'MANUFACTURER_PART' }
  /** A sure signal that a person must look at; never attached by the run. */
  | { kind: 'HOLD'; candidates: SupplierListingCandidateDto[] }
  | { kind: 'NONE' };

/**
 * A listing with the same barcode, or the same manufacturer and part number,
 * as exactly one item belongs to that item. It is held for a person instead
 * when the barcode's item names a different manufacturer, when the two signals
 * point at different items, or when the catalogue already holds the product
 * twice.
 */
export function findSureMatch(listing: MatchListing, index: CatalogueMatchIndex): SureMatch {
  const l = prepare(
    listing.productName,
    listing.manufacturer,
    listing.manufacturerPartNumber,
    listing.barcode,
  );
  const hits = new Map<string, SupplierListingCandidateReason>();
  const held = new Map<string, SupplierListingCandidateDto>();

  for (const position of index.withBarcode(l.barcode)) {
    const entry = index.at(position);
    if (compareManufacturers(l.manufacturer, entry.manufacturer) === 'different') {
      held.set(entry.item.id, {
        materialId: entry.item.id,
        relation: 'SAME',
        confidence: SCORE.barcodeOtherManufacturer,
        reason: 'BARCODE_OTHER_MANUFACTURER',
      });
    } else {
      hits.set(entry.item.id, 'BARCODE');
    }
  }
  for (const position of index.withIdentity(l.manufacturer, l.part)) {
    const id = index.at(position).item.id;
    if (!hits.has(id)) hits.set(id, 'MANUFACTURER_PART');
  }

  if (hits.size === 1 && held.size === 0) {
    const [[materialId, reason]] = [...hits.entries()];
    return {
      kind: 'ATTACH',
      materialId,
      method: reason === 'BARCODE' ? 'BARCODE' : 'MANUFACTURER_PART',
    };
  }
  if (hits.size === 0 && held.size === 0) return { kind: 'NONE' };

  const candidates: SupplierListingCandidateDto[] = [
    ...[...hits.entries()].map(([materialId, reason]) => ({
      materialId,
      relation: 'SAME' as const,
      confidence: SCORE.conflict,
      reason,
    })),
    ...held.values(),
  ];
  return { kind: 'HOLD', candidates: candidates.slice(0, MAX_CANDIDATES) };
}

/** The candidate a listing is held with when its item already lists that supplier. */
export function supplierAlreadyListed(materialId: string): SupplierListingCandidateDto {
  return {
    materialId,
    relation: 'SAME',
    confidence: SCORE.conflict,
    reason: 'SUPPLIER_ALREADY_LISTED',
  };
}

// ── Layer 2: scored candidates ────────────────────────────────────────────────

export interface ScoredListing {
  /** Same-item candidates, best first. */
  same: SupplierListingCandidateDto[];
  /** Very similar items from other manufacturers, best first. */
  alternatives: SupplierListingCandidateDto[];
  /** The items the model should see when the score is not strong enough. */
  shortlist: MatchItem[];
  /** How close the closest shortlisted item is, 0–1. */
  closest: number;
}

/**
 * Candidate items for a listing with no sure match.
 *
 *  - Different manufacturers: never the same item. Kept as a Suggested
 *    Alternative candidate when the names, without the manufacturers' names and
 *    part numbers, are very similar and no attribute that must match differs.
 *  - Same manufacturer, two different part numbers: two products. Not a
 *    candidate of either kind.
 *  - Otherwise one side is missing its manufacturer or its part number, and the
 *    score says how well the rest agrees. An item that only looks alike is
 *    dropped when an attribute that must match differs.
 */
export function scoreCandidates(listing: MatchListing, index: CatalogueMatchIndex): ScoredListing {
  const l = prepare(
    listing.productName,
    listing.manufacturer,
    listing.manufacturerPartNumber,
    listing.barcode,
  );
  const code = normalizePartNumber(listing.supplierCode);

  const positions = new Set<number>(index.nearestByName(l.tokens, SHORTLIST_SIZE));
  for (const position of index.withPart(l.part)) positions.add(position);
  // A supplier that names no part number often sells under the maker's own.
  if (!l.part) for (const position of index.withPart(code)) positions.add(position);
  // A listing name that carries a part number ("Coupling 25mm Grey TC25").
  for (const token of l.compact) {
    if (findablePart(token)) for (const position of index.withPart(token)) positions.add(position);
  }

  // The listing has no type of its own, so it is read as each candidate's type.
  const readAs = new Map<string, MaterialAttributeDto[]>();
  const compareWith = (position: number): AttributeComparison => {
    const { categoryName, subCategory } = index.at(position).item;
    if (!subCategory || !listing.productName) return NOT_COMPARED;
    const type = `${categoryName}|${subCategory}`;
    let stated = readAs.get(type);
    if (!stated) {
      const { productName: name } = listing;
      stated = readMaterialAttributes({ categoryName, subCategory, name, description: null });
      readAs.set(type, stated);
    }
    return compareAttributes(index.attributesAt(position), stated);
  };

  const same: SupplierListingCandidateDto[] = [];
  const alternatives: SupplierListingCandidateDto[] = [];
  const shortlist: Array<{ item: MatchItem; rank: number }> = [];

  for (const position of positions) {
    const entry = index.at(position);
    const makers = compareManufacturers(l.manufacturer, entry.manufacturer);
    const bothParts = usablePart(l.part) && usablePart(entry.part);
    const attributes = compareWith(position);

    if (makers === 'different') {
      if (attributes.conflicts.length > 0) continue;
      const similarity = round2(dice(l.descriptive, entry.descriptive));
      if (canStandIn(similarity, l, entry, attributes)) {
        alternatives.push({
          materialId: entry.item.id,
          relation: 'ALTERNATIVE',
          confidence: similarity,
          reason: 'NAME',
        });
      }
      shortlist.push({ item: entry.item, rank: similarity });
      continue;
    }
    // Same manufacturer with the same part number was a sure match, so two
    // part numbers here are two products.
    if (makers === 'same' && bothParts) continue;

    const scored = scoreSame(l, code, entry, bothParts);
    if (attributes.conflicts.length > 0) {
      // Alike in words, but another size, rating or kind: not this product.
      if (scored.reason === 'NAME') continue;
      // A part number outweighs an attribute, which may be misread: ask a person.
      scored.confidence = Math.min(scored.confidence, SCORE.attributeConflict);
    }
    shortlist.push({ item: entry.item, rank: scored.confidence });
    if (scored.confidence >= CANDIDATE_FLOOR) {
      same.push({ materialId: entry.item.id, relation: 'SAME', ...scored });
    }
  }

  const best = (a: SupplierListingCandidateDto, b: SupplierListingCandidateDto) =>
    b.confidence - a.confidence || a.materialId.localeCompare(b.materialId);
  shortlist.sort((a, b) => b.rank - a.rank || a.item.id.localeCompare(b.item.id));
  return {
    same: same.sort(best).slice(0, MAX_CANDIDATES),
    alternatives: alternatives.sort(best).slice(0, MAX_ALTERNATIVES),
    shortlist: shortlist.slice(0, AI_SHORTLIST_SIZE).map((entry) => entry.item),
    closest: shortlist[0]?.rank ?? 0,
  };
}

function scoreSame(
  l: Prepared,
  supplierCode: string,
  entry: IndexedItem,
  bothParts: boolean,
): { confidence: number; reason: SupplierListingCandidateReason } {
  const similarity = dice(l.tokens, entry.tokens);

  if (bothParts) {
    // One side names no manufacturer, so the part numbers decide.
    if (l.part === entry.part) return { confidence: SCORE.partNumber, reason: 'PART_NUMBER' };
    // Two different part numbers and no manufacturer to say they are one maker's.
    return { confidence: round2(similarity * 0.5), reason: 'NAME' };
  }
  if (
    (findablePart(entry.part) && l.compact.has(entry.part)) ||
    (findablePart(l.part) && entry.compact.has(l.part))
  ) {
    return { confidence: SCORE.partInName, reason: 'PART_IN_NAME' };
  }
  if (
    !l.part &&
    usablePart(entry.part) &&
    supplierCode === entry.part &&
    (findablePart(supplierCode) || similarity >= CODE_NAME_FLOOR)
  ) {
    return { confidence: SCORE.supplierCodeIsPart, reason: 'SUPPLIER_CODE_IS_PART' };
  }
  return { confidence: round2(similarity), reason: 'NAME' };
}

/**
 * True when the model should judge the listing: something on the shortlist is
 * close enough to be the product, and no candidate already rests on a part
 * number.
 */
export function needsJudging(scored: ScoredListing): boolean {
  if (scored.closest < AI_JUDGE_FLOOR) return false;
  const best = scored.same[0];
  return !best || best.confidence < AI_SKIP_ABOVE;
}

// ── Layer 3: the model's judgement ────────────────────────────────────────────

export interface JudgeLine {
  listing: MatchListing;
  shortlist: MatchItem[];
}

export interface JudgeVerdict {
  listingId: string;
  /** The item the model says is the same product, or null for none. */
  sameMaterialId: string | null;
  /** 0–1: how sure the model is of `sameMaterialId`. */
  confidence: number;
  /** Items the model says are equivalent products from other makers. */
  alternativeMaterialIds: string[];
}

export function batchJudgeLines(lines: JudgeLine[]): JudgeLine[][] {
  const batches: JudgeLine[][] = [];
  for (let i = 0; i < lines.length; i += AI_BATCH_SIZE) {
    batches.push(lines.slice(i, i + AI_BATCH_SIZE));
  }
  return batches;
}

const labelled = (label: string, value: string | null): string =>
  value?.trim() ? ` [${label}: ${value.trim()}]` : '';

/** Lines and candidates are numbered from 1 within the batch; 0 means none. */
export function buildJudgePrompt(batch: JudgeLine[]): string {
  const blocks = batch.map((line, i) => {
    const { listing } = line;
    const options = line.shortlist
      .map(
        (item, j) =>
          `   ${j + 1}. ${item.name}${labelled('manufacturer', item.manufacturer)}${labelled('part', item.manufacturerPartNumber)}`,
      )
      .join('\n');
    return `LISTING ${i + 1}: ${listing.productName ?? ''}${labelled('manufacturer', listing.manufacturer)}${labelled('part', listing.manufacturerPartNumber)}${labelled('supplier code', listing.supplierCode)}\n${options}`;
  });
  return [
    "You match a supplier's product listings to items in a catalogue of construction and electrical materials.",
    'Each LISTING below is followed by numbered catalogue candidates. For every listing decide two things.',
    '',
    '1. "same": the number of the candidate that is THE SAME PRODUCT as the listing, or 0 when none is.',
    'The same product means the same manufacturer and the same manufacturer part: the same kind of part, the same series or model, and the same key attributes (size, rating, number of poles or cores, length, colour, material and finish).',
    'Wording may differ: abbreviations, word order, a brand name written in the product name, and listed accessories do not make it a different product.',
    'It is NOT the same product when:',
    '- the two sides name different manufacturers or brands;',
    '- the kind of part differs, or any stated key attribute differs (10A vs 20A, 2.5mm2 vs 4mm2, white vs black, 1 gang vs 2 gang);',
    '- both state a part number, series or model and they differ.',
    'Many listings have no matching item in the catalogue. Sharing words is not enough. Never pick the closest look-alike: answer 0.',
    '',
    '2. "alternatives": the numbers of candidates that are a different manufacturer\'s product of the same kind with the same key attributes, so a buyer could consider one in place of the other. Use an empty list when there are none. A candidate cannot be both "same" and an alternative.',
    '',
    'For every listing return "listing" (the LISTING number), "same", "confidence" (0 to 1, how sure you are that "same" is the same product; 0 when "same" is 0) and "alternatives".',
    'Use 0.9 or more only when the manufacturer, the kind of part and every stated attribute agree.',
    'Use 0.5 to 0.7 when they agree but one side leaves out the manufacturer, the series or a key attribute, so a person should confirm.',
    'Return one entry per listing, in order.',
    '',
    blocks.join('\n\n'),
  ].join('\n');
}

/** Gemini `responseSchema` for {@link buildJudgePrompt}. */
export const JUDGE_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    matches: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          listing: { type: 'integer' },
          same: { type: 'integer' },
          confidence: { type: 'number' },
          alternatives: { type: 'array', items: { type: 'integer' } },
        },
        required: ['listing', 'same', 'confidence', 'alternatives'],
        propertyOrdering: ['listing', 'same', 'confidence', 'alternatives'],
      },
    },
  },
  required: ['matches'],
};

/**
 * Read the model's answer for one batch. Anything that does not name a real
 * listing and real candidates is dropped, so that listing keeps its scores.
 */
export function parseJudgeResponse(raw: unknown, batch: JudgeLine[]): JudgeVerdict[] {
  const matches = (raw as { matches?: unknown } | null)?.matches;
  if (!Array.isArray(matches)) return [];
  const verdicts = new Map<string, JudgeVerdict>();
  for (const entry of matches) {
    if (!entry || typeof entry !== 'object') continue;
    const { listing, same, confidence, alternatives } = entry as Record<string, unknown>;
    if (typeof listing !== 'number' || !Number.isInteger(listing)) continue;
    const line = batch[listing - 1];
    if (!line || verdicts.has(line.listing.id)) continue;
    if (typeof same !== 'number' || !Number.isInteger(same)) continue;
    if (same < 0 || same > line.shortlist.length) continue;

    const picked = same === 0 ? null : line.shortlist[same - 1].id;
    const score =
      typeof confidence === 'number' && Number.isFinite(confidence)
        ? Math.min(1, Math.max(0, confidence))
        : 0;
    const others = new Set<string>();
    for (const n of Array.isArray(alternatives) ? alternatives : []) {
      if (typeof n !== 'number' || !Number.isInteger(n)) continue;
      const item = line.shortlist[n - 1];
      if (item && item.id !== picked) others.add(item.id);
    }
    verdicts.set(line.listing.id, {
      listingId: line.listing.id,
      sameMaterialId: picked,
      confidence: picked ? round2(score) : 0,
      alternativeMaterialIds: [...others],
    });
  }
  return [...verdicts.values()];
}

/**
 * Fold the model's verdict into a listing's scores.
 *
 * The model's "same" replaces the word score of the item it picked, and the
 * other word-only candidates drop out: the model looked at them and did not
 * pick them. Candidates that rest on a part number are kept whatever the model
 * said. A pick from a different manufacturer is never "same": it becomes an
 * alternative. An "alternative" must also be a different manufacturer's item.
 */
export function applyVerdict(
  listing: MatchListing,
  scored: ScoredListing,
  verdict: JudgeVerdict,
): ScoredListing {
  const maker = normalizeManufacturer(listing.manufacturer);
  const byId = new Map(scored.shortlist.map((item) => [item.id, item]));
  const relationTo = (materialId: string): ManufacturerRelation => {
    const item = byId.get(materialId);
    return item ? compareManufacturers(maker, normalizeManufacturer(item.manufacturer)) : 'unknown';
  };

  const same = scored.same.filter((candidate) => candidate.reason !== 'NAME');
  const alternatives = new Map(scored.alternatives.map((a) => [a.materialId, a]));
  const addAlternative = (materialId: string, confidence: number) => {
    alternatives.set(materialId, {
      materialId,
      relation: 'ALTERNATIVE',
      confidence,
      reason: 'AI',
    });
  };

  const picked = verdict.sameMaterialId;
  if (picked && byId.has(picked)) {
    if (relationTo(picked) === 'different') {
      addAlternative(picked, verdict.confidence);
    } else if (
      verdict.confidence >= CANDIDATE_FLOOR &&
      !same.some((candidate) => candidate.materialId === picked)
    ) {
      same.push({
        materialId: picked,
        relation: 'SAME',
        confidence: verdict.confidence,
        reason: 'AI',
      });
    }
  }
  for (const materialId of verdict.alternativeMaterialIds) {
    // Without two named manufacturers there is nothing to say they differ.
    if (relationTo(materialId) === 'different') addAlternative(materialId, ALTERNATIVE_FLOOR);
  }

  const best = (a: SupplierListingCandidateDto, b: SupplierListingCandidateDto) =>
    b.confidence - a.confidence || a.materialId.localeCompare(b.materialId);
  return {
    same: same.sort(best).slice(0, MAX_CANDIDATES),
    alternatives: [...alternatives.values()].sort(best).slice(0, MAX_ALTERNATIVES),
    shortlist: scored.shortlist,
    closest: scored.closest,
  };
}

// ── Suggested Alternatives between items ──────────────────────────────────────

/** Items with the same word compared in full per item, at most (see nearestByName). */
export const ALTERNATIVE_WORD_LIMIT = 500;
/** Items compared between two pauses that let other work run. */
const YIELD_EVERY = 25;

export interface AlternativePair {
  materialId: string;
  alternativeId: string;
  /** 0–1: how alike the names are without the makers' names and part numbers. */
  similarity: number;
}

/**
 * Suggested Alternative pairs among Catalogue Items (FOR-416), by the rule a
 * listing's alternatives are found by: a different manufacturer, the same
 * figures and colours in the name, very similar words otherwise, and no
 * attribute that must match with two different values. Both items must also be
 * counted in the same Base Unit, and be of the same Material Type unless their
 * names are nearly identical. Items that name no manufacturer are left
 * out: nothing says their maker differs.
 *
 * Each item keeps its best few; a pair is returned both ways round, at the
 * higher similarity either side found. Asynchronous only so that a long run
 * pauses now and then; it reads nothing but its arguments.
 */
export async function findAlternativePairs(
  index: CatalogueMatchIndex,
  baseUnitOf: ReadonlyMap<string, string>,
): Promise<AlternativePair[]> {
  const pairs = new Map<string, AlternativePair>();
  const keep = (materialId: string, alternativeId: string, similarity: number) => {
    const key = `${materialId}|${alternativeId}`;
    const seen = pairs.get(key);
    if (!seen || similarity > seen.similarity) {
      pairs.set(key, { materialId, alternativeId, similarity });
    }
  };

  for (let position = 0; position < index.size; position += 1) {
    // A whole catalogue takes minutes: let the server answer requests meanwhile.
    if (position % YIELD_EVERY === 0) await new Promise((resolve) => setImmediate(resolve));
    const entry = index.at(position);
    const unit = baseUnitOf.get(entry.item.id);
    if (!entry.manufacturer || !unit || entry.descriptive.size === 0) continue;

    const found: Array<{ id: string; similarity: number }> = [];
    for (const other of index.nearestByName(
      entry.descriptive,
      SHORTLIST_SIZE,
      ALTERNATIVE_WORD_LIMIT,
    )) {
      if (other === position) continue;
      const candidate = index.at(other);
      if (compareManufacturers(entry.manufacturer, candidate.manufacturer) !== 'different') {
        continue;
      }
      if (baseUnitOf.get(candidate.item.id) !== unit) continue;
      const similarity = round2(dice(entry.descriptive, candidate.descriptive));
      if (similarity < ALTERNATIVE_ATTRIBUTES_FLOOR) continue;
      const sameType =
        entry.item.categoryName === candidate.item.categoryName &&
        entry.item.subCategory === candidate.item.subCategory;
      if (!sameType && similarity < ALTERNATIVE_OTHER_TYPE_FLOOR) continue;
      const attributes = sameType
        ? compareAttributes(index.attributesAt(position), index.attributesAt(other))
        : NOT_COMPARED;
      if (!canStandIn(similarity, entry, candidate, attributes)) continue;
      found.push({ id: candidate.item.id, similarity });
    }
    found
      .sort((a, b) => b.similarity - a.similarity || a.id.localeCompare(b.id))
      .slice(0, MAX_ALTERNATIVES)
      .forEach(({ id, similarity }) => {
        keep(entry.item.id, id, similarity);
        keep(id, entry.item.id, similarity);
      });
  }
  return [...pairs.values()];
}

// ── New items ─────────────────────────────────────────────────────────────────

/**
 * True when a listing says enough to become a Catalogue Item on its own: a
 * manufacturer, a part number and a name. An item is identified by the first
 * two, so a listing without them can only be attached to an item, not make one.
 */
export function canBecomeItem(listing: MatchListing): boolean {
  return (
    normalizeManufacturer(listing.manufacturer).length > 0 &&
    usablePart(normalizePartNumber(listing.manufacturerPartNumber)) &&
    (listing.productName ?? '').trim().length > 0
  );
}

// ── Pack quantity in a product name ───────────────────────────────────────────

export interface PackSuggestion {
  /** How many of `baseUnit` one `sellingUnit` holds. */
  quantity: number;
  /** A code from the unit list: the unit the product is sold in. */
  sellingUnit: string;
  /** A code from the unit list: the unit the quantity is counted in. */
  baseUnit: string;
}

const PACK_UNITS: readonly string[] = UNITS.filter((u) => u.kind === 'pack').map((u) => u.code);
const PACK_WORD = `(${PACK_UNITS.join('|')}|pk)s?`;
const NUMBER = String.raw`(\d{1,6}(?:\.\d{1,3})?)`;

const PACK_PATTERNS: Array<{
  pattern: RegExp;
  read: (m: RegExpMatchArray) => { quantity: string; unit: string; base: string };
}> = [
  // "100M DRUM", "10 meter/roll", "305m per box"
  {
    pattern: new RegExp(
      String.raw`\b${NUMBER}\s*(?:m|mtr|mtrs|metre|metres|meter|meters)\s*(?:\/|\bper\b|-)?\s*${PACK_WORD}\b`,
      'i',
    ),
    read: (m) => ({ quantity: m[1], unit: m[2], base: 'm' }),
  },
  // "Box of 50", "pack of 10"
  {
    pattern: new RegExp(String.raw`\b${PACK_WORD}\s+of\s+${NUMBER}\b`, 'i'),
    read: (m) => ({ quantity: m[2], unit: m[1], base: 'ea' }),
  },
  // "10 Pack", "100-pack", "50/box", "20 per bag"
  {
    pattern: new RegExp(
      String.raw`\b${NUMBER}\s*(?:\/|\bper\b|-|pcs?|pieces?)?\s*${PACK_WORD}\b`,
      'i',
    ),
    read: (m) => ({ quantity: m[1], unit: m[2], base: 'ea' }),
  },
  // "PK10"
  {
    pattern: new RegExp(String.raw`\b(pk)\s?${NUMBER}\b`, 'i'),
    read: (m) => ({ quantity: m[2], unit: m[1], base: 'ea' }),
  },
];

/**
 * The pack quantity written in a product name, when it can be read without
 * guessing: "100M DRUM" is a drum of 100 metres, "10 Pack" is a pack of 10.
 * Only a suggestion: a person confirms it on the listing.
 */
export function suggestPackQuantity(productName: string | null | undefined): PackSuggestion | null {
  const name = productName ?? '';
  for (const { pattern, read } of PACK_PATTERNS) {
    const match = name.match(pattern);
    if (!match) continue;
    const { quantity: rawQuantity, unit, base } = read(match);
    const quantity = Number(rawQuantity);
    const word = unit.toLowerCase();
    const sellingUnit = word === 'pk' ? 'pack' : word;
    if (!Number.isFinite(quantity) || quantity <= 1) continue;
    if (!PACK_UNITS.includes(sellingUnit)) continue;
    return { quantity, sellingUnit, baseUnit: base };
  }
  return null;
}
