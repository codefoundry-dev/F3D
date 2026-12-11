import {
  type SupplierListingDto,
  type SupplierListingMatchDto,
  CreateSupplierListingDto,
  UpdateSupplierListingDto,
} from '@forethread/shared-types';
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

const SUPPLIER_SELECT = { id: true, legalName: true } as const;

type ListingWithSupplier = Prisma.SupplierListingGetPayload<{
  include: { supplier: { select: typeof SUPPLIER_SELECT } };
}>;

/**
 * Supplier Listings (FOR-410, ADR-0021): one supplier's own record of a
 * Catalogue Item. A Master Catalogue item has many, at most one per supplier,
 * and a supplier's code belongs to one listing. The super admin curates them.
 */
@Injectable()
export class SupplierListingsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(materialId: string, user: AuthenticatedUser): Promise<SupplierListingDto[]> {
    assertSuperAdmin(user);
    await this.loadMaterial(materialId);

    const listings = await this.prisma.supplierListing.findMany({
      where: { materialId },
      include: { supplier: { select: SUPPLIER_SELECT } },
      orderBy: [{ supplier: { legalName: 'asc' } }, { id: 'asc' }],
    });
    return listings.map(toDto);
  }

  async create(
    materialId: string,
    dto: CreateSupplierListingDto,
    user: AuthenticatedUser,
  ): Promise<SupplierListingDto> {
    assertSuperAdmin(user);
    const material = await this.loadMaterial(materialId);
    if (material.companyId !== null) {
      throw new BadRequestException(ERR.materials.supplierListingMasterOnly);
    }

    const supplier = await this.prisma.company.findUnique({
      where: { id: dto.supplierId },
      select: { id: true, type: true },
    });
    if (supplier?.type !== CompanyType.VENDOR) {
      throw new NotFoundException(ERR.materials.supplierNotFound);
    }

    const supplierCode = requireCode(dto.supplierCode);

    const existing = await this.prisma.supplierListing.findUnique({
      where: { materialId_supplierId: { materialId, supplierId: supplier.id } },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(ERR.materials.supplierListingExists);
    }
    await this.assertCodeFree(supplier.id, supplierCode);

    try {
      const created = await this.prisma.supplierListing.create({
        data: {
          materialId,
          supplierId: supplier.id,
          supplierCode,
          productName: nullableTrim(dto.productName),
          sellingUnit: nullableTrim(dto.sellingUnit),
          createdById: user.id,
        },
        include: { supplier: { select: SUPPLIER_SELECT } },
      });
      return toDto(created);
    } catch (err) {
      // Two requests raced past the checks above.
      if (isUniqueViolation(err)) {
        throw new ConflictException(ERR.materials.supplierListingExists);
      }
      throw err;
    }
  }

  async update(
    materialId: string,
    listingId: string,
    dto: UpdateSupplierListingDto,
    user: AuthenticatedUser,
  ): Promise<SupplierListingDto> {
    assertSuperAdmin(user);
    const listing = await this.loadListing(materialId, listingId);

    const data: Prisma.SupplierListingUpdateInput = {};
    if (dto.supplierCode !== undefined) {
      const supplierCode = requireCode(dto.supplierCode);
      if (supplierCode !== listing.supplierCode) {
        await this.assertCodeFree(listing.supplierId, supplierCode, listing.id);
      }
      data.supplierCode = supplierCode;
    }
    if (dto.productName !== undefined) data.productName = nullableTrim(dto.productName);
    if (dto.sellingUnit !== undefined) data.sellingUnit = nullableTrim(dto.sellingUnit);

    try {
      const updated = await this.prisma.supplierListing.update({
        where: { id: listing.id },
        data,
        include: { supplier: { select: SUPPLIER_SELECT } },
      });
      return toDto(updated);
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException(ERR.materials.supplierListingExists);
      }
      throw err;
    }
  }

  async remove(
    materialId: string,
    listingId: string,
    user: AuthenticatedUser,
  ): Promise<{ success: true }> {
    assertSuperAdmin(user);
    const listing = await this.loadListing(materialId, listingId);
    await this.prisma.supplierListing.delete({ where: { id: listing.id } });
    return { success: true };
  }

  /**
   * The listing a supplier's own product code points at, with its Catalogue
   * Item, or null when that supplier has no listing under the code. This is
   * how a supplier's price list finds our items (ADR-0021). The code is matched
   * exactly, after trimming.
   */
  async findBySupplierCode(
    supplierId: string,
    supplierCode: string,
  ): Promise<SupplierListingMatchDto | null> {
    const code = supplierCode.trim();
    if (!code) return null;

    const listing = await this.prisma.supplierListing.findUnique({
      where: { supplierId_supplierCode: { supplierId, supplierCode: code } },
      include: {
        supplier: { select: SUPPLIER_SELECT },
        material: { select: { id: true, internalId: true, name: true, uom: true } },
      },
    });
    if (!listing) return null;
    return { ...toDto(listing), material: listing.material };
  }

  private async loadMaterial(id: string): Promise<{ id: string; companyId: string | null }> {
    const material = await this.prisma.material.findUnique({
      where: { id },
      select: { id: true, companyId: true },
    });
    if (!material) throw new NotFoundException(ERR.materials.notFound);
    return material;
  }

  /** A listing reached through another item's URL is a 404, not that item's listing. */
  private async loadListing(materialId: string, listingId: string) {
    const listing = await this.prisma.supplierListing.findUnique({ where: { id: listingId } });
    if (listing?.materialId !== materialId) {
      throw new NotFoundException(ERR.materials.supplierListingNotFound);
    }
    return listing;
  }

  /** A supplier's code leads to one item only; say which item already has it. */
  private async assertCodeFree(
    supplierId: string,
    supplierCode: string,
    exceptListingId?: string,
  ): Promise<void> {
    const taken = await this.prisma.supplierListing.findUnique({
      where: { supplierId_supplierCode: { supplierId, supplierCode } },
      select: { id: true, material: { select: { internalId: true, name: true } } },
    });
    if (taken && taken.id !== exceptListingId) {
      const item = taken.material.internalId
        ? `${taken.material.internalId} ${taken.material.name}`
        : taken.material.name;
      throw new ConflictException(ERR.materials.supplierCodeTaken(item));
    }
  }
}

/**
 * The permission keys are grantable to a custom role, but the Master Catalogue
 * is the platform's: only the super admin reads or changes its listings.
 */
function assertSuperAdmin(user: AuthenticatedUser): void {
  if (user.role !== UserRole.SUPER_ADMIN) {
    throw new ForbiddenException(ERR.materials.supplierListingSuperAdminOnly);
  }
}

function requireCode(raw: string): string {
  const code = raw.trim();
  if (!code) throw new BadRequestException(ERR.materials.supplierCodeRequired);
  return code;
}

function nullableTrim(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  return trimmed.length === 0 ? null : trimmed;
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

function toDto(l: ListingWithSupplier): SupplierListingDto {
  return {
    id: l.id,
    materialId: l.materialId,
    supplier: { id: l.supplier.id, name: l.supplier.legalName },
    supplierCode: l.supplierCode,
    productName: l.productName,
    sellingUnit: l.sellingUnit,
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  };
}
