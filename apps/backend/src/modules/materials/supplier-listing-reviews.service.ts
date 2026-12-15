import {
  type AttachReviewedListingDto,
  type CatalogueItemSummaryDto,
  type CreateItemForListingDto,
  type ListingPackDto,
  type SupplierListingCandidateDto,
  type SupplierListingDecisionDto,
  type SupplierListingReviewCandidateDto,
  type SupplierListingReviewDto,
  type SupplierListingReviewQueryDto,
  type SupplierListingReviewQueueDto,
  type SupplierListingReviewView,
  normalizeUnit,
  UNITS,
} from '@forethread/shared-types';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditAction, MaterialStatus, Prisma, UserRole } from '@prisma/client';

import { ERR } from '../../common/constants/error-messages.const';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

import { CatalogueItemAlternativesService } from './catalogue-item-alternatives.service';
import { UNCATEGORISED } from './material-categories.service';
import { assertPackQuantity, resolveSellingUnit } from './supplier-listings.service';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

/** Units an item can be counted in: every unit that is not a kind of pack. */
const BASE_UNITS: ReadonlySet<string> = new Set(
  UNITS.filter((u) => u.kind !== 'pack').map((u) => u.code),
);

export const ITEM_SUMMARY_SELECT = {
  id: true,
  internalId: true,
  name: true,
  manufacturer: true,
  brand: true,
  manufacturerPartNumber: true,
  uom: true,
  imageUrl: true,
} satisfies Prisma.MaterialSelect;

type ItemSummaryRow = Prisma.MaterialGetPayload<{ select: typeof ITEM_SUMMARY_SELECT }>;

const LISTING_INCLUDE = {
  supplier: { select: { id: true, legalName: true } },
  material: { select: ITEM_SUMMARY_SELECT },
} satisfies Prisma.SupplierListingInclude;

type ListingRow = Prisma.SupplierListingGetPayload<{ include: typeof LISTING_INCLUDE }>;

/** Where each list of the queue finds its listings. */
const VIEW_WHERE: Record<SupplierListingReviewView, Prisma.SupplierListingWhereInput> = {
  REVIEW: { materialId: null, matchStatus: 'REVIEW' },
  NO_MATCH: { materialId: null, matchStatus: 'NO_MATCH' },
  PACK: { materialId: { not: null }, packQuantity: null, suggestedPackQuantity: { not: null } },
};

/**
 * The match review queue (FOR-415): the listings a match run was not sure of,
 * worked through by the super admin. A held listing is attached to one of its
 * candidates or to another item, made into a new item, or its candidates are
 * rejected. A pack quantity read from a name is confirmed or corrected here
 * too. Every decision is written to the audit log with who made it and when.
 */
