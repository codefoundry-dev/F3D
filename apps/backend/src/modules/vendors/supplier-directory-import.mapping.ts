/**
 * Column mapping for the supplier directory import (FOR-419): which column of
 * the file holds which field.
 *
 * Two ways to suggest it. The model reads the headers and a few sample rows;
 * when it is not set up or fails, a fixed list of known header labels is used.
 * Either way the user sees the suggestion and can change it before anything is
 * read from the file.
 */
import {
  type VendorImportField,
  type VendorImportMapping,
  VENDOR_IMPORT_FIELDS,
} from '@forethread/shared-types';

import type { ListingFileTable } from '../materials/supplier-listing-file';

/**
 * Header labels each field is known by, most specific first. Compared after
 * lower-casing and dropping everything but letters and digits.
 */
const SYNONYMS: Record<VendorImportField, string[]> = {
  vendorName: [
    'supplier name',
    'vendor name',
    'company name',
    'supplier',
    'vendor',
    'company',
    'business name',
    'trading name',
    'legal name',
    'account name',
    'name',
  ],
  vendorEmail: [
    'supplier email',
    'vendor email',
    'company email',
    'accounts email',
    'general email',
    'office email',
    'email',
  ],
  vendorPhone: [
    'supplier phone',
    'vendor phone',
    'company phone',
    'office phone',
    'main phone',
    'phone',
    'telephone',
  ],
  vendorAddress: [
    'supplier address',
    'vendor address',
    'company address',
    'head office address',
    'head office',
    'postal address',
    'street address',
    'address',
    'address line 1',
    'address 1',
  ],
  branchName: ['branch name', 'branch', 'store name', 'store', 'outlet', 'location', 'site'],
  branchCode: [
    'branch code',
    'branch id',
    'branch number',
    'branch no',
    'store code',
    'store number',
    'store no',
    'location code',
    'site code',
  ],
  branchAddress: ['branch address', 'store address', 'location address', 'site address'],
  branchRegion: ['region', 'state', 'territory', 'area', 'state territory'],
  contactName: [
    'contact name',
    'contact person',
    'contact',
    'rep name',
    'rep',
    'sales rep',
    'representative',
    'account manager',
    'full name',
  ],
  contactEmail: ['contact email', 'rep email', 'sales rep email', 'representative email', 'e mail'],
  contactPhone: [
    'contact phone',
    'contact mobile',
    'contact number',
    'rep phone',
    'mobile',
    'mobile phone',
    'cell',
    'direct phone',
  ],
  contactPosition: ['position', 'job title', 'title', 'role', 'contact position', 'contact title'],
};

const key = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, '');

function emptyMapping(): VendorImportMapping {
  const mapping = {} as VendorImportMapping;
  for (const field of VENDOR_IMPORT_FIELDS) mapping[field] = null;
  return mapping;
}

/**
 * The best guess from the header labels alone. A column is used once. `start`
 * holds fields already decided; only its empty fields are filled.
 */
export function suggestMappingFromHeaders(
  headers: string[],
  start: VendorImportMapping = emptyMapping(),
): VendorImportMapping {
  const byKey = new Map<string, string>();
  for (const header of headers) {
    if (header && !byKey.has(key(header))) byKey.set(key(header), header);
  }

  const mapping = { ...start };
  const used = new Set(Object.values(mapping).filter((h): h is string => h !== null));
  for (const field of VENDOR_IMPORT_FIELDS) {
    if (mapping[field] !== null) continue;
    for (const synonym of SYNONYMS[field]) {
      const header = byKey.get(key(synonym));
      if (header && !used.has(header)) {
        mapping[field] = header;
        used.add(header);
        break;
      }
    }
  }

  // A file with a contact person and one plain "Email" column: that email is
  // the person's. Without this every row would have a contact with no email.
  if (
    mapping.contactName &&
    !mapping.contactEmail &&
    mapping.vendorEmail &&
    start.vendorEmail === null &&
    key(mapping.vendorEmail) === 'email'
  ) {
    mapping.contactEmail = mapping.vendorEmail;
    mapping.vendorEmail = null;
  }

  // The same for a file with branches and one plain "Address" column: the
  // address is the branch's.
  if (
    (mapping.branchName || mapping.branchCode) &&
    !mapping.branchAddress &&
    mapping.vendorAddress &&
    start.vendorAddress === null &&
    !/supplier|vendor|company|office|postal/i.test(mapping.vendorAddress)
  ) {
    mapping.branchAddress = mapping.vendorAddress;
    mapping.vendorAddress = null;
  }
  return mapping;
}

