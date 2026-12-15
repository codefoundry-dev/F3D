import {
  listingConversion,
  normalizeUnit,
  type PriceBookItemPriceDto,
  type PriceBookLookupDto,
  type PriceBookLookupInput,
  type PriceBookTargetPricesDto,
} from '@forethread/shared-types';
import { ForbiddenException, Injectable } from '@nestjs/common';

import { ERR } from '../../common/constants/error-messages.const';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PermissionsService } from '../../common/permissions';
import { PrismaService } from '../../prisma/prisma.service';

import { ownCompanyId, trimPrice } from './price-books.service';

/** Whoever can raise a PO or an RFQ may see the prices it would be filled with. */
const LOOKUP_PERMISSIONS = ['po.create', 'rfq.create'] as const;

interface ItemUnit {
  /** The item a price is looked up for: the one a merged item was merged into. */
  id: string;
  uom: string;
}

interface Listing {
  supplierId: string;
  materialId: string | null;
  supplierCode: string;
  sellingUnit: string | null;
  packQuantity: { toString(): string } | null;
}

/**
 * Price-book prices for RFQ and PO lines (FOR-422).
 *
 * For each vendor (and branch) the buyer picked, and each Catalogue Item on
 * their lines, finds the company's Price Book row through the vendor's
 * Supplier Listing for the item, and says whether the price converts to the
 * item's Base Unit. It reads only; nothing is written, and an issued PO keeps
 * the price on its line whatever the Price Book says later.
 *
 * Only the caller's own company's books are read. A vendor or branch the
 * company has no book for is answered NO_PRICE_BOOK, the same as one it has
 * never heard of, so nothing about another company's books shows through.
 */
@Injectable()
export class PriceBookPricesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
  ) {}

  async lookup(input: PriceBookLookupInput, user: AuthenticatedUser): Promise<PriceBookLookupDto> {
    const companyId = ownCompanyId(user);
    const granted = await this.permissions.getPermissionsForUser(user);
    if (!LOOKUP_PERMISSIONS.some((key) => granted.has(key))) {
      throw new ForbiddenException(ERR.priceBooks.lookupNotAllowed);
    }
    return this.pricesFor(companyId, input);
  }

  /**
   * The same prices from `companyId`'s books, for callers that have already
   * settled who may see them: the RFQ a vendor was invited to quote on reads
   * the buying company's book for that vendor (FOR-423). No permission check.
   */
  async pricesFor(companyId: string, input: PriceBookLookupInput): Promise<PriceBookLookupDto> {
    const targets = uniqueTargets(input.targets);
    const materialIds = [...new Set(input.materialIds.filter(Boolean))];
    if (targets.length === 0) return { targets: [] };

    const [books, items] = await Promise.all([
      this.prisma.priceBook.findMany({
        where: {
          companyId,
          OR: targets.map((t) => ({ vendorId: t.vendorId, branchId: t.branchId })),
        },
        select: { id: true, vendorId: true, branchId: true },
      }),
      this.itemUnits(materialIds, companyId),
    ]);
    const bookOf = new Map(books.map((b) => [targetKey(b.vendorId, b.branchId), b.id]));

    const itemIds = [...new Set([...items.values()].map((i) => i.id))];
    const vendorIds = [...new Set(books.map((b) => b.vendorId))];
    const listings: Listing[] =
      itemIds.length > 0 && vendorIds.length > 0
        ? await this.prisma.supplierListing.findMany({
            where: { supplierId: { in: vendorIds }, materialId: { in: itemIds } },
            select: {
              supplierId: true,
              materialId: true,
              supplierCode: true,
              sellingUnit: true,
              packQuantity: true,
            },
          })
        : [];
    const listingOf = new Map(listings.map((l) => [`${l.supplierId}|${l.materialId}`, l]));

    const codes = [...new Set(listings.map((l) => l.supplierCode))];
    const rows =
      codes.length > 0
        ? await this.prisma.priceBookRow.findMany({
            where: { priceBookId: { in: books.map((b) => b.id) }, supplierCode: { in: codes } },
            select: { priceBookId: true, supplierCode: true, price: true, unit: true },
          })
        : [];
    const rowOf = new Map(rows.map((r) => [`${r.priceBookId}|${r.supplierCode}`, r]));

    return {
      targets: targets.map((target): PriceBookTargetPricesDto => {
        const bookId = bookOf.get(targetKey(target.vendorId, target.branchId)) ?? null;
        return {
          vendorId: target.vendorId,
          branchId: target.branchId,
          priceBookId: bookId,
          items: materialIds.map((materialId) => {
            const item = items.get(materialId) ?? null;
            const listing = item ? listingOf.get(`${target.vendorId}|${item.id}`) : undefined;
            const row =
              bookId && listing ? rowOf.get(`${bookId}|${listing.supplierCode}`) : undefined;
            return priceFor({
              materialId,
              item,
              hasBook: bookId !== null,
              listing: listing ?? null,
              row: row
                ? { price: row.price.toString(), unit: row.unit, code: row.supplierCode }
                : null,
            });
          }),
        };
      }),
    };
  }

  /**
   * The Base Unit of each item the caller can see: a Master Catalogue item, or
   * one of their own company's. A merged item is priced as the item it was
   * merged into, which is where its Supplier Listings went.
   */
  private async itemUnits(
    materialIds: string[],
    companyId: string,
  ): Promise<Map<string, ItemUnit>> {
    if (materialIds.length === 0) return new Map();
    const materials = await this.prisma.material.findMany({
      where: { id: { in: materialIds }, OR: [{ companyId: null }, { companyId }] },
      select: { id: true, uom: true, mergedInto: { select: { id: true, uom: true } } },
    });
    return new Map(materials.map((m) => [m.id, m.mergedInto ?? { id: m.id, uom: m.uom }]));
  }
}

