import {
  type SupplierListingDto,
  type SupplierListingMatchDto,
  CreateSupplierListingDto,
  isUnitCode,
  normalizeUnit,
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
 *
 * A listing's selling unit comes from the fixed unit list, and its Pack
 * Quantity says how many of the item's Base Unit one selling unit holds
 * (FOR-411).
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
    const sellingUnit = resolveSellingUnit(dto.sellingUnit);
    const packQuantity = dto.packQuantity ?? null;
    assertPackQuantity(material.uom, sellingUnit, packQuantity);

    const existing = await this.prisma.supplierListing.findUnique({
      where: { materialId_supplierId: { materialId, supplierId: supplier.id } },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(ERR.materials.supplierListingExists);
    }

    // The supplier's code may already be held by an unmatched listing from a
    // load. Adding it here is the match: that listing is attached to this item
    // and keeps what the load recorded.
    const unmatched = await this.prisma.supplierListing.findUnique({
      where: { supplierId_supplierCode: { supplierId: supplier.id, supplierCode } },
      select: { id: true, materialId: true },
    });
    if (unmatched?.materialId === null) {
      const productName = nullableTrim(dto.productName);
      const attached = await this.prisma.supplierListing.update({
        where: { id: unmatched.id },
        data: {
          materialId,
          // A person made this match, so what a match run left behind goes.
          matchMethod: 'MANUAL',
          matchStatus: null,
          matchCandidates: Prisma.DbNull,
          matchTopConfidence: null,
          ...(productName !== null && { productName }),
          ...(sellingUnit !== null && { sellingUnit }),
          packQuantity,
        },
        include: { supplier: { select: SUPPLIER_SELECT } },
      });
      return toDto(attached);
    }
    await this.assertCodeFree(supplier.id, supplierCode);

    try {
      const created = await this.prisma.supplierListing.create({
        data: {
          materialId,
          supplierId: supplier.id,
          supplierCode,
          productName: nullableTrim(dto.productName),
          sellingUnit,
          packQuantity,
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

    // The unit and the quantity are checked together, as they will be stored.
    if (dto.sellingUnit !== undefined || dto.packQuantity !== undefined) {
      const sellingUnit =
        dto.sellingUnit !== undefined
          ? resolveSellingUnit(dto.sellingUnit, listing.sellingUnit)
          : listing.sellingUnit;
      const packQuantity =
        dto.packQuantity !== undefined
          ? dto.packQuantity
          : listing.packQuantity === null
            ? null
            : Number(listing.packQuantity);
      const material = await this.loadMaterial(materialId);
      assertPackQuantity(material.uom, sellingUnit, packQuantity);
      data.sellingUnit = sellingUnit;
      data.packQuantity = packQuantity;
    }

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

  private async loadMaterial(
    id: string,
  ): Promise<{ id: string; companyId: string | null; uom: string }> {
    const material = await this.prisma.material.findUnique({
      where: { id },
      select: { id: true, companyId: true, uom: true },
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
      if (!taken.material) throw new ConflictException(ERR.materials.supplierCodeUnmatched);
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

/**
 * The selling unit as it is stored: a code from the fixed unit list, or null
 * when none is given. "Drums" is read as `drum`. Anything the list does not
 * know is refused, except the value an older listing already holds, so that
 * listing can still be edited.
 */
export function resolveSellingUnit(
  raw: string | null | undefined,
  current?: string | null,
): string | null {
  const typed = nullableTrim(raw);
  if (typed === null) return null;
  const unit = normalizeUnit(typed);
  if (unit) return unit;
  if (current !== null && current !== undefined && typed === current) return current;
  throw new BadRequestException(ERR.materials.unitNotInList(typed));
}

/**
 * A Pack Quantity counts the item's Base Unit inside one selling unit, so it
 * needs both units to be on the list. A listing that sells in the Base Unit
 * itself holds exactly one.
 */
export function assertPackQuantity(
  baseUnit: string,
  sellingUnit: string | null,
  packQuantity: number | null,
): void {
  if (packQuantity === null) return;
  if (sellingUnit === null) {
    throw new BadRequestException(ERR.materials.packQuantityNeedsSellingUnit);
  }
  if (!isUnitCode(sellingUnit)) {
    throw new BadRequestException(ERR.materials.unitNotInList(sellingUnit));
  }
  if (!isUnitCode(baseUnit)) {
    throw new BadRequestException(ERR.materials.packQuantityNeedsBaseUnit);
  }
  if (sellingUnit === baseUnit && packQuantity !== 1) {
    throw new BadRequestException(ERR.materials.packQuantitySameUnit);
  }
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
    manufacturer: l.manufacturer,
    manufacturerPartNumber: l.manufacturerPartNumber,
    barcode: l.barcode,
    imageUrl: l.imageUrl,
    sellingUnit: l.sellingUnit,
    packQuantity: l.packQuantity === null ? null : Number(l.packQuantity),
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  };
}
