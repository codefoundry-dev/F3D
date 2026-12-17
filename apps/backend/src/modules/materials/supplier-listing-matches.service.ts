import { randomUUID } from 'node:crypto';

import {
  type StartSupplierListingMatchRunDto,
  type SupplierListingCandidateDto,
  type SupplierListingMatchMethod,
  type SupplierListingMatchRunDto,
  type SupplierListingMatchRunsOverviewDto,
  type SupplierListingMatchRunStatus,
  type SupplierListingMatchStatus,
  UNITS,
} from '@forethread/shared-types';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import { CompanyType, MaterialStatus, Prisma, UserRole } from '@prisma/client';

import { ERR } from '../../common/constants/error-messages.const';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { GeminiService } from '../gemini/gemini.service';
import { GeminiError } from '../gemini/gemini.types';

import { UNCATEGORISED } from './material-categories.service';
import {
  applyVerdict,
  batchJudgeLines,
  buildJudgePrompt,
  canBecomeItem,
  CatalogueMatchIndex,
  findAlternativePairs,
  findSureMatch,
  JUDGE_RESPONSE_SCHEMA,
  type JudgeLine,
  type JudgeVerdict,
  type MatchItem,
  type MatchListing,
  needsJudging,
  parseJudgeResponse,
  type ScoredListing,
  scoreCandidates,
  suggestPackQuantity,
  supplierAlreadyListed,
} from './supplier-listing-match';

/** Rows written per statement. */
const BATCH_SIZE = 500;
/** Model calls in flight at once. */
const AI_CONCURRENCY = 3;
const RECENT_RUNS = 10;

/** Units an item can be counted in: every unit that is not a kind of pack. */
const BASE_UNITS: ReadonlySet<string> = new Set(
  UNITS.filter((u) => u.kind !== 'pack').map((u) => u.code),
);

interface RunOptions {
  supplierId: string | null;
  createItems: boolean;
  useAi: boolean;
}

interface RunCounts {
  consideredCount: number;
  attachedBarcodeCount: number;
  attachedPartCount: number;
  newItemCount: number;
  newItemUnitAssumedCount: number;
  attachedNewItemCount: number;
  reviewCount: number;
  noMatchCount: number;
  alternativeCount: number;
  alternativePairCount: number;
  packSuggestionCount: number;
  aiJudgedCount: number;
  aiFailedCount: number;
}

interface ListingRow extends MatchListing {
  imageUrl: string | null;
  packQuantity: Prisma.Decimal | null;
  /** Items a person said are not this listing's item (FOR-415). */
  matchRejectedMaterialIds: string[];
}

interface Attachment {
  listingId: string;
  materialId: string;
  method: SupplierListingMatchMethod;
}

interface Outcome {
  listingId: string;
  status: SupplierListingMatchStatus;
  candidates: SupplierListingCandidateDto[];
}

type RunWithSupplier = Prisma.SupplierListingMatchRunGetPayload<{
  include: { supplier: { select: { id: true; legalName: true } } };
}>;

const RUN_INCLUDE = { supplier: { select: { id: true, legalName: true } } } as const;

/**
 * Match runs (FOR-414): attach each unmatched Supplier Listing to the
 * Catalogue Item it belongs to. See `supplier-listing-match.ts` for the rules.
 *
 * A run works through every unmatched listing, so it is started here and
 * finishes in the background; the page reads its report when it is done. Only
 * a sure match (same barcode, or same manufacturer and part number) attaches a
 * listing. Everything else is scored and left for a person. Running again is
 * safe: an attached listing is never looked at again, and an unmatched one has
 * its candidates worked out afresh.
 */
@Injectable()
export class SupplierListingMatchesService implements OnModuleInit {
  private readonly logger = new Logger(SupplierListingMatchesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gemini: GeminiService,
  ) {}

  /** A run that was under way when the server stopped can never finish. */
  async onModuleInit(): Promise<void> {
    try {
      await this.prisma.supplierListingMatchRun.updateMany({
        where: { status: 'RUNNING' },
        data: { status: 'FAILED', error: 'INTERRUPTED', finishedAt: new Date() },
      });
    } catch (err) {
      this.logger.warn(`Could not close interrupted match runs: ${messageOf(err)}`);
    }
  }