/** Sample rows shown to the model. */
const AI_SAMPLE_ROWS = 3;
const AI_CELL_LENGTH = 60;

/**
 * A sample cell as the model sees it: digits become 9 and the part of an
 * email before the @ becomes "x". The shape that tells a phone number from an
 * email from a name is kept; phone numbers, account numbers and mailbox names
 * are not sent.
 */
export function maskCell(value: string): string {
  return value
    .slice(0, AI_CELL_LENGTH)
    .replace(/[^\s@,;]+@/g, 'x@')
    .replace(/\d/g, '9');
}

const FIELD_NOTES: Record<VendorImportField, string> = {
  vendorName: 'the supplier company (the business bought from)',
  vendorEmail: "the supplier company's general email address, not a person's",
  vendorPhone: "the supplier company's general phone number",
  vendorAddress: "the supplier company's own address, when the file has no branches",
  branchName: 'the name of one branch or store of the supplier',
  branchCode: 'the short code or number that identifies the branch',
  branchAddress: 'the street address of the branch',
  branchRegion: 'the state or region the branch is in',
  contactName: 'the name of a person at the supplier (a sales rep)',
  contactEmail: "that person's email address",
  contactPhone: "that person's phone or mobile number",
  contactPosition: "that person's job title",
};

export function buildMappingPrompt(table: ListingFileTable): string {
  const fields = VENDOR_IMPORT_FIELDS.map((f) => `- ${f}: ${FIELD_NOTES[f]}`).join('\n');
  const columns = table.headers
    .map((header, index) => {
      const samples = table.rows
        .slice(0, AI_SAMPLE_ROWS)
        .map((row) => maskCell(row.cells[index] ?? ''))
        .filter(Boolean);
      return `${index}: ${JSON.stringify(header)} e.g. ${JSON.stringify(samples)}`;
    })
    .join('\n');

  return [
    "A construction company's list of its suppliers is being loaded from a spreadsheet.",
    'Each row is one supplier and may also name one of its branches and one contact person.',
    'Decide which column holds each field below.',
    '',
    'Fields:',
    fields,
    '',
    'Columns (index: header, then sample values; digits are masked as 9):',
    columns,
    '',
    'Answer with the column index for each field, or -1 when no column holds it.',
    'Use a column for one field only. Do not guess: when unsure, answer -1.',
  ].join('\n');
}

export const MAPPING_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: Object.fromEntries(VENDOR_IMPORT_FIELDS.map((f) => [f, { type: 'integer' }])),
  required: [...VENDOR_IMPORT_FIELDS],
  propertyOrdering: [...VENDOR_IMPORT_FIELDS],
};

/**
 * Read the model's answer. An index that is not a column of the file, or a
 * column already given to an earlier field, is dropped. Null when the answer
 * is not an object at all.
 */
export function parseMappingResponse(raw: unknown, headers: string[]): VendorImportMapping | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const given = raw as Record<string, unknown>;
  const mapping = emptyMapping();
  const used = new Set<number>();
  for (const field of VENDOR_IMPORT_FIELDS) {
    const index = given[field];
    if (typeof index !== 'number' || !Number.isInteger(index)) continue;
    if (index < 0 || index >= headers.length || used.has(index) || !headers[index]) continue;
    // Columns are named by header, so only the first of two equal headers can be read.
    if (headers.indexOf(headers[index]) !== index) continue;
    mapping[field] = headers[index];
    used.add(index);
  }
  return mapping;
}
