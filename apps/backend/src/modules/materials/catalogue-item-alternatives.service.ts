import {
  SUGGESTED_ALTERNATIVES_PER_ITEM,
  type SuggestedAlternativeDto,
  type SuggestedAlternativesLookupResultDto,
  type SupplierListingCandidateDto,
} from '@forethread/shared-types';
import { Injectable } from '@nestjs/common';
import { MaterialStatus, Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';

import { compareManufacturers, normalizeManufacturer } from './supplier-listing-match';

/** A live Master Catalogue item: the only kind that has Suggested Alternatives. */
const LIVE_MASTER_ITEM = {
  companyId: null,
  status: MaterialStatus.PUBLIC,
  mergedIntoId: null,
} satisfies Prisma.MaterialWhereInput;

const ALTERNATIVE_SELECT = {
  id: true,
  internalId: true,
  name: true,
  manufacturer: true,
  brand: true,
  manufacturerPartNumber: true,
  uom: true,
  imageUrl: true,
  description: true,
  companyId: true,
  status: true,
  mergedIntoId: true,
} satisfies Prisma.MaterialSelect;

interface ItemIdentity {
  id: string;
  uom: string;
  manufacturer: string | null;
  brand: string | null;
}

/**
 * Suggested Alternatives (FOR-416, CONTEXT.md): Master Catalogue items from
 * another manufacturer that matching found very similar. The pairs are found by
 * the match run (`SupplierListingMatchesService`) and kept here when a person
 * attaches a listing. Each is checked again when read, so an item that has left
 * the Master Catalogue, changed its Base Unit or been given the other's maker
 * since the pair was found is not offered.
 */
@Injectable()
export class CatalogueItemAlternativesService {
  constructor(private readonly prisma: PrismaService) {}

  /** The Suggested Alternatives of each Master Catalogue item among `materialIds`. */
  async lookup(materialIds: string[]): Promise<SuggestedAlternativesLookupResultDto> {
    const ids = [...new Set(materialIds.filter(Boolean))];
    if (ids.length === 0) return { items: [] };

    const items = await this.prisma.material.findMany({
      where: { id: { in: ids }, ...LIVE_MASTER_ITEM },
      select: { id: true, internalId: true, uom: true, manufacturer: true, brand: true },
    });
    if (items.length === 0) return { items: [] };

    const pairs = await this.prisma.catalogueItemAlternative.findMany({
      where: { materialId: { in: items.map((item) => item.id) } },
      select: { materialId: true, similarity: true, alternative: { select: ALTERNATIVE_SELECT } },
      orderBy: [{ similarity: 'desc' }, { alternativeId: 'asc' }],
    });

    const byItem = new Map<string, SuggestedAlternativeDto[]>();
    const itemOf = new Map(items.map((item) => [item.id, item]));
    for (const pair of pairs) {
      const item = itemOf.get(pair.materialId);
      const alt = pair.alternative;
      if (!item || !isLiveMasterItem(alt) || !stillAlternatives(item, alt)) continue;
      const list = byItem.get(item.id) ?? [];
      if (list.length >= SUGGESTED_ALTERNATIVES_PER_ITEM) continue;
      list.push({
        id: alt.id,
        internalId: alt.internalId,
        name: alt.name,
        manufacturer: alt.manufacturer ?? alt.brand,
        manufacturerPartNumber: alt.manufacturerPartNumber,
        uom: alt.uom,
        imageUrl: alt.imageUrl,
        description: alt.description,
        similarity: Number(pair.similarity),
      });
      byItem.set(item.id, list);
    }

    // In the order asked, so a caller can read the answer line by line.
    return {
      items: ids.flatMap((id) => {
        const item = itemOf.get(id);
        return item
          ? [
              {
                materialId: item.id,
                internalId: item.internalId,
                alternatives: byItem.get(id) ?? [],
              },
            ]
          : [];
      }),
    };
  }

  /**
   * A listing a person attached to `item` may carry Suggested Alternative
   * candidates from its match run (some judged by the model). They are the
   * listing's, so they become the item's pairs here; a later run does not
   * remove them. One that fails the pair rules now is skipped.
   */
  async keepFromListing(
    item: ItemIdentity,
    candidates: SupplierListingCandidateDto[],
    tx: Prisma.TransactionClient | PrismaService = this.prisma,
  ): Promise<number> {
    const found = new Map<string, number>();
    for (const candidate of candidates) {
      if (candidate.relation !== 'ALTERNATIVE' || candidate.materialId === item.id) continue;
      found.set(
        candidate.materialId,
        Math.max(found.get(candidate.materialId) ?? 0, candidate.confidence),
      );
    }
    if (found.size === 0) return 0;

    const others = await tx.material.findMany({
      where: { id: { in: [...found.keys()] }, ...LIVE_MASTER_ITEM },
      select: { id: true, uom: true, manufacturer: true, brand: true },
    });
    const kept = others.filter((other) => stillAlternatives(item, other));
    if (kept.length === 0) return 0;

    await tx.catalogueItemAlternative.createMany({
      data: kept.flatMap((other) => {
        const similarity = Math.min(1, Math.max(0, found.get(other.id) ?? 0));
        return [
          { materialId: item.id, alternativeId: other.id, similarity, source: 'LISTING' },
          { materialId: other.id, alternativeId: item.id, similarity, source: 'LISTING' },
        ];
      }),
      skipDuplicates: true,
    });
    return kept.length;
  }
}

function isLiveMasterItem(item: {
  companyId: string | null;
  status: MaterialStatus;
  mergedIntoId: string | null;
}): boolean {
  return (
    item.companyId === null && item.status === MaterialStatus.PUBLIC && item.mergedIntoId === null
  );
}

/** The same Base Unit, and two named manufacturers that differ. */
function stillAlternatives(a: ItemIdentity, b: ItemIdentity): boolean {
  if (a.uom !== b.uom) return false;
  return (
    compareManufacturers(
      normalizeManufacturer(a.manufacturer ?? a.brand),
      normalizeManufacturer(b.manufacturer ?? b.brand),
    ) === 'different'
  );
}