@Injectable()
export class SupplierListingReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly alternatives: CatalogueItemAlternativesService,
  ) {}

  async queue(
    query: Pick<SupplierListingReviewQueryDto, 'view' | 'supplierId' | 'search' | 'page' | 'limit'>,
    user: AuthenticatedUser,
  ): Promise<SupplierListingReviewQueueDto> {
    assertSuperAdmin(user);
    const view = query.view ?? 'REVIEW';
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(MAX_LIMIT, Math.max(1, query.limit ?? DEFAULT_LIMIT));

    const term = query.search?.trim();
    const contains = { contains: term, mode: Prisma.QueryMode.insensitive };
    const where: Prisma.SupplierListingWhereInput = {
      AND: [
        VIEW_WHERE[view],
        ...(query.supplierId ? [{ supplierId: query.supplierId }] : []),
        ...(term
          ? [
              {
                OR: [
                  { supplierCode: contains },
                  { productName: contains },
                  { manufacturerPartNumber: contains },
                  { barcode: contains },
                ],
              },
            ]
          : []),
      ],
    };

    const [rows, total, review, noMatch, pack, supplierRows] = await Promise.all([
      this.prisma.supplierListing.findMany({
        where,
        include: LISTING_INCLUDE,
        // Held listings: the surest first. The other lists: by supplier and code.
        orderBy:
          view === 'REVIEW'
            ? [{ matchTopConfidence: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }]
            : [{ supplier: { legalName: 'asc' } }, { supplierCode: 'asc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.supplierListing.count({ where }),
      this.prisma.supplierListing.count({ where: VIEW_WHERE.REVIEW }),
      this.prisma.supplierListing.count({ where: VIEW_WHERE.NO_MATCH }),
      this.prisma.supplierListing.count({ where: VIEW_WHERE.PACK }),
      this.prisma.supplierListing.findMany({
        where: { OR: Object.values(VIEW_WHERE) },
        distinct: ['supplierId'],
        select: { supplier: { select: { id: true, legalName: true } } },
      }),
    ]);

    const candidates =
      view === 'REVIEW' ? await this.loadCandidates(rows) : new Map<string, never[]>();

    return {
      items: rows.map((row) => toReviewDto(row, candidates.get(row.id) ?? [], view)),
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
      counts: { REVIEW: review, NO_MATCH: noMatch, PACK: pack },
      suppliers: supplierRows
        .map((row) => ({ id: row.supplier.id, name: row.supplier.legalName }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  /** Confirm a candidate, or attach the listing to an item the person picked. */
  async attach(
    listingId: string,
    dto: AttachReviewedListingDto,
    user: AuthenticatedUser,
  ): Promise<SupplierListingDecisionDto> {
    assertSuperAdmin(user);
    const listing = await this.loadUnmatched(listingId);
    const item = await this.prisma.material.findFirst({
      where: {
        id: dto.materialId,
        companyId: null,
        status: MaterialStatus.PUBLIC,
        mergedIntoId: null,
      },
      select: ITEM_SUMMARY_SELECT,
    });
    if (!item) throw new NotFoundException(ERR.materials.reviewItemNotFound);

    const taken = await this.prisma.supplierListing.findUnique({
      where: { materialId_supplierId: { materialId: item.id, supplierId: listing.supplierId } },
      select: { id: true },
    });
    if (taken) throw new ConflictException(ERR.materials.itemListsSupplier(labelOf(item)));

    const pack = resolvePack(dto, listing, item.uom);
    try {
      await this.prisma.supplierListing.update({
        where: { id: listing.id },
        data: { materialId: item.id, matchMethod: 'MANUAL', ...settled(pack) },
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictException(ERR.materials.itemListsSupplier(labelOf(item)));
      }
      throw err;
    }
    // Its run's Suggested Alternative candidates now belong to the item.
    await this.alternatives.keepFromListing(item, readCandidates(listing.matchCandidates));

    const candidate = readCandidates(listing.matchCandidates).find(
      (c) => c.relation === 'SAME' && c.materialId === item.id,
    );
    await this.audit.log({
      action: AuditAction.SUPPLIER_LISTING_MATCH_CONFIRMED,
      performedById: user.id,
      targetType: 'SupplierListing',
      targetId: listing.id,
      targetLabel: listingLabel(listing),
      metadata: {
        materialId: item.id,
        internalId: item.internalId,
        // Null when the person picked an item the run had not offered.
        candidate: candidate
          ? { confidence: candidate.confidence, reason: candidate.reason }
          : null,
        ...pack,
      },
    });
    return { listingId: listing.id, item: toItemSummary(item) };
  }

  /** Make the listing a new Catalogue Item and attach it. */
  async createItem(
    listingId: string,
    dto: CreateItemForListingDto,
    user: AuthenticatedUser,
  ): Promise<SupplierListingDecisionDto> {
    assertSuperAdmin(user);
    const listing = await this.loadUnmatched(listingId);

    const name = dto.name.trim();
    if (!name) throw new BadRequestException(ERR.materials.itemNameRequired);
    const uom = normalizeUnit(dto.uom.trim());
    if (!uom || !BASE_UNITS.has(uom)) {
      throw new BadRequestException(ERR.materials.baseUnitNotInList(dto.uom.trim()));
    }
    const pack = resolvePack(dto, listing, uom);
    const categoryId = await this.categoryIdFor(dto.categoryId);
    const manufacturer =
      dto.manufacturer !== undefined ? nullableTrim(dto.manufacturer) : listing.manufacturer;
    const manufacturerPartNumber =
      dto.manufacturerPartNumber !== undefined
        ? nullableTrim(dto.manufacturerPartNumber)
        : listing.manufacturerPartNumber;

    const item = await this.prisma.$transaction(async (tx) => {
      const created = await tx.material.create({
        data: {
          name,
          categoryId,
          uom,
          upc: listing.barcode,
          manufacturer,
          manufacturerPartNumber,
          imageUrl: listing.imageUrl,
          status: MaterialStatus.PUBLIC,
          companyId: null,
          createdById: user.id,
        },
        select: { id: true },
      });
      await tx.supplierListing.update({
        where: { id: listing.id },
        data: { materialId: created.id, matchMethod: 'NEW_ITEM', ...settled(pack) },
      });
      await this.alternatives.keepFromListing(
        { id: created.id, uom, manufacturer, brand: null },
        readCandidates(listing.matchCandidates),
        tx,
      );
      // Read again: the database assigns the Internal ID after the insert.
      return tx.material.findUniqueOrThrow({
        where: { id: created.id },
        select: ITEM_SUMMARY_SELECT,
      });
    });

    await this.audit.log({
      action: AuditAction.SUPPLIER_LISTING_ITEM_CREATED,
      performedById: user.id,
      targetType: 'SupplierListing',
      targetId: listing.id,
      targetLabel: listingLabel(listing),
      metadata: { materialId: item.id, internalId: item.internalId, ...pack },
    });
    return { listingId: listing.id, item: toItemSummary(item) };
  }

  /**
   * None of the candidates is this listing's item. The listing stays unmatched
   * and leaves the held list; a later match run does not offer those items for
   * it again.
   */
  async reject(listingId: string, user: AuthenticatedUser): Promise<SupplierListingDecisionDto> {
    assertSuperAdmin(user);
    const listing = await this.loadUnmatched(listingId);
    const candidates = readCandidates(listing.matchCandidates);
    const rejected = candidates.filter((c) => c.relation === 'SAME').map((c) => c.materialId);
    const kept = candidates.filter((c) => c.relation !== 'SAME');

    await this.prisma.supplierListing.update({
      where: { id: listing.id },
      data: {
        matchStatus: 'NO_MATCH',
        matchCandidates: kept as unknown as Prisma.InputJsonValue,
        matchTopConfidence: null,
        matchRejectedMaterialIds: [...new Set([...listing.matchRejectedMaterialIds, ...rejected])],
      },
    });
    await this.audit.log({
      action: AuditAction.SUPPLIER_LISTING_MATCH_REJECTED,
      performedById: user.id,
      targetType: 'SupplierListing',
      targetId: listing.id,
      targetLabel: listingLabel(listing),
      metadata: { rejectedMaterialIds: rejected },
    });
    return { listingId: listing.id, item: null };
  }

  /**
   * Confirm or correct the pack quantity of an attached listing. With no
   * quantity, the suggestion read from the name is dismissed and nothing else
   * changes.
   */
  async setPack(
    listingId: string,
    dto: ListingPackDto,
    user: AuthenticatedUser,
  ): Promise<SupplierListingDecisionDto> {
    assertSuperAdmin(user);
    const listing = await this.prisma.supplierListing.findUnique({
      where: { id: listingId },
      include: LISTING_INCLUDE,
    });
    if (!listing) throw new NotFoundException(ERR.materials.supplierListingNotFound);
    if (!listing.material) throw new ConflictException(ERR.materials.listingNotAttached);

    const dismissed = dto.packQuantity === undefined || dto.packQuantity === null;
    const pack = dismissed ? null : resolvePack(dto, listing, listing.material.uom);
    await this.prisma.supplierListing.update({
      where: { id: listing.id },
      data: {
        ...(pack && { sellingUnit: pack.sellingUnit, packQuantity: pack.packQuantity }),
        ...NO_SUGGESTION,
      },
    });
    await this.audit.log({
      action: AuditAction.SUPPLIER_LISTING_PACK_QUANTITY_SET,
      performedById: user.id,
      targetType: 'SupplierListing',
      targetId: listing.id,
      targetLabel: listingLabel(listing),
      metadata: {
        dismissed,
        suggestedPackQuantity: toNumber(listing.suggestedPackQuantity),
        suggestedSellingUnit: listing.suggestedSellingUnit,
        ...pack,
      },
    });
    return { listingId: listing.id, item: toItemSummary(listing.material) };
  }

  private async loadUnmatched(listingId: string): Promise<ListingRow> {
    const listing = await this.prisma.supplierListing.findUnique({
      where: { id: listingId },
      include: LISTING_INCLUDE,
    });
    if (!listing) throw new NotFoundException(ERR.materials.supplierListingNotFound);
    if (listing.materialId !== null) {
      throw new ConflictException(ERR.materials.listingAlreadyAttached);
    }
    return listing;
  }

  private async categoryIdFor(categoryId: string | undefined): Promise<string> {
    if (categoryId) {
      const category = await this.prisma.materialCategory.findUnique({
        where: { id: categoryId },
        select: { id: true },
      });
      if (!category) throw new NotFoundException(ERR.materials.categoryNotFound);
      return category.id;
    }
    const category = await this.prisma.materialCategory.upsert({
      where: { name: UNCATEGORISED },
      create: { name: UNCATEGORISED },
      update: {},
      select: { id: true },
    });
    return category.id;
  }

  /**
   * Each held listing's candidate items, best first. An item merged away since
   * the run is shown as the item it was merged into; one that is no longer in
   * the Master Catalogue is left out.
   */
  private async loadCandidates(
    rows: ListingRow[],
  ): Promise<Map<string, SupplierListingReviewCandidateDto[]>> {
    const byListing = new Map(
      rows.map((row) => [
        row.id,
        readCandidates(row.matchCandidates).filter((c) => c.relation === 'SAME'),
      ]),
    );
    const ids = [...new Set([...byListing.values()].flat().map((c) => c.materialId))];
    if (ids.length === 0) return new Map();

    const items = await this.prisma.material.findMany({
      where: { id: { in: ids } },
      select: {
        ...ITEM_SUMMARY_SELECT,
        status: true,
        companyId: true,
        mergedInto: { select: { ...ITEM_SUMMARY_SELECT, status: true, companyId: true } },
      },
    });
    const live = new Map<string, CatalogueItemSummaryDto>();
    for (const item of items) {
      const current = item.mergedInto ?? item;
      if (current.companyId === null && current.status === MaterialStatus.PUBLIC) {
        live.set(item.id, toItemSummary(current));
      }
    }

    const result = new Map<string, SupplierListingReviewCandidateDto[]>();
    for (const [listingId, candidates] of byListing) {
      const best = new Map<string, SupplierListingReviewCandidateDto>();
      for (const candidate of candidates) {
        const item = live.get(candidate.materialId);
        if (!item) continue;
        const seen = best.get(item.id);
        if (!seen || candidate.confidence > seen.confidence) {
          best.set(item.id, { item, confidence: candidate.confidence, reason: candidate.reason });
        }
      }
      result.set(
        listingId,
        [...best.values()].sort((a, b) => b.confidence - a.confidence),
      );
    }
    return result;
  }
}

/** The suggestion read from the name is gone once a person has decided. */
const NO_SUGGESTION = {
  suggestedPackQuantity: null,
  suggestedSellingUnit: null,
  suggestedBaseUnit: null,
} as const;

interface Pack {
  sellingUnit: string | null;
  packQuantity: number | null;
}

/**
 * The selling unit and Pack Quantity as they will be stored: what the person
 * sent, else what the listing already holds. Checked against the item's Base
 * Unit, as the listing page does.
 */
function resolvePack(dto: ListingPackDto, listing: ListingRow, baseUnit: string): Pack {
  const sellingUnit =
    dto.sellingUnit !== undefined
      ? resolveSellingUnit(dto.sellingUnit, listing.sellingUnit)
      : listing.sellingUnit;
  const packQuantity =
    dto.packQuantity !== undefined ? dto.packQuantity : toNumber(listing.packQuantity);
  assertPackQuantity(baseUnit, sellingUnit, packQuantity);
  return { sellingUnit, packQuantity };
}

/** What every attachment writes: the match is settled, so the run's notes go. */
function settled(pack: Pack) {
  return {
    matchStatus: null,
    matchCandidates: Prisma.DbNull,
    matchTopConfidence: null,
    sellingUnit: pack.sellingUnit,
    packQuantity: pack.packQuantity,
    // A suggestion still waits when the person attached without a quantity.
    ...(pack.packQuantity !== null && NO_SUGGESTION),
  };
}

function readCandidates(value: Prisma.JsonValue | null): SupplierListingCandidateDto[] {
  return Array.isArray(value) ? (value as unknown as SupplierListingCandidateDto[]) : [];
}

export function toItemSummary(item: ItemSummaryRow): CatalogueItemSummaryDto {
  return {
    id: item.id,
    internalId: item.internalId,
    name: item.name,
    manufacturer: item.manufacturer ?? item.brand,
    manufacturerPartNumber: item.manufacturerPartNumber,
    uom: item.uom,
    imageUrl: item.imageUrl,
  };
}

function toReviewDto(
  row: ListingRow,
  candidates: SupplierListingReviewCandidateDto[],
  view: SupplierListingReviewView,
): SupplierListingReviewDto {
  return {
    id: row.id,
    supplier: { id: row.supplier.id, name: row.supplier.legalName },
    supplierCode: row.supplierCode,
    productName: row.productName,
    manufacturer: row.manufacturer,
    manufacturerPartNumber: row.manufacturerPartNumber,
    barcode: row.barcode,
    imageUrl: row.imageUrl,
    sellingUnit: row.sellingUnit,
    packQuantity: toNumber(row.packQuantity),
    suggestedPackQuantity: toNumber(row.suggestedPackQuantity),
    suggestedSellingUnit: row.suggestedSellingUnit,
    suggestedBaseUnit: row.suggestedBaseUnit,
    candidates,
    item: view === 'PACK' && row.material ? toItemSummary(row.material) : null,
  };
}

function labelOf(item: { internalId: string | null; name: string }): string {
  return item.internalId ? `${item.internalId} ${item.name}` : item.name;
}

function listingLabel(listing: ListingRow): string {
  return `${listing.supplier.legalName} ${listing.supplierCode}`.slice(0, 255);
}

function toNumber(value: Prisma.Decimal | null): number | null {
  return value === null ? null : Number(value);
}

function nullableTrim(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  return trimmed.length === 0 ? null : trimmed;
}

function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

/** The Master Catalogue's listings are the platform's: super admin only. */
function assertSuperAdmin(user: AuthenticatedUser): void {
  if (user.role !== UserRole.SUPER_ADMIN) {
    throw new ForbiddenException(ERR.materials.supplierListingSuperAdminOnly);
  }
}
