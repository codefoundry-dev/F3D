import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import {
  IMPORT_MAX_ROWS,
  SupplierDirectoryImportService,
} from '../supplier-directory-import.service';

const tx = {
  company: { createMany: jest.fn() },
  companyVendorAssignment: { createMany: jest.fn() },
  vendorBranch: { createMany: jest.fn() },
  user: { createMany: jest.fn() },
  vendorBranchContact: { createMany: jest.fn() },
};

const mockPrisma = {
  $transaction: jest.fn(),
  companyVendorAssignment: { findMany: jest.fn() },
  company: { findMany: jest.fn() },
  user: { findMany: jest.fn() },
};
const mockAudit = { log: jest.fn() };
const mockGemini = { isConfigured: jest.fn(), generate: jest.fn() };

const admin = { id: 'u-1', email: 'admin@testco.test', role: 'COMPANY_ADMIN', companyId: 'c-1' };
const vendorUser = { id: 'u-9', email: 'rep@rexel.test', role: 'VENDOR', companyId: 'v-rexel' };

const HEADER = 'Supplier,Supplier Email,Branch,Branch Code,Branch Address,Contact,Contact Email\n';
const MAPPING = JSON.stringify({
  vendorName: 'Supplier',
  vendorEmail: 'Supplier Email',
  branchName: 'Branch',
  branchCode: 'Branch Code',
  branchAddress: 'Branch Address',
  contactName: 'Contact',
  contactEmail: 'Contact Email',
});
const file = (text: string, originalname = 'suppliers.csv') => ({
  buffer: Buffer.from(text),
  originalname,
});

const rexelAssignment = {
  id: 'a-rexel',
  vendorId: 'v-rexel',
  vendor: {
    legalName: 'Rexel',
    tradeName: null,
    contactEmail: 'sales@rexel.test',
    contactPhone: null,
  },
  branches: [{ id: 'b-bne', code: 'BNE', name: 'Brisbane', address: '1 Main St', region: null }],
};

