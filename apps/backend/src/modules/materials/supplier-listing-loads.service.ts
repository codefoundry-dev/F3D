import {
  type SupplierListingLoadDto,
  type SupplierListingLoadMapping,
  type SupplierListingLoadPreviewDto,
  type SupplierListingLoadSource,
  type SupplierListingLoadsOverviewDto,
  type SupplierListingSkippedRowDto,
  normalizeUnit,
  SUPPLIER_LISTING_LOAD_FIELDS,
  SUPPLIER_LISTING_LOAD_SOURCES,
} from '@forethread/shared-types';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CompanyType, Prisma, UserRole } from '@prisma/client';

import { ERR } from '../../common/constants/error-messages.const';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';

import { type ListingFileTable, readListingFile, suggestMapping } from './supplier-listing-file';

/** Rows written per statement. Seven arrays per batch stay far under any limit. */
const BATCH_SIZE = 1000;
/** Skipped rows kept on the run's record; the count is always the full number. */
const SKIPPED_ROWS_KEPT = 500;
const SAMPLE_ROWS = 5;
const RECENT_LOADS = 20;

const MAX = {
  supplierCode: 100,
  productName: 500,
  manufacturer: 255,
  manufacturerPartNumber: 100,
  barcode: 50,
  imageUrl: 1000,
} as const;

/** One row of the file, read through the mapping and ready to store. */
interface ListingRow {
  supplierCode: string;
  productName: string;
  sellingUnit: string;
  manufacturer: string;
  manufacturerPartNumber: string;
  barcode: string;
  imageUrl: string;
}

export interface ListingLoadFile {
  buffer: Buffer;
  originalname: string;
}

type LoadWithSupplier = Prisma.SupplierListingLoadGetPayload<{
  include: { supplier: { select: { id: true; legalName: true } } };
}>;

/**
 * Loads a supplier's products into Supplier Listings (FOR-413). The file is
 * the supplier's own, or one collected from the supplier's website; both go
 * through the same column mapping.
 *
 * A row is keyed by the supplier's product code. A new code becomes an
 * unmatched listing (no Catalogue Item yet); a known code updates its listing.
 * A load never attaches a listing to an item and never moves one: that is
 * matching. A blank cell never erases what a listing already holds.
 */
@Injectable()
export class SupplierListingLoadsService {
  constructor(private readonly prisma: PrismaService) {}

  async preview(
    file: ListingLoadFile | undefined,
    user: AuthenticatedUser,
  ): Promise<SupplierListingLoadPreviewDto> {
    assertSuperAdmin(user);
    const { table, fileName } = await readTable(file);
    return {
      fileName,
      headers: table.headers,
      sampleRows: table.rows.slice(0, SAMPLE_ROWS).map((r) => r.cells),
      rowCount: table.rows.length,
      suggestedMapping: suggestMapping(table.headers),
    };
  }

  async run(
    file: ListingLoadFile | undefined,
    input: { supplierId: string; source: string; mapping: string },
    user: AuthenticatedUser,
  ): Promise<SupplierListingLoadDto> {
    assertSuperAdmin(user);
    const source = parseSource(input.source);
    const { table, fileName } = await readTable(file);
    const columns = resolveColumns(parseMapping(input.mapping), table.headers);

    const supplier = await this.prisma.company.findUnique({
      where: { id: input.supplierId },
      select: { id: true, type: true },
    });
    if (supplier?.type !== CompanyType.VENDOR) {
      throw new NotFoundException(ERR.materials.supplierNotFound);
    }

    const { rows, skippedRows, unitNotRecognised } = readRows(table, columns);

    let created = 0;
    let updated = 0;
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const result = await this.upsertBatch(supplier.id, user.id, rows.slice(i, i + BATCH_SIZE));
      created += result.created;
      updated += result.updated;
    }