  async overview(user: AuthenticatedUser): Promise<SupplierListingMatchRunsOverviewDto> {
    assertSuperAdmin(user);
    const [runs, unmatched, heldForReview] = await Promise.all([
      this.prisma.supplierListingMatchRun.findMany({
        include: RUN_INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: RECENT_RUNS,
      }),
      this.prisma.supplierListing.count({ where: { materialId: null } }),
      this.prisma.supplierListing.count({ where: { materialId: null, matchStatus: 'REVIEW' } }),
    ]);
    return {
      runs: runs.map(toDto),
      aiAvailable: this.gemini.isConfigured(),
      unmatched,
      heldForReview,
    };
  }

  /** Start a run and return it at once, still RUNNING. One run at a time. */
  async start(
    dto: StartSupplierListingMatchRunDto,
    user: AuthenticatedUser,
  ): Promise<SupplierListingMatchRunDto> {
    assertSuperAdmin(user);

    if (dto.supplierId) {
      const supplier = await this.prisma.company.findUnique({
        where: { id: dto.supplierId },
        select: { type: true },
      });
      if (supplier?.type !== CompanyType.VENDOR) {
        throw new NotFoundException(ERR.materials.supplierNotFound);
      }
    }
    const running = await this.prisma.supplierListingMatchRun.findFirst({
      where: { status: 'RUNNING' },
      select: { id: true },
    });
    if (running) throw new ConflictException(ERR.materials.listingMatchRunning);

    const options: RunOptions = {
      supplierId: dto.supplierId ?? null,
      createItems: dto.createItems ?? false,
      useAi: (dto.useAi ?? true) && this.gemini.isConfigured(),
    };
    const run = await this.prisma.supplierListingMatchRun.create({
      data: { status: 'RUNNING', ...options, createdById: user.id },
      include: RUN_INCLUDE,
    });

    // Not awaited: the request returns now and the run carries on.
    void this.execute(run.id, options, user.id);
    return toDto(run);
  }

  /** Run to the end and record the outcome. Never throws. */
  async execute(runId: string, options: RunOptions, userId: string): Promise<void> {
    try {
      const counts = await this.match(options, userId);
      await this.prisma.supplierListingMatchRun.update({
        where: { id: runId },
        data: { ...counts, status: 'DONE', finishedAt: new Date() },
      });
    } catch (err) {
      this.logger.error(`Match run ${runId} failed: ${messageOf(err)}`);
      await this.prisma.supplierListingMatchRun
        .update({
          where: { id: runId },
          data: { status: 'FAILED', error: messageOf(err).slice(0, 500), finishedAt: new Date() },
        })
        .catch(() => undefined);
    }
  }

  private async match(options: RunOptions, userId: string): Promise<RunCounts> {
    const counts: RunCounts = {
      consideredCount: 0,
      attachedBarcodeCount: 0,
      attachedPartCount: 0,
      newItemCount: 0,
      newItemUnitAssumedCount: 0,
      attachedNewItemCount: 0,
      reviewCount: 0,
      noMatchCount: 0,
      alternativeCount: 0,
      alternativePairCount: 0,
      packSuggestionCount: 0,
      aiJudgedCount: 0,
      aiFailedCount: 0,
    };

    const items = await this.loadItems();
    const baseUnitOf = new Map(items.map((item) => [item.id, item.uom]));
    const index = new CatalogueMatchIndex(items);
    await this.matchListings(options, userId, index, baseUnitOf, counts);
    // Every run finds the Suggested Alternative pairs afresh, over the whole
    // catalogue as the run has left it.
    counts.alternativePairCount = await this.rebuildAlternatives(index, baseUnitOf);
    return counts;
  }