describe('SupplierDirectoryImportService', () => {
  let service: SupplierDirectoryImportService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new SupplierDirectoryImportService(
      mockPrisma as never,
      mockAudit as never,
      mockGemini as never,
    );
    mockPrisma.companyVendorAssignment.findMany.mockResolvedValue([]);
    mockPrisma.company.findMany.mockResolvedValue([]);
    mockPrisma.user.findMany.mockResolvedValue([]);
    mockPrisma.$transaction.mockImplementation((work: (client: typeof tx) => Promise<void>) =>
      work(tx),
    );
    mockGemini.isConfigured.mockReturnValue(false);
  });

  describe('preview', () => {
    it('returns the columns, sample rows and a mapping from the header labels', async () => {
      const result = await service.preview(
        file(`${HEADER}CNW,accounts@cnw.test,Brisbane,BNE,1 Main St,Dana Lee,dana@cnw.test\n`),
        admin as never,
      );
      expect(result).toMatchObject({
        fileName: 'suppliers.csv',
        rowCount: 1,
        suggestedBy: 'HEADERS',
        sampleRows: [
          ['CNW', 'accounts@cnw.test', 'Brisbane', 'BNE', '1 Main St', 'Dana Lee', 'dana@cnw.test'],
        ],
      });
      expect(result.suggestedMapping).toMatchObject({
        vendorName: 'Supplier',
        branchCode: 'Branch Code',
        contactEmail: 'Contact Email',
      });
      expect(mockGemini.generate).not.toHaveBeenCalled();
    });

    it('uses the model’s mapping and fills what it left out from the header labels', async () => {
      mockGemini.isConfigured.mockReturnValue(true);
      // Vendedor = column 0. The model leaves the rest out.
      mockGemini.generate.mockResolvedValue({ text: '```json\n{"vendorName":0}\n```' });
      const result = await service.preview(
        file('Vendedor,Contact Email,Contact\nCNW,dana@cnw.test,Dana\n'),
        admin as never,
      );
      expect(result.suggestedBy).toBe('AI');
      expect(result.suggestedMapping).toMatchObject({
        vendorName: 'Vendedor',
        contactEmail: 'Contact Email',
        contactName: 'Contact',
      });
      // The sample the model sees has the mailbox name masked.
      const prompt = mockGemini.generate.mock.calls[0][0].prompt as string;
      expect(prompt).toContain('x@cnw.test');
      expect(prompt).not.toContain('dana@');
    });

    it.each([
      ['fails', () => Promise.reject(new Error('quota'))],
      ['answers with something unreadable', () => Promise.resolve({ text: 'sorry' })],
      ['maps nothing', () => Promise.resolve({ text: '{"vendorName":-1}' })],
    ])('falls back to the header labels when the model %s', async (_label, answer) => {
      mockGemini.isConfigured.mockReturnValue(true);
      mockGemini.generate.mockImplementation(answer);
      const result = await service.preview(file(`${HEADER}CNW,,,,,,\n`), admin as never);
      expect(result.suggestedBy).toBe('HEADERS');
      expect(result.suggestedMapping.vendorName).toBe('Supplier');
    });

    it('rejects a missing, unreadable, empty or oversized file', async () => {
      await expect(service.preview(undefined, admin as never)).rejects.toThrow(BadRequestException);
      await expect(service.preview(file(''), admin as never)).rejects.toThrow(BadRequestException);
      await expect(service.preview(file(HEADER), admin as never)).rejects.toThrow(
        'This file has no rows under its header',
      );
      const big = `Supplier\n${'CNW\n'.repeat(IMPORT_MAX_ROWS + 1)}`;
      await expect(service.preview(file(big), admin as never)).rejects.toThrow(
        /more than 5000 rows/,
      );
    });

    it('is refused for a vendor user and for a user with no company', async () => {
      await expect(service.preview(file(HEADER), vendorUser as never)).rejects.toThrow(
        ForbiddenException,
      );
      await expect(
        service.review(file(HEADER), MAPPING, { ...admin, companyId: null } as never),
      ).rejects.toThrow(ForbiddenException);
      await expect(service.run(file(HEADER), MAPPING, vendorUser as never)).rejects.toThrow(
        ForbiddenException,
      );
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('review', () => {
    it('shows what would be created and saves nothing', async () => {
      const result = await service.review(
        file(
          `${HEADER}CNW,accounts@cnw.test,Brisbane,BNE,1 Main St,Dana Lee,dana@cnw.test\n` +
            `,,,,,Nobody,nobody@x.test\n`,
        ),
        MAPPING,
        admin as never,
      );

      expect(result.saved).toBe(false);
      expect(result.counts).toMatchObject({
        vendorsCreated: 1,
        branchesCreated: 1,
        contactsCreated: 1,
        rowsImported: 1,
        rowsSkipped: 1,
      });
      expect(result.vendors[0]).toMatchObject({ action: 'CREATE', name: 'CNW', vendorId: null });
      expect(result.skippedRows).toEqual([
        { row: 3, vendorName: null, reasons: ['NO_VENDOR_NAME'] },
      ]);
      expect(mockPrisma.$transaction).not.toHaveBeenCalled();
      expect(mockAudit.log).not.toHaveBeenCalled();
    });

    it('looks only at the importing company’s own vendors', async () => {
      await service.review(file(`${HEADER}CNW,,,,,,\n`), MAPPING, admin as never);
      expect(mockPrisma.companyVendorAssignment.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { contractorId: 'c-1' } }),
      );
    });

    it('rejects a mapping that is unreadable, has no supplier name, or names a wrong column', async () => {
      const csv = file(`${HEADER}CNW,,,,,,\n`);
      await expect(service.review(csv, 'nope', admin as never)).rejects.toThrow(
        'The column mapping could not be read',
      );
      await expect(service.review(csv, '{}', admin as never)).rejects.toThrow(
        'Choose the column that holds the supplier name',
      );
      await expect(
        service.review(csv, '{"vendorName":"Supplier","branchCode":"Nope"}', admin as never),
      ).rejects.toThrow('The file has no column named "Nope"');
      await expect(
        service.review(csv, '{"vendorName":"Supplier","contactName":"Supplier"}', admin as never),
      ).rejects.toThrow('The column "Supplier" is chosen for more than one field');
    });
  });

  describe('run', () => {
    it('creates the vendor, the company’s link to it, the branch and a contact-only rep', async () => {
      const result = await service.run(
        file(`${HEADER}CNW,accounts@cnw.test,Brisbane,BNE,1 Main St,Dana Lee,Dana@CNW.test\n`),
        MAPPING,
        admin as never,
      );
      expect(result.saved).toBe(true);

      const [company] = tx.company.createMany.mock.calls[0][0].data;
      expect(company).toMatchObject({
        type: 'VENDOR',
        legalName: 'CNW',
        contactEmail: 'accounts@cnw.test',
        status: 'ACTIVE',
      });

      const [assignment] = tx.companyVendorAssignment.createMany.mock.calls[0][0].data;
      expect(assignment).toMatchObject({ vendorId: company.id, contractorId: 'c-1' });

      const [branch] = tx.vendorBranch.createMany.mock.calls[0][0].data;
      expect(branch).toMatchObject({
        assignmentId: assignment.id,
        name: 'Brisbane',
        code: 'BNE',
        address: '1 Main St',
      });
      // Payment details are never read from a file.
      expect(branch).not.toHaveProperty('bankAccountNumber');

      const [rep] = tx.user.createMany.mock.calls[0][0].data;
      expect(rep).toMatchObject({
        name: 'Dana Lee',
        email: 'dana@cnw.test',
        role: 'VENDOR',
        status: 'INVITED',
        companyId: company.id,
        invitedByUserId: 'u-1',
      });
      // Contact-only: no token, so no invitation exists to be sent or accepted.
      expect(rep).not.toHaveProperty('invitationToken');
      expect(rep).not.toHaveProperty('invitationTokenExpiresAt');

      expect(tx.vendorBranchContact.createMany).toHaveBeenCalledWith({
        data: [{ branchId: branch.id, userId: rep.id }],
        skipDuplicates: true,
      });

      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'VENDOR_DIRECTORY_IMPORTED',
          performedById: 'u-1',
          targetId: 'c-1',
          targetLabel: 'suppliers.csv',
          metadata: expect.objectContaining({ vendorsCreated: 1, contactsCreated: 1, fileRows: 1 }),
        }),
      );
    });

    it('adds to a vendor the company already has and creates no second vendor', async () => {
      mockPrisma.companyVendorAssignment.findMany.mockResolvedValue([rexelAssignment]);
      mockPrisma.company.findMany.mockResolvedValue([
        { id: 'v-rexel', legalName: 'Rexel', contactEmail: 'sales@rexel.test', contactPhone: null },
      ]);
      mockPrisma.user.findMany.mockResolvedValue([
        {
          id: 'u-sam',
          email: 'sam@rexel.test',
          name: 'Sam Roy',
          phone: null,
          position: '',
          role: 'VENDOR',
          companyId: 'v-rexel',
        },
      ]);

      const result = await service.run(
        file(
          `${HEADER}Rexel,SALES@rexel.test,Brisbane,BNE,1 Main St,Sam Roy,sam@rexel.test\n` +
            `Rexel,,Sydney,SYD,2 High St,Kim Poe,kim@rexel.test\n`,
        ),
        MAPPING,
        admin as never,
      );

      expect(result.counts).toMatchObject({
        vendorsCreated: 0,
        vendorsExisting: 1,
        branchesCreated: 1,
        branchesExisting: 1,
        contactsCreated: 1,
        contactsExisting: 1,
      });
      expect(tx.company.createMany).not.toHaveBeenCalled();
      expect(tx.companyVendorAssignment.createMany).not.toHaveBeenCalled();

      const newBranches = tx.vendorBranch.createMany.mock.calls[0][0].data;
      expect(newBranches).toEqual([
        expect.objectContaining({ assignmentId: 'a-rexel', code: 'SYD', name: 'Sydney' }),
      ]);
      const newReps = tx.user.createMany.mock.calls[0][0].data;
      expect(newReps).toEqual([
        expect.objectContaining({ email: 'kim@rexel.test', companyId: 'v-rexel' }),
      ]);
      // The existing rep is assigned to the existing branch; neither is rewritten.
      expect(tx.vendorBranchContact.createMany.mock.calls[0][0].data).toEqual([
        { branchId: 'b-bne', userId: 'u-sam' },
        { branchId: newBranches[0].id, userId: newReps[0].id },
      ]);
    });

    it('links a vendor already on the platform without changing its record', async () => {
      mockPrisma.company.findMany.mockResolvedValue([
        {
          id: 'v-wago',
          legalName: 'WAGO Pty Ltd',
          contactEmail: 'info@wago.test',
          contactPhone: null,
        },
      ]);
      const result = await service.run(
        file(`${HEADER}Wago,info@wago.test,,,,,\n`),
        MAPPING,
        admin as never,
      );
      expect(result.counts).toMatchObject({ vendorsAdded: 1, vendorsCreated: 0 });
      expect(tx.company.createMany).not.toHaveBeenCalled();
      expect(tx.companyVendorAssignment.createMany.mock.calls[0][0].data).toEqual([
        expect.objectContaining({ vendorId: 'v-wago', contractorId: 'c-1' }),
      ]);
    });

    it('imports the valid rows when other rows have errors', async () => {
      const result = await service.run(
        file(`${HEADER}CNW,,,,,,\nWago,not-an-email,,,,,\n`),
        MAPPING,
        admin as never,
      );
      expect(tx.company.createMany.mock.calls[0][0].data).toHaveLength(1);
      expect(result.skippedRows).toEqual([
        { row: 3, vendorName: 'Wago', reasons: ['VENDOR_EMAIL_INVALID'] },
      ]);
    });

    it('saves nothing and says so when the vendors changed during the save', async () => {
      mockPrisma.$transaction.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      );
      await expect(
        service.run(file(`${HEADER}CNW,,,,,,\n`), MAPPING, admin as never),
      ).rejects.toThrow(ConflictException);
      expect(mockAudit.log).not.toHaveBeenCalled();
    });
  });
});
