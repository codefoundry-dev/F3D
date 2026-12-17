/**
 * Reads a supplier's price list (FOR-420) into a header row and data rows,
 * guesses which column holds which field, and reads a price cell.
 *
 * CSV only: the ticket rules out other formats. The first row that has any
 * value is the header; every row is padded or cut to the header's width.
 */
import {
  PRICE_BOOK_IMPORT_FIELDS,
  type PriceBookImportField,
  type PriceBookImportMapping,
} from '@forethread/shared-types';

import { parseCsv } from '../materials/supplier-listing-file';

export interface PriceFileTable {
  headers: string[];
  /** Data rows, in header order. `fileRow` is the row's number in the file. */
  rows: Array<{ fileRow: number; cells: string[] }>;
}

/** An .xlsx file is a zip archive: it starts with "PK". */
function isZip(buffer: Buffer): boolean {
  return buffer.length > 3 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}

/**
 * The file as a table, or null when it is not a CSV file or has no header.
 * Rows with no values are left out.
 */
export function readPriceFile(buffer: Buffer): PriceFileTable | null {
  if (isZip(buffer)) return null;
  const grid = parseCsv(buffer.toString('utf8'));

  const headerIndex = grid.findIndex((r) => r.some((c) => c.trim() !== ''));
  if (headerIndex === -1) return null;

  const headers = grid[headerIndex].map((h) => h.trim());
  while (headers.length > 0 && headers[headers.length - 1] === '') headers.pop();
  if (headers.length === 0) return null;

  const rows: PriceFileTable['rows'] = [];
  for (let i = headerIndex + 1; i < grid.length; i++) {
    const cells = headers.map((_, col) => (grid[i][col] ?? '').trim());
    if (cells.some((c) => c !== '')) rows.push({ fileRow: i + 1, cells });
  }
  return { headers, rows };
}

/**
 * Header labels each field is known by, most specific first. Compared after
 * lower-casing and dropping everything but letters and digits.
 */
const SYNONYMS: Record<PriceBookImportField, string[]> = {
  supplierCode: [
    'supplier code',
    'supplier product code',
    'product code',
    'item code',
    'stock code',
    'part code',
    'catalogue number',
    'cat no',
    'item number',
    'item no',
    'sku',
    'code',
  ],
  price: [
    'unit price ex gst',
    'unit price excl gst',
    'price ex gst',
    'price excl gst',
    'unit price',
    'net price',
    'trade price',
    'your price',
    'buy price',
    'cost price',
    'price',
    'cost',
    'rate',
  ],
  unit: ['selling unit', 'unit of measure', 'price unit', 'sell unit', 'uom', 'unit', 'units'],
};

const key = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The best guess at the column for each field. A column is used once. */
export function suggestPriceMapping(headers: string[]): PriceBookImportMapping {
  const byKey = new Map<string, string>();
  for (const header of headers) {
    if (header && !byKey.has(key(header))) byKey.set(key(header), header);
  }

  const mapping = {} as PriceBookImportMapping;
  const used = new Set<string>();
  for (const field of PRICE_BOOK_IMPORT_FIELDS) {
    mapping[field] = null;
    for (const synonym of SYNONYMS[field]) {
      const header = byKey.get(key(synonym));
      if (header && !used.has(header)) {
        mapping[field] = header;
        used.add(header);
        break;
      }
    }
  }
  return mapping;
}

/** The largest price a DECIMAL(18,4) column holds, with room to spare. */
const MAX_PRICE = 1e13;

/**
 * A price cell as a plain decimal string ("1234.5"), or null when it is not a
 * price. A currency sign or code and spaces are dropped. A comma is read as a
 * thousands separator, as Australian price lists write it. Zero, a negative
 * number and words such as "POA" are not prices: a zero would fill a line as
 * free.
 */
export function parsePrice(raw: string): string | null {
  const cleaned = raw
    .replace(/\s+/g, '')
    .replace(/^(?:AUD|A\$|US\$|NZ\$|\$|€|£)/i, '')
    .replace(/(?:AUD)$/i, '')
    .replace(/,/g, '');
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value <= 0 || value >= MAX_PRICE) return null;
  // Keep the text, not the float, so no digit is lost on the way to NUMERIC.
  const [whole, fraction = ''] = cleaned.split('.');
  const intPart = whole.replace(/^0+(?=\d)/, '') || '0';
  return fraction ? `${intPart}.${fraction}` : intPart;
}
