/**
 * Price Books (FOR-420): one company's prices from one vendor, and one branch
 * where the vendor has them, imported from the supplier's price list. Private
 * to the importing company.
 *
 * Dependency-free, so the frontend can import it from `/client`.
 */

/** The fields a column of a price list can be mapped to. */
export const PRICE_BOOK_IMPORT_FIELDS = ['supplierCode', 'price', 'unit'] as const;
export type PriceBookImportField = (typeof PRICE_BOOK_IMPORT_FIELDS)[number];

/** Field → the header of the file column it is read from, or null for none. */
export type PriceBookImportMapping = Record<PriceBookImportField, string | null>;

/** Why a row of the price list was not imported. */
export const PRICE_BOOK_SKIP_REASONS = [
  'NO_CODE',
  'CODE_TOO_LONG',
  'NO_PRICE',
  'INVALID_PRICE',
  'DUPLICATE_CODE',
] as const;
export type PriceBookSkipReason = (typeof PRICE_BOOK_SKIP_REASONS)[number];

export interface PriceBookSkippedRowDto {
  /** The row's number in the file, header included. */
  row: number;
  supplierCode: string | null;
  reason: PriceBookSkipReason;
}

/** The file's columns and a suggested mapping, before anything is imported. */
export interface PriceBookFilePreviewDto {
  fileName: string;
  headers: string[];
  sampleRows: string[][];
  rowCount: number;
  suggestedMapping: PriceBookImportMapping;
}

/** A Price Book in a list, with its row counts. */
export interface PriceBookSummaryDto {
  id: string;
  vendor: { id: string; name: string };
  branch: { id: string; name: string; code: string } | null;
  rowCount: number;
  matchedCount: number;
  unmatchedCount: number;
  lastImportAt: string | null;
  updatedAt: string;
}

/** One import and its report. */
export interface PriceBookImportDto {
  id: string;
  priceBookId: string;
  fileName: string | null;
  rowCount: number;
  /** Of the rows imported: found a Catalogue Item through a Supplier Listing. */
  matched: number;
  /** Of the rows imported: held as Unmatched Price Rows. */
  unmatched: number;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  unitNotRecognised: number;
  skippedRows: PriceBookSkippedRowDto[];
  createdAt: string;
}

/**
 * What an import would do, worked out before anything is saved (FOR-421). The
 * same counts the import's report gives afterwards.
 */
export interface PriceBookImportPreviewDto {
  fileName: string;
  /** Null on the first import for this vendor (and branch): no book yet. */
  priceBookId: string | null;
  rowCount: number;
  /** Rows whose code is already in the book with a different price or unit. */
  changed: number;
  /** Rows whose code is not in the book yet. */
  created: number;
  /** Rows the book already holds as they are. */
  unchanged: number;
  /** Of the rows read: found a Catalogue Item through a Supplier Listing. */
  matched: number;
  /** Of the rows read: would be held as Unmatched Price Rows. */
  unmatched: number;
  skipped: number;
  unitNotRecognised: number;
  /** Rows the book holds that this file does not mention. They are kept. */
  notInFile: number;
  skippedRows: PriceBookSkippedRowDto[];
}

/**
 * Which rows of a Price Book to list. NOT_IN_LATEST: rows the latest imported
 * file did not mention (FOR-421).
 */
export const PRICE_BOOK_ROW_VIEWS = ['ALL', 'MATCHED', 'UNMATCHED', 'NOT_IN_LATEST'] as const;
export type PriceBookRowView = (typeof PRICE_BOOK_ROW_VIEWS)[number];

/** One price. `item` is null on an Unmatched Price Row. */
export interface PriceBookRowDto {
  id: string;
  supplierCode: string;
  /** A decimal string, as stored: never rounded through a float. */
  price: string;
  /** The row's own unit, else the Supplier Listing's selling unit, else null. */
  unit: string | null;
  item: { id: string; internalId: string | null; name: string } | null;
  /** When the row's price (or unit) last changed. An unchanged re-import keeps it. */
  updatedAt: string;
}

/** The most rows one delete request may name. */
export const PRICE_BOOK_DELETE_ROWS_MAX = 100;

export interface PriceBookDeleteRowsResultDto {
  deleted: number;
}

export interface PriceBookDetailDto extends PriceBookSummaryDto {
  lastImport: PriceBookImportDto | null;
}

export interface PriceBookRowsDto {
  items: PriceBookRowDto[];
  meta: { page: number; limit: number; total: number; totalPages: number };
  counts: Record<PriceBookRowView, number>;
}

// ── Prices for RFQ and PO lines (FOR-422) ─────────────────────────────────────

/** Most vendors one lookup prices lines for (an RFQ's chosen vendors). */
export const PRICE_BOOK_LOOKUP_MAX_TARGETS = 50;
/** Most catalogue items one lookup prices. */
export const PRICE_BOOK_LOOKUP_MAX_ITEMS = 500;

/** A vendor, and the branch where the buyer chose one, to price lines for. */
export interface PriceBookLookupTarget {
  vendorId: string;
  /** null or absent: the vendor as a whole. */
  branchId?: string | null;
}

export interface PriceBookLookupInput {
  targets: PriceBookLookupTarget[];
  /** The Catalogue Items on the lines. Duplicates are priced once. */
  materialIds: string[];
}

/**
 * How a Catalogue Item stands in one vendor's (and branch's) Price Book.
 *
 * - PRICED: there is a price, and it converts to the item's Base Unit.
 * - NO_PRICE_BOOK: the company has no Price Book for this vendor and branch.
 * - NO_PRICE: the book has no row for the item. A company's own (private)
 *   item has no Supplier Listings, so it is never priced.
 * - NO_PACK_QUANTITY: the supplier sells in another unit and the listing does
 *   not say how many Base Units one holds, so the price is not filled in.
 * - UNIT_UNKNOWN: the item's Base Unit or the price's unit is not on the unit
 *   list, so the two cannot be compared.
 */
export const PRICE_BOOK_LINE_STATUSES = [
  'PRICED',
  'NO_PRICE_BOOK',
  'NO_PRICE',
  'NO_PACK_QUANTITY',
  'UNIT_UNKNOWN',
] as const;
export type PriceBookLineStatus = (typeof PRICE_BOOK_LINE_STATUSES)[number];

/** One item's price from one vendor's Price Book. */
export interface PriceBookItemPriceDto {
  materialId: string;
  status: PriceBookLineStatus;
  /** The price per `sellingUnit`, a decimal string. Set when a row was found. */
  price: string | null;
  /** The unit the price is per: the row's unit, else the listing's selling unit. */
  sellingUnit: string | null;
  /** The item's Base Unit, as stored. */
  baseUnit: string | null;
  /** Base Units one selling unit holds; "1" when the two are the same. Set when PRICED. */
  packQuantity: string | null;
  /** The supplier's code the price was found by. */
  supplierCode: string | null;
}

export interface PriceBookTargetPricesDto {
  vendorId: string;
  branchId: string | null;
  /** The book the prices came from; null when the company has none for this vendor and branch. */
  priceBookId: string | null;
  items: PriceBookItemPriceDto[];
}

export interface PriceBookLookupDto {
  targets: PriceBookTargetPricesDto[];
}
