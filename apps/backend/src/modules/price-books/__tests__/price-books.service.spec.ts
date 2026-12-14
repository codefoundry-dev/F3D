import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { CompanyType, Prisma, UserRole } from '@prisma/client';

import { PriceBooksService } from '../price-books.service';

const mockPrisma = {
  companyVendorAssignment: { findUnique: jest.fn() },
  priceBook: { findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn() },
  priceBookImport: {
    create: jest.fn(),
    update: jest.fn(),
    findFirst: jest.fn(),
    groupBy: jest.fn(),
  },
  $queryRaw: jest.fn(),
  $transaction: jest.fn(),
};

const buyer = {
  id: 'po-1',
  email: 'po@buyer.com',
  role: UserRole.PROCUREMENT_OFFICER,
  companyId: 'comp-1',
};
const vendorUser = { id: 'vu-1', email: 'rep@vendor.com', role: UserRole.VENDOR, companyId: 'v-1' };
const superAdmin = { id: 'sa-1', email: 'sa@ft.com', role: UserRole.SUPER_ADMIN, companyId: null };

const BOOK_ID = '6f1c1a4e-0000-4000-8000-000000000001';
const csv = (text: string) => ({ buffer: Buffer.from(text), originalname: 'prices.csv' });
const mapping = (m: Record<string, string | null> = {}) =>
  JSON.stringify({ supplierCode: 'Code', price: 'Price', unit: 'UOM', ...m });

const book = (overrides = {}) => ({
  id: BOOK_ID,
  companyId: 'comp-1',
  vendorId: 'v-1',
  branchId: null,
  createdAt: new Date('2026-12-14'),
  updatedAt: new Date('2026-12-14'),
  vendor: { id: 'v-1', legalName: 'Sparky Direct' },
  branch: null,
  ...overrides,
});

const importRecord = (overrides = {}) => ({
  id: 'imp-1',
  priceBookId: BOOK_ID,
  fileName: 'prices.csv',
  rowCount: 0,
  matchedCount: 0,
  unmatchedCount: 0,
  createdCount: 0,
  updatedCount: 0,
  unchangedCount: 0,
  skippedCount: 0,
  unitNotRecognisedCount: 0,
  skippedRows: [],
  createdById: 'po-1',
  createdAt: new Date('2026-12-14T10:00:00Z'),
  ...overrides,
});

/** The SQL text of the n-th $queryRaw call, whitespace collapsed. */
const sqlOf = (n: number) =>
  (mockPrisma.$queryRaw.mock.calls[n][0] as Prisma.Sql).sql.replace(/\s+/g, ' ');
const valuesOf = (n: number) => (mockPrisma.$queryRaw.mock.calls[n][0] as Prisma.Sql).values;

