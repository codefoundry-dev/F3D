import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';

import { SupplierListingLoadsService } from '../supplier-listing-loads.service';

const mockPrisma = {
  $queryRaw: jest.fn(),
  company: { findUnique: jest.fn(), findMany: jest.fn() },
  supplierListing: { groupBy: jest.fn() },
  supplierListingLoad: { create: jest.fn(), findMany: jest.fn() },
};

const superAdmin = { id: 'sa-1', email: 'sa@test.com', role: 'SUPER_ADMIN', companyId: null };
const companyAdmin = { id: 'u-1', email: 'u@test.com', role: 'COMPANY_ADMIN', companyId: 'c-1' };
const NOW = new Date('2026-12-11T10:00:00.000Z');

const file = (text: string, originalname = 'products.csv') => ({
  buffer: Buffer.from(text),
  originalname,
});

const MAPPING = JSON.stringify({
  supplierCode: 'Code',
  productName: 'Name',
  sellingUnit: 'Unit',
  manufacturer: 'Brand',
  manufacturerPartNumber: 'MPN',
  barcode: 'Barcode',
  imageUrl: null,
});
const HEADER = 'Code,Name,Unit,Brand,MPN,Barcode\n';
const input = (over: Record<string, string> = {}) => ({
  supplierId: 'v-1',
  source: 'FILE',
  mapping: MAPPING,
  ...over,
});

/** The arrays bound to the statement's unnest(), in column order. */
const boundColumns = (call = 0): string[][] =>
  (mockPrisma.$queryRaw.mock.calls[call][0].values as unknown[]).filter(Array.isArray);

