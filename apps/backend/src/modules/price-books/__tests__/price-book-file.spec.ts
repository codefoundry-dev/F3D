import { parsePrice, readPriceFile, suggestPriceMapping } from '../price-book-file';

describe('readPriceFile', () => {
  it('reads a CSV into headers and rows, numbering rows as the file does', () => {
    const table = readPriceFile(
      Buffer.from('\nCode,Price,UOM\r\nA1,"1,234.50",each\n\nB2,9.9,m\n'),
    );
    expect(table).toEqual({
      headers: ['Code', 'Price', 'UOM'],
      rows: [
        { fileRow: 3, cells: ['A1', '1,234.50', 'each'] },
        { fileRow: 5, cells: ['B2', '9.9', 'm'] },
      ],
    });
  });

  it('refuses an Excel file: price lists are CSV only', () => {
    expect(readPriceFile(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]))).toBeNull();
  });

  it('refuses a file with no header', () => {
    expect(readPriceFile(Buffer.from('\n , \n'))).toBeNull();
  });
});

describe('suggestPriceMapping', () => {
  it('finds the code, price and unit columns by their usual names', () => {
    expect(
      suggestPriceMapping(['Description', 'Stock Code', 'Unit Price (ex GST)', 'UOM']),
    ).toEqual({ supplierCode: 'Stock Code', price: 'Unit Price (ex GST)', unit: 'UOM' });
    expect(suggestPriceMapping(['Item No', 'Net Price', 'Unit'])).toEqual({
      supplierCode: 'Item No',
      price: 'Net Price',
      unit: 'Unit',
    });
  });

  it('leaves a field unmapped when no column fits', () => {
    expect(suggestPriceMapping(['Description', 'Brand'])).toEqual({
      supplierCode: null,
      price: null,
      unit: null,
    });
  });
});

describe('parsePrice', () => {
  it.each([
    ['12.5', '12.5'],
    ['$1,234.50', '1234.50'],
    ['AUD 99', '99'],
    ['A$ 0.75', '0.75'],
    ['.5', '0.5'],
    ['007.10', '7.10'],
    [' 3 ', '3'],
  ])('reads %p as %p', (raw, expected) => {
    expect(parsePrice(raw)).toBe(expected);
  });

  it.each(['POA', '', '0', '0.00', '-5', '12.5.1', '1e3', '12 each', '99999999999999'])(
    'refuses %p',
    (raw) => {
      expect(parsePrice(raw)).toBeNull();
    },
  );
});