  private async matchListings(
    options: RunOptions,
    userId: string,
    index: CatalogueMatchIndex,
    baseUnitOf: Map<string, string>,
    counts: RunCounts,
  ): Promise<void> {
    const listings: ListingRow[] = await this.prisma.supplierListing.findMany({
      where: { materialId: null, ...(options.supplierId && { supplierId: options.supplierId }) },
      select: {
        id: true,
        supplierId: true,
        supplierCode: true,
        productName: true,
        manufacturer: true,
        manufacturerPartNumber: true,
        barcode: true,
        sellingUnit: true,
        imageUrl: true,
        packQuantity: true,
        matchRejectedMaterialIds: true,
      },
      orderBy: [{ supplierId: 'asc' }, { supplierCode: 'asc' }],
    });
    counts.consideredCount = listings.length;
    if (listings.length === 0) return;

    const taken = await this.loadTakenSlots([...new Set(listings.map((l) => l.supplierId))]);

    const attachments: Attachment[] = [];
    const outcomes: Outcome[] = [];
    const newItems: Prisma.MaterialCreateManyInput[] = [];
    let open: ListingRow[] = [];

    // An item lists a supplier once, so a second listing from the same
    // supplier is held for a person rather than attached.
    const attachOrHold = (
      listing: ListingRow,
      materialId: string,
      method: Attachment['method'],
    ) => {
      // A person already said this item is not the listing's.
      if (listing.matchRejectedMaterialIds.includes(materialId)) {
        outcomes.push({ listingId: listing.id, status: 'NO_MATCH', candidates: [] });
        return false;
      }
      const slot = `${materialId}|${listing.supplierId}`;
      if (taken.has(slot)) {
        outcomes.push({
          listingId: listing.id,
          status: 'REVIEW',
          candidates: [supplierAlreadyListed(materialId)],
        });
        return false;
      }
      taken.add(slot);
      attachments.push({ listingId: listing.id, materialId, method });
      return true;
    };

    // Layer 1: sure matches against the items that exist.
    for (const listing of listings) {
      const sure = findSureMatch(listing, index);
      if (sure.kind === 'ATTACH') {
        if (attachOrHold(listing, sure.materialId, sure.method)) {
          if (sure.method === 'BARCODE') counts.attachedBarcodeCount += 1;
          else counts.attachedPartCount += 1;
        }
      } else if (sure.kind === 'HOLD') {
        outcomes.push({ listingId: listing.id, status: 'REVIEW', candidates: sure.candidates });
      } else {
        open.push(listing);
      }
    }

    // New items: a listing that names its manufacturer and part number, and
    // that nothing in the catalogue resembles, becomes an item. A later listing
    // for the same product then finds that item as a sure match.
    if (options.createItems) {
      const categoryId = await this.uncategorisedCategoryId();
      const createdIds = new Set<string>();
      const stillOpen: ListingRow[] = [];
      for (const listing of open) {
        if (!canBecomeItem(listing)) {
          stillOpen.push(listing);
          continue;
        }
        // Checked again: an item created a moment ago may be this product.
        const sure = findSureMatch(listing, index);
        if (sure.kind === 'ATTACH') {
          const toNewItem = createdIds.has(sure.materialId);
          if (attachOrHold(listing, sure.materialId, toNewItem ? 'NEW_ITEM' : sure.method)) {
            if (toNewItem) counts.attachedNewItemCount += 1;
            else if (sure.method === 'BARCODE') counts.attachedBarcodeCount += 1;
            else counts.attachedPartCount += 1;
          }
          continue;
        }
        if (sure.kind === 'HOLD') {
          outcomes.push({ listingId: listing.id, status: 'REVIEW', candidates: sure.candidates });
          continue;
        }
        if (scoreCandidates(listing, index).same.length > 0) {
          stillOpen.push(listing);
          continue;
        }

        const id = randomUUID();
        const { unit, assumed } = baseUnitFor(listing);
        const name = (listing.productName ?? '').trim().slice(0, 255);
        newItems.push({
          id,
          name,
          categoryId,
          uom: unit,
          upc: listing.barcode,
          manufacturer: listing.manufacturer,
          manufacturerPartNumber: listing.manufacturerPartNumber,
          imageUrl: listing.imageUrl,
          status: MaterialStatus.PUBLIC,
          companyId: null,
          createdById: userId,
        });
        baseUnitOf.set(id, unit);
        index.add({
          id,
          name,
          manufacturer: listing.manufacturer,
          manufacturerPartNumber: listing.manufacturerPartNumber,
          barcode: listing.barcode,
          categoryName: UNCATEGORISED,
          subCategory: null,
          description: null,
        });
        createdIds.add(id);
        counts.newItemCount += 1;
        if (assumed) counts.newItemUnitAssumedCount += 1;
        attachOrHold(listing, id, 'NEW_ITEM');
        counts.attachedNewItemCount += 1;
      }
      open = stillOpen;
    }

    // Layer 2: score what is left. Layer 3: the model judges the unsettled.
    const work = new Map<string, { listing: ListingRow; scored: ScoredListing }>(
      open.map((listing) => [listing.id, { listing, scored: scoreCandidates(listing, index) }]),
    );
    if (options.useAi) {
      const lines: JudgeLine[] = [...work.values()]
        .filter((entry) => needsJudging(entry.scored))
        .map((entry) => ({ listing: entry.listing, shortlist: entry.scored.shortlist }));
      const verdicts = await this.judge(lines);
      for (const verdict of verdicts) {
        const entry = work.get(verdict.listingId);
        if (entry) entry.scored = applyVerdict(entry.listing, entry.scored, verdict);
      }
      counts.aiJudgedCount = verdicts.length;
      counts.aiFailedCount = lines.length - verdicts.length;
    }
    for (const { listing, scored: result } of work.values()) {
      outcomes.push({
        listingId: listing.id,
        status: result.same.length > 0 ? 'REVIEW' : 'NO_MATCH',
        candidates: [...result.same, ...result.alternatives],
      });
    }
    // An item a person rejected for a listing is not offered to them again.
    const rejected = new Map(
      listings
        .filter((l) => l.matchRejectedMaterialIds.length > 0)
        .map((l) => [l.id, new Set(l.matchRejectedMaterialIds)]),
    );
    for (const outcome of outcomes) {
      const refused = rejected.get(outcome.listingId);
      if (refused) {
        outcome.candidates = outcome.candidates.filter((c) => !refused.has(c.materialId));
        outcome.status = outcome.candidates.some((c) => c.relation === 'SAME')
          ? 'REVIEW'
          : 'NO_MATCH';
      }
      if (outcome.status === 'REVIEW') counts.reviewCount += 1;
      else counts.noMatchCount += 1;
      if (outcome.candidates.some((c) => c.relation === 'ALTERNATIVE'))
        counts.alternativeCount += 1;
    }

    // Write: the new items first, so the listings have something to attach to.
    for (let i = 0; i < newItems.length; i += BATCH_SIZE) {
      await this.prisma.material.createMany({ data: newItems.slice(i, i + BATCH_SIZE) });
    }
    for (let i = 0; i < attachments.length; i += BATCH_SIZE) {
      await this.writeAttachments(attachments.slice(i, i + BATCH_SIZE));
    }
    for (let i = 0; i < outcomes.length; i += BATCH_SIZE) {
      await this.writeOutcomes(outcomes.slice(i, i + BATCH_SIZE));
    }
    counts.packSuggestionCount = await this.writePackSuggestions(listings);
  }

