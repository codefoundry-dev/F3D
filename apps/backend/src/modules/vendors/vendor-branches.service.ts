import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CompanyType, Prisma, UserRole } from '@prisma/client';

import { ERR } from '../../common/constants/error-messages.const';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService, AuditAction } from '../audit/audit.service';

import { CreateVendorBranchDto, UpdateVendorBranchDto } from './vendors.dto';

const BRANCH_INCLUDE = {
  contacts: {
    orderBy: { createdAt: 'asc' },
    select: {
      user: {
        select: { id: true, name: true, email: true, phone: true, position: true, status: true },
      },
    },
  },
} satisfies Prisma.VendorBranchInclude;

type BranchRow = Prisma.VendorBranchGetPayload<{ include: typeof BRANCH_INCLUDE }>;

function toBranch(row: BranchRow) {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    address: row.address,
    region: row.region,
    bankAccountName: row.bankAccountName,
    bankBsb: row.bankBsb,
    bankAccountNumber: row.bankAccountNumber,
    contacts: row.contacts.map((c) => c.user),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function branchFields(dto: CreateVendorBranchDto) {
  return {
    name: dto.name,
    code: dto.code,
    address: dto.address,
    region: dto.region ?? null,
    bankAccountName: dto.bankAccountName ?? null,
    bankBsb: dto.bankBsb ?? null,
    bankAccountNumber: dto.bankAccountNumber ?? null,
  };
}

/** A second branch with the same code under one assignment is a 409. */
function rethrowCodeConflict(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw new ConflictException(ERR.vendors.branchCodeInUse);
  }
  throw error;
}

export type VendorBranchView = ReturnType<typeof toBranch>;

/**
 * Vendor Branches (ADR-0022, FOR-417).
 *
 * A branch belongs to one contractor's relationship with a vendor: the
 * `CompanyVendorAssignment` row. Every read and write here starts from the
 * caller's OWN assignment and reaches a branch only through it, so a branch
 * id from another company is "not found", never "forbidden" (which would
 * confirm that it exists).
 */
