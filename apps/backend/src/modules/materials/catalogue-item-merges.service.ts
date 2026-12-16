import {
  type CatalogueItemMergeCountsDto,
  type CatalogueItemMergeDto,
  type CatalogueItemMergeQueryDto,
} from '@forethread/shared-types';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditAction,
  MaterialRequestStatus,
  MaterialStatus,
  PoStatus,
  Prisma,
  RfqStatus,
  UserRole,
} from '@prisma/client';

import { ERR } from '../../common/constants/error-messages.const';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

import { ITEM_SUMMARY_SELECT, toItemSummary } from './supplier-listing-reviews.service';

const MERGE_SELECT = {
  ...ITEM_SUMMARY_SELECT,
  upc: true,
  status: true,
  companyId: true,
  mergedIntoId: true,
} satisfies Prisma.MaterialSelect;

type MergeItem = Prisma.MaterialGetPayload<{ select: typeof MERGE_SELECT }>;

/**
 * Merging two Catalogue Items that turn out to be one product (FOR-415,
 * ADR-0021). The surviving item keeps its Internal ID. The retired item is
 * kept, archived and pointing at the survivor, so its Internal ID still finds
 * the survivor in search and the documents issued with it still show it.
 *
 * What moves to the survivor: the retired item's Supplier Listings, the lines
 * of documents still in draft, BOM lines, saved-list entries and favourites.
 * Lines of documents already issued stay on the retired item.
 */