  /**
   * Replace the pairs a run found with the ones found now. Pairs kept from a
   * listing a person attached (source LISTING) are not the run's to remove.
   * Returns the number of pairs, each counted once.
   */
  private async rebuildAlternatives(
    index: CatalogueMatchIndex,
    baseUnitOf: ReadonlyMap<string, string>,
  ): Promise<number> {
    const pairs = await findAlternativePairs(index, baseUnitOf);
    await this.prisma.$transaction(
      async (tx) => {
        await tx.catalogueItemAlternative.deleteMany({ where: { source: 'NAME' } });
        for (let i = 0; i < pairs.length; i += BATCH_SIZE) {
          await tx.catalogueItemAlternative.createMany({
            data: pairs.slice(i, i + BATCH_SIZE).map((pair) => ({
              materialId: pair.materialId,
              alternativeId: pair.alternativeId,
              similarity: pair.similarity,
              source: 'NAME',
            })),
            skipDuplicates: true,
          });
        }
      },
      { timeout: 120_000 },
    );
    return pairs.length / 2;
  }

  /** Every Master Catalogue item, with what matching reads and its Base Unit. */
  private async loadItems(): Promise<Array<MatchItem & { uom: string }>> {
    const rows = await this.prisma.material.findMany({
      where: { companyId: null, status: MaterialStatus.PUBLIC, mergedIntoId: null },
      select: {
        id: true,
        name: true,
        manufacturer: true,
        brand: true,
        manufacturerPartNumber: true,
        upc: true,
        uom: true,
        subCategory: true,
        description: true,
        category: { select: { name: true } },
        attributeValues: { select: { name: true, value: true, checkedAt: true } },
      },
      orderBy: { id: 'asc' },
    });
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      manufacturer: row.manufacturer ?? row.brand,
      manufacturerPartNumber: row.manufacturerPartNumber,
      barcode: row.upc,
      uom: row.uom,
      categoryName: row.category.name,
      subCategory: row.subCategory,
      description: row.description,
      checked: row.attributeValues,
    }));
  }

  /** "item|supplier" for every listing those suppliers already have on an item. */
  private async loadTakenSlots(supplierIds: string[]): Promise<Set<string>> {
    const rows = await this.prisma.supplierListing.findMany({
      where: { materialId: { not: null }, supplierId: { in: supplierIds } },
      select: { materialId: true, supplierId: true },
    });
    return new Set(rows.map((row) => `${row.materialId}|${row.supplierId}`));
  }

  private async uncategorisedCategoryId(): Promise<string> {
    const category = await this.prisma.materialCategory.upsert({
      where: { name: UNCATEGORISED },
      create: { name: UNCATEGORISED },
      update: {},
      select: { id: true },
    });
    return category.id;
  }

  /**
   * Ask the model about each line's shortlist, a few batches at a time. Never
   * throws: a batch that fails or returns something unreadable gives no
   * verdicts, and its listings keep their scores. Once the model's quota is
   * used up no further batch is sent: each one would only fail.
   */
  private async judge(lines: JudgeLine[]): Promise<JudgeVerdict[]> {
    const batches = batchJudgeLines(lines);
    const verdicts: JudgeVerdict[] = [];
    let quotaUsedUp = false;
    for (let i = 0; i < batches.length && !quotaUsedUp; i += AI_CONCURRENCY) {
      const results = await Promise.all(
        batches.slice(i, i + AI_CONCURRENCY).map(async (batch) => {
          try {
            const result = await this.gemini.generate({
              prompt: buildJudgePrompt(batch),
              generationConfig: {
                temperature: 0,
                responseMimeType: 'application/json',
                responseSchema: JUDGE_RESPONSE_SCHEMA,
              },
            });
            return parseJudgeResponse(JSON.parse(stripCodeFence(result.text)), batch);
          } catch (err) {
            if (err instanceof GeminiError && err.code === 'QUOTA_EXHAUSTED') quotaUsedUp = true;
            this.logger.warn(`Listing match batch failed, keeping scores: ${messageOf(err)}`);
            return [];
          }
        }),
      );
      for (const batchVerdicts of results) verdicts.push(...batchVerdicts);
    }
    return verdicts;
  }

  /** Attach listings to their items. A listing attached meanwhile is left alone. */
  private async writeAttachments(batch: Attachment[]): Promise<void> {
    await this.prisma.$executeRaw(Prisma.sql`
      UPDATE supplier_listings AS l SET
        material_id = t.material_id,
        match_method = t.method,
        match_status = NULL,
        match_candidates = NULL,
        match_top_confidence = NULL,
        match_checked_at = now(),
        updated_at = now()
      FROM unnest(
        ${batch.map((a) => a.listingId)}::text[],
        ${batch.map((a) => a.materialId)}::text[],
        ${batch.map((a) => a.method)}::text[]
      ) AS t(id, material_id, method)
      WHERE l.id = t.id AND l.material_id IS NULL
    `);
  }

  /** Record where each unmatched listing stands. The listing's own data is not touched. */
  private async writeOutcomes(batch: Outcome[]): Promise<void> {
    await this.prisma.$executeRaw(Prisma.sql`
      UPDATE supplier_listings AS l SET
        match_status = t.status,
        match_candidates = t.candidates::jsonb,
        match_top_confidence = t.top::numeric,
        match_checked_at = now()
      FROM unnest(
        ${batch.map((o) => o.listingId)}::text[],
        ${batch.map((o) => o.status)}::text[],
        ${batch.map((o) => JSON.stringify(o.candidates))}::text[],
        ${batch.map((o) => topConfidence(o.candidates))}::text[]
      ) AS t(id, status, candidates, top)
      WHERE l.id = t.id AND l.material_id IS NULL
    `);
  }

  /**
   * Keep the pack quantity read from each name as a suggestion. A listing that
   * already has a Pack Quantity needs none.
   */
  private async writePackSuggestions(listings: ListingRow[]): Promise<number> {
    const suggestions = listings.flatMap((listing) => {
      if (listing.packQuantity !== null) return [];
      const suggestion = suggestPackQuantity(listing.productName);
      return suggestion ? [{ id: listing.id, ...suggestion }] : [];
    });
    for (let i = 0; i < suggestions.length; i += BATCH_SIZE) {
      const batch = suggestions.slice(i, i + BATCH_SIZE);
      await this.prisma.$executeRaw(Prisma.sql`
        UPDATE supplier_listings AS l SET
          suggested_pack_quantity = t.quantity::numeric,
          suggested_selling_unit = t.selling_unit,
          suggested_base_unit = t.base_unit
        FROM unnest(
          ${batch.map((s) => s.id)}::text[],
          ${batch.map((s) => String(s.quantity))}::text[],
          ${batch.map((s) => s.sellingUnit)}::text[],
          ${batch.map((s) => s.baseUnit)}::text[]
        ) AS t(id, quantity, selling_unit, base_unit)
        WHERE l.id = t.id
      `);
    }
    return suggestions.length;
  }
}

