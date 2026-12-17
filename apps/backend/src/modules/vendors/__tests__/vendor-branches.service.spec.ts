import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';

import { AuditAction } from '../../audit/audit.service';
import { VendorBranchesService } from '../vendor-branches.service';

const mockPrisma = {
  company: { findFirst: jest.fn() },
  companyVendorAssignment: { findUnique: jest.fn() },
  user: { count: jest.fn() },
  vendorBranch: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    deleteMany: jest.fn(),
  },
};
const mockAudit = { log: jest.fn() };

const buyer = {
  id: 'ca-1',
  email: 'ca@test.com',
  role: UserRole.COMPANY_ADMIN,
  companyId: 'comp-1',
};
const vendorUser = {
  id: 'vu-1',
  email: 'rep@vendor.com',
  role: UserRole.VENDOR,
  companyId: 'v-1',
};

const dto = {
  name: 'Brisbane',
  code: 'BNE',
  address: '1 Queen St, Brisbane',
  region: 'QLD',
  bankAccountName: 'VendorCo Brisbane',
  bankBsb: '064-000',
  bankAccountNumber: '12345678',
};

const row = (overrides = {}) => ({
  id: 'b-1',
  assignmentId: 'assign-1',
  ...dto,
  contacts: [
    {
      user: {
        id: 'rep-1',
        name: 'Rep One',
        email: 'rep1@vendor.com',
        phone: null,
        position: 'Counter',
        status: 'INVITED',
      },
    },
  ],
  createdAt: new Date('2026-12-14'),
  updatedAt: new Date('2026-12-14'),
  ...overrides,
});

