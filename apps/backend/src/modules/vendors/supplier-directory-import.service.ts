import { randomUUID } from 'crypto';

import {
  type VendorImportField,
  type VendorImportMapping,
  type VendorImportPreviewDto,
  type VendorImportReviewDto,
  type VendorImportSuggestionSource,
  VENDOR_IMPORT_FIELDS,
} from '@forethread/shared-types';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { CompanyStatus, CompanyType, Prisma, UserRole, UserStatus } from '@prisma/client';

import { ERR } from '../../common/constants/error-messages.const';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditAction, AuditService } from '../audit/audit.service';
import { GeminiService } from '../gemini/gemini.service';
import { type ListingFileTable, readListingFile } from '../materials/supplier-listing-file';

import {
  buildMappingPrompt,
  MAPPING_RESPONSE_SCHEMA,
  parseMappingResponse,
  suggestMappingFromHeaders,
} from './supplier-directory-import.mapping';
import {
  type ImportPlan,
  type ImportRow,
  type ImportState,
  buildImportPlan,
  countPlan,
  parseImportMapping,
  readImportRows,
  toReviewDto,
} from './supplier-directory-import.plan';

/** A supplier list is hundreds of rows. This keeps one import to one request. */
export const IMPORT_MAX_ROWS = 5000;
const SAMPLE_ROWS = 5;
/** Emails looked up per query. */
const LOOKUP_BATCH = 500;
/** The suggestion is a convenience: the step must not wait long for it. */
const AI_TIMEOUT_MS = 20_000;
const SAVE_TIMEOUT_MS = 60_000;

export interface DirectoryImportFile {
  buffer: Buffer;
  originalname: string;
}

/**
 * Supplier directory import (FOR-419, ADR-0022, decision 23).
 *
 * A company loads its existing supplier list from a file. The work is three
 * calls, and the file is sent with each one; nothing is kept between them:
 *
 * 1. `preview` reads the columns and suggests which column is which field.
 * 2. `review` works out what the import would do and saves nothing.
 * 3. `run` works it out again and saves it, all or nothing.
 *
 * What is written: new vendor records, the importing company's own link to
 * each vendor, the company's own branches, and contacts as contact-only reps
 * (no invitation token, FOR-272). A vendor, branch or rep that already exists
 * is never changed. This service has no email sender: an import cannot send
 * an email or an invitation.
 */
@Injectable()
export class SupplierDirectoryImportService {
  private readonly logger = new Logger(SupplierDirectoryImportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly gemini: GeminiService,
  ) {}

  async preview(
    file: DirectoryImportFile | undefined,
    user: AuthenticatedUser,
  ): Promise<VendorImportPreviewDto> {
    contractorId(user);
    const { table, fileName } = await readTable(file);
    const { mapping, source } = await this.suggestMapping(table);
    return {
      fileName,
      headers: table.headers,
      sampleRows: table.rows.slice(0, SAMPLE_ROWS).map((r) => r.cells),
      rowCount: table.rows.length,
      suggestedMapping: mapping,
      suggestedBy: source,
    };
  }

  /** What the import would do. Saves nothing. */
  async review(
    file: DirectoryImportFile | undefined,
    rawMapping: string,
    user: AuthenticatedUser,
  ): Promise<VendorImportReviewDto> {
    const companyId = contractorId(user);
    const { table, fileName } = await readTable(file);
    const plan = await this.plan(table, rawMapping, companyId);
    return toReviewDto(plan, { fileName, rowCount: table.rows.length }, false);
  }

  /** Work the plan out again and save it. All of it is saved, or none of it. */
  async run(
    file: DirectoryImportFile | undefined,
    rawMapping: string,
    user: AuthenticatedUser,
  ): Promise<VendorImportReviewDto> {
    const companyId = contractorId(user);
    const { table, fileName } = await readTable(file);
    const plan = await this.plan(table, rawMapping, companyId);

    try {
      await this.prisma.$transaction((tx) => save(tx, plan, companyId, user.id), {
        timeout: SAVE_TIMEOUT_MS,
      });
    } catch (error) {
      // Someone added the same vendor link, branch code or rep email between
      // the plan and the save. Nothing was written.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException(ERR.vendors.importChanged);
      }
      throw error;
    }

    await this.auditService.log({
      action: AuditAction.VENDOR_DIRECTORY_IMPORTED,
      performedById: user.id,
      targetType: 'Company',
      targetId: companyId,
      targetLabel: fileName.slice(0, 255),
      metadata: { ...countPlan(plan), fileRows: table.rows.length },
    });