@Injectable()
export class VendorBranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * The caller's own assignment to this vendor. 403 for a vendor user or a
   * user with no company, 404 when the id is not a vendor, 403 when the
   * caller's company does not hold this vendor.
   */
  private async ownAssignment(vendorCompanyId: string, user: AuthenticatedUser) {
    if (user.role === UserRole.VENDOR || !user.companyId) {
      throw new ForbiddenException(ERR.vendors.branchesNeedContractor);
    }

    const vendor = await this.prisma.company.findFirst({
      where: { id: vendorCompanyId, type: CompanyType.VENDOR },
      select: { id: true, legalName: true },
    });
    if (!vendor) {
      throw new NotFoundException(ERR.vendors.notFound);
    }

    const assignment = await this.prisma.companyVendorAssignment.findUnique({
      where: {
        vendorId_contractorId: { vendorId: vendorCompanyId, contractorId: user.companyId },
      },
      select: { id: true },
    });
    if (!assignment) {
      throw new ForbiddenException(ERR.vendors.accessDenied);
    }

    return { assignmentId: assignment.id, vendor };
  }

  /** Every id must be a rep (a VENDOR-role user) of this vendor company. */
  private async assertContactsAreReps(vendorCompanyId: string, contactIds: string[]) {
    if (contactIds.length === 0) return;
    const found = await this.prisma.user.count({
      where: { id: { in: contactIds }, companyId: vendorCompanyId, role: UserRole.VENDOR },
    });
    if (found !== contactIds.length) {
      throw new BadRequestException(ERR.vendors.branchContactNotRepresentative);
    }
  }

  async listBranches(vendorCompanyId: string, user: AuthenticatedUser) {
    const { assignmentId } = await this.ownAssignment(vendorCompanyId, user);

    const rows = await this.prisma.vendorBranch.findMany({
      where: { assignmentId },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      include: BRANCH_INCLUDE,
    });

    return rows.map(toBranch);
  }

  async createBranch(vendorCompanyId: string, dto: CreateVendorBranchDto, user: AuthenticatedUser) {
    const { assignmentId, vendor } = await this.ownAssignment(vendorCompanyId, user);
    const contactIds = dto.contactIds ?? [];
    await this.assertContactsAreReps(vendorCompanyId, contactIds);

    const row = await this.prisma.vendorBranch
      .create({
        data: {
          assignmentId,
          ...branchFields(dto),
          contacts: { create: contactIds.map((userId) => ({ userId })) },
        },
        include: BRANCH_INCLUDE,
      })
      .catch(rethrowCodeConflict);

    await this.auditService.log({
      action: AuditAction.VENDOR_BRANCH_CREATED,
      performedById: user.id,
      targetType: 'VendorBranch',
      targetId: row.id,
      targetLabel: `${vendor.legalName} / ${row.name}`,
      metadata: { vendorId: vendorCompanyId, code: row.code },
    });

    return toBranch(row);
  }

  async updateBranch(
    vendorCompanyId: string,
    branchId: string,
    dto: UpdateVendorBranchDto,
    user: AuthenticatedUser,
  ) {
    const { assignmentId, vendor } = await this.ownAssignment(vendorCompanyId, user);

    const existing = await this.prisma.vendorBranch.findFirst({
      where: { id: branchId, assignmentId },
    });
    if (!existing) {
      throw new NotFoundException(ERR.vendors.branchNotFound);
    }

    const contactIds = dto.contactIds;
    if (contactIds) await this.assertContactsAreReps(vendorCompanyId, contactIds);

    const fields = branchFields(dto);
    const row = await this.prisma.vendorBranch
      .update({
        where: { id: branchId },
        data: {
          ...fields,
          ...(contactIds && {
            contacts: { deleteMany: {}, create: contactIds.map((userId) => ({ userId })) },
          }),
        },
        include: BRANCH_INCLUDE,
      })
      .catch(rethrowCodeConflict);

    // Record that payment details changed, not the account numbers themselves:
    // altered bank details are how invoice fraud is done, so the change must be
    // traceable to a person, and the audit log is read by more people than the
    // branch is.
    const paymentDetailsChanged =
      existing.bankAccountName !== fields.bankAccountName ||
      existing.bankBsb !== fields.bankBsb ||
      existing.bankAccountNumber !== fields.bankAccountNumber;

    await this.auditService.log({
      action: AuditAction.VENDOR_BRANCH_UPDATED,
      performedById: user.id,
      targetType: 'VendorBranch',
      targetId: row.id,
      targetLabel: `${vendor.legalName} / ${row.name}`,
      metadata: { vendorId: vendorCompanyId, code: row.code, paymentDetailsChanged },
    });

    return toBranch(row);
  }

  async deleteBranch(vendorCompanyId: string, branchId: string, user: AuthenticatedUser) {
    const { assignmentId, vendor } = await this.ownAssignment(vendorCompanyId, user);

    // Scoped lookup: a branch id under another company's assignment matches
    // nothing.
    const branch = await this.prisma.vendorBranch.findFirst({
      where: { id: branchId, assignmentId },
      select: { _count: { select: { rfqVendors: true, purchaseOrders: true } } },
    });
    if (!branch) {
      throw new NotFoundException(ERR.vendors.branchNotFound);
    }

    // An RFQ or PO that names the branch keeps naming it: its emails, PDF and
    // invoices show the branch, so the branch cannot disappear under them.
    if (branch._count.rfqVendors > 0 || branch._count.purchaseOrders > 0) {
      throw new ConflictException(ERR.vendors.branchInUse);
    }

    await this.prisma.vendorBranch.deleteMany({ where: { id: branchId, assignmentId } });

    await this.auditService.log({
      action: AuditAction.VENDOR_BRANCH_DELETED,
      performedById: user.id,
      targetType: 'VendorBranch',
      targetId: branchId,
      targetLabel: vendor.legalName,
      metadata: { vendorId: vendorCompanyId },
    });

    return { success: true };
  }
}
