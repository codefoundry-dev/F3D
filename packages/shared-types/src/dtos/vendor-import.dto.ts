/**
 * Supplier directory import (FOR-419, ADR-0022). Dependency-free: safe to
 * import from the browser.
 *
 * A company loads its existing supplier list from a file. Each row names a
 * vendor and may also name one branch and one contact. The file is sent three
 * times: to read its columns, to see what the import would do, and to do it.
 * Nothing is kept between the calls.
 */

/** The fields a file column can be read into. */
export const VENDOR_IMPORT_FIELDS = [
  'vendorName',
  'vendorEmail',
  'vendorPhone',
  'vendorAddress',
  'branchName',
  'branchCode',
  'branchAddress',
  'branchRegion',
  'contactName',
  'contactEmail',
  'contactPhone',
  'contactPosition',
] as const;
export type VendorImportField = (typeof VENDOR_IMPORT_FIELDS)[number];

/** Field → the header of the file column it is read from, or null for none. */
export type VendorImportMapping = Record<VendorImportField, string | null>;

/** Who suggested the mapping: the model, or the fixed list of known headers. */
export type VendorImportSuggestionSource = 'AI' | 'HEADERS';

/** POST /v1/vendors/import/preview: what the file holds, and a suggested mapping. */
export interface VendorImportPreviewDto {
  fileName: string;
  headers: string[];
  /** The first rows of data, in header order. */
  sampleRows: string[][];
  rowCount: number;
  suggestedMapping: VendorImportMapping;
  suggestedBy: VendorImportSuggestionSource;
}

/** Why a row of the file is not imported. A row can have several reasons. */
export const VENDOR_IMPORT_ROW_ERRORS = [
  'NO_VENDOR_NAME',
  'VENDOR_EMAIL_INVALID',
  'VENDOR_NAME_AMBIGUOUS',
  'BRANCH_INCOMPLETE',
  'CONTACT_INCOMPLETE',
  'CONTACT_EMAIL_INVALID',
  'CONTACT_EMAIL_IN_USE',
  'CONTACT_EMAIL_ON_OTHER_VENDOR',
  'VALUE_TOO_LONG',
] as const;
export type VendorImportRowError = (typeof VENDOR_IMPORT_ROW_ERRORS)[number];

export interface VendorImportSkippedRowDto {
  /** The row's number in the file, counting the header as row 1. */
  row: number;
  /** The vendor name read from the row, when it has one. */
  vendorName: string | null;
  reasons: VendorImportRowError[];
}

/**
 * What the import does with a vendor:
 * - `CREATE`: a new vendor record, added to the company's vendors.
 * - `ADD`: the vendor is already on the platform (same company email); it is
 *   added to the company's vendors and its record is not changed.
 * - `EXISTING`: already one of the company's vendors; nothing is changed on it.
 */
export type VendorImportVendorAction = 'CREATE' | 'ADD' | 'EXISTING';

/** `EXISTING`: already there, left as it is. */
export type VendorImportItemAction = 'CREATE' | 'EXISTING';

export interface VendorImportBranchDto {
  action: VendorImportItemAction;
  name: string;
  code: string;
  address: string;
  region: string | null;
  rows: number[];
}

export interface VendorImportContactDto {
  action: VendorImportItemAction;
  name: string;
  email: string;
  phone: string | null;
  position: string | null;
  /** Codes of the branches this contact is assigned to by the file. */
  branchCodes: string[];
  rows: number[];
}

export interface VendorImportVendorDto {
  action: VendorImportVendorAction;
  /** Set when the vendor already exists (`ADD` or `EXISTING`). */
  vendorId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  branches: VendorImportBranchDto[];
  contacts: VendorImportContactDto[];
  rows: number[];
}

export interface VendorImportCountsDto {
  vendorsCreated: number;
  /** Vendors already on the platform that are added to the company's vendors. */
  vendorsAdded: number;
  vendorsExisting: number;
  branchesCreated: number;
  branchesExisting: number;
  contactsCreated: number;
  contactsExisting: number;
  rowsImported: number;
  rowsSkipped: number;
}

/**
 * POST /v1/vendors/import/review: what the import would do (`saved` false).
 * POST /v1/vendors/import: what it did (`saved` true).
 */
export interface VendorImportReviewDto {
  saved: boolean;
  fileName: string;
  rowCount: number;
  counts: VendorImportCountsDto;
  vendors: VendorImportVendorDto[];
  skippedRows: VendorImportSkippedRowDto[];
}