    return toReviewDto(plan, { fileName, rowCount: table.rows.length }, true);
  }

  private async plan(
    table: ListingFileTable,
    rawMapping: string,
    companyId: string,
  ): Promise<ImportPlan> {
    const mapping = parseImportMapping(rawMapping);
    if (!mapping) throw new BadRequestException(ERR.vendors.importMappingInvalid);
    const rows = readImportRows(table, resolveColumns(mapping, table.headers));
    return buildImportPlan(rows, await this.loadState(rows, companyId));
  }

  /** Everything the plan needs to know about what already exists. */
  private async loadState(rows: ImportRow[], companyId: string): Promise<ImportState> {
    const vendorEmails = unique(rows.map((r) => r.vendorEmail));
    const contactEmails = unique(rows.map((r) => r.contact?.email ?? null));

    const assignments = await this.prisma.companyVendorAssignment.findMany({
      where: { contractorId: companyId },
      orderBy: [{ assignedAt: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        vendorId: true,
        vendor: {
          select: { legalName: true, tradeName: true, contactEmail: true, contactPhone: true },
        },
        branches: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: { id: true, code: true, name: true, address: true, region: true },
        },
      },
    });

    // The rule "add vendor" uses: a vendor is the same vendor when its company
    // email is the same. The oldest comes first, so the choice between two
    // vendors with one email is the same on every run.
    const platformVendors: ImportState['platformVendors'] = [];
    for (const emails of batches(vendorEmails)) {
      platformVendors.push(
        ...(await this.prisma.company.findMany({
          where: {
            type: CompanyType.VENDOR,
            OR: emails.map((email) => ({
              contactEmail: { equals: email, mode: 'insensitive' as const },
            })),
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: { id: true, legalName: true, contactEmail: true, contactPhone: true },
        })),
      );
    }

    const users: ImportState['users'] = [];
    for (const emails of batches(contactEmails)) {
      users.push(
        ...(await this.prisma.user.findMany({
          where: {
            OR: emails.map((email) => ({ email: { equals: email, mode: 'insensitive' as const } })),
          },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            email: true,
            name: true,
            phone: true,
            position: true,
            role: true,
            companyId: true,
          },
        })),
      );
    }

    return {
      ownVendors: assignments.map((a) => ({
        assignmentId: a.id,
        vendorId: a.vendorId,
        ...a.vendor,
        branches: a.branches,
      })),
      platformVendors,
      users,
    };
  }

  /**
   * The model's mapping, with the known header labels filling what it left
   * out. When the model is not set up, fails or answers nonsense, the header
   * labels alone. Never throws: a missing suggestion must not stop an import.
   */
  private async suggestMapping(
    table: ListingFileTable,
  ): Promise<{ mapping: VendorImportMapping; source: VendorImportSuggestionSource }> {
    if (this.gemini.isConfigured()) {
      try {
        const stop = new AbortController();
        const result = await withTimeout(
          this.gemini.generate({
            prompt: buildMappingPrompt(table),
            generationConfig: {
              temperature: 0,
              responseMimeType: 'application/json',
              responseSchema: MAPPING_RESPONSE_SCHEMA,
            },
            signal: stop.signal,
          }),
          AI_TIMEOUT_MS,
          () => stop.abort(),
        );
        const fromModel = parseMappingResponse(
          JSON.parse(stripCodeFence(result.text)),
          table.headers,
        );
        if (fromModel && Object.values(fromModel).some((header) => header !== null)) {
          return { mapping: suggestMappingFromHeaders(table.headers, fromModel), source: 'AI' };
        }
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'unknown error';
        this.logger.warn(`Column mapping suggestion failed, using header labels: ${reason}`);
      }
    }
    return { mapping: suggestMappingFromHeaders(table.headers), source: 'HEADERS' };
  }
}