/**
 * One item's price in one vendor's book, and whether it converts to the item's
 * Base Unit. The price is per the row's unit, else per the listing's selling
 * unit; the listing's Pack Quantity is the size of its selling unit only.
 */
export function priceFor(input: {
  materialId: string;
  item: ItemUnit | null;
  hasBook: boolean;
  listing: Pick<Listing, 'sellingUnit' | 'packQuantity'> | null;
  row: { price: string; unit: string | null; code: string } | null;
}): PriceBookItemPriceDto {
  const { materialId, item, hasBook, listing, row } = input;
  const baseUnitRaw = item?.uom ?? null;
  const base = normalizeUnit(baseUnitRaw);
  const empty: PriceBookItemPriceDto = {
    materialId,
    status: hasBook ? 'NO_PRICE' : 'NO_PRICE_BOOK',
    price: null,
    sellingUnit: null,
    baseUnit: base ?? baseUnitRaw,
    packQuantity: null,
    supplierCode: null,
  };
  if (!hasBook || !item || !listing || !row) return empty;

  const priceUnitRaw = row.unit ?? listing.sellingUnit;
  const priceUnit = normalizeUnit(priceUnitRaw);
  const listingUnit = normalizeUnit(listing.sellingUnit);
  const packQuantity =
    listing.packQuantity !== null && priceUnit !== null && priceUnit === listingUnit
      ? Number(listing.packQuantity.toString())
      : null;
  const conversion = listingConversion({ baseUnit: base, sellingUnit: priceUnit, packQuantity });

  const found = {
    ...empty,
    price: trimPrice(row.price),
    sellingUnit: priceUnit ?? priceUnitRaw,
    supplierCode: row.code,
  };
  if (conversion.known) {
    return {
      ...found,
      status: 'PRICED',
      // "100", never "100.0000": the stored decimal read as a number.
      packQuantity: String(conversion.baseUnitsPerSellingUnit),
    };
  }
  return {
    ...found,
    status: base === null || priceUnit === null ? 'UNIT_UNKNOWN' : 'NO_PACK_QUANTITY',
  };
}

/**
 * A Price Book price per `lineUnit`, for a quote line (FOR-423). The price as
 * it stands when the line is in the unit the price is per; divided by the Pack
 * Quantity when the line is in the item's Base Unit and the price is per pack
 * (100 per 100 m drum is 1 per m). Null when there is no price, or the units
 * cannot be compared.
 */
export function pricePerUnit(
  price: Pick<
    PriceBookItemPriceDto,
    'status' | 'price' | 'sellingUnit' | 'baseUnit' | 'packQuantity'
  >,
  lineUnit: string | null | undefined,
): number | null {
  if (price.status !== 'PRICED' || price.price === null) return null;
  const unit = normalizeUnit(lineUnit ?? null);
  if (unit === null) return null;
  const amount = Number(price.price);
  if (!Number.isFinite(amount)) return null;
  if (unit === normalizeUnit(price.sellingUnit)) return amount;
  const pack = Number(price.packQuantity);
  if (unit === normalizeUnit(price.baseUnit) && Number.isFinite(pack) && pack > 0) {
    // The quote's unit price is stored to 4 decimal places.
    return Math.round((amount / pack) * 1e4) / 1e4;
  }
  return null;
}

function targetKey(vendorId: string, branchId: string | null): string {
  return `${vendorId}|${branchId ?? ''}`;
}

function uniqueTargets(
  targets: PriceBookLookupInput['targets'],
): Array<{ vendorId: string; branchId: string | null }> {
  const seen = new Map<string, { vendorId: string; branchId: string | null }>();
  for (const t of targets) {
    // An empty string is "no branch", as null is.
    const branchId = t.branchId === '' ? null : (t.branchId ?? null);
    seen.set(targetKey(t.vendorId, branchId), { vendorId: t.vendorId, branchId });
  }
  return [...seen.values()];
}
