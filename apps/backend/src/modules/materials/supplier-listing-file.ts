/**
 * Reads a supplier's product file (FOR-413) into a header row and data rows,
 * and guesses which column holds which listing field.
 *
 * Two formats: CSV and Excel (.xlsx). The first row that has any value is the
 * header. Every row is padded or cut to the header's width.
 */
import {
  type SupplierListingLoadField,
  type SupplierListingLoadMapping,
  SUPPLIER_LISTING_LOAD_FIELDS,
} from '@forethread/shared-types';

export interface ListingFileTable {
  headers: string[];
  /** Data rows, in header order. `fileRow` is the row's number in the file. */
  rows: Array<{ fileRow: number; cells: string[] }>;
}

interface ExcelCellValue {
  text?: string;
  result?: unknown;
  error?: unknown;
  hyperlink?: string;
  richText?: Array<{ text?: string }>;
}

interface ExcelWorksheet {
  eachRow(
    opts: { includeEmpty: boolean },
    cb: (row: { values?: unknown[] }, rowNumber: number) => void,
  ): void;
}

interface ExcelWorkbook {
  xlsx: { load(buffer: Buffer): Promise<ExcelWorkbook> };
  worksheets: ExcelWorksheet[];
}

function cellToString(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') {
    return String(value);
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    const v = value as ExcelCellValue;
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text ?? '').join('');
    if (typeof v.text === 'string') return v.text;
    if ('result' in v) return cellToString(v.result);
    if (typeof v.hyperlink === 'string') return v.hyperlink;
  }
  return '';
}

/**
 * Split CSV text into rows of cells (RFC 4180: quoted cells may hold commas,
 * line breaks and doubled quotes). The separator is a comma, or a semicolon or
 * tab when the first line has more of those.
 */
export function parseCsv(text: string): string[][] {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const firstLine = body.slice(0, body.search(/\r?\n|$/));
  const count = (ch: string) => firstLine.split(ch).length - 1;
  let separator = ',';
  if (count(';') > count(separator)) separator = ';';
  if (count('\t') > count(separator)) separator = '\t';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"') {
        if (body[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell.length === 0) {
      quoted = true;
    } else if (ch === separator) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && body[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

async function readXlsx(buffer: Buffer): Promise<string[][]> {
  // exceljs is a CommonJS module (see doc-intelligence.spreadsheet.ts).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ExcelJS = require('exceljs') as { Workbook: new () => ExcelWorkbook };
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  for (const sheet of workbook.worksheets) {
    const rows: string[][] = [];
    sheet.eachRow({ includeEmpty: true }, (row) => {
      // row.values is 1-based: index 0 is always empty.
      rows.push(
        Array.from(row.values ?? [])
          .slice(1)
          .map(cellToString),
      );
    });
    if (rows.some((r) => r.some((c) => c.trim() !== ''))) return rows;
  }
  return [];
}

function isXlsx(buffer: Buffer): boolean {
  // An .xlsx file is a zip archive: it starts with "PK".
  return buffer.length > 3 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}

/**
 * The file as a table, or null when it cannot be read or has no header.
 * Rows with no values are left out.
 */
export async function readListingFile(buffer: Buffer): Promise<ListingFileTable | null> {
  let grid: string[][];
  try {
    grid = isXlsx(buffer) ? await readXlsx(buffer) : parseCsv(buffer.toString('utf8'));
  } catch {
    return null;
  }

  const headerIndex = grid.findIndex((r) => r.some((c) => c.trim() !== ''));
  if (headerIndex === -1) return null;

  const headers = grid[headerIndex].map((h) => h.trim());
  while (headers.length > 0 && headers[headers.length - 1] === '') headers.pop();
  if (headers.length === 0) return null;

  const rows: ListingFileTable['rows'] = [];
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
const SYNONYMS: Record<SupplierListingLoadField, string[]> = {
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
  productName: [
    'product name',
    'item name',
    'product description',
    'item description',
    'material description',
    'description',
    'name',
    'product',
    'title',
  ],
  sellingUnit: ['selling unit', 'unit of measure', 'sell unit', 'uom', 'unit', 'units'],
  manufacturer: ['manufacturer', 'manufacturer name', 'brand', 'brand name', 'mfr', 'make'],
  manufacturerPartNumber: [
    'manufacturer part number',
    'manufacturer part no',
    'mfr part number',
    'mfr part no',
    'mpn',
    'part number',
    'part no',
    'model number',
    'model',
  ],
  barcode: ['barcode', 'bar code', 'ean', 'ean13', 'gtin', 'gtin13', 'upc', 'apn'],
  imageUrl: ['image url', 'picture url', 'image link', 'picture link', 'image', 'picture', 'photo'],
};

const key = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The best guess at the column for each field. A column is used once. */
export function suggestMapping(headers: string[]): SupplierListingLoadMapping {
  const byKey = new Map<string, string>();
  for (const header of headers) {
    if (header && !byKey.has(key(header))) byKey.set(key(header), header);
  }

  const mapping = {} as SupplierListingLoadMapping;
  const used = new Set<string>();
  for (const field of SUPPLIER_LISTING_LOAD_FIELDS) {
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