/** Save the plan. Ids are made here so each kind of record is one statement. */
async function save(
  tx: Prisma.TransactionClient,
  plan: ImportPlan,
  companyId: string,
  userId: string,
): Promise<void> {
  const companies: Prisma.CompanyCreateManyInput[] = [];
  const assignments: Prisma.CompanyVendorAssignmentCreateManyInput[] = [];
  const branches: Prisma.VendorBranchCreateManyInput[] = [];
  const reps: Prisma.UserCreateManyInput[] = [];
  const branchContacts: Prisma.VendorBranchContactCreateManyInput[] = [];

  for (const vendor of plan.vendors) {
    const vendorId = vendor.vendorId ?? randomUUID();
    if (vendor.action === 'CREATE') {
      companies.push({
        id: vendorId,
        type: CompanyType.VENDOR,
        legalName: vendor.name,
        contactEmail: vendor.email,
        contactPhone: vendor.phone,
        legalAddress: vendor.address,
        status: CompanyStatus.ACTIVE,
      });
    }

    // The link between the importing company and the vendor. Branches hang
    // off it, which is what keeps them private to this company (ADR-0022).
    const assignmentId = vendor.assignmentId ?? randomUUID();
    if (vendor.action !== 'EXISTING') {
      assignments.push({ id: assignmentId, vendorId, contractorId: companyId });
    }

    const branchIdByCode = new Map<string, string>();
    for (const branch of vendor.branches) {
      const branchId = branch.branchId ?? randomUUID();
      branchIdByCode.set(branch.code, branchId);
      if (branch.action === 'CREATE') {
        branches.push({
          id: branchId,
          assignmentId,
          name: branch.name,
          code: branch.code,
          address: branch.address,
          region: branch.region,
        });
      }
    }

    for (const contact of vendor.contacts) {
      const repId = contact.userId ?? randomUUID();
      if (contact.action === 'CREATE') {
        // A contact-only rep (FOR-272): INVITED, with no invitation token, so
        // there is nothing to activate and nothing was sent.
        reps.push({
          id: repId,
          name: contact.name,
          email: contact.email,
          phone: contact.phone,
          position: contact.position ?? '',
          role: UserRole.VENDOR,
          status: UserStatus.INVITED,
          companyId: vendorId,
          invitedByUserId: userId,
        });
      }
      for (const code of contact.branchCodes) {
        const branchId = branchIdByCode.get(code);
        if (branchId) branchContacts.push({ branchId, userId: repId });
      }
    }
  }

  if (companies.length > 0) await tx.company.createMany({ data: companies });
  if (assignments.length > 0) await tx.companyVendorAssignment.createMany({ data: assignments });
  if (branches.length > 0) await tx.vendorBranch.createMany({ data: branches });
  if (reps.length > 0) await tx.user.createMany({ data: reps });
  if (branchContacts.length > 0) {
    // An existing rep may already be assigned to an existing branch.
    await tx.vendorBranchContact.createMany({ data: branchContacts, skipDuplicates: true });
  }
}

/** The importing company. A vendor user, or a user with no company, has none. */
function contractorId(user: AuthenticatedUser): string {
  if (user.role === UserRole.VENDOR || !user.companyId) {
    throw new ForbiddenException(ERR.vendors.importNeedsContractor);
  }
  return user.companyId;
}

async function readTable(
  file: DirectoryImportFile | undefined,
): Promise<{ table: ListingFileTable; fileName: string }> {
  if (!file?.buffer?.length) throw new BadRequestException(ERR.vendors.importFileRequired);
  const table = await readListingFile(file.buffer);
  if (!table) throw new BadRequestException(ERR.vendors.importFileUnreadable);
  if (table.rows.length === 0) throw new BadRequestException(ERR.vendors.importFileEmpty);
  if (table.rows.length > IMPORT_MAX_ROWS) {
    throw new BadRequestException(ERR.vendors.importTooManyRows(IMPORT_MAX_ROWS));
  }
  return { table, fileName: file.originalname };
}

/**
 * Field → column index in the file, or -1 for none. The supplier name must be
 * mapped, and a column can feed one field only.
 */
function resolveColumns(
  mapping: VendorImportMapping,
  headers: string[],
): Record<VendorImportField, number> {
  if (!mapping.vendorName) {
    throw new BadRequestException(ERR.vendors.importMappingNeedsVendorName);
  }
  const columns = {} as Record<VendorImportField, number>;
  const used = new Set<string>();
  for (const field of VENDOR_IMPORT_FIELDS) {
    const header = mapping[field];
    if (header === null) {
      columns[field] = -1;
      continue;
    }
    const index = headers.indexOf(header);
    if (index === -1) {
      throw new BadRequestException(ERR.vendors.importMappingUnknownColumn(header));
    }
    if (used.has(header)) {
      throw new BadRequestException(ERR.vendors.importMappingColumnUsedTwice(header));
    }
    used.add(header);
    columns[field] = index;
  }
  return columns;
}

function unique(values: Array<string | null>): string[] {
  return [...new Set(values.filter((v): v is string => v !== null))];
}

function batches(values: string[]): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < values.length; i += LOOKUP_BATCH) out.push(values.slice(i, i + LOOKUP_BATCH));
  return out;
}

/** The promise's value, or a rejection once `ms` has passed. */
async function withTimeout<T>(promise: Promise<T>, ms: number, onTimeout: () => void): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      onTimeout();
      reject(new Error(`no answer after ${ms}ms`));
    }, ms);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

function stripCodeFence(text: string): string {
  return text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
}