describe('VendorBranchesService', () => {
  let service: VendorBranchesService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new VendorBranchesService(mockPrisma as never, mockAudit as never);
    mockPrisma.company.findFirst.mockResolvedValue({ id: 'v-1', legalName: 'VendorCo' });
    mockPrisma.companyVendorAssignment.findUnique.mockResolvedValue({ id: 'assign-1' });
  });

  describe('who may reach a vendor’s branches', () => {
    it('refuses a vendor user, before any lookup', async () => {
      await expect(service.listBranches('v-1', vendorUser as never)).rejects.toThrow(
        ForbiddenException,
      );
      expect(mockPrisma.company.findFirst).not.toHaveBeenCalled();
      expect(mockPrisma.vendorBranch.findMany).not.toHaveBeenCalled();
    });

    it('refuses a user with no company', async () => {
      await expect(
        service.listBranches('v-1', { ...buyer, companyId: null } as never),
      ).rejects.toThrow(ForbiddenException);
    });

    it('404s when the id is not a vendor', async () => {
      mockPrisma.company.findFirst.mockResolvedValue(null);
      await expect(service.listBranches('nope', buyer as never)).rejects.toThrow(NotFoundException);
    });

    it('refuses a contractor that does not hold this vendor', async () => {
      mockPrisma.companyVendorAssignment.findUnique.mockResolvedValue(null);
      await expect(service.listBranches('v-1', buyer as never)).rejects.toThrow(ForbiddenException);
      expect(mockPrisma.vendorBranch.findMany).not.toHaveBeenCalled();
    });

    it('looks the assignment up by the caller’s own company', async () => {
      mockPrisma.vendorBranch.findMany.mockResolvedValue([]);
      await service.listBranches('v-1', buyer as never);
      expect(mockPrisma.companyVendorAssignment.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { vendorId_contractorId: { vendorId: 'v-1', contractorId: 'comp-1' } },
        }),
      );
    });
  });

  describe('listBranches', () => {
    it('returns only the branches under the caller’s assignment, contacts flattened', async () => {
      mockPrisma.vendorBranch.findMany.mockResolvedValue([row()]);

      const result = await service.listBranches('v-1', buyer as never);

      expect(mockPrisma.vendorBranch.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { assignmentId: 'assign-1' } }),
      );
      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        id: 'b-1',
        code: 'BNE',
        bankBsb: '064-000',
        contacts: [{ id: 'rep-1', name: 'Rep One' }],
      });
      expect(result[0]).not.toHaveProperty('assignmentId');
    });
  });

  describe('createBranch', () => {
    it('creates the branch under the caller’s assignment and logs it', async () => {
      mockPrisma.user.count.mockResolvedValue(1);
      mockPrisma.vendorBranch.create.mockResolvedValue(row());

      const result = await service.createBranch(
        'v-1',
        { ...dto, contactIds: ['rep-1'] },
        buyer as never,
      );

      expect(mockPrisma.vendorBranch.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            assignmentId: 'assign-1',
            code: 'BNE',
            contacts: { create: [{ userId: 'rep-1' }] },
          }),
        }),
      );
      expect(result.id).toBe('b-1');
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.VENDOR_BRANCH_CREATED, targetId: 'b-1' }),
      );
    });

    it('stores missing optional fields as null', async () => {
      mockPrisma.vendorBranch.create.mockResolvedValue(row());
      await service.createBranch(
        'v-1',
        { name: 'Sydney', code: 'SYD', address: '2 George St' },
        buyer as never,
      );
      expect(mockPrisma.vendorBranch.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            region: null,
            bankAccountName: null,
            bankBsb: null,
            bankAccountNumber: null,
            contacts: { create: [] },
          }),
        }),
      );
    });

    it('refuses a contact who is not a rep of this vendor', async () => {
      mockPrisma.user.count.mockResolvedValue(1);

      await expect(
        service.createBranch('v-1', { ...dto, contactIds: ['rep-1', 'outsider'] }, buyer as never),
      ).rejects.toThrow(BadRequestException);

      expect(mockPrisma.user.count).toHaveBeenCalledWith({
        where: { id: { in: ['rep-1', 'outsider'] }, companyId: 'v-1', role: UserRole.VENDOR },
      });
      expect(mockPrisma.vendorBranch.create).not.toHaveBeenCalled();
    });

    it('409s when the company already has a branch of this vendor with that code', async () => {
      mockPrisma.vendorBranch.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }),
      );
      await expect(service.createBranch('v-1', dto, buyer as never)).rejects.toThrow(
        ConflictException,
      );
      expect(mockAudit.log).not.toHaveBeenCalled();
    });

    it('passes any other database error through', async () => {
      mockPrisma.vendorBranch.create.mockRejectedValue(new Error('boom'));
      await expect(service.createBranch('v-1', dto, buyer as never)).rejects.toThrow('boom');
    });
  });

  describe('updateBranch', () => {
    it('404s for a branch that is not under the caller’s assignment', async () => {
      mockPrisma.vendorBranch.findFirst.mockResolvedValue(null);

      await expect(
        service.updateBranch('v-1', 'other-company-branch', dto, buyer as never),
      ).rejects.toThrow(NotFoundException);

      expect(mockPrisma.vendorBranch.findFirst).toHaveBeenCalledWith({
        where: { id: 'other-company-branch', assignmentId: 'assign-1' },
      });
      expect(mockPrisma.vendorBranch.update).not.toHaveBeenCalled();
    });

    it('replaces the fields and the contact set', async () => {
      mockPrisma.vendorBranch.findFirst.mockResolvedValue(row());
      mockPrisma.user.count.mockResolvedValue(2);
      mockPrisma.vendorBranch.update.mockResolvedValue(row({ name: 'Brisbane North' }));

      await service.updateBranch(
        'v-1',
        'b-1',
        { ...dto, name: 'Brisbane North', contactIds: ['rep-1', 'rep-2'] },
        buyer as never,
      );

      expect(mockPrisma.vendorBranch.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'b-1' },
          data: expect.objectContaining({
            name: 'Brisbane North',
            contacts: { deleteMany: {}, create: [{ userId: 'rep-1' }, { userId: 'rep-2' }] },
          }),
        }),
      );
    });

    it('leaves the contacts alone when none are sent', async () => {
      mockPrisma.vendorBranch.findFirst.mockResolvedValue(row());
      mockPrisma.vendorBranch.update.mockResolvedValue(row());

      await service.updateBranch('v-1', 'b-1', dto, buyer as never);

      const { data } = mockPrisma.vendorBranch.update.mock.calls[0][0];
      expect(data).not.toHaveProperty('contacts');
      expect(mockPrisma.user.count).not.toHaveBeenCalled();
    });

    it('logs that payment details changed, without the account numbers', async () => {
      mockPrisma.vendorBranch.findFirst.mockResolvedValue(row());
      mockPrisma.vendorBranch.update.mockResolvedValue(row({ bankAccountNumber: '99999999' }));

      await service.updateBranch(
        'v-1',
        'b-1',
        { ...dto, bankAccountNumber: '99999999' },
        buyer as never,
      );

      const logged = mockAudit.log.mock.calls[0][0];
      expect(logged.action).toBe(AuditAction.VENDOR_BRANCH_UPDATED);
      expect(logged.metadata.paymentDetailsChanged).toBe(true);
      expect(JSON.stringify(logged)).not.toContain('99999999');
    });

    it('does not flag payment details when only the name changed', async () => {
      mockPrisma.vendorBranch.findFirst.mockResolvedValue(row());
      mockPrisma.vendorBranch.update.mockResolvedValue(row({ name: 'Renamed' }));

      await service.updateBranch('v-1', 'b-1', { ...dto, name: 'Renamed' }, buyer as never);

      expect(mockAudit.log.mock.calls[0][0].metadata.paymentDetailsChanged).toBe(false);
    });

    it('409s when the new code is taken', async () => {
      mockPrisma.vendorBranch.findFirst.mockResolvedValue(row());
      mockPrisma.vendorBranch.update.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' }),
      );
      await expect(service.updateBranch('v-1', 'b-1', dto, buyer as never)).rejects.toThrow(
        ConflictException,
      );
    });
  });

  describe('deleteBranch', () => {
    const unused = { _count: { rfqVendors: 0, purchaseOrders: 0 } };

    it('deletes only within the caller’s assignment', async () => {
      mockPrisma.vendorBranch.findFirst.mockResolvedValue(unused);

      await expect(service.deleteBranch('v-1', 'b-1', buyer as never)).resolves.toEqual({
        success: true,
      });

      expect(mockPrisma.vendorBranch.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'b-1', assignmentId: 'assign-1' } }),
      );
      expect(mockPrisma.vendorBranch.deleteMany).toHaveBeenCalledWith({
        where: { id: 'b-1', assignmentId: 'assign-1' },
      });
      expect(mockAudit.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: AuditAction.VENDOR_BRANCH_DELETED, targetId: 'b-1' }),
      );
    });

    it('404s, and logs nothing, for another company’s branch', async () => {
      mockPrisma.vendorBranch.findFirst.mockResolvedValue(null);

      await expect(service.deleteBranch('v-1', 'theirs', buyer as never)).rejects.toThrow(
        NotFoundException,
      );
      expect(mockPrisma.vendorBranch.deleteMany).not.toHaveBeenCalled();
      expect(mockAudit.log).not.toHaveBeenCalled();
    });

    it.each([
      ['an RFQ', { rfqVendors: 1, purchaseOrders: 0 }],
      ['a purchase order', { rfqVendors: 0, purchaseOrders: 2 }],
    ])('refuses to remove a branch named on %s', async (_what, counts) => {
      mockPrisma.vendorBranch.findFirst.mockResolvedValue({ _count: counts });

      await expect(service.deleteBranch('v-1', 'b-1', buyer as never)).rejects.toThrow(
        ConflictException,
      );
      expect(mockPrisma.vendorBranch.deleteMany).not.toHaveBeenCalled();
    });
  });
});