describe('PriceBooksService', () => {
  let service: PriceBooksService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new PriceBooksService(mockPrisma as never);
    mockPrisma.companyVendorAssignment.findUnique.mockResolvedValue({
      vendor: { type: CompanyType.VENDOR },
      branches: [],
    });
    mockPrisma.priceBook.findFirst.mockResolvedValue(null);
    mockPrisma.priceBook.create.mockResolvedValue({ id: BOOK_ID });
    // The update returns the created record with the write counts filled in.
    let created = importRecord();
    mockPrisma.priceBookImport.create.mockImplementation(({ data }) => {
      created = importRecord(data);
      return Promise.resolve(created);
    });
    mockPrisma.priceBookImport.update.mockImplementation(({ data }) => ({ ...created, ...data }));
    mockPrisma.priceBook.update.mockReturnValue({});
    mockPrisma.$transaction.mockImplementation((ops: unknown[]) => Promise.all(ops));
  });

  describe('who may use Price Books', () => {
    it.each([
      ['a vendor user', vendorUser],
      ['a user with no company (super admin)', superAdmin],
    ])('refuses %s', async (_label, user) => {
      await expect(service.list(user as never)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.get(BOOK_ID, user as never)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(
        service.importFile(
          csv('Code,Price\nA,1'),
          { vendorId: 'v-1', branchId: '', mapping: mapping() },
          user as never,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(mockPrisma.priceBook.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('company isolation', () => {
    it("reads a book only through the caller's own company", async () => {
      mockPrisma.priceBook.findFirst.mockResolvedValue(null);
      await expect(service.get(BOOK_ID, buyer as never)).rejects.toBeInstanceOf(NotFoundException);
      expect(mockPrisma.priceBook.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: BOOK_ID, companyId: 'comp-1' } }),
      );
    });

    it("answers another company's book id on the rows route with 404, before any row is read", async () => {
      mockPrisma.priceBook.findFirst.mockResolvedValue(null);
      await expect(service.rows(BOOK_ID, {}, buyer as never)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
    });

    it("lists only the caller's company's books", async () => {
      mockPrisma.priceBook.findMany.mockResolvedValue([]);
      await expect(service.list(buyer as never)).resolves.toEqual([]);
      expect(mockPrisma.priceBook.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { companyId: 'comp-1' } }),
      );
    });
  });

  describe('vendor and branch', () => {
    const run = (input: { vendorId?: string; branchId?: string }) =>
      service.importFile(
        csv('Code,Price\nA,1'),
        { vendorId: 'v-1', branchId: '', mapping: mapping({ unit: null }), ...input },
        buyer as never,
      );

    it("refuses a vendor that is not in the company's vendor list", async () => {
      mockPrisma.companyVendorAssignment.findUnique.mockResolvedValue(null);
      await expect(run({})).rejects.toBeInstanceOf(BadRequestException);
      expect(mockPrisma.companyVendorAssignment.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { vendorId_contractorId: { vendorId: 'v-1', contractorId: 'comp-1' } },
        }),
      );
      expect(mockPrisma.priceBook.create).not.toHaveBeenCalled();
    });

    it('asks for a branch when the company has recorded branches of the vendor', async () => {
      mockPrisma.companyVendorAssignment.findUnique.mockResolvedValue({
        vendor: { type: CompanyType.VENDOR },
        branches: [{ id: 'br-1' }],
      });
      await expect(run({})).rejects.toThrow(/branch/i);
    });

    it("refuses a branch that is not one of the company's own branches of the vendor", async () => {
      mockPrisma.companyVendorAssignment.findUnique.mockResolvedValue({
        vendor: { type: CompanyType.VENDOR },
        branches: [{ id: 'br-1' }],
      });
      await expect(run({ branchId: 'br-other-company' })).rejects.toBeInstanceOf(NotFoundException);
    });

    it('files the prices under the chosen branch', async () => {
      mockPrisma.companyVendorAssignment.findUnique.mockResolvedValue({
        vendor: { type: CompanyType.VENDOR },
        branches: [{ id: 'br-1' }],
      });
      mockPrisma.$queryRaw.mockResolvedValueOnce([{ matched: 0n }]).mockResolvedValueOnce([]);
      await run({ branchId: 'br-1' });
      expect(mockPrisma.priceBook.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { companyId: 'comp-1', vendorId: 'v-1', branchId: 'br-1' },
        }),
      );
    });
  });

  describe('mapping', () => {
    it.each([
      ['the code column', { supplierCode: null }],
      ['the price column', { price: null }],
    ])('needs %s', async (_label, m) => {
      await expect(
        service.importFile(
          csv('Code,Price\nA,1'),
          { vendorId: 'v-1', branchId: '', mapping: mapping(m) },
          buyer as never,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('refuses a column the file does not have', async () => {
      await expect(
        service.importFile(
          csv('Code,Price\nA,1'),
          { vendorId: 'v-1', branchId: '', mapping: mapping({ unit: 'Unit of sale' }) },
          buyer as never,
        ),
      ).rejects.toThrow(/Unit of sale/);
    });

    it('refuses a mapping that is not JSON', async () => {
      await expect(
        service.importFile(
          csv('Code,Price\nA,1'),
          { vendorId: 'v-1', branchId: '', mapping: '{' },
          buyer as never,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('import', () => {
    const file = csv(
      [
        'Code,Price,UOM',
        'A1,10.50,each', // matched
        'B2,$2.00,drum', // unmatched
        ',5,each', // no code
        'C3,,each', // no price
        'D4,POA,each', // not a price
        'A1,11,each', // repeated code
        'E5,3,furlong', // unit not in the list: imported without one
      ].join('\n'),
    );

    beforeEach(() => {
      mockPrisma.$queryRaw
        .mockResolvedValueOnce([{ matched: 1n }]) // countMatched
        .mockResolvedValueOnce([{ inserted: true }, { inserted: true }, { inserted: false }]); // upsert
    });

    it('creates the book on its first import, holds unmatched rows, and reports the counts', async () => {
      const report = await service.importFile(
        file,
        { vendorId: 'v-1', branchId: '', mapping: mapping() },
        buyer as never,
      );

      expect(mockPrisma.priceBook.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: { companyId: 'comp-1', vendorId: 'v-1', branchId: null } }),
      );
      expect(report).toEqual(
        expect.objectContaining({
          priceBookId: BOOK_ID,
          rowCount: 7,
          matched: 1,
          unmatched: 2,
          created: 2,
          updated: 1,
          unchanged: 0,
          skipped: 4,
          unitNotRecognised: 1,
        }),
      );
      expect(report.skippedRows).toEqual([
        { row: 4, supplierCode: null, reason: 'NO_CODE' },
        { row: 5, supplierCode: 'C3', reason: 'NO_PRICE' },
        { row: 6, supplierCode: 'D4', reason: 'INVALID_PRICE' },
        { row: 7, supplierCode: 'A1', reason: 'DUPLICATE_CODE' },
      ]);
    });

    it('matches through the vendor’s Supplier Listings that are attached to an item', async () => {
      await service.importFile(
        file,
        { vendorId: 'v-1', branchId: '', mapping: mapping() },
        buyer as never,
      );
      expect(sqlOf(0)).toContain('FROM supplier_listings');
      expect(sqlOf(0)).toContain('material_id IS NOT NULL');
      expect(valuesOf(0)).toEqual(['v-1', ['A1', 'B2', 'E5']]);
    });

    it('writes every valid row, unit codes normalised, and never creates an item or a listing', async () => {
      await service.importFile(
        file,
        { vendorId: 'v-1', branchId: '', mapping: mapping() },
        buyer as never,
      );
      const sql = sqlOf(1);
      expect(sql).toContain('INSERT INTO price_book_rows');
      expect(sql).toContain('ON CONFLICT (price_book_id, supplier_code) DO UPDATE');
      expect(sql).not.toMatch(/materials|supplier_listings/);
      expect(valuesOf(1)).toEqual([
        BOOK_ID,
        'imp-1',
        ['A1', 'B2', 'E5'],
        ['10.50', '2.00', '3'],
        ['ea', 'drum', ''],
      ]);
    });

    it('adds to the existing book on a later import', async () => {
      mockPrisma.priceBook.findFirst.mockResolvedValue({ id: BOOK_ID });
      await service.importFile(
        file,
        { vendorId: 'v-1', branchId: '', mapping: mapping() },
        buyer as never,
      );
      expect(mockPrisma.priceBook.create).not.toHaveBeenCalled();
    });

    it('uses the other request’s book when two first imports race', async () => {
      mockPrisma.priceBook.findFirst
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ id: BOOK_ID });
      mockPrisma.priceBook.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }),
      );
      const report = await service.importFile(
        file,
        { vendorId: 'v-1', branchId: '', mapping: mapping() },
        buyer as never,
      );
      expect(report.priceBookId).toBe(BOOK_ID);
    });
  });

  describe('rows', () => {
    beforeEach(() => {
      mockPrisma.priceBook.findFirst.mockResolvedValue(book());
      mockPrisma.priceBookImport.groupBy.mockResolvedValue([]);
    });

    it('lists unmatched rows with no item, and the counts of each view', async () => {
      mockPrisma.$queryRaw
        .mockResolvedValueOnce([
          {
            id: 'r-1',
            supplier_code: 'B2',
            price: '2.0000',
            unit: 'drum',
            updated_at: new Date('2026-12-14T10:00:00Z'),
            material_id: null,
            internal_id: null,
            name: null,
          },
        ])
        .mockResolvedValueOnce([{ total: 1n }])
        .mockResolvedValueOnce([{ id: BOOK_ID, total: 3n, matched: 2n }]);

      const result = await service.rows(BOOK_ID, { view: 'UNMATCHED' }, buyer as never);

      expect(sqlOf(0)).toContain('m.id IS NULL');
      expect(sqlOf(0)).toContain('sl.supplier_id = ?');
      expect(valuesOf(0)).toEqual(expect.arrayContaining(['v-1', BOOK_ID]));
      expect(result.items).toEqual([
        {
          id: 'r-1',
          supplierCode: 'B2',
          price: '2.00',
          unit: 'drum',
          item: null,
          updatedAt: '2026-12-14T10:00:00.000Z',
        },
      ]);
      expect(result.counts).toEqual({ ALL: 3, MATCHED: 2, UNMATCHED: 1 });
      expect(result.meta).toEqual({ page: 1, limit: 25, total: 1, totalPages: 1 });
    });

    it('shows the Internal ID and name of a matched row, and searches them with wildcards escaped', async () => {
      mockPrisma.$queryRaw
        .mockResolvedValueOnce([
          {
            id: 'r-2',
            supplier_code: 'A1',
            price: '10.5000',
            unit: 'ea',
            updated_at: new Date('2026-12-14T10:00:00Z'),
            material_id: 'm-1',
            internal_id: 'FT-100',
            name: '2.5mm TPS cable',
          },
        ])
        .mockResolvedValueOnce([{ total: 1n }])
        .mockResolvedValueOnce([{ id: BOOK_ID, total: 1n, matched: 1n }]);

      const result = await service.rows(
        BOOK_ID,
        { view: 'MATCHED', search: '100%' },
        buyer as never,
      );

      expect(sqlOf(0)).toContain('m.id IS NOT NULL');
      expect(valuesOf(0)).toContain('%100\\%%');
      expect(result.items[0]).toEqual(
        expect.objectContaining({
          price: '10.50',
          item: { id: 'm-1', internalId: 'FT-100', name: '2.5mm TPS cable' },
        }),
      );
    });
  });

  describe('preview', () => {
    it('reads the columns and suggests a mapping without saving anything', () => {
      const preview = service.previewFile(
        csv('Stock Code,Net Price,UOM\nA1,1,each\n'),
        buyer as never,
      );
      expect(preview).toEqual({
        fileName: 'prices.csv',
        headers: ['Stock Code', 'Net Price', 'UOM'],
        sampleRows: [['A1', '1', 'each']],
        rowCount: 1,
        suggestedMapping: { supplierCode: 'Stock Code', price: 'Net Price', unit: 'UOM' },
      });
      expect(mockPrisma.priceBook.create).not.toHaveBeenCalled();
    });

    it('refuses an empty upload and a file that is not CSV', () => {
      expect(() => service.previewFile(undefined, buyer as never)).toThrow(BadRequestException);
      expect(() =>
        service.previewFile(
          { buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04]), originalname: 'x.xlsx' },
          buyer as never,
        ),
      ).toThrow(/CSV/);
    });
  });
});
