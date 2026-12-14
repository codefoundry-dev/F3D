import {
  normalizeUnit,
  PRICE_BOOK_IMPORT_FIELDS,
  type PriceBookDeleteRowsResultDto,
  type PriceBookDetailDto,
  type PriceBookFilePreviewDto,
  type PriceBookImportDto,
  type PriceBookImportMapping,
  type PriceBookImportPreviewDto,
  type PriceBookRowDto,
  type PriceBookRowsDto,
  type PriceBookRowView,
  type PriceBookSkippedRowDto,
  type PriceBookSummaryDto,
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

import {
  type PriceFileTable,
  parsePrice,
  readPriceFile,
  suggestPriceMapping,
} from './price-book-file';
import { PriceBookRowsQueryDto } from './price-books.dto';

/** Rows written per statement. */
const BATCH_SIZE = 1000;
/** Skipped rows kept on the import's record; the count is always the full number. */
const SKIPPED_ROWS_KEPT = 500;
const SAMPLE_ROWS = 5;
const MAX_CODE = 100;
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

export interface PriceFile {
  buffer: Buffer;
  originalname: string;
}

/** One row of the file, read through the mapping and ready to store. */
interface PriceRow {
  supplierCode: string;
  /** A plain decimal string. */
  price: string;
  /** A unit code, or '' when the file has none for the row. */
  unit: string;
}

const BOOK_INCLUDE = {
  vendor: { select: { id: true, legalName: true } },
  branch: { select: { id: true, name: true, code: true } },
} satisfies Prisma.PriceBookInclude;

type BookWithNames = Prisma.PriceBookGetPayload<{ include: typeof BOOK_INCLUDE }>;
type ImportRow = Prisma.PriceBookImportGetPayload<object>;

interface BookCounts {
  total: number;
  matched: number;
  lastImportAt: Date | null;
}

/** What one import request asks for: the vendor, the branch and the column choices. */
export interface PriceImportInput {
  vendorId: string;
  branchId: string;
  mapping: string;
}

/**
 * A row of the file differs from the row the book holds: another price, or a
 * unit where the file gives one. A blank unit in the file is not a change.
 * `incoming` is the file's side (price as numeric(18,4), unit NULL when blank).
 */
const rowChanged = (incoming: { price: Prisma.Sql; unit: Prisma.Sql }, stored: Prisma.Sql) =>
  Prisma.sql`(${incoming.price} IS DISTINCT FROM ${stored}.price
    OR (${incoming.unit} IS NOT NULL AND ${incoming.unit} IS DISTINCT FROM ${stored}.unit))`;

/**
 * Price Books (FOR-420, FOR-421).
 *
 * A Price Book is one company's prices from one vendor, and from one branch
 * where the vendor has branches. Every read and write starts from the
 * caller's own company: a book id from another company is "not found", never
 * "forbidden", so its existence is not confirmed.
 *
 * A row is keyed by the supplier's code. It finds its Catalogue Item at read
 * time through the vendor's Supplier Listing with that code, so a row that is
 * unmatched today becomes matched once the listing is loaded and attached. An
 * import never creates a Catalogue Item or a Supplier Listing.
 *
 * An import applies differences: a changed price is updated, a new code is
 * added, and a code missing from the file is kept. The same file can be
 * previewed first: the preview reads it the same way and counts what the
 * import would do, and writes nothing. A row leaves a book only when a user
 * deletes it by hand.
 */
@Injectable()
export class PriceBooksService {
  constructor(private readonly prisma: PrismaService) {}

  /** The file's columns and a suggested mapping. Nothing is saved. */
  previewFile(file: PriceFile | undefined, user: AuthenticatedUser): PriceBookFilePreviewDto {
    ownCompanyId(user);
    const { table, fileName } = readTable(file);
    return {
      fileName,
      headers: table.headers,
      sampleRows: table.rows.slice(0, SAMPLE_ROWS).map((r) => r.cells),
      rowCount: table.rows.length,
      suggestedMapping: suggestPriceMapping(table.headers),
    };
  }

  /**
   * Import a price list into the company's Price Book for this vendor (and
   * branch), creating the book on its first import.
   */
  async importFile(
    file: PriceFile | undefined,
    input: PriceImportInput,
    user: AuthenticatedUser,
  ): Promise<PriceBookImportDto> {
    const companyId = ownCompanyId(user);
    const { table, fileName, branchId, rows, skippedRows, unitNotRecognised } =
      await this.readImport(file, input, companyId);
    const book = await this.findOrCreateBook(companyId, input.vendorId, branchId);
    const matched = await this.countMatched(
      input.vendorId,
      rows.map((r) => r.supplierCode),
    );

    const record = await this.prisma.priceBookImport.create({
      data: {
        priceBookId: book.id,
        fileName: fileName.slice(0, 255),
        rowCount: table.rows.length,
        matchedCount: matched,
        unmatchedCount: rows.length - matched,
        createdCount: 0,
        updatedCount: 0,
        unchangedCount: 0,
        skippedCount: skippedRows.length,
        unitNotRecognisedCount: unitNotRecognised,
        skippedRows: skippedRows.slice(0, SKIPPED_ROWS_KEPT) as unknown as Prisma.InputJsonValue,
        createdById: user.id,
      },
    });

    let created = 0;
    let updated = 0;
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      const result = await this.upsertBatch(book.id, record.id, rows.slice(i, i + BATCH_SIZE));
      created += result.created;
      updated += result.updated;
    }

    const [done] = await this.prisma.$transaction([
      this.prisma.priceBookImport.update({
        where: { id: record.id },
        data: {
          createdCount: created,
          updatedCount: updated,
          unchangedCount: rows.length - created - updated,
        },
      }),
      // The book's own date says when its prices last changed hands.
      this.prisma.priceBook.update({ where: { id: book.id }, data: { updatedAt: new Date() } }),
    ]);
    return toImportDto(done);
  }

  /**
   * What importing this file would do to the company's Price Book for this
   * vendor (and branch): the counts the import's report would give. Nothing is
   * written, and a first import's book is not created.
   */
  async previewImport(
    file: PriceFile | undefined,
    input: PriceImportInput,
    user: AuthenticatedUser,
  ): Promise<PriceBookImportPreviewDto> {
    const companyId = ownCompanyId(user);
    const { table, fileName, branchId, rows, skippedRows, unitNotRecognised } =
      await this.readImport(file, input, companyId);
    const book = await this.prisma.priceBook.findFirst({
      where: { companyId, vendorId: input.vendorId, branchId },
      select: { id: true },
    });
    const matched = await this.countMatched(
      input.vendorId,
      rows.map((r) => r.supplierCode),
    );

    // With no book yet, every row is new.
    let created = rows.length;
    let changed = 0;
    let notInFile = 0;
    if (book) {
      created = 0;
      for (let i = 0; i < rows.length; i += BATCH_SIZE) {
        const diff = await this.diffBatch(book.id, rows.slice(i, i + BATCH_SIZE));
        created += diff.created;
        changed += diff.changed;
      }
      const held = await this.prisma.priceBookRow.count({ where: { priceBookId: book.id } });
      notInFile = held - (rows.length - created);
    }

    return {
      fileName,
      priceBookId: book?.id ?? null,
      rowCount: table.rows.length,
      changed,
      created,
      unchanged: rows.length - created - changed,
      matched,
      unmatched: rows.length - matched,
      skipped: skippedRows.length,
      unitNotRecognised,
      notInFile,
      skippedRows: skippedRows.slice(0, SKIPPED_ROWS_KEPT),
    };
  }

  /** Delete rows of the caller's company's book by hand. Ids of other books are ignored. */
  async deleteRows(
    id: string,
    rowIds: string[],
    user: AuthenticatedUser,
  ): Promise<PriceBookDeleteRowsResultDto> {
    const book = await this.ownBook(id, user);
    const { count } = await this.prisma.priceBookRow.deleteMany({
      where: { priceBookId: book.id, id: { in: rowIds } },
    });
    return { deleted: count };
  }

  /** The company's Price Books, by vendor then branch. */
  async list(user: AuthenticatedUser): Promise<PriceBookSummaryDto[]> {
    const companyId = ownCompanyId(user);
    const books = await this.prisma.priceBook.findMany({
      where: { companyId },
      include: BOOK_INCLUDE,
      orderBy: [{ vendor: { legalName: 'asc' } }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    const counts = await this.countsFor(books.map((b) => b.id));
    return books
      .map((b) => toSummaryDto(b, counts.get(b.id)))
      .sort(
        (a, b) =>
          a.vendor.name.localeCompare(b.vendor.name) ||
          (a.branch?.name ?? '').localeCompare(b.branch?.name ?? ''),
      );
  }

  async get(id: string, user: AuthenticatedUser): Promise<PriceBookDetailDto> {
    const book = await this.ownBook(id, user);
    const [counts, lastImport] = await Promise.all([
      this.countsFor([book.id]),
      this.prisma.priceBookImport.findFirst({
        where: { priceBookId: book.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    ]);
    return {
      ...toSummaryDto(book, counts.get(book.id)),
      lastImport: lastImport ? toImportDto(lastImport) : null,
    };
  }

  /** A page of the book's rows, with each row's Catalogue Item where it has one. */
  async rows(
    id: string,
    query: Pick<PriceBookRowsQueryDto, 'view' | 'search' | 'page' | 'limit'>,
    user: AuthenticatedUser,
  ): Promise<PriceBookRowsDto> {
    const book = await this.ownBook(id, user);
    const view: PriceBookRowView = query.view ?? 'ALL';
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(MAX_LIMIT, Math.max(1, query.limit ?? DEFAULT_LIMIT));

    // "Not in the latest file" is measured against the book's newest import.
    const latest = await this.prisma.priceBookImport.findFirst({
      where: { priceBookId: book.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });

    const term = query.search?.trim();
    const like = term ? `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
    const conditions: Prisma.Sql[] = [Prisma.sql`r.price_book_id = ${book.id}`];
    if (view === 'MATCHED') conditions.push(Prisma.sql`m.id IS NOT NULL`);
    if (view === 'UNMATCHED') conditions.push(Prisma.sql`m.id IS NULL`);
    if (view === 'NOT_IN_LATEST') {
      conditions.push(
        latest
          ? Prisma.sql`r.last_seen_import_id IS DISTINCT FROM ${latest.id}`
          : Prisma.sql`FALSE`,
      );
    }
    if (like) {
      conditions.push(Prisma.sql`(r.supplier_code ILIKE ${like}
        OR m.internal_id ILIKE ${like} OR m.name ILIKE ${like})`);
    }
    const where = Prisma.join(conditions, ' AND ');
    // The row's Catalogue Item: through the vendor's listing with the same code.
    const from = Prisma.sql`
      FROM price_book_rows r
      LEFT JOIN supplier_listings sl
        ON sl.supplier_id = ${book.vendorId} AND sl.supplier_code = r.supplier_code
      LEFT JOIN materials m ON m.id = sl.material_id`;

    const [rows, total, counts, notInLatest] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{
          id: string;
          supplier_code: string;
          price: string;
          unit: string | null;
          updated_at: Date;
          material_id: string | null;
          internal_id: string | null;
          name: string | null;
        }>
      >(Prisma.sql`
        SELECT r.id, r.supplier_code, r.price::text AS price,
          COALESCE(r.unit, sl.selling_unit) AS unit, r.updated_at,
          m.id AS material_id, m.internal_id, m.name
        ${from}
        WHERE ${where}
        ORDER BY r.supplier_code ASC, r.id ASC
        LIMIT ${limit} OFFSET ${(page - 1) * limit}
      `),
      this.prisma.$queryRaw<Array<{ total: bigint }>>(Prisma.sql`
        SELECT count(*) AS total ${from} WHERE ${where}
      `),
      this.countsFor([book.id]),
      latest
        ? this.prisma.priceBookRow.count({
            where: {
              priceBookId: book.id,
              OR: [{ lastSeenImportId: null }, { lastSeenImportId: { not: latest.id } }],
            },
          })
        : 0,
    ]);

    const totalRows = Number(total[0]?.total ?? 0);
    const bookCounts = counts.get(book.id) ?? { total: 0, matched: 0, lastImportAt: null };
    return {
      items: rows.map(
        (r): PriceBookRowDto => ({
          id: r.id,
          supplierCode: r.supplier_code,
          price: trimPrice(r.price),
          unit: r.unit,
          item:
            r.material_id && r.name !== null
              ? { id: r.material_id, internalId: r.internal_id, name: r.name }
              : null,
          updatedAt: r.updated_at.toISOString(),
        }),
      ),
      meta: { page, limit, total: totalRows, totalPages: Math.ceil(totalRows / limit) },
      counts: {
        ALL: bookCounts.total,
        MATCHED: bookCounts.matched,
        UNMATCHED: bookCounts.total - bookCounts.matched,
        NOT_IN_LATEST: notInLatest,
      },
    };
  }

  /** The caller's company's book with this id, or 404. */
  private async ownBook(id: string, user: AuthenticatedUser): Promise<BookWithNames> {
    const companyId = ownCompanyId(user);
    const book = await this.prisma.priceBook.findFirst({
      where: { id, companyId },
      include: BOOK_INCLUDE,
    });
    if (!book) throw new NotFoundException(ERR.priceBooks.notFound);
    return book;
  }

  /**
   * Read an import request: the column choices, the file, the vendor and the
   * branch, then every row through the mapping. Shared by the preview and the
   * import so both read a file the same way. Writes nothing.
   */
  private async readImport(
    file: PriceFile | undefined,
    input: PriceImportInput,
    companyId: string,
  ) {
    const mapping = parseMapping(input.mapping);
    const { table, fileName } = readTable(file);
    const columnIndex = resolveColumns(mapping, table.headers);
    const branchId = await this.resolveVendorAndBranch(companyId, input.vendorId, input.branchId);
    return { table, fileName, branchId, ...readRows(table, columnIndex) };
  }

  /**
   * The vendor must be in the company's vendor list. When the company has
   * recorded branches of it, the prices are for one of them, and the branch
   * must be the company's own. Returns the branch id, or null.
   */
  private async resolveVendorAndBranch(
    companyId: string,
    vendorId: string,
    branchId: string,
  ): Promise<string | null> {
    const assignment = vendorId
      ? await this.prisma.companyVendorAssignment.findUnique({
          where: { vendorId_contractorId: { vendorId, contractorId: companyId } },
          select: {
            vendor: { select: { type: true } },
            branches: { select: { id: true } },
          },
        })
      : null;
    if (assignment?.vendor.type !== CompanyType.VENDOR) {
      throw new BadRequestException(ERR.priceBooks.vendorNotAssigned);
    }

    if (branchId) {
      if (!assignment.branches.some((b) => b.id === branchId)) {
        throw new NotFoundException(ERR.vendors.branchNotFound);
      }
      return branchId;
    }
    if (assignment.branches.length > 0) {
      throw new BadRequestException(ERR.priceBooks.branchRequired);
    }
    return null;
  }

  private async findOrCreateBook(
    companyId: string,
    vendorId: string,
    branchId: string | null,
  ): Promise<{ id: string }> {
    const where = { companyId, vendorId, branchId };
    const existing = await this.prisma.priceBook.findFirst({ where, select: { id: true } });
    if (existing) return existing;
    try {
      return await this.prisma.priceBook.create({ data: where, select: { id: true } });
    } catch (error) {
      // Two first imports at once: the other one created it.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const again = await this.prisma.priceBook.findFirst({ where, select: { id: true } });
        if (again) return again;
      }
      throw error;
    }
  }

  /** How many of these codes find a Catalogue Item through the vendor's listings. */
  private async countMatched(vendorId: string, codes: string[]): Promise<number> {
    if (codes.length === 0) return 0;
    const result = await this.prisma.$queryRaw<Array<{ matched: bigint }>>(Prisma.sql`
      SELECT count(*) AS matched FROM supplier_listings
      WHERE supplier_id = ${vendorId}
        AND material_id IS NOT NULL
        AND supplier_code = ANY(${codes}::text[])
    `);
    return Number(result[0]?.matched ?? 0);
  }

  /** Row counts, matched counts and last import date per book. */
  private async countsFor(bookIds: string[]): Promise<Map<string, BookCounts>> {
    if (bookIds.length === 0) return new Map();
    const [rows, imports] = await Promise.all([
      this.prisma.$queryRaw<Array<{ id: string; total: bigint; matched: bigint }>>(Prisma.sql`
        SELECT pb.id, count(r.id) AS total, count(sl.material_id) AS matched
        FROM price_books pb
        LEFT JOIN price_book_rows r ON r.price_book_id = pb.id
        LEFT JOIN supplier_listings sl
          ON sl.supplier_id = pb.vendor_id AND sl.supplier_code = r.supplier_code
        WHERE pb.id = ANY(${bookIds}::text[])
        GROUP BY pb.id
      `),
      this.prisma.priceBookImport.groupBy({
        by: ['priceBookId'],
        where: { priceBookId: { in: bookIds } },
        _max: { createdAt: true },
      }),
    ]);
    const lastBy = new Map(imports.map((i) => [i.priceBookId, i._max.createdAt]));
    return new Map(
      rows.map((r) => [
        r.id,
        {
          total: Number(r.total),
          matched: Number(r.matched),
          lastImportAt: lastBy.get(r.id) ?? null,
        },
      ]),
    );
  }

  /**
   * Insert the batch's new codes and update its changed ones in one statement.
   * A row whose price and unit are unchanged keeps its date and the import
   * that last wrote it, so it is counted as unchanged; only its "seen in this
   * file" mark moves. A blank unit never erases the unit a row already has.
   */
  private async upsertBatch(
    priceBookId: string,
    importId: string,
    rows: PriceRow[],
  ): Promise<{ created: number; updated: number }> {
    const changed = rowChanged(
      { price: Prisma.sql`EXCLUDED.price`, unit: Prisma.sql`EXCLUDED.unit` },
      Prisma.sql`price_book_rows`,
    );
    const result = await this.prisma.$queryRaw<
      Array<{ inserted: boolean; written: boolean }>
    >(Prisma.sql`
      INSERT INTO price_book_rows (
        id, price_book_id, supplier_code, price, unit,
        last_import_id, last_seen_import_id, updated_at
      )
      SELECT gen_random_uuid()::text, ${priceBookId}, t.code, t.price::numeric,
        NULLIF(t.unit, ''), ${importId}, ${importId}, now()
      FROM unnest(
        ${rows.map((r) => r.supplierCode)}::text[],
        ${rows.map((r) => r.price)}::text[],
        ${rows.map((r) => r.unit)}::text[]
      ) AS t(code, price, unit)
      ON CONFLICT (price_book_id, supplier_code) DO UPDATE SET
        price = EXCLUDED.price,
        unit = COALESCE(EXCLUDED.unit, price_book_rows.unit),
        last_seen_import_id = EXCLUDED.last_seen_import_id,
        last_import_id = CASE WHEN ${changed}
          THEN EXCLUDED.last_import_id ELSE price_book_rows.last_import_id END,
        updated_at = CASE WHEN ${changed} THEN now() ELSE price_book_rows.updated_at END
      RETURNING (xmax = 0) AS inserted,
        (last_import_id IS NOT DISTINCT FROM last_seen_import_id) AS written
    `);
    const created = result.filter((r) => r.inserted).length;
    const written = result.filter((r) => r.inserted || r.written).length;
    return { created, updated: written - created };
  }

  /**
   * What upsertBatch would do with this batch, without doing it: how many
   * codes are new to the book and how many would change a row it holds.
   */
  private async diffBatch(
    priceBookId: string,
    rows: PriceRow[],
  ): Promise<{ created: number; changed: number }> {
    const changed = rowChanged(
      { price: Prisma.sql`t.price::numeric(18,4)`, unit: Prisma.sql`NULLIF(t.unit, '')` },
      Prisma.sql`r`,
    );
    const result = await this.prisma.$queryRaw<
      Array<{ created: bigint; changed: bigint }>
    >(Prisma.sql`
      SELECT
        count(*) FILTER (WHERE r.id IS NULL) AS created,
        count(*) FILTER (WHERE r.id IS NOT NULL AND ${changed}) AS changed
      FROM unnest(
        ${rows.map((r) => r.supplierCode)}::text[],
        ${rows.map((r) => r.price)}::text[],
        ${rows.map((r) => r.unit)}::text[]
      ) AS t(code, price, unit)
      LEFT JOIN price_book_rows r
        ON r.price_book_id = ${priceBookId} AND r.supplier_code = t.code
    `);
    return {
      created: Number(result[0]?.created ?? 0),
      changed: Number(result[0]?.changed ?? 0),
    };
  }
}

/**
 * The caller's own company. A Price Book is a buyer's record: a vendor user,
 * or a user with no company (the super admin), has none.
 */
export function ownCompanyId(user: AuthenticatedUser): string {
  if (user.role === UserRole.VENDOR || !user.companyId) {
    throw new ForbiddenException(ERR.priceBooks.needsCompany);
  }
  return user.companyId;
}

function readTable(file: PriceFile | undefined): { table: PriceFileTable; fileName: string } {
  if (!file?.buffer?.length) throw new BadRequestException(ERR.priceBooks.fileRequired);
  const table = readPriceFile(file.buffer);
  if (!table) throw new BadRequestException(ERR.priceBooks.fileUnreadable);
  if (table.rows.length === 0) throw new BadRequestException(ERR.priceBooks.fileEmpty);
  return { table, fileName: file.originalname };
}

/** The mapping arrives as a JSON string, because the request is multipart. */
function parseMapping(raw: string): PriceBookImportMapping {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BadRequestException(ERR.priceBooks.mappingInvalid);
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new BadRequestException(ERR.priceBooks.mappingInvalid);
  }
  const given = parsed as Record<string, unknown>;
  const mapping = {} as PriceBookImportMapping;
  for (const field of PRICE_BOOK_IMPORT_FIELDS) {
    const header = given[field];
    if (header !== undefined && header !== null && typeof header !== 'string') {
      throw new BadRequestException(ERR.priceBooks.mappingInvalid);
    }
    mapping[field] = typeof header === 'string' && header.trim() !== '' ? header.trim() : null;
  }
  return mapping;
}

type ColumnIndex = Record<keyof PriceRow, number>;

/** Field → column index in the file. The code and the price must be mapped. */
function resolveColumns(mapping: PriceBookImportMapping, headers: string[]): ColumnIndex {
  if (!mapping.supplierCode) throw new BadRequestException(ERR.priceBooks.mappingNeedsCode);
  if (!mapping.price) throw new BadRequestException(ERR.priceBooks.mappingNeedsPrice);

  const columns = {} as ColumnIndex;
  for (const field of PRICE_BOOK_IMPORT_FIELDS) {
    const header = mapping[field];
    if (header === null) {
      columns[field] = -1;
      continue;
    }
    const index = headers.indexOf(header);
    if (index === -1) {
      throw new BadRequestException(ERR.priceBooks.mappingUnknownColumn(header));
    }
    columns[field] = index;
  }
  return columns;
}

/**
 * Read every row through the mapping. A row with no code, a code too long to
 * store, no price, a cell that is not a price, or a code already seen in this
 * file is skipped with its reason. A unit the list does not know is left
 * empty and counted; the row is still imported.
 */
export function readRows(
  table: PriceFileTable,
  columns: ColumnIndex,
): { rows: PriceRow[]; skippedRows: PriceBookSkippedRowDto[]; unitNotRecognised: number } {
  const rows: PriceRow[] = [];
  const skippedRows: PriceBookSkippedRowDto[] = [];
  const seen = new Set<string>();
  let unitNotRecognised = 0;

  for (const { fileRow, cells } of table.rows) {
    const cell = (field: keyof PriceRow) =>
      columns[field] === -1 ? '' : (cells[columns[field]] ?? '').replace(/\s+/g, ' ').trim();

    const supplierCode = cell('supplierCode');
    const skip = (reason: PriceBookSkippedRowDto['reason']) =>
      skippedRows.push({
        row: fileRow,
        supplierCode: supplierCode.slice(0, MAX_CODE) || null,
        reason,
      });

    if (!supplierCode) {
      skip('NO_CODE');
      continue;
    }
    if (supplierCode.length > MAX_CODE) {
      skip('CODE_TOO_LONG');
      continue;
    }
    const priceCell = cell('price');
    if (!priceCell) {
      skip('NO_PRICE');
      continue;
    }
    const price = parsePrice(priceCell);
    if (price === null) {
      skip('INVALID_PRICE');
      continue;
    }
    if (seen.has(supplierCode)) {
      skip('DUPLICATE_CODE');
      continue;
    }
    seen.add(supplierCode);

    const typedUnit = cell('unit');
    const unit = typedUnit ? (normalizeUnit(typedUnit) ?? '') : '';
    if (typedUnit && !unit) unitNotRecognised++;

    rows.push({ supplierCode, price, unit });
  }
  return { rows, skippedRows, unitNotRecognised };
}

/** "12.5000" → "12.50", "12.3450" → "12.345": two places at least. */
export function trimPrice(value: string): string {
  if (!value.includes('.')) return `${value}.00`;
  const [whole, fraction] = value.split('.');
  const kept = fraction.replace(/0+$/, '');
  return `${whole}.${kept.padEnd(2, '0')}`;
}

function toSummaryDto(book: BookWithNames, counts: BookCounts | undefined): PriceBookSummaryDto {
  const total = counts?.total ?? 0;
  const matched = counts?.matched ?? 0;
  return {
    id: book.id,
    vendor: { id: book.vendor.id, name: book.vendor.legalName },
    branch: book.branch
      ? { id: book.branch.id, name: book.branch.name, code: book.branch.code }
      : null,
    rowCount: total,
    matchedCount: matched,
    unmatchedCount: total - matched,
    lastImportAt: counts?.lastImportAt?.toISOString() ?? null,
    updatedAt: book.updatedAt.toISOString(),
  };
}

function toImportDto(record: ImportRow): PriceBookImportDto {
  return {
    id: record.id,
    priceBookId: record.priceBookId,
    fileName: record.fileName,
    rowCount: record.rowCount,
    matched: record.matchedCount,
    unmatched: record.unmatchedCount,
    created: record.createdCount,
    updated: record.updatedCount,
    unchanged: record.unchangedCount,
    skipped: record.skippedCount,
    unitNotRecognised: record.unitNotRecognisedCount,
    skippedRows: record.skippedRows as unknown as PriceBookSkippedRowDto[],
    createdAt: record.createdAt.toISOString(),
  };
}
