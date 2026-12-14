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
