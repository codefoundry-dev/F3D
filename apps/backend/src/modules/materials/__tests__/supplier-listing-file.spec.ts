import { parseCsv, readListingFile, suggestMapping } from '../supplier-listing-file';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const ExcelJS = require('exceljs');

async function xlsx(rows: unknown[][]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet('Empty');
  const sheet = workbook.addWorksheet('Products');
  rows.forEach((r) => sheet.addRow(r));
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe('parseCsv', () => {
  it('reads quoted cells that hold commas, quotes and line breaks', () => {
    expect(parseCsv('code,name\r\nA1,"Cable, 2.5mm ""TPS""\nred"\r\nA2,Plain\r\n')).toEqual([
      ['code', 'name'],
      ['A1', 'Cable, 2.5mm "TPS"\nred'],
      ['A2', 'Plain'],
    ]);
  });

  it('reads a semicolon or tab file by its first line', () => {
    expect(parseCsv('code;name\nA1;Cable, red')).toEqual([
      ['code', 'name'],
      ['A1', 'Cable, red'],
    ]);
    expect(parseCsv('code\tname\nA1\tCable')).toEqual([
      ['code', 'name'],
      ['A1', 'Cable'],
    ]);
  });

  it('drops a byte order mark and keeps a last line with no line break', () => {
    expect(parseCsv('﻿code,name\nA1,Cable')).toEqual([
      ['code', 'name'],
      ['A1', 'Cable'],
    ]);
  });
});

describe('readListingFile', () => {
  it('reads a CSV: first row with values is the header, blank rows are left out', async () => {
    const table = await readListingFile(
      Buffer.from(',,\n Code , Name ,Unit\nA1,Cable,m\n,,\nA2,Switch\n'),
    );

    expect(table).toEqual({
      headers: ['Code', 'Name', 'Unit'],
      rows: [
        { fileRow: 3, cells: ['A1', 'Cable', 'm'] },
        { fileRow: 5, cells: ['A2', 'Switch', ''] },
      ],
    });
  });

  it('reads the first sheet of an Excel file that has rows, numbers as text', async () => {
    const table = await readListingFile(
      await xlsx([
        ['Code', 'Name', 'Barcode'],
        [1001, 'Cable', 9336700010645],
      ]),
    );

    expect(table).toEqual({
      headers: ['Code', 'Name', 'Barcode'],
      rows: [{ fileRow: 2, cells: ['1001', 'Cable', '9336700010645'] }],
    });
  });

  it('returns null for an empty file and for a broken Excel file', async () => {
    await expect(readListingFile(Buffer.from('\n\n'))).resolves.toBeNull();
    await expect(readListingFile(Buffer.from('PK\u0003\u0004 not a zip'))).resolves.toBeNull();
  });
});

describe('suggestMapping', () => {
  it("maps the collectors' own headers", () => {
    expect(
      suggestMapping([
        'Supplier code',
        'Product name',
        'Selling unit',
        'Manufacturer',
        'Manufacturer part number',
        'Barcode',
        'Image URL',
        'Source URL',
      ]),
    ).toEqual({
      supplierCode: 'Supplier code',
      productName: 'Product name',
      sellingUnit: 'Selling unit',
      manufacturer: 'Manufacturer',
      manufacturerPartNumber: 'Manufacturer part number',
      barcode: 'Barcode',
      imageUrl: 'Image URL',
    });
  });

  it("maps a supplier's own wording, whatever its case and punctuation", () => {
    expect(
      suggestMapping(['ITEM_CODE', 'Description', 'UOM', 'Brand', 'Mfr Part No.', 'EAN']),
    ).toEqual({
      supplierCode: 'ITEM_CODE',
      productName: 'Description',
      sellingUnit: 'UOM',
      manufacturer: 'Brand',
      manufacturerPartNumber: 'Mfr Part No.',
      barcode: 'EAN',
      imageUrl: null,
    });
  });

  it('leaves a field unmapped when no header fits, and uses a column once', () => {
    expect(suggestMapping(['Code', 'Qty'])).toEqual({
      supplierCode: 'Code',
      productName: null,
      sellingUnit: null,
      manufacturer: null,
      manufacturerPartNumber: null,
      barcode: null,
      imageUrl: null,
    });
  });
});