@Injectable()
export class CatalogueItemMergesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** What a merge would move, and anything that stops it. Changes nothing. */
  async preview(
    query: CatalogueItemMergeQueryDto,
    user: AuthenticatedUser,
  ): Promise<CatalogueItemMergeDto> {
    assertSuperAdmin(user);
    const { retired, surviving } = await this.loadPair(query);
    const [blockers, counts] = await Promise.all([
      this.blockers(retired, surviving),
      this.count(retired.id),
    ]);
    return {
      retired: toItemSummary(retired),
      surviving: toItemSummary(surviving),
      counts,
      blockers,
    };
  }

  async merge(
    query: CatalogueItemMergeQueryDto,
    user: AuthenticatedUser,
  ): Promise<CatalogueItemMergeDto> {
    assertSuperAdmin(user);
    const { retired, surviving } = await this.loadPair(query);
    const blockers = await this.blockers(retired, surviving);
    if (blockers.length > 0) throw new ConflictException(ERR.materials.mergeBlocked);

    const from = retired.id;
    const to = surviving.id;
    // A draft line moves to the survivor, so the codes it will print are the survivor's.
    const identity = {
      upc: surviving.upc,
      manufacturerPartNumber: surviving.manufacturerPartNumber,
    };

    const counts = await this.prisma.$transaction(async (tx) => {
      const listings = await tx.supplierListing.updateMany({
        where: { materialId: from },
        data: { materialId: to },
      });
      const materialRequestLines = await tx.materialRequestLineItem.updateMany({
        where: { materialId: from, materialRequest: { status: MaterialRequestStatus.DRAFT } },
        data: { materialId: to },
      });
      const rfqLines = await tx.rfqLineItem.updateMany({
        where: { materialId: from, rfq: { status: RfqStatus.DRAFT } },
        data: { materialId: to, ...identity },
      });
      const purchaseOrderLines = await tx.poLineItem.updateMany({
        where: { materialId: from, purchaseOrder: { status: PoStatus.DRAFT } },
        data: { materialId: to, ...identity },
      });
      const bomLines = await tx.bomItem.updateMany({
        where: { matchedMaterialId: from },
        data: { matchedMaterialId: to },
      });

      // A list or a person that already has the survivor keeps that one entry.
      await tx.materialListItem.deleteMany({
        where: { materialId: from, list: { items: { some: { materialId: to } } } },
      });
      const materialListItems = await tx.materialListItem.updateMany({
        where: { materialId: from },
        data: { materialId: to },
      });
      await tx.materialFavourite.deleteMany({
        where: { materialId: from, user: { materialFavourites: { some: { materialId: to } } } },
      });
      const favourites = await tx.materialFavourite.updateMany({
        where: { materialId: from },
        data: { materialId: to },
      });

      // A value checked on the survivor wins over one checked on the retired item.
      const checked = await tx.materialAttributeValue.findMany({
        where: { materialId: to },
        select: { name: true },
      });
      await tx.materialAttributeValue.updateMany({
        where: { materialId: from, name: { notIn: checked.map((value) => value.name) } },
        data: { materialId: to },
      });

      // Items merged into the retired one earlier now lead straight to the survivor.
      await tx.material.updateMany({ where: { mergedIntoId: from }, data: { mergedIntoId: to } });
      await tx.material.update({
        where: { id: from },
        data: {
          status: MaterialStatus.ARCHIVED,
          mergedIntoId: to,
          mergedAt: new Date(),
          mergedById: user.id,
        },
      });

      return {
        listings: listings.count,
        materialRequestLines: materialRequestLines.count,
        rfqLines: rfqLines.count,
        purchaseOrderLines: purchaseOrderLines.count,
        bomLines: bomLines.count,
        materialListItems: materialListItems.count,
        favourites: favourites.count,
      } satisfies CatalogueItemMergeCountsDto;
    });

    await this.audit.log({
      action: AuditAction.CATALOGUE_ITEMS_MERGED,
      performedById: user.id,
      targetType: 'Material',
      targetId: to,
      targetLabel: labelOf(surviving),
      metadata: {
        retiredId: from,
        retiredInternalId: retired.internalId,
        retiredName: retired.name,
        survivingInternalId: surviving.internalId,
        moved: counts,
      },
    });
    return {
      retired: toItemSummary(retired),
      surviving: toItemSummary(surviving),
      counts,
      blockers: [],
    };
  }

  private async loadPair(
    query: CatalogueItemMergeQueryDto,
  ): Promise<{ retired: MergeItem; surviving: MergeItem }> {
    const items = await this.prisma.material.findMany({
      where: { id: { in: [query.retiredId, query.survivingId] } },
      select: MERGE_SELECT,
    });
    const retired = items.find((item) => item.id === query.retiredId);
    const surviving = items.find((item) => item.id === query.survivingId);
    if (!retired || !surviving) throw new NotFoundException(ERR.materials.notFound);
    return { retired, surviving };
  }

  private async blockers(
    retired: MergeItem,
    surviving: MergeItem,
  ): Promise<CatalogueItemMergeDto['blockers']> {
    if (retired.id === surviving.id) return [{ code: 'SAME_ITEM' }];

    const blockers: CatalogueItemMergeDto['blockers'] = [];
    if ([retired, surviving].some((item) => item.mergedIntoId !== null)) {
      blockers.push({ code: 'ALREADY_MERGED' });
    } else if (
      [retired, surviving].some(
        (item) => item.companyId !== null || item.status !== MaterialStatus.PUBLIC,
      )
    ) {
      blockers.push({ code: 'NOT_MASTER_ITEM' });
    }
    // Quantities on lines and Pack Quantities on listings are counted in the Base Unit.
    if (retired.uom !== surviving.uom) blockers.push({ code: 'DIFFERENT_BASE_UNIT' });

    // An item lists a supplier once, so two listings from one supplier cannot both move.
    const shared = await this.prisma.supplierListing.findMany({
      where: {
        materialId: retired.id,
        supplier: { supplierListings: { some: { materialId: surviving.id } } },
      },
      select: { supplier: { select: { legalName: true } } },
      orderBy: { supplier: { legalName: 'asc' } },
    });
    if (shared.length > 0) {
      blockers.push({
        code: 'SUPPLIER_LISTED_ON_BOTH',
        suppliers: shared.map((row) => row.supplier.legalName),
      });
    }
    return blockers;
  }

  private async count(retiredId: string): Promise<CatalogueItemMergeCountsDto> {
    const [
      listings,
      materialRequestLines,
      rfqLines,
      purchaseOrderLines,
      bomLines,
      materialListItems,
      favourites,
    ] = await Promise.all([
      this.prisma.supplierListing.count({ where: { materialId: retiredId } }),
      this.prisma.materialRequestLineItem.count({
        where: { materialId: retiredId, materialRequest: { status: MaterialRequestStatus.DRAFT } },
      }),
      this.prisma.rfqLineItem.count({
        where: { materialId: retiredId, rfq: { status: RfqStatus.DRAFT } },
      }),
      this.prisma.poLineItem.count({
        where: { materialId: retiredId, purchaseOrder: { status: PoStatus.DRAFT } },
      }),
      this.prisma.bomItem.count({ where: { matchedMaterialId: retiredId } }),
      this.prisma.materialListItem.count({ where: { materialId: retiredId } }),
      this.prisma.materialFavourite.count({ where: { materialId: retiredId } }),
    ]);
    return {
      listings,
      materialRequestLines,
      rfqLines,
      purchaseOrderLines,
      bomLines,
      materialListItems,
      favourites,
    };
  }
}

function labelOf(item: { internalId: string | null; name: string }): string {
  return (item.internalId ? `${item.internalId} ${item.name}` : item.name).slice(0, 255);
}

/** The Master Catalogue is the platform's: super admin only. */
function assertSuperAdmin(user: AuthenticatedUser): void {
  if (user.role !== UserRole.SUPER_ADMIN) {
    throw new ForbiddenException(ERR.materials.supplierListingSuperAdminOnly);
  }
}