/**
 * The Base Unit a new item is given: the listing's own unit when it is one an
 * item can be counted in, else the unit its pack is counted in ("100M DRUM" is
 * counted in metres), else "each", which is an assumption the run reports.
 */
function baseUnitFor(listing: ListingRow): { unit: string; assumed: boolean } {
  if (listing.sellingUnit && BASE_UNITS.has(listing.sellingUnit)) {
    return { unit: listing.sellingUnit, assumed: false };
  }
  const pack = suggestPackQuantity(listing.productName);
  if (pack) return { unit: pack.baseUnit, assumed: false };
  return { unit: 'ea', assumed: true };
}

/** The best SAME candidate's confidence, as text for the database, or null. */
function topConfidence(candidates: SupplierListingCandidateDto[]): string | null {
  const same = candidates.filter((c) => c.relation === 'SAME').map((c) => c.confidence);
  return same.length > 0 ? Math.max(...same).toFixed(3) : null;
}

/** The Master Catalogue's listings are the platform's: super admin only. */
function assertSuperAdmin(user: AuthenticatedUser): void {
  if (user.role !== UserRole.SUPER_ADMIN) {
    throw new ForbiddenException(ERR.materials.supplierListingSuperAdminOnly);
  }
}

function stripCodeFence(text: string): string {
  return text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : 'unknown error';
}

function toDto(run: RunWithSupplier): SupplierListingMatchRunDto {
  return {
    id: run.id,
    status: run.status as SupplierListingMatchRunStatus,
    supplier: run.supplier ? { id: run.supplier.id, name: run.supplier.legalName } : null,
    createItems: run.createItems,
    useAi: run.useAi,
    considered: run.consideredCount,
    attachedByBarcode: run.attachedBarcodeCount,
    attachedByPart: run.attachedPartCount,
    newItems: run.newItemCount,
    newItemsUnitAssumed: run.newItemUnitAssumedCount,
    attachedToNewItems: run.attachedNewItemCount,
    heldForReview: run.reviewCount,
    noMatch: run.noMatchCount,
    withAlternatives: run.alternativeCount,
    alternativePairs: run.alternativePairCount,
    packSuggestions: run.packSuggestionCount,
    aiJudged: run.aiJudgedCount,
    aiFailed: run.aiFailedCount,
    error: run.error,
    createdAt: run.createdAt.toISOString(),
    finishedAt: run.finishedAt ? run.finishedAt.toISOString() : null,
  };
}