describe('SupplierListingLoadsService', () => {
  let service: SupplierListingLoadsService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new SupplierListingLoadsService(mockPrisma as never);
    mockPrisma.company.findUnique.mockResolvedValue({ id: 'v-1', type: 'VENDOR' });
    mockPrisma.$queryRaw.mockResolvedValue([]);
    mockPrisma.supplierListingLoad.create.mockImplementation(
      ({ data }: { data: Record<string, unknown> }) =>
        Promise.resolve({
          id: 'load-1',
          createdAt: NOW,
          supplier: { id: 'v-1', legalName: 'Uniquip' },
          ...data,
        }),
    );
  });

  describe('preview', () => {
    it('returns the headers, the first rows, the row count and a suggested mapping', async () => {
      const rows = Array.from({ length: 7 }, (_, i) => `A${i},Cable ${i}`).join('\n');

      const preview = await service.preview(
        file(`Product code,Description\n${rows}`),
        superAdmin as never,
      );

      expect(preview.fileName).toBe('products.csv');
      expect(preview.headers).toEqual(['Product code', 'Description']);
      expect(preview.rowCount).toBe(7);
      expect(preview.sampleRows).toHaveLength(5);
      expect(preview.sampleRows[0]).toEqual(['A0', 'Cable 0']);
      expect(preview.suggestedMapping.supplierCode).toBe('Product code');
      expect(preview.suggestedMapping.productName).toBe('Description');
    });

    it('refuses a missing file, an unreadable file and a file with no rows', async () => {
      await expect(service.preview(undefined, superAdmin as never)).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.preview(file('\n'), superAdmin as never)).rejects.toThrow(
        /could not be read/,
      );
      await expect(service.preview(file('Code,Name\n'), superAdmin as never)).rejects.toThrow(
        /no rows/,
      );
    });

    it('is refused for anyone but the super admin', async () => {
      await expect(service.preview(file(HEADER + 'A,B'), companyAdmin as never)).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('run', () => {
    it('loads each row through the mapping and reports created, updated and unchanged', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([{ inserted: true }, { inserted: false }]);

      const report = await service.run(
        file(
          HEADER +
            'TC25, Coupling  25mm Grey ,Each,Uniquip,TC-25,9336700010645\n' +
            'TC32,Coupling 32mm,,,,\n' +
            'TC40,Coupling 40mm,ea,,,\n',
        ),
        input({ source: 'WEBSITE' }),
        superAdmin as never,
      );

      expect(boundColumns()).toEqual([
        ['TC25', 'TC32', 'TC40'],
        ['Coupling 25mm Grey', 'Coupling 32mm', 'Coupling 40mm'],
        ['ea', '', 'ea'],
        ['Uniquip', '', ''],
        ['TC-25', '', ''],
        ['9336700010645', '', ''],
        ['', '', ''],
      ]);
      expect(report).toMatchObject({
        id: 'load-1',
        supplier: { id: 'v-1', name: 'Uniquip' },
        source: 'WEBSITE',
        fileName: 'products.csv',
        rowCount: 3,
        created: 1,
        updated: 1,
        unchanged: 1,
        skipped: 0,
        unitNotRecognised: 0,
        skippedRows: [],
      });
      expect(mockPrisma.supplierListingLoad.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ supplierId: 'v-1', createdById: 'sa-1' }),
        }),
      );
    });

    it('skips rows with no code, no name, a code too long or a code seen before, with reasons', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([{ inserted: true }]);

      const report = await service.run(
        file(
          HEADER +
            ',No code,,,,\n' +
            'A1,,,,,\n' +
            `${'X'.repeat(101)},Too long,,,,\n` +
            'A2,Kept,,,,\n' +
            'A2,Same code again,,,,\n',
        ),
        input(),
        superAdmin as never,
      );

      expect(boundColumns()[0]).toEqual(['A2']);
      expect(report.rowCount).toBe(5);
      expect(report.created).toBe(1);
      expect(report.skipped).toBe(4);
      expect(report.skippedRows).toEqual([
        { row: 2, supplierCode: null, reason: 'NO_CODE' },
        { row: 3, supplierCode: 'A1', reason: 'NO_NAME' },
        { row: 4, supplierCode: 'X'.repeat(100), reason: 'CODE_TOO_LONG' },
        { row: 6, supplierCode: 'A2', reason: 'DUPLICATE_CODE' },
      ]);
    });

    it('loads a row whose unit is not in the list without a unit, and counts it', async () => {
      mockPrisma.$queryRaw.mockResolvedValue([{ inserted: true }, { inserted: true }]);

      const report = await service.run(
        file(HEADER + 'A1,Cable,Drums,,,\nA2,Batten,4ft,,,\n'),
        input(),
        superAdmin as never,
      );

      expect(boundColumns()[2]).toEqual(['drum', '']);
      expect(report.created).toBe(2);
      expect(report.unitNotRecognised).toBe(1);
    });

    it('leaves out a barcode or part number too long to store, and still loads the row', async () => {
      await service.run(
        file(HEADER + `A1,Cable,,,${'P'.repeat(101)},${'9'.repeat(51)}\n`),
        input(),
        superAdmin as never,
      );

      expect(boundColumns()[4]).toEqual(['']);
      expect(boundColumns()[5]).toEqual(['']);
    });

    it('writes a large file in batches of 1000', async () => {
      const rows = Array.from({ length: 2500 }, (_, i) => `A${i},Cable ${i},,,,`).join('\n');
      mockPrisma.$queryRaw.mockImplementation((sql: { values: unknown[] }) => {
        const codes = sql.values.find(Array.isArray) as string[];
        return Promise.resolve(codes.map(() => ({ inserted: true })));
      });

      const report = await service.run(file(HEADER + rows), input(), superAdmin as never);

      expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(3);
      expect(boundColumns(2)[0]).toHaveLength(500);
      expect(report.created).toBe(2500);
    });

    it('keeps at most 500 skipped rows on the record, with the full count', async () => {
      const rows = Array.from({ length: 600 }, () => ',No code,,,,').join('\n');

      const report = await service.run(file(HEADER + rows), input(), superAdmin as never);

      expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
      expect(report.skipped).toBe(600);
      expect(report.skippedRows).toHaveLength(500);
    });

    it('needs the code and the name columns, and columns the file has', async () => {
      const run = (mapping: unknown) =>
        service.run(
          file(HEADER + 'A1,Cable,,,,'),
          input({ mapping: JSON.stringify(mapping) }),
          superAdmin as never,
        );

      await expect(run({ productName: 'Name' })).rejects.toThrow(/product code/);
      await expect(run({ supplierCode: 'Code' })).rejects.toThrow(/product name/);
      await expect(run({ supplierCode: 'Code', productName: 'Title' })).rejects.toThrow(
        /no column named "Title"/,
      );
      await expect(run({ supplierCode: 5, productName: 'Name' })).rejects.toThrow(/not valid/);
      await expect(
        service.run(file(HEADER + 'A1,Cable'), input({ mapping: 'nope' }), superAdmin as never),
      ).rejects.toThrow(/not valid/);
      expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
    });

    it('refuses an unknown source', async () => {
      await expect(
        service.run(file(HEADER + 'A1,Cable'), input({ source: 'EMAIL' }), superAdmin as never),
      ).rejects.toThrow(BadRequestException);
    });

    it('404s when the supplier does not exist or is not a vendor', async () => {
      mockPrisma.company.findUnique.mockResolvedValue({ id: 'c-1', type: 'CONTRACTOR' });

      await expect(
        service.run(file(HEADER + 'A1,Cable'), input(), superAdmin as never),
      ).rejects.toThrow(NotFoundException);
      expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
    });

    it('is refused for anyone but the super admin', async () => {
      await expect(
        service.run(file(HEADER + 'A1,Cable'), input(), companyAdmin as never),
      ).rejects.toThrow(ForbiddenException);
    });
  });

  describe('overview', () => {
    it("returns recent runs and each supplier's listing and unmatched counts", async () => {
      mockPrisma.supplierListingLoad.findMany.mockResolvedValue([
        {
          id: 'load-1',
          source: 'FILE',
          fileName: 'products.csv',
          rowCount: 3,
          createdCount: 1,
          updatedCount: 1,
          unchangedCount: 1,
          skippedCount: 0,
          unitNotRecognisedCount: 0,
          skippedRows: [],
          createdAt: NOW,
          supplier: { id: 'v-1', legalName: 'Uniquip' },
        },
      ]);
      mockPrisma.supplierListing.groupBy.mockImplementation(({ where }: { where?: unknown }) =>
        Promise.resolve(
          where
            ? [{ supplierId: 'v-1', _count: { _all: 4 } }]
            : [
                { supplierId: 'v-1', _count: { _all: 10 } },
                { supplierId: 'v-2', _count: { _all: 2 } },
              ],
        ),
      );
      mockPrisma.company.findMany.mockResolvedValue([
        { id: 'v-1', legalName: 'Uniquip' },
        { id: 'v-2', legalName: 'WAGO' },
      ]);

      const overview = await service.overview(superAdmin as never);

      expect(overview.loads).toHaveLength(1);
      expect(overview.loads[0]).toMatchObject({ id: 'load-1', created: 1, updated: 1 });
      expect(overview.suppliers).toEqual([
        { supplier: { id: 'v-1', name: 'Uniquip' }, listings: 10, unmatched: 4 },
        { supplier: { id: 'v-2', name: 'WAGO' }, listings: 2, unmatched: 0 },
      ]);
      expect(mockPrisma.supplierListingLoad.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 20 }),
      );
    });

    it('is refused for anyone but the super admin', async () => {
      await expect(service.overview(companyAdmin as never)).rejects.toThrow(ForbiddenException);
    });
  });
});