    const load = await this.prisma.supplierListingLoad.create({
      data: {
        supplierId: supplier.id,
        source,
        fileName: fileName.slice(0, 255),
        rowCount: table.rows.length,
        createdCount: created,
        updatedCount: updated,
        unchangedCount: rows.length - created - updated,
        skippedCount: skippedRows.length,
        unitNotRecognisedCount: unitNotRecognised,
        skippedRows: skippedRows.slice(0, SKIPPED_ROWS_KEPT) as unknown as Prisma.InputJsonValue,
        createdById: user.id,
      },
      include: { supplier: { select: { id: true, legalName: true } } },
    });
    return toDto(load);
  }

  async overview(user: AuthenticatedUser): Promise<SupplierListingLoadsOverviewDto> {
    assertSuperAdmin(user);
    const [loads, totals, unmatched] = await Promise.all([
      this.prisma.supplierListingLoad.findMany({
        include: { supplier: { select: { id: true, legalName: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: RECENT_LOADS,
      }),
      this.prisma.supplierListing.groupBy({ by: ['supplierId'], _count: { _all: true } }),
      this.prisma.supplierListing.groupBy({
        by: ['supplierId'],
        where: { materialId: null },
        _count: { _all: true },
      }),
    ]);

    const names = await this.prisma.company.findMany({
      where: { id: { in: totals.map((t) => t.supplierId) } },
      select: { id: true, legalName: true },
      orderBy: [{ legalName: 'asc' }, { id: 'asc' }],
    });
    const totalBy = new Map(totals.map((t) => [t.supplierId, t._count._all]));
    const unmatchedBy = new Map(unmatched.map((t) => [t.supplierId, t._count._all]));

    return {
      loads: loads.map(toDto),
      suppliers: names.map((s) => ({
        supplier: { id: s.id, name: s.legalName },
        listings: totalBy.get(s.id) ?? 0,
        unmatched: unmatchedBy.get(s.id) ?? 0,
      })),
    };
  }

  /**
   * Insert the batch's new codes and update its known ones in one statement.
   * A row that would change nothing is not touched, so it is counted as
   * unchanged. A listing with a Pack Quantity keeps its selling unit: that
   * quantity was recorded against the unit the listing has.
   */
  private async upsertBatch(
    supplierId: string,
    userId: string,
    rows: ListingRow[],
  ): Promise<{ created: number; updated: number }> {
    const col = (field: keyof ListingRow) => rows.map((r) => r[field]);
    const result = await this.prisma.$queryRaw<Array<{ inserted: boolean }>>(Prisma.sql`
      INSERT INTO supplier_listings (
        id, supplier_id, supplier_code, product_name, selling_unit, manufacturer,
        manufacturer_part_number, barcode, image_url, created_by_id, updated_at
      )
      SELECT
        gen_random_uuid()::text, ${supplierId}, t.code, NULLIF(t.name, ''), NULLIF(t.unit, ''),
        NULLIF(t.manufacturer, ''), NULLIF(t.mpn, ''), NULLIF(t.barcode, ''),
        NULLIF(t.image, ''), ${userId}, now()
      FROM unnest(
        ${col('supplierCode')}::text[], ${col('productName')}::text[],
        ${col('sellingUnit')}::text[], ${col('manufacturer')}::text[],
        ${col('manufacturerPartNumber')}::text[], ${col('barcode')}::text[],
        ${col('imageUrl')}::text[]
      ) AS t(code, name, unit, manufacturer, mpn, barcode, image)
      ON CONFLICT (supplier_id, supplier_code) DO UPDATE SET
        product_name = COALESCE(EXCLUDED.product_name, supplier_listings.product_name),
        selling_unit = CASE
          WHEN supplier_listings.pack_quantity IS NOT NULL THEN supplier_listings.selling_unit
          ELSE COALESCE(EXCLUDED.selling_unit, supplier_listings.selling_unit)
        END,
        manufacturer = COALESCE(EXCLUDED.manufacturer, supplier_listings.manufacturer),
        manufacturer_part_number =
          COALESCE(EXCLUDED.manufacturer_part_number, supplier_listings.manufacturer_part_number),
        barcode = COALESCE(EXCLUDED.barcode, supplier_listings.barcode),
        image_url = COALESCE(EXCLUDED.image_url, supplier_listings.image_url),
        updated_at = now()
      WHERE
        (EXCLUDED.product_name IS NOT NULL
          AND EXCLUDED.product_name IS DISTINCT FROM supplier_listings.product_name)
        OR (EXCLUDED.selling_unit IS NOT NULL
          AND supplier_listings.pack_quantity IS NULL
          AND EXCLUDED.selling_unit IS DISTINCT FROM supplier_listings.selling_unit)
        OR (EXCLUDED.manufacturer IS NOT NULL
          AND EXCLUDED.manufacturer IS DISTINCT FROM supplier_listings.manufacturer)
        OR (EXCLUDED.manufacturer_part_number IS NOT NULL
          AND EXCLUDED.manufacturer_part_number
            IS DISTINCT FROM supplier_listings.manufacturer_part_number)
        OR (EXCLUDED.barcode IS NOT NULL
          AND EXCLUDED.barcode IS DISTINCT FROM supplier_listings.barcode)
        OR (EXCLUDED.image_url IS NOT NULL
          AND EXCLUDED.image_url IS DISTINCT FROM supplier_listings.image_url)
      RETURNING (xmax = 0) AS inserted
    `);
    const created = result.filter((r) => r.inserted).length;
    return { created, updated: result.length - created };
  }
}

/** The Master Catalogue's listings are the platform's: super admin only. */
function assertSuperAdmin(user: AuthenticatedUser): void {
  if (user.role !== UserRole.SUPER_ADMIN) {
    throw new ForbiddenException(ERR.materials.supplierListingSuperAdminOnly);
  }
}

async function readTable(
  file: ListingLoadFile | undefined,
): Promise<{ table: ListingFileTable; fileName: string }> {
  if (!file?.buffer?.length) throw new BadRequestException(ERR.materials.listingFileRequired);
  const table = await readListingFile(file.buffer);
  if (!table) throw new BadRequestException(ERR.materials.listingFileUnreadable);
  if (table.rows.length === 0) throw new BadRequestException(ERR.materials.listingFileEmpty);
  return { table, fileName: file.originalname };
}

function parseSource(raw: string): SupplierListingLoadSource {
  const source = SUPPLIER_LISTING_LOAD_SOURCES.find((s) => s === raw);
  if (!source) throw new BadRequestException(ERR.materials.listingLoadSourceInvalid);
  return source;
}

/** The mapping arrives as a JSON string, because the request is multipart. */
function parseMapping(raw: string): SupplierListingLoadMapping {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BadRequestException(ERR.materials.listingMappingInvalid);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new BadRequestException(ERR.materials.listingMappingInvalid);
  }
  const given = parsed as Record<string, unknown>;
  const mapping = {} as SupplierListingLoadMapping;
  for (const field of SUPPLIER_LISTING_LOAD_FIELDS) {
    const header = given[field];
    if (header !== undefined && header !== null && typeof header !== 'string') {
      throw new BadRequestException(ERR.materials.listingMappingInvalid);
    }
    mapping[field] = typeof header === 'string' && header.trim() !== '' ? header.trim() : null;
  }
  return mapping;
}

/** Field → column index in the file. The code and the name must be mapped. */
function resolveColumns(
  mapping: SupplierListingLoadMapping,
  headers: string[],
): Record<keyof ListingRow, number> {
  if (!mapping.supplierCode) throw new BadRequestException(ERR.materials.listingMappingNeedsCode);
  if (!mapping.productName) throw new BadRequestException(ERR.materials.listingMappingNeedsName);

  const columns = {} as Record<keyof ListingRow, number>;
  for (const field of SUPPLIER_LISTING_LOAD_FIELDS) {
    const header = mapping[field];
    if (header === null) {
      columns[field] = -1;
      continue;
    }
    const index = headers.indexOf(header);
    if (index === -1) {
      throw new BadRequestException(ERR.materials.listingMappingUnknownColumn(header));
    }
    columns[field] = index;
  }
  return columns;
}

/**
 * Read every row through the mapping. A row with no code, no name, a code too
 * long to store, or a code already seen in this file is skipped with its
 * reason. A unit the list does not know is left empty and counted; the row is
 * still loaded.
 */
function readRows(
  table: ListingFileTable,
  columns: Record<keyof ListingRow, number>,
): { rows: ListingRow[]; skippedRows: SupplierListingSkippedRowDto[]; unitNotRecognised: number } {
  const rows: ListingRow[] = [];
  const skippedRows: SupplierListingSkippedRowDto[] = [];
  const seen = new Set<string>();
  let unitNotRecognised = 0;

  for (const { fileRow, cells } of table.rows) {
    const cell = (field: keyof ListingRow) =>
      columns[field] === -1 ? '' : (cells[columns[field]] ?? '').replace(/\s+/g, ' ').trim();

    const supplierCode = cell('supplierCode');
    const skip = (reason: SupplierListingSkippedRowDto['reason']) =>
      skippedRows.push({ row: fileRow, supplierCode: supplierCode.slice(0, 100) || null, reason });

    if (!supplierCode) {
      skip('NO_CODE');
      continue;
    }
    if (supplierCode.length > MAX.supplierCode) {
      skip('CODE_TOO_LONG');
      continue;
    }
    const productName = cell('productName');
    if (!productName) {
      skip('NO_NAME');
      continue;
    }
    if (seen.has(supplierCode)) {
      skip('DUPLICATE_CODE');
      continue;
    }
    seen.add(supplierCode);

    const typedUnit = cell('sellingUnit');
    const sellingUnit = typedUnit ? (normalizeUnit(typedUnit) ?? '') : '';
    if (typedUnit && !sellingUnit) unitNotRecognised++;

    // A value too long for its column is left out, not cut into a wrong value.
    const fits = (value: string, max: number) => (value.length <= max ? value : '');
    rows.push({
      supplierCode,
      productName: productName.slice(0, MAX.productName),
      sellingUnit,
      manufacturer: cell('manufacturer').slice(0, MAX.manufacturer),
      manufacturerPartNumber: fits(cell('manufacturerPartNumber'), MAX.manufacturerPartNumber),
      barcode: fits(cell('barcode'), MAX.barcode),
      imageUrl: fits(cell('imageUrl'), MAX.imageUrl),
    });
  }
  return { rows, skippedRows, unitNotRecognised };
}

function toDto(load: LoadWithSupplier): SupplierListingLoadDto {
  return {
    id: load.id,
    supplier: { id: load.supplier.id, name: load.supplier.legalName },
    source: load.source as SupplierListingLoadSource,
    fileName: load.fileName,
    rowCount: load.rowCount,
    created: load.createdCount,
    updated: load.updatedCount,
    unchanged: load.unchangedCount,
    skipped: load.skippedCount,
    unitNotRecognised: load.unitNotRecognisedCount,
    skippedRows: load.skippedRows as unknown as SupplierListingSkippedRowDto[],
    createdAt: load.createdAt.toISOString(),
  };
}
