import { randomUUID } from 'crypto';
import * as path from 'path';

import {
  CreateRfqDto,
  CreateRfqLineItemDto,
  RfqListQueryDto,
  SaveRfqDraftDto,
  SendRfqDto,
  UpdateRfqDto,
  VendorRfqStatus,
  buildPaginationMeta,
} from '@forethread/shared-types';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AccessTokenPurpose,
  AccessTokenSubject,
  AuditAction,
  CompanyType,
  NotificationEntityType,
  MaterialStatus,
  NotificationType,
  PoSourceOfCreation,
  PoStatus,
  PoType,
  Prisma,
  QuoteAuditAction,
  QuoteLineItemAvailability,
  QuoteLineItemStatus,
  QuoteResponseStatus,
  RfqStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { isUUID } from 'class-validator';

import { ERR } from '../../common/constants/error-messages.const';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PermissionsService } from '../../common/permissions';
import { loadMaterialSnapshots } from '../../common/utils/material-snapshot.util';
import { nextSequentialNumber } from '../../common/utils/sequential-number.util';
import { resolveSelectedRecipients } from '../../common/utils/vendor-recipients.util';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessTokensService } from '../access-tokens/access-tokens.service';
import { AuditService } from '../audit/audit.service';
import { BrandingService } from '../export/branding.service';
import { NotificationService } from '../notification-feed/notification.service';
import { EmailAttachment, EmailService } from '../notifications/email.service';
import { loadCompanyPoTerms } from '../purchase-orders/po-terms.util';
import { signLinePhotoUrls } from '../storage/line-photo.util';
import { StorageService } from '../storage/storage.service';
import { BRANCH_LABEL_SELECT } from '../vendors/vendor-access.util';

import { deliveryVarianceDays } from './quote-comparison';
import { AwardSplitDto } from './quote-response.dto';
import { collectProjectMemberEmails, normalizeCcEmails } from './rfq-cc.util';
import {
  catalogMaterialIds,
  isValidRfqLineItemInput,
  normalizeRfqLineItem,
  resolveRfqLineItemMaterialName,
} from './rfq-line-item.util';
import { formatRfqLocation } from './rfq-location.util';
import { RfqPriceBookService } from './rfq-price-book.service';
import { RfqVisibilityService } from './rfq-visibility.service';
import { VENDOR_STATUS_MAP, VENDOR_STATUS_TO_RFQ } from './vendor-status.constants';

/**
 * Quote lines are ordered explicitly wherever their order reaches the user — an
 * unordered scan returns heap order, which puts a just-updated row last. `id`
 * covers rows written before `lineNumber` existed.
 */
const QUOTE_LINE_ITEM_ORDER: Prisma.QuoteResponseLineItemOrderByWithRelationInput[] = [
  { lineNumber: 'asc' },
  { id: 'asc' },
];

/** Prisma includes shared by list & detail queries */
const RFQ_LIST_INCLUDE = {
  project: { select: { id: true, name: true, code: true } },
  deliveryLocation: { select: { id: true, label: true, address: true } },
  createdBy: { select: { id: true, name: true } },
  invitedVendors: { select: { vendor: { select: { id: true, legalName: true } } } },
  _count: { select: { lineItems: true, quoteResponses: true, invitedVendors: true } },
  quoteResponses: {
    select: {
      vendorId: true,
      status: true,
      totalCost: true,
      lineItems: { select: { status: true } },
    },
    distinct: ['vendorId' as const],
  },
} satisfies Prisma.RfqInclude;

/**
 * invitedVendors sub-include shared by the buyer & vendor detail queries. For a
 * vendor, getRfq wraps this with a `where` that scopes it to their own company —
 * competitors' company names and rep contact details (emails/phones) must never
 * reach a vendor.
 */
const RFQ_INVITED_VENDORS_INCLUDE = {
  // The Vendor Branch the invitation is addressed to (FOR-418), if any.
  branch: { select: BRANCH_LABEL_SELECT },
  // The reps the buyer chose for this RFQ (US 5.05); shown as the vendor's
  // contacts when present, otherwise the active company users are listed.
  contacts: {
    select: {
      user: {
        select: { id: true, name: true, role: true, phone: true, email: true, position: true },
      },
    },
  },
  vendor: {
    select: {
      id: true,
      legalName: true,
      logoUrl: true,
      legalAddress: true,
      specialisations: true,
      users: {
        where: { status: 'ACTIVE' },
        select: { id: true, name: true, role: true, phone: true, email: true, position: true },
      },
    },
  },
} satisfies Prisma.RfqVendorInclude;

/**
 * Quote-line slice carried on the RFQ detail: the delivery window + notes the
 * list cards need, plus each line's quoted price so the PO wizard can fill a
 * from-RFQ PO with the vendor's actual per-line price (FOR-391).
 */
const QUOTE_LINE_DETAIL_SELECT = {
  id: true,
  rfqLineItemId: true,
  unitPrice: true,
  quotedQuantity: true,
  approvedQuantity: true,
  deliveryDate: true,
  availability: true,
  notes: true,
  status: true,
} satisfies Prisma.QuoteResponseLineItemSelect;

const RFQ_DETAIL_INCLUDE = {
  project: { select: { id: true, name: true, code: true } },
  projects: { include: { project: { select: { id: true, name: true, code: true } } } },
  deliveryLocation: { select: { id: true, label: true, address: true } },
  createdBy: { select: { id: true, name: true } },
  lineItems: {
    include: {
      material: {
        select: {
          id: true,
          name: true,
          uom: true,
          imageUrl: true,
          internalId: true,
          sku: true,
          companyId: true,
        },
      },
      project: { select: { id: true, name: true } },
      deliveryLocation: { select: { id: true, label: true, address: true } },
      photoFile: { select: { key: true } },
    },
  },
  quoteResponses: {
    include: {
      vendor: { select: { legalName: true } },
      _count: { select: { attachments: true } },
      lineItems: {
        select: QUOTE_LINE_DETAIL_SELECT,
      },
    },
  },
  invitedVendors: {
    include: RFQ_INVITED_VENDORS_INCLUDE,
  },
  documents: {
    include: {
      file: { include: { uploadedBy: { select: { id: true, name: true, email: true } } } },
    },
    orderBy: { createdAt: 'desc' as const },
  },
} satisfies Prisma.RfqInclude;

/**
 * Project-member slice for the RFQ notification fan-outs: email for the CC /
 * email sends, id for the in-app feed, role + customRoleId so the recipients
 * can be filtered to those whose effective permissions include rfq.read.
 */
const RFQ_MEMBER_USER_SELECT = {
  id: true,
  email: true,
  status: true,
  role: true,
  customRoleId: true,
} satisfies Prisma.UserSelect;

export interface UpdateLineItemDto {
  materialId?: string;
  /** Only honoured on free-text / BOM lines — see `updateLineItem`. */
  materialName?: string;
  quantity?: number;
  unit?: string;
  description?: string | null;
  costCode?: string | null;
}

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

@Injectable()
export class RfqsService {
  private readonly webAppUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storageService: StorageService,
    private readonly emailService: EmailService,
    private readonly accessTokens: AccessTokensService,
    config: ConfigService,
    private readonly branding: BrandingService,
    private readonly notifications: NotificationService,
    private readonly rfqVisibility: RfqVisibilityService,
    private readonly permissions: PermissionsService,
    private readonly auditService: AuditService,
    private readonly rfqPriceBook: RfqPriceBookService,
  ) {
    this.webAppUrl = config.get<string>('WEB_APP_URL', 'http://localhost:5179');
  }

  private readonly logger = new Logger(RfqsService.name);

  /**
   * Best-effort PO_CREATED entry for a PO born from an RFQ award, so its
   * activity trail starts at creation (FOR-353). Never throws — a logging
   * failure must not fail the (already committed) award.
   */
  private async auditAwardPoCreated(
    poId: string,
    user: AuthenticatedUser,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.auditService.log({
        action: AuditAction.PO_CREATED,
        performedById: user.id,
        targetType: 'PurchaseOrder',
        targetId: poId,
        metadata: metadata as Prisma.InputJsonValue,
      });
    } catch (err) {
      this.logger.debug(
        `Failed to audit awarded PO creation: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  // ── List RFQs ──────────────────────────────────────────────────────────────

  async listRfqs(query: RfqListQueryDto, user: AuthenticatedUser) {
    const where = this.buildListWhere(query, user);
    const orderBy = this.buildOrderBy(query.sortBy ?? 'createdDate', query.sortDir ?? 'desc');

    if (query.minApprovedQuotes !== undefined || query.minApprovedVendors !== undefined) {
      const rfqIds = await this.getFilteredRfqIdsByApprovedQuotes(
        where,
        query.minApprovedQuotes,
        query.minApprovedVendors,
      );
      where.id = { in: rfqIds };
    }

    const isVendor = user.role === UserRole.VENDOR;

    const include = isVendor
      ? {
          ...RFQ_LIST_INCLUDE,
          quoteResponses: {
            where: { vendor: { users: { some: { id: user.id } } } },
            select: { vendorId: true, status: true },
            take: 1,
          },
        }
      : RFQ_LIST_INCLUDE;

    const [items, total] = await Promise.all([
      this.prisma.rfq.findMany({
        where,
        skip: query.skip,
        take: query.take,
        orderBy,
        include,
      }),
      this.prisma.rfq.count({ where }),
    ]);

    return {
      items: items.map((rfq) => {
        const rfqAny = rfq as Record<string, unknown>;
        const deliveryLocation = rfqAny.deliveryLocation as {
          label: string | null;
          address: string;
        } | null;
        const invitedVendors = (rfqAny.invitedVendors ?? []) as {
          vendor: { id: string; legalName: string };
        }[];
        const isPickUp = (rfqAny.isPickUp as boolean | undefined) ?? false;

        // PO/CA review metrics. Vendors get a trimmed quoteResponses select (no
        // totalCost / lineItems) and don't render these columns, so leave them empty.
        const responses = (rfqAny.quoteResponses ?? []) as Array<{
          status: string;
          totalCost?: Prisma.Decimal | null;
          lineItems?: { status: string }[];
        }>;
        const applVendors = isVendor ? 0 : responses.filter((r) => r.status === 'APPROVED').length;
        const approvedItems = isVendor
          ? 0
          : responses.reduce(
              (n, r) => n + (r.lineItems?.filter((li) => li.status === 'APPROVED').length ?? 0),
              0,
            );
        const declinedItems = isVendor
          ? 0
          : responses.reduce(
              (n, r) => n + (r.lineItems?.filter((li) => li.status === 'DECLINED').length ?? 0),
              0,
            );
        const receivedQuotes = isVendor ? [] : responses.filter((r) => r.status !== 'PENDING');
        const avgQuoteCost =
          receivedQuotes.length > 0
            ? receivedQuotes.reduce((sum, r) => sum + Number(r.totalCost ?? 0), 0) /
              receivedQuotes.length
            : null;

        return {
          id: rfq.id,
          rfqNumber: rfqAny.rfqNumber ?? null,
          projectName: rfq.project.name,
          projectId: rfq.projectId,
          /** Human-readable project code (PRJ-YYYY-NNN) — matches the Projects table. */
          projectCode: rfq.project.code,
          /** Primary project (US 5.05 — RFQs may span several projects). */
          project: { id: rfq.projectId, name: rfq.project.name },
          status: isVendor ? this.computeVendorStatus(rfq, user.id) : rfq.status,
          reqQuantities: rfq.totalRequestedQty,
          isPickUp,
          pickUp: isPickUp || !!rfq.pickUpLocation,
          deliveryLocationId: rfqAny.deliveryLocationId ?? null,
          deliveryLocation: formatRfqLocation(deliveryLocation),
          pickUpLocation: rfq.pickUpLocation,
          recVendors: rfq.quoteResponses.length,
          recQuotes: rfq._count.quoteResponses,
          invitedVendors: rfq._count.invitedVendors,
          invitedVendorNames: invitedVendors.map((iv) => iv.vendor.legalName),
          applVendors,
          approvedItems,
          declinedItems,
          avgQuoteCost,
          lineItems: rfq._count.lineItems,
          deadlineRange:
            rfq.deadlineStart && rfq.deadlineEnd
              ? `${rfq.deadlineStart.toISOString().split('T')[0]} - ${rfq.deadlineEnd.toISOString().split('T')[0]}`
              : null,
          deadlineEnd: rfq.deadlineEnd?.toISOString() ?? null,
          applIssues: 0,
          totalRequestedQty: rfq.totalRequestedQty,
          arcBlocksDist: null,
          createdDate: rfq.createdAt.toISOString(),
          createdBy: rfq.createdBy.name,
          createdByUserId: rfq.createdByUserId,
          lastModifiedBy: null,
        };
      }),
      meta: buildPaginationMeta(query.page ?? 1, query.take, total),
    };
  }

  // ── Get single RFQ ─────────────────────────────────────────────────────────

  async getRfq(id: string, user: AuthenticatedUser) {
    const isVendor = user.role === UserRole.VENDOR;

    const include = isVendor
      ? {
          ...RFQ_DETAIL_INCLUDE,
          quoteResponses: {
            // A vendor must only ever see their OWN quote responses. Without this
            // filter the include returns every invited vendor's quote, leaking
            // competitors' totalCost / discounts / coverage into the payload.
            where: { vendor: { users: { some: { id: user.id } } } },
            include: {
              vendor: { select: { legalName: true, users: { select: { id: true } } } },
              _count: { select: { attachments: true } },
              lineItems: {
                select: QUOTE_LINE_DETAIL_SELECT,
              },
            },
          },
          invitedVendors: {
            // Likewise scope the invited-vendor list to the vendor's own company —
            // otherwise the payload leaks every competitor company's name and their
            // reps' emails/phones to a vendor viewing the RFQ.
            where: { vendor: { users: { some: { id: user.id } } } },
            include: RFQ_INVITED_VENDORS_INCLUDE,
          },
        }
      : RFQ_DETAIL_INCLUDE;

    const rfq = await this.prisma.rfq.findUnique({
      where: { id },
      include,
    });

    if (!rfq) throw new NotFoundException(ERR.rfqs.notFound);

    // Project-based visibility (FOR-351) — also closes the previous gap where
    // the detail read carried no company/invitation check at all.
    await this.rfqVisibility.assertRfqVisible(user, rfq);

    // POs raised from this RFQ (FOR-396), so an awarded RFQ links to the draft
    // its award created instead of offering to create another. Buyers only.
    const purchaseOrders = isVendor
      ? []
      : ((await this.prisma.purchaseOrder.findMany({
          where: {
            rfqId: id,
            status: { not: PoStatus.CANCELLED },
            poType: { not: PoType.SPLIT },
          },
          select: { id: true, poNumber: true, status: true },
          orderBy: { createdAt: 'asc' },
        })) ?? []);

    // Compute vendor status from the vendor's own quote response
    let vendorStatus: string | undefined;
    // The current vendor user's own quote id (FOR-288) — keys the per-quote
    // message thread on the vendor side. Null for buyers / before they quote.
    let myQuoteResponseId: string | null = null;
    if (isVendor) {
      const STATUS_PRIORITY: Record<string, number> = {
        [QuoteResponseStatus.APPROVED]: 1,
        [QuoteResponseStatus.SUBMITTED]: 2,
        [QuoteResponseStatus.DECLINED]: 3,
        [QuoteResponseStatus.PENDING]: 4,
      };
      const vendorQuotes = (
        rfq.quoteResponses as Array<{
          id: string;
          vendorId: string;
          status: QuoteResponseStatus;
          vendor: { users: { id: string }[] };
        }>
      ).filter((qr) => qr.vendor.users.some((u) => u.id === user.id));
      const vendorQuote = vendorQuotes.sort(
        (a, b) => (STATUS_PRIORITY[a.status] ?? 99) - (STATUS_PRIORITY[b.status] ?? 99),
      )[0];
      myQuoteResponseId = vendorQuote?.id ?? null;
      vendorStatus = this.computeVendorStatus(
        {
          status: rfq.status,
          quoteResponses: vendorQuote
            ? [{ vendorId: vendorQuote.vendorId, status: vendorQuote.status }]
            : [],
        },
        user.id,
      );
    }

    const rfqAny = rfq as Record<string, unknown>;

    // All projects this RFQ spans (US 5.05), primary first.
    const rfqProjects = (rfqAny.projects ?? []) as {
      project: { id: string; name: string; code: string };
    }[];
    const projects = [
      { id: rfq.projectId, name: rfq.project.name, code: rfq.project.code },
      ...rfqProjects.map((rp) => rp.project).filter((p) => p.id !== rfq.projectId),
    ];
    const rfqDeliveryLocation = rfqAny.deliveryLocation as {
      label: string | null;
      address: string;
    } | null;
    const isPickUp = (rfqAny.isPickUp as boolean | undefined) ?? false;
    // Requester photos carried over from the source MR lines (FOR-404).
    const photoUrls = await signLinePhotoUrls(this.storageService, rfq.lineItems);
    // FOR-423: an invited vendor's quote form starts each line at the buying
    // company's Price Book price for them. Buyers see prices on the RFQ's
    // review step instead (FOR-422), so none are read for them here.
    const bookPrices =
      isVendor && user.companyId
        ? await this.rfqPriceBook.forInvitation(rfq.id, user.companyId)
        : new Map<string, number | null>();

    return {
      id: rfq.id,
      rfqNumber: rfqAny.rfqNumber ?? null,
      // Document name (US 5.05); legacy rows fall back to the project name.
      name: (rfqAny.name as string | null) ?? rfq.project.name,
      projectName: rfq.project.name,
      projectId: rfq.projectId,
      // Human-readable project code (PRJ-YYYY-NNN) shown wherever the UI labels a
      // "Project ID", mirroring the RFQ dashboard list.
      projectCode: rfq.project.code,
      projects,
      projectIds: projects.map((p) => p.id),
      // Vendor-only: the current user's own quote id, for the per-quote message
      // thread (FOR-288). Null for buyers and for vendors who haven't quoted.
      myQuoteResponseId,
      purchaseOrders,
      status: vendorStatus ?? rfq.status,
      isPickUp,
      pickUp: isPickUp || !!rfq.pickUpLocation,
      pickUpDate: rfq.pickUpDate?.toISOString() ?? null,
      deliveryLocationId: rfqAny.deliveryLocationId ?? null,
      deliveryLocation: formatRfqLocation(rfqDeliveryLocation),
      pickUpLocation: rfq.pickUpLocation,
      currency: rfqAny.currency ?? null,
      needByDate: rfqAny.needByDate ? (rfqAny.needByDate as Date).toISOString() : null,
      holdForRelease: rfqAny.holdForRelease ?? false,
      earliestDeliveryDate: rfqAny.earliestDeliveryDate
        ? (rfqAny.earliestDeliveryDate as Date).toISOString()
        : null,
      message: rfqAny.message ?? null,
      deadlineStart: rfq.deadlineStart?.toISOString() ?? null,
      deadlineEnd: rfq.deadlineEnd?.toISOString() ?? null,
      totalRequestedQty: rfq.totalRequestedQty,
      createdBy: { id: rfq.createdBy.id, name: rfq.createdBy.name },
      lineItems: rfq.lineItems.map((li) => {
        const liAny = li as Record<string, unknown>;
        const liProject = liAny.project as { id: string; name: string } | null | undefined;
        const liLocation = liAny.deliveryLocation as {
          id: string;
          label: string | null;
          address: string;
        } | null;
        const notes = (liAny.notes as string | null | undefined) ?? null;
        return {
          id: li.id,
          // Line-level project; falls back to the RFQ's primary project (US 5.05).
          projectId: (liAny.projectId as string | null | undefined) ?? null,
          projectName: liProject?.name ?? rfq.project.name,
          materialId: li.materialId,
          materialName: resolveRfqLineItemMaterialName(
            li as unknown as { material: { name: string } | null; materialName: string | null },
          ),
          // Live catalogue image (FOR-361) so buyers and vendors see what's being
          // quoted. Read through the material link rather than snapshotted, so a
          // corrected catalogue image reaches open RFQs; free-text lines get null.
          // A requester's own photo (FOR-404) wins over the catalogue image.
          imageUrl: photoUrls.get(li.id) ?? li.material?.imageUrl ?? null,
          // Internal ID of the Master Catalogue item (FOR-408); null for a
          // free-text line or a company's private material.
          internalId: li.material?.internalId ?? null,
          // Company Code of a company's private material (FOR-409); null for a
          // Master Catalogue item or a free-text line.
          companyCode: li.material?.companyId ? li.material.sku : null,
          description: li.description,
          notes,
          hasNotes: Boolean(notes),
          quantity: li.quantity,
          unit: li.unit,
          // Price per `unit` in the buyer's Price Book for this vendor (FOR-423).
          // Vendors only; null for buyers and for lines with no price.
          priceBookPrice: bookPrices.get(li.id) ?? null,
          // Catalogue codes carried on the line (US: materials list Cost Code,
          // UPC, Manufacturer Part Number, Tax Code wherever they appear).
          costCode: (liAny.costCode as string | null | undefined) ?? null,
          upc: (liAny.upc as string | null | undefined) ?? null,
          manufacturerPartNumber:
            (liAny.manufacturerPartNumber as string | null | undefined) ?? null,
          taxCode: (liAny.taxCode as string | null | undefined) ?? null,
          expectedDeliveryDate: liAny.expectedDeliveryDate
            ? (liAny.expectedDeliveryDate as Date).toISOString()
            : null,
          deliveryTime: (liAny.deliveryTime as string | null | undefined) ?? null,
          deliveryLocationId:
            (liAny.deliveryLocationId as string | null | undefined) ??
            rfqAny.deliveryLocationId ??
            null,
          deliveryLocation: formatRfqLocation(liLocation ?? rfqDeliveryLocation),
        };
      }),
      vendors:
        (
          rfq as unknown as {
            invitedVendors: {
              branch: { id: string; name: string; code: string; address: string } | null;
              contacts: {
                user: {
                  id: string;
                  name: string;
                  role: string;
                  phone: string | null;
                  email: string;
                  position: string;
                };
              }[];
              vendor: {
                id: string;
                legalName: string;
                logoUrl: string | null;
                legalAddress: string | null;
                specialisations: string[];
                users: {
                  id: string;
                  name: string;
                  role: string;
                  phone: string | null;
                  email: string;
                  position: string;
                }[];
              };
            }[];
          }
        ).invitedVendors?.map((iv) => {
          const hasApprovedQuote = rfq.quoteResponses.some(
            (qr) => qr.vendorId === iv.vendor.id && qr.status === QuoteResponseStatus.APPROVED,
          );
          // Prefer the explicitly-chosen reps (US 5.05); fall back to the vendor's
          // active users for legacy/quick-added vendors with no recorded contacts.
          const selectedContacts = (iv.contacts ?? []).map((c) => c.user);
          const contactUsers = selectedContacts.length > 0 ? selectedContacts : iv.vendor.users;
          return {
            id: iv.vendor.id,
            name: iv.vendor.legalName,
            avatarUrl: iv.vendor.logoUrl,
            category:
              iv.vendor.specialisations.length > 0 ? iv.vendor.specialisations.join(', ') : null,
            location: iv.vendor.legalAddress,
            approved: hasApprovedQuote,
            // Branches are private to the buying company (ADR-0022): a vendor
            // sees the branch of their own invitation only.
            branch: !isVendor || iv.vendor.id === user.companyId ? (iv.branch ?? null) : null,
            contacts: contactUsers.map((u) => ({
              id: u.id,
              name: u.name,
              role: u.position || u.role,
              phone: u.phone,
              email: u.email,
            })),
          };
        }) ?? [],
      quoteResponses: rfq.quoteResponses.map((qr) => {
        const expectedByRfqLine = new Map(
          rfq.lineItems.map((li) => {
            const expected =
              (li as unknown as { expectedDeliveryDate: Date | null }).expectedDeliveryDate ??
              rfq.needByDate;
            return [li.id, expected?.toISOString() ?? null] as const;
          }),
        );
        const qrAny = qr as unknown as {
          _count?: { attachments: number };
          lineItems?: {
            id: string;
            rfqLineItemId: string;
            unitPrice: Prisma.Decimal;
            quotedQuantity: number;
            approvedQuantity: number | null;
            deliveryDate: Date | null;
            availability: string;
            notes: string | null;
            status: string;
          }[];
          bulkDeliveryTime?: Date | null;
        };
        // Committed delivery window across the lines the vendor actually quoted
        // (US 5.06 list cards show "Earliest Delivery: <min> - <max>").
        const deliveryTimes = (qrAny.lineItems ?? [])
          .filter((li) => li.availability !== 'NO_QUOTE' && li.deliveryDate)
          .map((li) => (li.deliveryDate as Date).getTime());
        const bulkTime = qrAny.bulkDeliveryTime ? qrAny.bulkDeliveryTime.getTime() : null;
        const allTimes = bulkTime !== null ? [bulkTime] : deliveryTimes;
        // FOR-392: each quoted line's delivery against the line's expected date.
        const quoteLines = (qrAny.lineItems ?? []).map((li) => {
          const quoted = li.availability !== 'NO_QUOTE' && li.deliveryDate;
          return {
            li,
            variance: quoted
              ? deliveryVarianceDays(
                  (li.deliveryDate as Date).toISOString(),
                  expectedByRfqLine.get(li.rfqLineItemId) ?? null,
                )
              : null,
          };
        });
        const lateVariances = quoteLines
          .map((ql) => ql.variance)
          .filter((v): v is number => v !== null && v > 0);
        return {
          id: qr.id,
          vendorId: qr.vendorId,
          vendorName: qr.vendor.legalName,
          totalCost: Number(qr.totalCost),
          discountPercent: qr.discountPercent ? Number(qr.discountPercent) : null,
          discountAmount: qr.discountAmount ? Number(qr.discountAmount) : null,
          itemsCovered: qr.itemsCovered,
          totalItems: qr.totalItems,
          status: qr.status,
          submittedAt: qr.submittedAt?.toISOString() ?? null,
          earliestDeliveryDate:
            allTimes.length > 0 ? new Date(Math.min(...allTimes)).toISOString() : null,
          latestDeliveryDate:
            allTimes.length > 0 ? new Date(Math.max(...allTimes)).toISOString() : null,
          attachmentCount: qrAny._count?.attachments ?? 0,
          hasNotes: (qrAny.lineItems ?? []).some((li) => !!li.notes) || !!qr.message,
          // Per-line quoted prices (FOR-391) — the PO wizard prices from-RFQ lines
          // from these instead of spreading the quote total across lines.
          // Lines quoted after their expected date, and the worst slip in days.
          lateLineCount: lateVariances.length,
          maxLateDays: lateVariances.length > 0 ? Math.max(...lateVariances) : null,
          hasDeliveryComparison: quoteLines.some((ql) => ql.variance !== null),
          lineItems: quoteLines.map(({ li, variance }) => ({
            id: li.id,
            rfqLineItemId: li.rfqLineItemId,
            unitPrice: Number(li.unitPrice),
            quotedQuantity: li.quotedQuantity,
            approvedQuantity: li.approvedQuantity,
            availability: li.availability,
            status: li.status,
            deliveryDate: li.deliveryDate?.toISOString() ?? null,
            deliveryVarianceDays: variance,
          })),
        };
      }),
      documents: rfq.documents.map((doc) => ({
        id: doc.id,
        name: doc.file.filename,
        fileId: doc.fileId,
        // RFQ files always have an uploader; typed nullable since FOR-290
        // email-intake files share the File model.
        uploadedBy: doc.file.uploadedBy
          ? {
              name: doc.file.uploadedBy.name,
              email: doc.file.uploadedBy.email,
              avatarUrl: null,
            }
          : null,
        uploadedAt: doc.createdAt.toISOString(),
      })),
      createdAt: rfq.createdAt.toISOString(),
      updatedAt: rfq.updatedAt.toISOString(),
    };
  }

  // ── Copy RFQ ───────────────────────────────────────────────────────────────

  async copyRfq(id: string, user: AuthenticatedUser) {
    const source = await this.prisma.rfq.findUnique({
      where: { id },
      include: { lineItems: true, projects: true },
    });

    if (!source) throw new NotFoundException(ERR.rfqs.notFound);
    this.assertCompanyAccess(user, source.companyId);

    const sourceAny = source as Record<string, unknown>;
    const sourceProjects = (sourceAny.projects ?? []) as { projectId: string }[];
    // Primary first, then any additional projects the source spanned.
    const projectIds = this.resolveProjectIds(source.projectId, [
      source.projectId,
      ...sourceProjects.map((p) => p.projectId),
    ]);
    const rfqNumber = await nextSequentialNumber(this.prisma, 'rfq', 'RFQ', source.companyId);
    const copy = await this.prisma.rfq.create({
      data: {
        rfqNumber,
        companyId: source.companyId,
        projectId: source.projectId,
        createdByUserId: user.id,
        status: RfqStatus.DRAFT,
        deliveryLocationId: sourceAny.deliveryLocationId as string | undefined,
        isPickUp: (sourceAny.isPickUp as boolean) ?? false,
        pickUpLocation: source.pickUpLocation,
        pickUpDate: source.pickUpDate,
        currency: sourceAny.currency as string | undefined,
        needByDate: sourceAny.needByDate as Date | undefined,
        holdForRelease: (sourceAny.holdForRelease as boolean) ?? false,
        earliestDeliveryDate: sourceAny.earliestDeliveryDate as Date | undefined,
        message: sourceAny.message as string | undefined,
        deadlineStart: source.deadlineStart,
        deadlineEnd: source.deadlineEnd,
        totalRequestedQty: source.totalRequestedQty,
        projects: {
          create: projectIds.map((projectId) => ({ projectId })),
        },
        lineItems: {
          create: source.lineItems.map((li) => ({
            materialId: (li as Record<string, unknown>).materialId as string | null,
            materialName: (li as Record<string, unknown>).materialName as string | null,
            photoFileId: (li as Record<string, unknown>).photoFileId as string | null | undefined,
            quantity: li.quantity,
            unit: li.unit,
            description: li.description,
            notes: (li as Record<string, unknown>).notes as string | null,
            costCode: (li as Record<string, unknown>).costCode as string | undefined,
            upc: (li as Record<string, unknown>).upc as string | undefined,
            manufacturerPartNumber: (li as Record<string, unknown>).manufacturerPartNumber as
              | string
              | undefined,
            taxCode: (li as Record<string, unknown>).taxCode as string | undefined,
            pickUp: (li as Record<string, unknown>).pickUp as boolean | undefined,
            projectId: (li as Record<string, unknown>).projectId as string | null,
            deliveryLocationId: (li as Record<string, unknown>).deliveryLocationId as string | null,
            expectedDeliveryDate: (li as Record<string, unknown>)
              .expectedDeliveryDate as Date | null,
            deliveryTime: (li as Record<string, unknown>).deliveryTime as string | null,
          })),
        },
      } as never,
    });

    return { id: copy.id };
  }

  // ── Archive RFQ ────────────────────────────────────────────────────────────

  async archiveRfq(id: string, user: AuthenticatedUser) {
    const rfq = await this.prisma.rfq.findUnique({
      where: { id },
      select: { id: true, status: true, companyId: true },
    });

    if (!rfq) throw new NotFoundException(ERR.rfqs.notFound);
    this.assertCompanyAccess(user, rfq.companyId);

    if (rfq.status !== RfqStatus.CLOSED) {
      throw new BadRequestException(ERR.rfqs.onlyClosedCanArchive);
    }

    await this.prisma.rfq.update({
      where: { id },
      data: { status: RfqStatus.CANCELLED },
    });

    return { success: true };
  }

  /**
   * Validate a set of line items regardless of source (FOR-204): each must carry
   * a catalog material or a free-text name, and every referenced catalog
   * material id must exist. BOM-sourced lines (name only) skip the id check.
   */
  private async assertLineItemsValid(lineItems: CreateRfqLineItemDto[]) {
    if (lineItems.some((li) => !isValidRfqLineItemInput(li))) {
      throw new BadRequestException(ERR.rfqs.invalidLineItem);
    }
    const materialIds = catalogMaterialIds(lineItems);
    if (materialIds.length === 0) return;
    const uniqueIds = [...new Set(materialIds)];
    const materials = await this.prisma.material.findMany({
      where: { id: { in: uniqueIds } },
      select: { id: true },
    });
    if (materials.length !== uniqueIds.length) {
      throw new BadRequestException(ERR.rfqs.invalidMaterialIds);
    }
  }

  /**
   * Build the persisted line-item create rows, snapshotting each catalogue
   * material's UPC / MPN / tax code and pre-filling its cost code (US: materials
   * carry these codes; cost code defaults onto the line but stays editable).
   */
  private async buildLineItemCreates(
    lineItems: CreateRfqLineItemDto[],
  ): Promise<ReturnType<typeof normalizeRfqLineItem>[]> {
    const snapshots = await loadMaterialSnapshots(this.prisma, catalogMaterialIds(lineItems));
    return lineItems.map((li) => normalizeRfqLineItem(li, snapshots));
  }

  // ── Create RFQ ────────────────────────────────────────────────────────────

  async createRfq(dto: CreateRfqDto, user: AuthenticatedUser) {
    // The full ordered project set (US 5.05): first entry is the primary project.
    const projectIds = this.resolveProjectIds(dto.projectId, dto.projectIds);
    const primaryProjectId = projectIds[0];

    // Validate the primary project exists and belongs to user's company
    const project = await this.prisma.project.findUnique({
      where: { id: primaryProjectId },
      select: { id: true, companyId: true },
    });
    if (!project) throw new NotFoundException(ERR.rfqs.projectNotFound);
    this.assertCompanyAccess(user, project.companyId);

    // Validate the secondary projects belong to the same company
    await this.assertProjectsInCompany(projectIds.slice(1), project.companyId);

    // Validate deliveryLocationId belongs to one of the RFQ's projects
    const location = await this.prisma.projectLocation.findUnique({
      where: { id: dto.deliveryLocationId },
    });
    if (!location || !projectIds.includes(location.projectId)) {
      throw new BadRequestException(ERR.rfqs.invalidDeliveryLocation);
    }

    // Validate line items (catalog or BOM source) and their catalog material ids
    await this.assertLineItemsValid(dto.lineItems);
    this.assertLineItemProjectsInRfq(dto.lineItems, projectIds);
    await this.assertLineItemLocationsInRfq(dto.lineItems, projectIds);

    // Validate all vendorIds exist, are vendor-type companies, and are assigned to this contractor.
    // Why: enforces the M:N relationship — a contractor can only invite vendors on their list,
    // not arbitrary platform vendors belonging to other contractors.
    await this.assertVendorsAssigned(dto.vendorIds, user.companyId, projectIds);

    // Validate the chosen sales reps and group them by vendor so each invited
    // vendor records exactly the reps that should be emailed (US 5.05).
    const repsByCompany = await this.assertSalesRepsValid(dto.salesRepIds, dto.vendorIds);
    const branchByVendor = await this.resolveVendorBranches(
      dto.vendorBranches,
      dto.vendorIds,
      user.companyId,
    );

    // Hold-for-release requires earliestDeliveryDate
    if (dto.holdForRelease && !dto.earliestDeliveryDate) {
      throw new BadRequestException(ERR.rfqs.holdForReleaseRequiresEarliestDelivery);
    }

    const totalRequestedQty = dto.lineItems.reduce((sum, li) => sum + li.quantity, 0);
    const rfqNumber = await nextSequentialNumber(this.prisma, 'rfq', 'RFQ', user.companyId ?? '');
    const lineItemCreates = await this.buildLineItemCreates(dto.lineItems);

    const rfq = await this.prisma.$transaction(async (tx) => {
      const created = await tx.rfq.create({
        data: {
          rfqNumber,
          name: dto.name ?? null,
          companyId: user.companyId ?? '',
          projectId: primaryProjectId,
          createdByUserId: user.id,
          status: RfqStatus.DRAFT,
          currency: dto.currency ?? 'AUD',
          deliveryLocationId: dto.deliveryLocationId,
          needByDate: dto.needByDate ? new Date(dto.needByDate) : null,
          holdForRelease: dto.holdForRelease ?? false,
          earliestDeliveryDate: dto.earliestDeliveryDate
            ? new Date(dto.earliestDeliveryDate)
            : null,
          isPickUp: dto.isPickUp ?? false,
          pickUpLocation: dto.pickUpLocation ?? null,
          deadlineEnd: new Date(dto.deadlineEnd),
          message: dto.message,
          totalRequestedQty,
          lineItems: {
            create: lineItemCreates,
          },
          // The primary project always also appears in rfq_projects.
          projects: {
            create: projectIds.map((projectId) => ({ projectId })),
          },
          invitedVendors: {
            create: dto.vendorIds.map((vendorId) => ({
              vendorId,
              branchId: branchByVendor.get(vendorId) ?? null,
              contacts: {
                create: (repsByCompany.get(vendorId) ?? []).map((userId) => ({ userId })),
              },
            })),
          },
        } as never,
      });

      // Link pre-uploaded attachments if provided
      if (dto.attachmentIds && dto.attachmentIds.length > 0) {
        await tx.rfqDocument.createMany({
          data: dto.attachmentIds.map((fileId) => ({
            rfqId: created.id,
            fileId,
          })),
        });
      }

      return created;
    });

    return this.getRfq(rfq.id, user);
  }

  // ── Save RFQ draft (save-as-you-go, FOR-202) ───────────────────────────────

  /**
   * Persist a partial RFQ as a DRAFT for the multi-step create form. Only the
   * project is required; any other slice (line items, vendors, delivery) is
   * persisted when present. Whatever validations apply to a given slice still
   * run (location belongs to project, materials exist, vendors are assigned),
   * but missing slices are simply skipped so the form can save after step 1.
   */
  async saveRfqDraft(dto: SaveRfqDraftDto, user: AuthenticatedUser) {
    // The full ordered project set (US 5.05): first entry is the primary project.
    const projectIds = this.resolveProjectIds(dto.projectId, dto.projectIds);
    const primaryProjectId = projectIds[0];

    // Validate the primary project exists and belongs to user's company
    const project = await this.prisma.project.findUnique({
      where: { id: primaryProjectId },
      select: { id: true, companyId: true },
    });
    if (!project) throw new NotFoundException(ERR.rfqs.projectNotFound);
    this.assertCompanyAccess(user, project.companyId);

    // Validate the secondary projects belong to the same company
    await this.assertProjectsInCompany(projectIds.slice(1), project.companyId);

    // Validate deliveryLocationId belongs to one of the RFQ's projects (when provided)
    if (dto.deliveryLocationId) {
      const location = await this.prisma.projectLocation.findUnique({
        where: { id: dto.deliveryLocationId },
      });
      if (!location || !projectIds.includes(location.projectId)) {
        throw new BadRequestException(ERR.rfqs.invalidDeliveryLocation);
      }
    }

    // Validate line items (catalog or BOM source) when provided
    if (dto.lineItems && dto.lineItems.length > 0) {
      await this.assertLineItemsValid(dto.lineItems);
      this.assertLineItemProjectsInRfq(dto.lineItems, projectIds);
      await this.assertLineItemLocationsInRfq(dto.lineItems, projectIds);
    }

    // Validate vendor assignment scope + chosen sales reps (when vendors provided)
    let repsByCompany = new Map<string, string[]>();
    if (dto.vendorIds && dto.vendorIds.length > 0) {
      await this.assertVendorsAssigned(dto.vendorIds, user.companyId, projectIds);
      repsByCompany = await this.assertSalesRepsValid(dto.salesRepIds, dto.vendorIds);
    }
    const branchByVendor = await this.resolveVendorBranches(
      dto.vendorBranches,
      dto.vendorIds ?? [],
      user.companyId,
    );

    // Hold-for-release requires earliestDeliveryDate
    if (dto.holdForRelease && !dto.earliestDeliveryDate) {
      throw new BadRequestException(ERR.rfqs.holdForReleaseRequiresEarliestDelivery);
    }

    const totalRequestedQty = (dto.lineItems ?? []).reduce((sum, li) => sum + li.quantity, 0);
    const rfqNumber = await nextSequentialNumber(this.prisma, 'rfq', 'RFQ', user.companyId ?? '');
    const lineItemCreates =
      dto.lineItems && dto.lineItems.length > 0
        ? await this.buildLineItemCreates(dto.lineItems)
        : [];

    const rfq = await this.prisma.$transaction(async (tx) => {
      const created = await tx.rfq.create({
        data: {
          rfqNumber,
          name: dto.name ?? null,
          companyId: user.companyId ?? '',
          projectId: primaryProjectId,
          createdByUserId: user.id,
          status: RfqStatus.DRAFT,
          currency: dto.currency ?? 'AUD',
          deliveryLocationId: dto.deliveryLocationId ?? null,
          needByDate: dto.needByDate ? new Date(dto.needByDate) : null,
          holdForRelease: dto.holdForRelease ?? false,
          earliestDeliveryDate: dto.earliestDeliveryDate
            ? new Date(dto.earliestDeliveryDate)
            : null,
          isPickUp: dto.isPickUp ?? false,
          pickUpLocation: dto.pickUpLocation ?? null,
          deadlineEnd: dto.deadlineEnd ? new Date(dto.deadlineEnd) : null,
          message: dto.message,
          totalRequestedQty,
          // The primary project always also appears in rfq_projects.
          projects: {
            create: projectIds.map((projectId) => ({ projectId })),
          },
          ...(lineItemCreates.length > 0
            ? {
                lineItems: {
                  create: lineItemCreates,
                },
              }
            : {}),
          ...(dto.vendorIds && dto.vendorIds.length > 0
            ? {
                invitedVendors: {
                  create: dto.vendorIds.map((vendorId) => ({
                    vendorId,
                    branchId: branchByVendor.get(vendorId) ?? null,
                    contacts: {
                      create: (repsByCompany.get(vendorId) ?? []).map((userId) => ({ userId })),
                    },
                  })),
                },
              }
            : {}),
        } as never,
      });

      if (dto.attachmentIds && dto.attachmentIds.length > 0) {
        await tx.rfqDocument.createMany({
          data: dto.attachmentIds.map((fileId) => ({ rfqId: created.id, fileId })),
        });
      }

      return created;
    });

    return this.getRfq(rfq.id, user);
  }

  // ── Update RFQ ───────────────────────────────────────────────────────────

  async updateRfq(id: string, dto: UpdateRfqDto, user: AuthenticatedUser) {
    const rfq = await this.prisma.rfq.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        companyId: true,
        projectId: true,
        _count: {
          select: {
            quoteResponses: {
              where: {
                status: { in: [QuoteResponseStatus.SUBMITTED, QuoteResponseStatus.APPROVED] },
              },
            } as never,
          },
        },
      },
    });

    if (!rfq) throw new NotFoundException(ERR.rfqs.notFound);
    this.assertCompanyAccess(user, rfq.companyId);

    // Can only edit DRAFT, or OPEN with no submitted/approved responses
    const canEdit =
      rfq.status === RfqStatus.DRAFT ||
      (rfq.status === RfqStatus.OPEN &&
        (rfq._count as unknown as { quoteResponses: number }).quoteResponses === 0);
    if (!canEdit) {
      throw new BadRequestException(ERR.rfqs.cannotEditStatus(rfq.status));
    }

    // Effective project set (US 5.05). When projectIds is provided it replaces
    // the stored set (first entry = primary); otherwise the stored set applies,
    // headed by the (possibly updated) primary projectId.
    const replacementProjectIds = dto.projectIds?.length
      ? this.resolveProjectIds(dto.projectIds[0], dto.projectIds)
      : null;
    const primaryProjectId = replacementProjectIds?.[0] ?? dto.projectId ?? rfq.projectId;

    let effectiveProjectIdsCache: string[] | null = replacementProjectIds;
    const getEffectiveProjectIds = async (): Promise<string[]> => {
      if (effectiveProjectIdsCache) return effectiveProjectIdsCache;
      const stored = await this.prisma.rfqProject.findMany({
        where: { rfqId: id },
        select: { projectId: true },
      });
      effectiveProjectIdsCache = [
        primaryProjectId,
        ...stored.map((s) => s.projectId).filter((p) => p !== primaryProjectId),
      ];
      return effectiveProjectIdsCache;
    };

    if (replacementProjectIds) {
      await this.assertProjectsInCompany(replacementProjectIds, rfq.companyId);
    }

    // Validate deliveryLocationId if provided — must belong to one of the RFQ's projects
    if (dto.deliveryLocationId) {
      const location = await this.prisma.projectLocation.findUnique({
        where: { id: dto.deliveryLocationId },
      });
      const projectIds = await getEffectiveProjectIds();
      if (!location || !projectIds.includes(location.projectId)) {
        throw new BadRequestException(ERR.rfqs.invalidDeliveryLocation);
      }
    }

    // Validate line items (catalog or BOM source) if provided
    if (dto.lineItems) {
      await this.assertLineItemsValid(dto.lineItems);
      const projectIds = await getEffectiveProjectIds();
      this.assertLineItemProjectsInRfq(dto.lineItems, projectIds);
      await this.assertLineItemLocationsInRfq(dto.lineItems, projectIds);
    }

    // Validate vendorIds + chosen sales reps if provided — same checks as createRfq.
    let repsByCompany = new Map<string, string[]>();
    if (dto.vendorIds) {
      await this.assertVendorsAssigned(
        dto.vendorIds,
        rfq.companyId,
        await getEffectiveProjectIds(),
      );
      repsByCompany = await this.assertSalesRepsValid(dto.salesRepIds, dto.vendorIds);
    }

    // The branch each vendor is addressed at (FOR-418). A caller that replaces
    // the vendor list without saying anything about branches (the Manage
    // Vendors dialog) keeps the branch of every vendor that stays.
    let branchByVendor = new Map<string, string>();
    if (dto.vendorIds && dto.vendorBranches) {
      branchByVendor = await this.resolveVendorBranches(
        dto.vendorBranches,
        dto.vendorIds,
        rfq.companyId,
      );
    } else if (dto.vendorIds) {
      const kept = await this.prisma.rfqVendor.findMany({
        where: { rfqId: id, vendorId: { in: dto.vendorIds }, branchId: { not: null } },
        select: { vendorId: true, branchId: true },
      });
      branchByVendor = new Map(kept.map((k) => [k.vendorId, k.branchId as string]));
    }

    // Hold-for-release validation
    if (dto.holdForRelease === true && !dto.earliestDeliveryDate) {
      const existing = await this.prisma.rfq.findUnique({
        where: { id },
        select: { earliestDeliveryDate: true },
      });
      if (!existing?.earliestDeliveryDate) {
        throw new BadRequestException(ERR.rfqs.holdForReleaseRequiresEarliestDelivery);
      }
    }

    // Build update data for Rfq scalar fields
    const rfqUpdateData: Record<string, unknown> = {};
    if (dto.name !== undefined) rfqUpdateData.name = dto.name;
    if (dto.projectId !== undefined || replacementProjectIds) {
      rfqUpdateData.projectId = primaryProjectId;
    }
    if (dto.deadlineEnd !== undefined) rfqUpdateData.deadlineEnd = new Date(dto.deadlineEnd);
    if (dto.deliveryLocationId !== undefined)
      rfqUpdateData.deliveryLocationId = dto.deliveryLocationId;
    if (dto.needByDate !== undefined)
      rfqUpdateData.needByDate = dto.needByDate ? new Date(dto.needByDate) : null;
    if (dto.holdForRelease !== undefined) rfqUpdateData.holdForRelease = dto.holdForRelease;
    if (dto.earliestDeliveryDate !== undefined)
      rfqUpdateData.earliestDeliveryDate = dto.earliestDeliveryDate
        ? new Date(dto.earliestDeliveryDate)
        : null;
    if (dto.isPickUp !== undefined) rfqUpdateData.isPickUp = dto.isPickUp;
    if (dto.pickUpLocation !== undefined) rfqUpdateData.pickUpLocation = dto.pickUpLocation;
    if (dto.currency !== undefined) rfqUpdateData.currency = dto.currency;
    if (dto.message !== undefined) rfqUpdateData.message = dto.message;

    if (dto.lineItems) {
      // Recalculate totalRequestedQty
      const totalRequestedQty = dto.lineItems.reduce((sum, li) => sum + li.quantity, 0);
      rfqUpdateData.totalRequestedQty = totalRequestedQty;
    }

    const txOps: Prisma.PrismaPromise<unknown>[] = [];

    // Sync rfq_projects (US 5.05): replace the set when projectIds was given;
    // otherwise just keep the invariant that the primary project is present.
    if (replacementProjectIds) {
      txOps.push(this.prisma.rfqProject.deleteMany({ where: { rfqId: id } }));
      txOps.push(
        this.prisma.rfqProject.createMany({
          data: replacementProjectIds.map((projectId) => ({ rfqId: id, projectId })),
        }),
      );
    } else if (dto.projectId !== undefined) {
      txOps.push(
        this.prisma.rfqProject.createMany({
          data: [{ rfqId: id, projectId: dto.projectId }],
          skipDuplicates: true,
        }),
      );
    }

    // Delete + recreate line items if provided
    if (dto.lineItems) {
      const lineItemCreates = await this.buildLineItemCreates(dto.lineItems);
      txOps.push(this.prisma.rfqLineItem.deleteMany({ where: { rfqId: id } }));
      txOps.push(
        this.prisma.rfqLineItem.createMany({
          data: lineItemCreates.map((li) => ({ rfqId: id, ...li })),
        }),
      );
    }

    // Delete + recreate vendors (and their chosen sales-rep contacts) if provided.
    // Per-vendor `create` (not createMany) so nested contacts can be attached;
    // the cascade on deleteMany clears the old RfqVendorContact rows.
    if (dto.vendorIds) {
      txOps.push(this.prisma.rfqVendor.deleteMany({ where: { rfqId: id } }));
      for (const vendorId of dto.vendorIds) {
        txOps.push(
          this.prisma.rfqVendor.create({
            data: {
              rfqId: id,
              vendorId,
              branchId: branchByVendor.get(vendorId) ?? null,
              contacts: {
                create: (repsByCompany.get(vendorId) ?? []).map((userId) => ({ userId })),
              },
            },
          }),
        );
      }
    }

    // Link new attachments if provided
    if (dto.attachmentIds && dto.attachmentIds.length > 0) {
      txOps.push(
        this.prisma.rfqDocument.createMany({
          data: dto.attachmentIds.map((fileId) => ({ rfqId: id, fileId })),
        }),
      );
    }

    // Update scalar fields
    txOps.push(this.prisma.rfq.update({ where: { id }, data: rfqUpdateData as never }));

    await this.prisma.$transaction(txOps);

    return this.getRfq(id, user);
  }

  // ── Send RFQ ─────────────────────────────────────────────────────────────

  async sendRfq(id: string, dto: SendRfqDto, user: AuthenticatedUser) {
    const rfq = await this.prisma.rfq.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        companyId: true,
        isPickUp: true,
        deliveryLocationId: true,
        _count: { select: { lineItems: true, invitedVendors: true } },
      },
    });

    if (!rfq) throw new NotFoundException(ERR.rfqs.notFound);
    this.assertCompanyAccess(user, rfq.companyId);

    if (rfq.status !== RfqStatus.DRAFT) {
      throw new BadRequestException(ERR.rfqs.cannotSendNotDraft(rfq.status));
    }

    if (rfq._count.lineItems === 0) {
      throw new BadRequestException(ERR.rfqs.mustHaveLineItems);
    }

    if (rfq._count.invitedVendors === 0) {
      throw new BadRequestException(ERR.rfqs.mustHaveVendors);
    }

    // Mirrors the wizard's client-side check (FOR-387): a delivered RFQ needs
    // somewhere to deliver to.
    if (!rfq.isPickUp && !rfq.deliveryLocationId) {
      throw new BadRequestException(ERR.rfqs.mustHaveDeliveryLocation);
    }

    const ccEmails = normalizeCcEmails(dto?.cc);

    await this.prisma.rfq.update({
      where: { id },
      data: { status: RfqStatus.OPEN, ccEmails },
    });

    // Generate invitation tokens for each vendor and notify via email (fire-and-forget)
    this.generateInvitationTokensAndNotify(rfq.id, user.id).catch(() => {});

    return this.getRfq(id, user);
  }

  // ── Cancel RFQ ───────────────────────────────────────────────────────────

  async cancelRfq(id: string, user: AuthenticatedUser) {
    const rfq = await this.prisma.rfq.findUnique({
      where: { id },
      select: { id: true, companyId: true },
    });

    if (!rfq) throw new NotFoundException(ERR.rfqs.notFound);
    this.assertCompanyAccess(user, rfq.companyId);

    await this.prisma.rfq.update({
      where: { id },
      data: { status: RfqStatus.CANCELLED },
    });

    // TODO: Notify invited vendors about cancellation

    return { success: true };
  }

  // ── Approve Quote ──────────────────────────────────────────────────────────

  async approveQuote(rfqId: string, quoteId: string, user: AuthenticatedUser) {
    const quote = await this.findQuoteOrFail(quoteId);
    this.assertCompanyAccess(user, quote.rfq.companyId);
    this.assertQuotePending(quote.status, 'approve');

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.quoteResponse.update({
        where: { id: quoteId },
        data: { status: QuoteResponseStatus.APPROVED },
        include: { vendor: { select: { legalName: true } } },
      });

      await tx.rfq.update({
        where: { id: rfqId },
        data: { status: RfqStatus.AWARDED },
      });

      await tx.quoteAudit.create({
        data: {
          quoteResponseId: quoteId,
          rfqId,
          vendorId: quote.vendorId,
          action: QuoteAuditAction.APPROVED,
          source: quote.source,
          performedById: user.id,
        },
      });

      return result;
    });

    return {
      id: updated.id,
      vendorName: updated.vendor.legalName,
      status: updated.status,
      totalCost: Number(updated.totalCost),
    };
  }

  // ── Award Quote (FOR-209) ────────────────────────────────────────────────────

  /**
   * Award a received quote: approve it, mark the RFQ AWARDED, and auto-create
   * draft Purchase Order(s) pre-filled from the awarded quote's line items so
   * the contractor can review and issue them. A multi-project RFQ (US 5.05)
   * yields one draft PO per project. The award decision is captured on the
   * RFQ's quote audit trail (APPROVED). The quote approval, RFQ status change,
   * audit entry and PO creation all run in one transaction so they are
   * all-or-nothing. This is the buyer's "Approve" action (FOR-396).
   */
  async awardQuote(rfqId: string, quoteId: string, user: AuthenticatedUser) {
    const quote = await this.prisma.quoteResponse.findUnique({
      where: { id: quoteId },
      include: {
        rfq: {
          select: {
            companyId: true,
            projectId: true,
            currency: true,
            deliveryLocationId: true,
            needByDate: true,
            holdForRelease: true,
            deadlineStart: true,
            deadlineEnd: true,
          },
        },
        lineItems: {
          orderBy: QUOTE_LINE_ITEM_ORDER,
          include: {
            substituteItem: { select: { name: true } },
            rfqLineItem: {
              select: {
                projectId: true,
                deliveryLocationId: true,
                materialId: true,
                materialName: true,
                unit: true,
                costCode: true,
                upc: true,
                manufacturerPartNumber: true,
                taxCode: true,
                description: true,
                pickUp: true,
                deliveryTime: true,
              },
            },
          },
        },
      },
    });
    // A quote addressed through another RFQ's URL must not award (and flip the
    // status of) the wrong RFQ.
    if (!quote || quote.rfqId !== rfqId) throw new NotFoundException(ERR.rfqs.quoteNotFound);
    this.assertCompanyAccess(user, quote.rfq.companyId);
    this.assertQuoteAwardable(quote.status);

    // Derive PO lines from the awarded quote, keeping only lines the buyer can
    // actually buy: quoted (not NO_QUOTE / UNAVAILABLE) and not declined at line
    // review — the same rule the PO wizard applies (FOR-391). The ordered
    // quantity is the approved quantity when one was set, else the quoted one.
    const byProject = new Map<string, typeof quote.lineItems>();
    for (const li of quote.lineItems) {
      if (
        li.availability === QuoteLineItemAvailability.NO_QUOTE ||
        li.availability === QuoteLineItemAvailability.UNAVAILABLE ||
        li.status === QuoteLineItemStatus.DECLINED
      ) {
        continue;
      }
      const projectId = li.rfqLineItem.projectId ?? quote.rfq.projectId;
      byProject.set(projectId, [...(byProject.get(projectId) ?? []), li]);
    }
    if (byProject.size === 0) throw new BadRequestException(ERR.rfqs.awardNoPurchasableLines);

    const drafts = [...byProject].map(([projectId, lines]) => {
      const poLineItems = lines.map((li, idx) => {
        const unitPrice = Number(li.unitPrice);
        const quantityOrdered = li.approvedQuantity ?? li.quotedQuantity;
        return {
          lineNumber: idx + 1,
          materialId: li.rfqLineItem.materialId,
          description:
            li.substituteItem?.name ?? li.rfqLineItem.description ?? li.rfqLineItem.materialName,
          quantityOrdered,
          unitOfMeasure: li.rfqLineItem.unit,
          unitPrice,
          lineTotal: quantityOrdered * unitPrice,
          costCode: li.rfqLineItem.costCode,
          // Carry the RFQ line's catalogue snapshots onto the PO line (they were
          // captured at RFQ create; dropping them here blanked UPC/MPN/tax code
          // on every awarded PO).
          upc: li.rfqLineItem.upc,
          manufacturerPartNumber: li.rfqLineItem.manufacturerPartNumber,
          taxCode: li.rfqLineItem.taxCode,
          // The date is the vendor's committed delivery date (it supersedes the
          // buyer's requested one); the wanted time of day has no vendor
          // equivalent, so the RFQ line's value carries straight through.
          expectedDeliveryDate: li.deliveryDate,
          deliveryTime: li.rfqLineItem.deliveryTime,
          deliveryLocationId: li.rfqLineItem.deliveryLocationId,
          notes: li.notes,
          pickUp: li.rfqLineItem.pickUp,
        };
      });
      return {
        projectId,
        poLineItems,
        subtotal: poLineItems.reduce((sum, li) => sum + li.lineTotal, 0),
        totalRequestedQty: poLineItems.reduce((sum, li) => sum + li.quantityOrdered, 0),
      };
    });

    // Numbers minted before the transaction, mirroring the PO module's own
    // creation path (max+1 scoped to the contractor's company); further drafts
    // of a multi-project award take the following numbers.
    const firstPoNumber = await nextSequentialNumber(
      this.prisma,
      'purchaseOrder',
      'PO',
      quote.rfq.companyId,
    );
    const firstSeq = Number.parseInt(firstPoNumber.slice('PO-'.length), 10);
    const poNumberAt = (i: number) => `PO-${String(firstSeq + i).padStart(5, '0')}`;
    const termsAndConditions = await loadCompanyPoTerms(this.prisma, quote.rfq.companyId);

    const branchByVendor = await this.invitedBranches(rfqId);
    const { quoteResult, purchaseOrders } = await this.prisma.$transaction(async (tx) => {
      const quoteResult = await tx.quoteResponse.update({
        where: { id: quoteId },
        data: { status: QuoteResponseStatus.APPROVED },
        include: { vendor: { select: { legalName: true } } },
      });

      await tx.rfq.update({
        where: { id: rfqId },
        data: { status: RfqStatus.AWARDED },
      });

      await tx.quoteAudit.create({
        data: {
          quoteResponseId: quoteId,
          rfqId,
          vendorId: quote.vendorId,
          action: QuoteAuditAction.APPROVED,
          source: quote.source,
          performedById: user.id,
        },
      });

      const purchaseOrders: { id: string; poNumber: string }[] = [];
      for (const [i, draft] of drafts.entries()) {
        purchaseOrders.push(
          await tx.purchaseOrder.create({
            data: {
              poNumber: poNumberAt(i),
              companyId: quote.rfq.companyId,
              projectId: draft.projectId,
              vendorId: quote.vendorId,
              // The PO goes to the branch the quote was asked of (FOR-418).
              vendorBranchId: branchByVendor.get(quote.vendorId) ?? null,
              rfqId,
              createdByUserId: user.id,
              status: PoStatus.DRAFT,
              poType: PoType.STANDARD,
              sourceOfCreation: PoSourceOfCreation.RFQ,
              currency: quote.rfq.currency,
              deliveryLocationId: quote.rfq.deliveryLocationId,
              // The buyer's need-by date follows the award onto the PO — it is
              // the PO's planned delivery date until the contractor edits it.
              plannedDeliveryDate: quote.rfq.needByDate,
              holdForRelease: quote.rfq.holdForRelease,
              deadlineStart: quote.rfq.deadlineStart,
              deadlineEnd: quote.rfq.deadlineEnd,
              termsAndConditions,
              message: quote.message,
              subtotal: draft.subtotal,
              totalAmount: draft.subtotal,
              lineItemCount: draft.poLineItems.length,
              totalRequestedQty: draft.totalRequestedQty,
              lineItems: { create: draft.poLineItems },
            },
            select: { id: true, poNumber: true },
          }),
        );
      }

      return { quoteResult, purchaseOrders };
    });

    for (const po of purchaseOrders) {
      await this.auditAwardPoCreated(po.id, user, { source: 'RFQ_AWARD', rfqId });
    }

    // The POs are intentionally left as DRAFTs: the contractor reviews them and
    // issues them to the vendor manually from the PO detail page. Awarding a
    // quote does NOT auto-send a PO to the vendor.
    return {
      id: quoteResult.id,
      vendorName: quoteResult.vendor.legalName,
      status: quoteResult.status,
      totalCost: Number(quoteResult.totalCost),
      purchaseOrderId: purchaseOrders[0].id,
      poNumber: purchaseOrders[0].poNumber,
      purchaseOrders,
    };
  }

  // ── Award Split (US 5.19 / PRD §4.5.4) ───────────────────────────────────────

  /**
   * Map awarded vendor lines to PurchaseOrder line-item create inputs. Mirrors
   * the quote→PO mapping in {@link awardQuote} but uses the per-vendor approved
   * quantity (not the quoted quantity) as the ordered quantity.
   */
  private buildPoLineItemsFromAwards(
    awards: {
      unitPrice: Prisma.Decimal;
      quantity: number;
      deliveryDate: Date;
      notes: string | null;
      rfqLineItem: {
        materialId: string | null;
        materialName: string | null;
        description: string | null;
        unit: string;
        costCode: string | null;
        upc: string | null;
        manufacturerPartNumber: string | null;
        taxCode: string | null;
        pickUp: boolean;
        deliveryLocationId: string | null;
        deliveryTime: string | null;
      };
    }[],
  ) {
    return awards.map((a, idx) => {
      const unitPrice = Number(a.unitPrice);
      return {
        lineNumber: idx + 1,
        materialId: a.rfqLineItem.materialId,
        description: a.rfqLineItem.description ?? a.rfqLineItem.materialName,
        quantityOrdered: a.quantity,
        unitOfMeasure: a.rfqLineItem.unit,
        unitPrice,
        lineTotal: a.quantity * unitPrice,
        costCode: a.rfqLineItem.costCode,
        // Carry the RFQ line's catalogue snapshots (UPC / MPN / tax code) onto
        // each child PO line, mirroring awardQuote.
        upc: a.rfqLineItem.upc,
        manufacturerPartNumber: a.rfqLineItem.manufacturerPartNumber,
        taxCode: a.rfqLineItem.taxCode,
        expectedDeliveryDate: a.deliveryDate,
        deliveryTime: a.rfqLineItem.deliveryTime,
        deliveryLocationId: a.rfqLineItem.deliveryLocationId,
        notes: a.notes,
        pickUp: a.rfqLineItem.pickUp,
      };
    });
  }

  /**
   * Award line items across one or more vendor quotes for an RFQ, allocating a
   * per-vendor approved quantity to each (US 5.19 / PRD §4.5.4). Mints a
   * consolidated **SPLIT parent PO** (vendorless — never sent) that owns one
   * **child STANDARD PO per (vendor, project)**; a vendor only ever sees its own
   * child. Children are left DRAFT for the contractor to review and issue —
   * issuing a child notifies that vendor (US 5.19 AC 12). Approved quantities are
   * persisted on the quote lines so the award is durable and auditable. The whole
   * thing runs in one transaction (all-or-nothing).
   */
  async awardSplit(rfqId: string, dto: AwardSplitDto, user: AuthenticatedUser) {
    if (dto.allocations.length === 0) {
      throw new BadRequestException(ERR.rfqs.awardSplitEmpty);
    }

    // No quote line may be allocated more than once.
    const seenLines = new Set<string>();
    for (const a of dto.allocations) {
      if (seenLines.has(a.quoteLineItemId)) {
        throw new BadRequestException(ERR.rfqs.awardSplitDuplicateLine);
      }
      seenLines.add(a.quoteLineItemId);
    }

    const rfq = await this.prisma.rfq.findUnique({
      where: { id: rfqId },
      select: {
        id: true,
        companyId: true,
        projectId: true,
        currency: true,
        deliveryLocationId: true,
        needByDate: true,
        holdForRelease: true,
        deadlineStart: true,
        deadlineEnd: true,
      },
    });
    if (!rfq) throw new NotFoundException(ERR.rfqs.notFound);
    this.assertCompanyAccess(user, rfq.companyId);

    const quoteLines = await this.prisma.quoteResponseLineItem.findMany({
      where: { id: { in: dto.allocations.map((a) => a.quoteLineItemId) } },
      include: {
        quoteResponse: {
          select: {
            id: true,
            rfqId: true,
            vendorId: true,
            status: true,
            source: true,
            message: true,
          },
        },
        rfqLineItem: {
          select: {
            id: true,
            rfqId: true,
            quantity: true,
            materialId: true,
            materialName: true,
            description: true,
            unit: true,
            costCode: true,
            upc: true,
            manufacturerPartNumber: true,
            taxCode: true,
            pickUp: true,
            projectId: true,
            deliveryLocationId: true,
            deliveryTime: true,
          },
        },
      },
    });
    const byLineId = new Map(quoteLines.map((ql) => [ql.id, ql]));

    // Each allocation must reference a known quote line of this RFQ, the vendor
    // must have actually quoted it, and the approved qty must fit the quote.
    for (const a of dto.allocations) {
      const ql = byLineId.get(a.quoteLineItemId);
      if (
        !ql ||
        ql.quoteResponse.rfqId !== rfqId ||
        ql.rfqLineItem.rfqId !== rfqId ||
        ql.quoteResponse.id !== a.quoteResponseId
      ) {
        throw new BadRequestException(ERR.rfqs.awardSplitLineNotInRfq);
      }
      if (ql.availability === QuoteLineItemAvailability.NO_QUOTE) {
        throw new BadRequestException(ERR.rfqs.awardSplitLineNotQuoted);
      }
      if (a.approvedQuantity > ql.quotedQuantity) {
        throw new BadRequestException(ERR.rfqs.awardSplitQuantityExceedsQuoted);
      }
    }

    // The total approved across vendors for a single RFQ line must stay within
    // the requested quantity (US 5.19 AC 4).
    const perRfqLine = new Map<string, { requested: number; allocated: number; name: string }>();
    for (const a of dto.allocations) {
      const ql = byLineId.get(a.quoteLineItemId);
      if (!ql) continue;
      const key = ql.rfqLineItem.id;
      const entry = perRfqLine.get(key) ?? {
        requested: ql.rfqLineItem.quantity,
        allocated: 0,
        name: ql.rfqLineItem.description ?? ql.rfqLineItem.materialName ?? 'line item',
      };
      entry.allocated += a.approvedQuantity;
      perRfqLine.set(key, entry);
    }
    for (const entry of perRfqLine.values()) {
      if (entry.allocated > entry.requested) {
        throw new BadRequestException(ERR.rfqs.awardSplitTotalExceedsRequested(entry.name));
      }
    }

    // Every awarded quote must still be awardable.
    const awardedQuotes = new Map<string, (typeof quoteLines)[number]['quoteResponse']>();
    for (const ql of quoteLines) awardedQuotes.set(ql.quoteResponse.id, ql.quoteResponse);
    for (const q of awardedQuotes.values()) this.assertQuoteAwardable(q.status);

    // Parent PO number minted before the transaction (mirrors awardQuote). Each
    // child takes a readable suffix (PO-NNNNN-1, PO-NNNNN-2, …).
    const parentPoNumber = await nextSequentialNumber(
      this.prisma,
      'purchaseOrder',
      'PO',
      rfq.companyId,
    );

    // Group allocations into one child per (vendor, project); a line's project
    // falls back to the RFQ's primary project.
    type ChildGroup = {
      vendorId: string;
      projectId: string;
      message: string | null;
      awards: {
        unitPrice: Prisma.Decimal;
        quantity: number;
        deliveryDate: Date;
        notes: string | null;
        rfqLineItem: (typeof quoteLines)[number]['rfqLineItem'];
      }[];
    };
    const groups = new Map<string, ChildGroup>();
    for (const a of dto.allocations) {
      const ql = byLineId.get(a.quoteLineItemId);
      if (!ql) continue;
      const projectId = ql.rfqLineItem.projectId ?? rfq.projectId;
      const groupKey = `${ql.quoteResponse.vendorId}:${projectId}`;
      const group = groups.get(groupKey) ?? {
        vendorId: ql.quoteResponse.vendorId,
        projectId,
        message: ql.quoteResponse.message,
        awards: [],
      };
      group.awards.push({
        unitPrice: ql.unitPrice,
        quantity: a.approvedQuantity,
        deliveryDate: ql.deliveryDate,
        notes: ql.notes,
        rfqLineItem: ql.rfqLineItem,
      });
      groups.set(groupKey, group);
    }

    const termsAndConditions = await loadCompanyPoTerms(this.prisma, rfq.companyId);

    const branchByVendor = await this.invitedBranches(rfqId);
    const splitResult = await this.prisma.$transaction(async (tx) => {
      // 1. Persist per-vendor approved qty + APPROVED status on awarded lines.
      for (const a of dto.allocations) {
        await tx.quoteResponseLineItem.update({
          where: { id: a.quoteLineItemId },
          data: { status: QuoteLineItemStatus.APPROVED, approvedQuantity: a.approvedQuantity },
        });
      }

      // 2. Mark each awarded quote APPROVED + record it on the audit trail.
      for (const q of awardedQuotes.values()) {
        await tx.quoteResponse.update({
          where: { id: q.id },
          data: { status: QuoteResponseStatus.APPROVED },
        });
        await tx.quoteAudit.create({
          data: {
            quoteResponseId: q.id,
            rfqId,
            vendorId: q.vendorId,
            action: QuoteAuditAction.APPROVED,
            source: q.source,
            performedById: user.id,
          },
        });
      }

      // 3. The RFQ is now awarded.
      await tx.rfq.update({ where: { id: rfqId }, data: { status: RfqStatus.AWARDED } });

      // 4. Consolidated SPLIT parent PO (vendorless — never issued to a vendor).
      // Its status is SPLIT (not DRAFT): the parent is only a container for its
      // per-vendor children, so the status makes the relationship explicit rather
      // than implying it is an issuable draft.
      const parent = await tx.purchaseOrder.create({
        data: {
          poNumber: parentPoNumber,
          companyId: rfq.companyId,
          projectId: rfq.projectId,
          vendorId: null,
          rfqId,
          createdByUserId: user.id,
          status: PoStatus.SPLIT,
          poType: PoType.SPLIT,
          sourceOfCreation: PoSourceOfCreation.RFQ,
          currency: rfq.currency,
          deliveryLocationId: rfq.deliveryLocationId,
          plannedDeliveryDate: rfq.needByDate,
          holdForRelease: rfq.holdForRelease,
          deadlineStart: rfq.deadlineStart,
          deadlineEnd: rfq.deadlineEnd,
          termsAndConditions,
        },
        select: { id: true, poNumber: true },
      });

      // 5. One child STANDARD PO per (vendor, project), linked to the parent.
      const childGroups = [...groups.values()];
      const children: { id: string; poNumber: string; vendorId: string; vendorName: string }[] = [];
      let aggSubtotal = 0;
      let aggQty = 0;
      let aggLineCount = 0;

      for (let i = 0; i < childGroups.length; i++) {
        const group = childGroups[i];
        const poLineItems = this.buildPoLineItemsFromAwards(group.awards);
        const subtotal = poLineItems.reduce((s, li) => s + li.lineTotal, 0);
        const totalQty = poLineItems.reduce((s, li) => s + li.quantityOrdered, 0);
        aggSubtotal += subtotal;
        aggQty += totalQty;
        aggLineCount += poLineItems.length;

        const child = await tx.purchaseOrder.create({
          data: {
            poNumber: `${parentPoNumber}-${i + 1}`,
            companyId: rfq.companyId,
            projectId: group.projectId,
            vendorId: group.vendorId,
            // Each child goes to the branch its vendor was asked at (FOR-418).
            vendorBranchId: branchByVendor.get(group.vendorId) ?? null,
            rfqId,
            parentPoId: parent.id,
            createdByUserId: user.id,
            status: PoStatus.DRAFT,
            poType: PoType.STANDARD,
            sourceOfCreation: PoSourceOfCreation.RFQ,
            currency: rfq.currency,
            deliveryLocationId: rfq.deliveryLocationId,
            plannedDeliveryDate: rfq.needByDate,
            holdForRelease: rfq.holdForRelease,
            deadlineStart: rfq.deadlineStart,
            deadlineEnd: rfq.deadlineEnd,
            message: group.message,
            termsAndConditions,
            subtotal,
            totalAmount: subtotal,
            lineItemCount: poLineItems.length,
            totalRequestedQty: totalQty,
            lineItems: { create: poLineItems },
          },
          select: { id: true, poNumber: true, vendor: { select: { legalName: true } } },
        });
        children.push({
          id: child.id,
          poNumber: child.poNumber,
          vendorId: group.vendorId,
          vendorName: child.vendor?.legalName ?? '',
        });
      }

      // Roll aggregate totals onto the parent for summary display.
      await tx.purchaseOrder.update({
        where: { id: parent.id },
        data: {
          subtotal: aggSubtotal,
          totalAmount: aggSubtotal,
          lineItemCount: aggLineCount,
          totalRequestedQty: aggQty,
        },
      });

      return { parentPoId: parent.id, parentPoNumber: parent.poNumber, children };
    });

    // Start every awarded PO's activity trail at creation — the SPLIT parent
    // and each per-vendor child (FOR-353).
    await this.auditAwardPoCreated(splitResult.parentPoId, user, {
      source: 'RFQ_AWARD_SPLIT',
      rfqId,
    });
    for (const child of splitResult.children) {
      await this.auditAwardPoCreated(child.id, user, {
        source: 'RFQ_AWARD_SPLIT',
        rfqId,
        parentPoId: splitResult.parentPoId,
      });
    }

    return splitResult;
  }

  // ── Decline Quote ──────────────────────────────────────────────────────────

  async declineQuote(_rfqId: string, quoteId: string, user: AuthenticatedUser) {
    const quote = await this.findQuoteOrFail(quoteId);
    this.assertCompanyAccess(user, quote.rfq.companyId);
    this.assertQuotePending(quote.status, 'decline');

    const updated = await this.prisma.$transaction(async (tx) => {
      const result = await tx.quoteResponse.update({
        where: { id: quoteId },
        data: { status: QuoteResponseStatus.DECLINED },
        include: { vendor: { select: { legalName: true } } },
      });

      await tx.quoteAudit.create({
        data: {
          quoteResponseId: quoteId,
          rfqId: quote.rfqId,
          vendorId: quote.vendorId,
          action: QuoteAuditAction.DECLINED,
          source: quote.source,
          performedById: user.id,
        },
      });

      return result;
    });

    return {
      id: updated.id,
      vendorName: updated.vendor.legalName,
      status: updated.status,
      totalCost: Number(updated.totalCost),
    };
  }

  // ── CC candidates for the send dialog ─────────────────────────────────────

  /**
   * The active users of the sender's own company, offered as CC recipients when
   * sending an RFQ. Deliberately its own narrow read (id/name/email only) behind
   * `rfq.send` rather than GET /users: procurement officers send RFQs but do not
   * hold `user.list`.
   */
  async listCcCandidates(user: AuthenticatedUser) {
    if (!user.companyId) return [];

    return this.prisma.user.findMany({
      where: { companyId: user.companyId, status: UserStatus.ACTIVE },
      select: { id: true, name: true, email: true },
      orderBy: [{ name: 'asc' }, { email: 'asc' }],
    });
  }

  // ── Approved RFQ responses for bulk-order creation (US 5.08) ──────────────

  /**
   * List a project's approved (awarded) RFQ quote responses, each with the
   * line items the vendor quoted, shaped for the "Create from approved RFQ
   * response" bulk-order page. A response is "approved" when its status is
   * APPROVED (set on award/approve). Only the contractor that owns the RFQs
   * (or a SUPER_ADMIN) can read them. NO_QUOTE lines are dropped — they carry
   * no price and cannot seed a bulk-order line.
   */
  async listApprovedResponses(projectId: string, user: AuthenticatedUser) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, companyId: true },
    });
    if (!project) throw new NotFoundException(ERR.rfqs.projectNotFound);
    this.assertCompanyAccess(user, project.companyId);

    const responses = await this.prisma.quoteResponse.findMany({
      where: {
        status: QuoteResponseStatus.APPROVED,
        // The awarded quote may span several projects (US 5.05): include it when
        // the requested project is the RFQ's primary OR one of its line projects.
        rfq: {
          companyId: project.companyId,
          OR: [
            { projectId },
            { projects: { some: { projectId } } },
            { lineItems: { some: { projectId } } },
          ],
        },
      },
      orderBy: { submittedAt: 'desc' },
      include: {
        vendor: { select: { id: true, legalName: true } },
        rfq: { select: { id: true, rfqNumber: true } },
        lineItems: {
          orderBy: QUOTE_LINE_ITEM_ORDER,
          include: {
            rfqLineItem: {
              select: {
                materialId: true,
                materialName: true,
                description: true,
                unit: true,
                material: { select: { name: true, uom: true } },
              },
            },
          },
        },
      },
    });

    return responses.map((qr) => ({
      rfqId: qr.rfqId,
      responseId: qr.id,
      rfqReference: qr.rfq.rfqNumber ?? qr.rfqId,
      vendorId: qr.vendorId,
      vendorName: qr.vendor.legalName,
      discountPercent: qr.discountPercent ? Number(qr.discountPercent) : null,
      lineItems: qr.lineItems
        .filter((li) => li.availability !== QuoteLineItemAvailability.NO_QUOTE)
        .map((li) => {
          const unitPrice = Number(li.unitPrice);
          return {
            materialId: li.rfqLineItem.materialId,
            itemReference:
              li.rfqLineItem.material?.name ??
              li.rfqLineItem.materialName ??
              li.rfqLineItem.description ??
              '',
            description:
              li.rfqLineItem.description ??
              li.rfqLineItem.material?.name ??
              li.rfqLineItem.materialName ??
              '',
            unitPrice,
            uom: li.rfqLineItem.material?.uom ?? li.rfqLineItem.unit,
            quantity: li.quotedQuantity,
            discount: li.discount ? Number(li.discount) : null,
          };
        }),
    }));
  }

  // ── Update Line Item ───────────────────────────────────────────────────────

  async updateLineItem(
    rfqId: string,
    lineItemId: string,
    dto: UpdateLineItemDto,
    user: AuthenticatedUser,
  ) {
    const lineItem = await this.prisma.rfqLineItem.findUnique({
      where: { id: lineItemId },
      include: { rfq: { select: { companyId: true, status: true } } },
    });

    if (!lineItem || lineItem.rfqId !== rfqId) {
      throw new NotFoundException(ERR.rfqs.lineItemNotFound);
    }

    this.assertCompanyAccess(user, lineItem.rfq.companyId);

    const swapped =
      dto.materialId !== undefined && dto.materialId !== lineItem.materialId
        ? await this.swappedLineFields(dto.materialId, lineItem.rfq)
        : {};

    // `materialName` belongs to free-text / BOM lines only: a catalogue line
    // reads its display name from the Material relation, so a copy stored next
    // to a materialId would go stale. Same invariant `normalizeRfqLineItem`
    // keeps at create time.
    const nextMaterialId = dto.materialId ?? lineItem.materialId;

    const updated = await this.prisma.rfqLineItem.update({
      where: { id: lineItemId },
      data: {
        ...(dto.materialId !== undefined && { materialId: dto.materialId }),
        ...swapped,
        ...(dto.materialName !== undefined &&
          !nextMaterialId && { materialName: dto.materialName }),
        ...(dto.quantity !== undefined && { quantity: dto.quantity }),
        ...(dto.unit !== undefined && { unit: dto.unit }),
        ...(dto.description !== undefined && { description: dto.description }),
        ...(dto.costCode !== undefined && { costCode: dto.costCode }),
      },
      include: { material: { select: { id: true, name: true, uom: true } } },
    });

    return {
      id: updated.id,
      materialId: updated.materialId,
      materialName: resolveRfqLineItemMaterialName(
        updated as unknown as { material: { name: string } | null; materialName: string | null },
      ),
      description: updated.description,
      quantity: updated.quantity,
      unit: updated.unit,
      costCode: updated.costCode,
    };
  }

  /**
   * What a line takes from the catalogue item swapped in for its own (FOR-416):
   * the item's codes and description, so nothing of the old item is left on the
   * line. The buyer's cost code stays, being about the job and not the item; a
   * requester's photo goes, as it shows the old item. Only a draft's lines can
   * name another item: vendors quote what they were sent.
   */
  private async swappedLineFields(
    materialId: string,
    rfq: { companyId: string; status: RfqStatus },
  ) {
    if (rfq.status !== RfqStatus.DRAFT) {
      throw new BadRequestException(ERR.rfqs.swapOnlyDraft);
    }
    const material = await this.prisma.material.findFirst({
      where: {
        id: materialId,
        OR: [{ status: MaterialStatus.PUBLIC }, { companyId: rfq.companyId }],
      },
      select: { upc: true, manufacturerPartNumber: true, taxCode: true, description: true },
    });
    if (!material) throw new BadRequestException(ERR.rfqs.invalidMaterialIds);
    return { ...material, materialName: null, photoFileId: null };
  }

  // ── Delete Line Item ──────────────────────────────────────────────────────

  async deleteLineItem(rfqId: string, lineItemId: string, user: AuthenticatedUser) {
    const lineItem = await this.prisma.rfqLineItem.findUnique({
      where: { id: lineItemId },
      include: { rfq: { select: { companyId: true } } },
    });

    if (!lineItem || lineItem.rfqId !== rfqId) {
      throw new NotFoundException(ERR.rfqs.lineItemNotFound);
    }

    this.assertCompanyAccess(user, lineItem.rfq.companyId);

    await this.prisma.rfqLineItem.delete({ where: { id: lineItemId } });

    return { success: true };
  }

  // ── Upload RFQ Document ────────────────────────────────────────────────────

  async uploadDocument(rfqId: string, file: Express.Multer.File, user: AuthenticatedUser) {
    if (!file) throw new BadRequestException(ERR.storage.noFileProvided);
    if (file.size > MAX_FILE_SIZE) throw new BadRequestException(ERR.storage.fileTooLarge('10MB'));

    const rfq = await this.prisma.rfq.findUnique({
      where: { id: rfqId },
      select: { id: true, companyId: true },
    });
    if (!rfq) throw new NotFoundException(ERR.rfqs.notFound);
    this.assertCompanyAccess(user, rfq.companyId);

    const ext = path.extname(file.originalname);
    const key = `rfq-documents/${rfqId}/${randomUUID()}${ext}`;

    const result = await this.storageService.upload(key, file.buffer, file.mimetype);

    const fileRecord = await this.prisma.file.create({
      data: {
        bucket: result.bucket,
        key: result.key,
        filename: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        uploadedById: user.id,
      },
    });

    const doc = await this.prisma.rfqDocument.create({
      data: { rfqId, fileId: fileRecord.id },
      include: {
        file: { include: { uploadedBy: { select: { id: true, name: true, email: true } } } },
      },
    });

    return {
      id: doc.id,
      name: doc.file.filename,
      fileId: doc.fileId,
      // Always present on this path; typed nullable since FOR-290.
      uploadedBy: doc.file.uploadedBy
        ? {
            name: doc.file.uploadedBy.name,
            email: doc.file.uploadedBy.email,
            avatarUrl: null,
          }
        : null,
      uploadedAt: doc.createdAt.toISOString(),
    };
  }

  // ── Delete RFQ Document ──────────────────────────────────────────────────

  async deleteDocument(rfqId: string, docId: string, user: AuthenticatedUser) {
    const doc = await this.prisma.rfqDocument.findFirst({
      where: { id: docId, rfqId },
      include: { file: true, rfq: { select: { companyId: true } } },
    });

    if (!doc) throw new NotFoundException(ERR.invoices.documentNotFound);
    this.assertCompanyAccess(user, doc.rfq.companyId);

    await this.storageService.delete(doc.file.key);
    await this.prisma.rfqDocument.delete({ where: { id: docId } });
    await this.prisma.file.delete({ where: { id: doc.fileId } });

    return { success: true };
  }

  // ── Private helpers ────────────────────────────────────────────────────────

  private buildListWhere(query: RfqListQueryDto, user: AuthenticatedUser): Prisma.RfqWhereInput {
    const where: Prisma.RfqWhereInput = {};

    // Role-based scoping
    if (user.role === UserRole.VENDOR) {
      where.invitedVendors = { some: { vendor: { users: { some: { id: user.id } } } } };
    } else if (user.role !== UserRole.SUPER_ADMIN && user.companyId) {
      where.companyId = user.companyId;
      // RFQ visibility is project-based (FOR-351): everyone below Company Admin
      // sees only the RFQs of projects they are assigned to — any project the
      // RFQ spans (primary or rfq_projects) — plus RFQs they created
      // themselves, since creation doesn't require membership. Kept in AND so
      // the search OR below can't widen the scope.
      if (user.role !== UserRole.COMPANY_ADMIN) {
        where.AND = [
          {
            OR: [
              { createdByUserId: user.id },
              { project: { members: { some: { userId: user.id } } } },
              { projects: { some: { project: { members: { some: { userId: user.id } } } } } },
            ],
          },
        ];
      }
    }

    // Quick filters
    if (query.quickFilter) {
      this.applyQuickFilter(where, query.quickFilter, user);
    }

    if (query.status) {
      if (user.role === UserRole.VENDOR) {
        this.applyVendorStatusFilter(where, query.status as VendorRfqStatus, user);
      } else {
        where.status = query.status as RfqStatus;
      }
    }
    // Match any project the RFQ spans — primary or rfq_projects (US 5.05) —
    // mirroring the FOR-351 visibility clause. Primary-only matching hid
    // multi-project RFQs from every project but their primary. Appended to AND
    // so the search OR below can't widen the scope.
    if (query.projectId) {
      // where.AND is only ever assigned as an array in this builder.
      where.AND = [
        ...((where.AND as Prisma.RfqWhereInput[] | undefined) ?? []),
        {
          OR: [
            { projectId: query.projectId },
            { projects: { some: { projectId: query.projectId } } },
          ],
        },
      ];
    }

    if (query.search) {
      where.OR = [
        { id: { contains: query.search, mode: 'insensitive' } },
        { project: { name: { contains: query.search, mode: 'insensitive' } } },
      ];
    }

    // The list filter sends location ids (FOR-387); free text still matches
    // the label or address so API callers can search by name. Comparing free
    // text to the UUID column matched nothing.
    if (query.deliveryLocation) {
      where.AND = [
        ...((where.AND as Prisma.RfqWhereInput[] | undefined) ?? []),
        isUUID(query.deliveryLocation)
          ? { deliveryLocationId: query.deliveryLocation }
          : {
              deliveryLocation: {
                OR: [
                  { label: { contains: query.deliveryLocation, mode: 'insensitive' } },
                  { address: { contains: query.deliveryLocation, mode: 'insensitive' } },
                ],
              },
            },
      ];
    }

    if (query.createdByUserId) where.createdByUserId = query.createdByUserId;

    if (query.createdDateFrom || query.createdDateTo) {
      where.createdAt = {
        ...(query.createdDateFrom ? { gte: new Date(query.createdDateFrom) } : {}),
        ...(query.createdDateTo ? { lte: new Date(query.createdDateTo) } : {}),
      };
    }

    if (query.deadlineFrom) where.deadlineStart = { gte: new Date(query.deadlineFrom) };
    if (query.deadlineTo) where.deadlineEnd = { lte: new Date(query.deadlineTo) };

    return where;
  }

  private applyQuickFilter(
    where: Prisma.RfqWhereInput,
    quickFilter: string,
    user: AuthenticatedUser,
  ): void {
    const filter = quickFilter.charAt(0).toLowerCase() + quickFilter.slice(1);
    switch (filter) {
      case 'myRfqs':
        if (user.role !== UserRole.VENDOR) where.createdByUserId = user.id;
        break;
      case 'openRfqs':
      case 'incoming':
        where.status = RfqStatus.OPEN;
        break;
      case 'awaitingResponses':
        where.status = RfqStatus.AWAITING_RESPONSE;
        break;
      case 'noQuotes':
        where.quoteResponses = { none: {} };
        break;
      case 'awardedRfqs':
        where.status = RfqStatus.AWARDED;
        break;
      case 'closedRfqs':
        where.status = RfqStatus.CLOSED;
        break;
      case 'approvedForMe':
        where.quoteResponses = {
          some: {
            status: QuoteResponseStatus.APPROVED,
            vendor: { users: { some: { id: user.id } } },
          },
        };
        break;
    }
  }

  private buildOrderBy(
    sortBy: string,
    sortDir: 'asc' | 'desc',
  ): Prisma.RfqOrderByWithRelationInput {
    switch (sortBy) {
      case 'id':
        return { id: sortDir };
      case 'projectName':
        return { project: { name: sortDir } };
      case 'projectId':
        return { projectId: sortDir };
      case 'projectCode':
        return { project: { code: sortDir } };
      case 'status':
        return { status: sortDir };
      case 'totalRequestedQty':
        return { totalRequestedQty: sortDir };
      case 'deadlineStart':
      case 'deadlineRange':
        return { deadlineStart: sortDir };
      case 'deliveryLocationId':
        return { deliveryLocationId: sortDir };
      case 'pickUpLocation':
        return { pickUpLocation: sortDir };
      case 'pickUp':
        return { pickUpDate: sortDir };
      case 'createdBy':
        return { createdBy: { name: sortDir } };
      case 'createdDate':
      default:
        return { createdAt: sortDir };
    }
  }

  // ── Email notifications ──────────────────────────────────────────────────

  private async generateInvitationTokensAndNotify(
    rfqId: string,
    /** The user who triggered the send — excluded from the member fan-out. */
    sentByUserId?: string,
  ): Promise<void> {
    const rfq = await this.prisma.rfq.findUnique({
      where: { id: rfqId },
      select: {
        rfqNumber: true,
        companyId: true,
        createdByUserId: true,
        ccEmails: true,
        needByDate: true,
        // Named in the vendor invitation copy: the response deadline and who sent it.
        deadlineEnd: true,
        createdBy: { select: { name: true } },
        // Members of every project the RFQ spans are auto-CC'd on the vendor
        // emails (FOR-255) and get the in-app RFQ_SENT mirror (FOR-351). Both
        // the primary project and the rfq_projects join are read so legacy rows
        // (primary only on `project`) are covered. role/customRoleId feed the
        // rfq.read filter on the in-app fan-out below.
        project: {
          select: {
            name: true,
            members: { select: { user: { select: RFQ_MEMBER_USER_SELECT } } },
          },
        },
        projects: {
          select: {
            project: {
              select: {
                members: { select: { user: { select: RFQ_MEMBER_USER_SELECT } } },
              },
            },
          },
        },
        documents: {
          select: {
            file: { select: { key: true, filename: true, mimeType: true } },
          },
        },
        invitedVendors: {
          // Deterministic order so the send (and resulting email log) follows the
          // order vendors were invited, rather than arbitrary DB row order.
          orderBy: { invitedAt: 'asc' },
          select: {
            id: true,
            branch: { select: { name: true, code: true } },
            // The reps the buyer explicitly chose (US 5.05). When present they are
            // the sole recipients; otherwise we fall back to the vendor's users.
            // `status` is required: deactivated reps must be dropped before the
            // send (CONTEXT.md), and the buyer's selection can outlive their
            // deactivation.
            contacts: {
              select: { user: { select: { email: true, status: true, name: true } } },
            },
            vendor: {
              select: {
                id: true,
                legalName: true,
                tradeName: true,
                contactEmail: true,
                users: {
                  where: { role: UserRole.VENDOR },
                  select: { email: true, status: true, name: true },
                },
              },
            },
          },
        },
      },
    });

    if (!rfq) return;

    const rfqNumber = rfq.rfqNumber ?? rfqId.slice(0, 8).toUpperCase();

    // Download the RFQ documents once so every vendor email carries the same
    // attachments without re-fetching from S3 per recipient.
    const attachments = await this.buildRfqAttachments(rfq.documents);
    // Manually-entered CC addresses (kept verbatim) plus every project member,
    // auto-included (FOR-255). normalizeCcEmails lower-cases, validates and
    // de-dupes, so a member already typed into the CC field isn't doubled up.
    const cc = normalizeCcEmails([...(rfq.ccEmails ?? []), ...collectProjectMemberEmails(rfq)]);

    // The issuing company's logo, shown atop every vendor email (FOR-267).
    const brand = await this.branding.getEmailBrand(rfq.companyId);

    const ttlMs = this.invitationTokenTtlMs(rfq.needByDate);

    // The invitation names the person who sent it. A re-send by someone other
    // than the creator credits the re-sender.
    const senderName =
      sentByUserId && sentByUserId !== rfq.createdByUserId
        ? ((
            await this.prisma.user.findUnique({
              where: { id: sentByUserId },
              select: { name: true },
            })
          )?.name ?? null)
        : (rfq.createdBy?.name ?? null);

    // Issue a single-use access token (A15) per vendor and send emails. The
    // token is presented in the guest invitation link and burned on submit.
    for (const iv of rfq.invitedVendors) {
      const { token } = await this.accessTokens.issueToken({
        subjectType: AccessTokenSubject.RFQ,
        subjectId: rfqId,
        purpose: AccessTokenPurpose.QUOTE_SUBMIT,
        ttlMs,
        // Generous attempt budget: the GET landing page validates (and bumps
        // attempts) on every load, so a vendor reviewing the RFQ before
        // submitting must not get locked out.
        maxAttempts: 50,
        metadata: { rfqVendorId: iv.id, vendorId: iv.vendor.id },
      });

      // Every vendor — registered or not — receives the tokenized guest link.
      // The token authorises viewing the RFQ and submitting a quote without a
      // login, and is scoped/audited/rate-limited per FOR-201 + ADR-0002. The
      // invitation endpoint also serves authenticated vendors, so there is no
      // need to branch on whether the vendor has an active user account.
      const replyUrl = `${this.webAppUrl}/invitation/${token}`;

      // Email the buyer-selected reps (US 5.05). When none were chosen, fall back
      // to the vendor's user accounts, or the company contact email for vendors
      // quick-added without a user (US-3.01) — the guest invitation link above is
      // what those vendors use to respond either way.
      const emails = resolveSelectedRecipients(
        (iv.contacts ?? []).map((c) => c.user),
        iv.vendor.users,
        iv.vendor.contactEmail,
      );

      // Greet each rep by name; a bare company contact email has none.
      const nameByEmail = new Map<string, string>();
      for (const u of [...iv.vendor.users, ...(iv.contacts ?? []).map((c) => c.user)]) {
        if (u.name) nameByEmail.set(u.email.trim().toLowerCase(), u.name);
      }

      await Promise.all(
        emails.map((email) =>
          this.emailService.sendRfqReceivedEmail(email, rfqNumber, replyUrl, {
            cc,
            attachments,
            ...(brand ? { brand } : {}),
            // Track each vendor email so it surfaces on the RFQ email log (FOR-213).
            log: { companyId: rfq.companyId, rfqId, sentByUserId: rfq.createdByUserId },
            details: {
              recipientName: nameByEmail.get(email.trim().toLowerCase()) ?? null,
              senderName,
              // Trading name when set — it is what the vendor is known by.
              supplierCompanyName: iv.vendor.tradeName?.trim()
                ? iv.vendor.tradeName
                : iv.vendor.legalName,
              projectName: rfq.project?.name ?? null,
              deadline: rfq.deadlineEnd,
              branch: iv.branch ?? null,
            },
          }),
        ),
      );

      // Mirror the email into the in-app feed for this vendor's activated reps
      // (unactivated vendors have no inbox and only get the email above).
      await this.notifications.createForEmails(emails, {
        type: NotificationType.RFQ_RECEIVED,
        title: 'New RFQ received',
        body: `You have been invited to quote on RFQ ${rfqNumber}.`,
        entityType: NotificationEntityType.RFQ,
        entityId: rfqId,
        sender: { userId: sentByUserId ?? rfq.createdByUserId },
      });
    }

    // Tell the project team the RFQ went out (FOR-351): every ACTIVE member of
    // every project the RFQ spans gets the in-app counterpart of the CC above —
    // except whoever sent it, who doesn't need to hear about their own action,
    // and members whose effective permissions lack rfq.read (e.g. a Foreman),
    // whose notification would deep-link straight into a 403. The email CC
    // deliberately keeps the full member list — it is informational and
    // carries no deep link (FOR-255).
    const members = new Map<string, { id: string; role: UserRole; customRoleId: string | null }>();
    for (const m of rfq.project?.members ?? []) {
      if (m.user.status === UserStatus.ACTIVE) members.set(m.user.id, m.user);
    }
    for (const rp of rfq.projects ?? []) {
      for (const m of rp.project.members ?? []) {
        if (m.user.status === UserStatus.ACTIVE) members.set(m.user.id, m.user);
      }
    }
    const readers = await this.permissions.filterActorsWithPermission(
      [...members.values()],
      'rfq.read',
    );
    const memberIds = new Set(readers.map((u) => u.id));
    memberIds.delete(sentByUserId ?? rfq.createdByUserId);
    if (memberIds.size > 0) {
      await this.notifications.createForUsers({
        userIds: [...memberIds],
        type: NotificationType.RFQ_SENT,
        title: 'RFQ sent',
        body: `RFQ ${rfqNumber} for ${rfq.project.name} was sent to vendors.`,
        entityType: NotificationEntityType.RFQ,
        entityId: rfqId,
        sender: { userId: sentByUserId ?? rfq.createdByUserId },
      });
    }
  }

  /**
   * Download RFQ documents from object storage into in-memory attachments for
   * the outbound vendor emails. A document that fails to download is skipped so
   * one bad file never blocks the whole send.
   */
  private async buildRfqAttachments(
    documents: { file: { key: string; filename: string; mimeType: string } }[],
  ): Promise<EmailAttachment[]> {
    const settled = await Promise.all(
      documents.map(async ({ file }): Promise<EmailAttachment | null> => {
        try {
          const { body } = await this.storageService.getObject(file.key);
          if (!body) return null;
          return {
            filename: file.filename,
            content: body,
            contentType: file.mimeType,
          };
        } catch {
          return null;
        }
      }),
    );

    return settled.filter((a): a is EmailAttachment => a !== null);
  }

  async notifyContractorOfQuoteSubmission(
    rfqId: string,
    vendorName: string,
    /** The vendor's note on the quote, rendered as the user comment. */
    comment: string | null = null,
    /** The vendor rep who submitted — the in-app sender (FOR-366). */
    submittedByUserId: string | null = null,
  ): Promise<void> {
    try {
      const rfq = await this.resolveQuoteWatchers(rfqId);
      if (!rfq) return;

      const rfqNumber = rfq.rfqNumber ?? rfqId.slice(0, 8).toUpperCase();
      const viewUrl = `${this.webAppUrl}/rfqs`;

      // The issuing company's logo + name, shown atop the quote-submitted email
      // (FOR-288). Caught by the enclosing try/catch, so branding never blocks send.
      const brand = await this.branding.getEmailBrand(rfq.companyId);

      await Promise.all(
        rfq.emails.map((email) =>
          this.emailService.sendQuoteSubmittedEmail(
            email,
            rfqNumber,
            vendorName,
            viewUrl,
            brand,
            comment,
          ),
        ),
      );

      await this.notifications.createForEmails(rfq.emails, {
        type: NotificationType.QUOTE_SUBMITTED,
        title: 'New quote received',
        body: `${vendorName} submitted a quote for RFQ ${rfqNumber}.`,
        entityType: NotificationEntityType.RFQ,
        entityId: rfqId,
        sender: submittedByUserId ? { userId: submittedByUserId } : { companyName: vendorName },
      });
    } catch {
      // fire-and-forget: email failures are non-critical
    }
  }

  /**
   * Who hears about quote activity on an RFQ (FOR-351): Company Admins keep
   * company-wide oversight; beyond them only the ACTIVE members of the projects
   * the RFQ spans — plus its creator — matching project-based RFQ visibility.
   * Watchers whose effective permissions lack rfq.read are dropped: the email
   * links into the RFQ area and the in-app mirror deep-links to the RFQ, both
   * dead ends for someone who cannot open it. Returns null when the RFQ
   * doesn't exist.
   */
  private async resolveQuoteWatchers(
    rfqId: string,
  ): Promise<{ rfqNumber: string | null; companyId: string; emails: string[] } | null> {
    const rfq = await this.prisma.rfq.findUnique({
      where: { id: rfqId },
      select: {
        rfqNumber: true,
        companyId: true,
        createdBy: { select: RFQ_MEMBER_USER_SELECT },
        project: {
          select: {
            members: {
              where: { user: { status: UserStatus.ACTIVE } },
              select: { user: { select: RFQ_MEMBER_USER_SELECT } },
            },
          },
        },
        projects: {
          select: {
            project: {
              select: {
                members: {
                  where: { user: { status: UserStatus.ACTIVE } },
                  select: { user: { select: RFQ_MEMBER_USER_SELECT } },
                },
              },
            },
          },
        },
      },
    });

    if (!rfq) return null;

    const admins = await this.prisma.user.findMany({
      where: {
        companyId: rfq.companyId,
        role: UserRole.COMPANY_ADMIN,
        status: UserStatus.ACTIVE,
      },
      select: RFQ_MEMBER_USER_SELECT,
    });

    type WatcherUser = (typeof admins)[number];
    const watchers = new Map<string, WatcherUser>();
    for (const u of admins) watchers.set(u.id, u);
    for (const m of rfq.project?.members ?? []) watchers.set(m.user.id, m.user);
    for (const rp of rfq.projects ?? []) {
      for (const m of rp.project.members ?? []) watchers.set(m.user.id, m.user);
    }
    if (rfq.createdBy.status === UserStatus.ACTIVE) {
      watchers.set(rfq.createdBy.id, rfq.createdBy);
    }

    const readers = await this.permissions.filterActorsWithPermission(
      [...watchers.values()],
      'rfq.read',
    );

    return {
      rfqNumber: rfq.rfqNumber,
      companyId: rfq.companyId,
      emails: normalizeCcEmails(readers.map((u) => u.email)),
    };
  }

  async notifyContractorOfQuoteUpdate(
    rfqId: string,
    vendorName: string,
    /** The vendor's note on the revised quote, rendered as the user comment. */
    comment: string | null = null,
    /** The vendor rep who revised it — the in-app sender (FOR-366). */
    submittedByUserId: string | null = null,
  ): Promise<void> {
    try {
      const rfq = await this.resolveQuoteWatchers(rfqId);
      if (!rfq) return;

      const rfqNumber = rfq.rfqNumber ?? rfqId.slice(0, 8).toUpperCase();

      const viewUrl = `${this.webAppUrl}/rfqs`;

      // The issuing company's logo + name, shown atop the quote-updated email
      // (FOR-288). Caught by the enclosing try/catch, so branding never blocks send.
      const brand = await this.branding.getEmailBrand(rfq.companyId);

      await Promise.all(
        rfq.emails.map((email) =>
          this.emailService.sendQuoteUpdatedEmail(
            email,
            rfqNumber,
            vendorName,
            viewUrl,
            brand,
            comment,
          ),
        ),
      );

      await this.notifications.createForEmails(rfq.emails, {
        type: NotificationType.QUOTE_UPDATED,
        title: 'Quote updated',
        body: `${vendorName} updated their quote for RFQ ${rfqNumber}.`,
        entityType: NotificationEntityType.RFQ,
        entityId: rfqId,
        sender: submittedByUserId ? { userId: submittedByUserId } : { companyName: vendorName },
      });
    } catch {
      // fire-and-forget: email failures are non-critical
    }
  }

  /**
   * Lifetime for a vendor invitation token. Defaults to 30 days, but extends to
   * cover the RFQ need-by date (plus a 7-day grace) when that is further out, so
   * the link never expires before the vendor is expected to respond.
   */
  private invitationTokenTtlMs(needByDate: Date | null): number {
    const DEFAULT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
    const GRACE_MS = 7 * 24 * 60 * 60 * 1000;
    if (!needByDate) return DEFAULT_TTL_MS;
    const untilNeedBy = needByDate.getTime() - Date.now() + GRACE_MS;
    return Math.max(DEFAULT_TTL_MS, untilNeedBy);
  }

  // ── Access validation ───────────────────────────────────────────────────

  private assertCompanyAccess(user: AuthenticatedUser, companyId: string): void {
    if (user.role !== UserRole.SUPER_ADMIN && user.companyId !== companyId) {
      throw new ForbiddenException(ERR.general.accessDenied);
    }
  }

  // ── Multi-project helpers (US 5.05) ───────────────────────────────────────

  /**
   * Resolve the ordered, de-duplicated project set for an RFQ. When the
   * optional `projectIds` array is present its first entry is the primary
   * project; otherwise the single `projectId` is the whole set.
   */
  private resolveProjectIds(projectId: string, projectIds?: string[]): string[] {
    const ids = projectIds && projectIds.length > 0 ? projectIds : [projectId];
    return [...new Set(ids)];
  }

  /** Every id must reference an existing project of `companyId` (400 otherwise). */
  private async assertProjectsInCompany(projectIds: string[], companyId: string): Promise<void> {
    if (projectIds.length === 0) return;
    const unique = [...new Set(projectIds)];
    const found = await this.prisma.project.findMany({
      where: { id: { in: unique }, companyId },
      select: { id: true },
    });
    if (found.length !== unique.length) {
      throw new BadRequestException(ERR.rfqs.invalidProjectIds);
    }
  }

  /** A line item's projectId (when set) must be one of the RFQ's projects. */
  private assertLineItemProjectsInRfq(
    lineItems: CreateRfqLineItemDto[],
    rfqProjectIds: string[],
  ): void {
    const allowed = new Set(rfqProjectIds);
    if (lineItems.some((li) => li.projectId && !allowed.has(li.projectId))) {
      throw new BadRequestException(ERR.rfqs.lineItemProjectNotInRfq);
    }
  }

  /**
   * A line item's deliveryLocationId (when set) must reference a location of
   * one of the RFQ's projects. Skips the query when no line carries one.
   */
  private async assertLineItemLocationsInRfq(
    lineItems: CreateRfqLineItemDto[],
    rfqProjectIds: string[],
  ): Promise<void> {
    const locationIds = [
      ...new Set(
        lineItems
          .map((li) => li.deliveryLocationId)
          .filter((id): id is string => Boolean(id?.trim())),
      ),
    ];
    if (locationIds.length === 0) return;

    const locations = await this.prisma.projectLocation.findMany({
      where: { id: { in: locationIds } },
      select: { id: true, projectId: true },
    });
    const allowed = new Set(rfqProjectIds);
    const validIds = new Set(
      locations.filter((loc) => allowed.has(loc.projectId)).map((loc) => loc.id),
    );
    if (locationIds.some((id) => !validIds.has(id))) {
      throw new BadRequestException(ERR.rfqs.invalidDeliveryLocation);
    }
  }

  private async assertVendorsAssigned(
    vendorIds: string[],
    contractorId: string | null | undefined,
    rfqProjectIds: string[],
  ): Promise<void> {
    if (vendorIds.length === 0) return;
    if (!contractorId) throw new BadRequestException(ERR.rfqs.invalidVendorIds);

    const assignments = await this.prisma.companyVendorAssignment.findMany({
      where: {
        contractorId,
        vendorId: { in: vendorIds },
        vendor: { type: CompanyType.VENDOR },
      },
      select: { vendorId: true, oneOffProjectId: true },
    });

    const assignedIds = new Set(assignments.map((a) => a.vendorId));
    if (assignedIds.size !== new Set(vendorIds).size) {
      throw new BadRequestException(ERR.rfqs.invalidVendorIds);
    }
    // A one-off vendor (FOR-395) only serves the project it was added for.
    if (assignments.some((a) => a.oneOffProjectId && !rfqProjectIds.includes(a.oneOffProjectId))) {
      throw new BadRequestException(ERR.vendors.oneOffWrongProject);
    }
  }

  /** The branch each invited vendor of an RFQ was addressed at: vendorId → branch id. */
  private async invitedBranches(rfqId: string): Promise<Map<string, string>> {
    const rows = await this.prisma.rfqVendor.findMany({
      where: { rfqId, branchId: { not: null } },
      select: { vendorId: true, branchId: true },
    });
    return new Map(rows.map((r) => [r.vendorId, r.branchId as string]));
  }

  /**
   * Validate the branch each invited vendor is addressed at (FOR-418): the
   * vendor must be on the RFQ, and the branch must be one the contractor itself
   * recorded for that vendor (ADR-0022). Returns vendor companyId → branch id.
   */
  private async resolveVendorBranches(
    vendorBranches: { vendorId: string; branchId: string }[] | undefined,
    vendorIds: string[],
    contractorId: string | null | undefined,
  ): Promise<Map<string, string>> {
    const byVendor = new Map<string, string>();
    if (!vendorBranches || vendorBranches.length === 0) return byVendor;
    if (!contractorId) throw new BadRequestException(ERR.vendors.branchNotOfVendor);

    const branches = await this.prisma.vendorBranch.findMany({
      where: { id: { in: vendorBranches.map((b) => b.branchId) }, assignment: { contractorId } },
      select: { id: true, assignment: { select: { vendorId: true } } },
    });
    const vendorOfBranch = new Map(branches.map((b) => [b.id, b.assignment.vendorId]));

    for (const { vendorId, branchId } of vendorBranches) {
      if (!vendorIds.includes(vendorId) || vendorOfBranch.get(branchId) !== vendorId) {
        throw new BadRequestException(ERR.vendors.branchNotOfVendor);
      }
      byVendor.set(vendorId, branchId);
    }
    return byVendor;
  }

  /**
   * Validate the selected vendor sales reps (US 5.05): every id must be a
   * VENDOR-role user belonging to one of the (already-validated) invited vendor
   * companies. Returns a map of vendor companyId → chosen user ids so the caller
   * can attach the RfqVendorContact rows per vendor. An empty/absent selection
   * is valid — those vendors fall back to their company contact on send.
   */
  private async assertSalesRepsValid(
    salesRepIds: string[] | undefined,
    vendorIds: string[],
  ): Promise<Map<string, string[]>> {
    const repsByCompany = new Map<string, string[]>();
    const uniqueIds = [...new Set(salesRepIds ?? [])];
    if (uniqueIds.length === 0) return repsByCompany;

    const reps = await this.prisma.user.findMany({
      where: {
        id: { in: uniqueIds },
        role: UserRole.VENDOR,
        companyId: { in: vendorIds },
      },
      select: { id: true, companyId: true },
    });

    if (reps.length !== uniqueIds.length) {
      throw new BadRequestException(ERR.rfqs.invalidSalesReps);
    }

    for (const rep of reps) {
      if (!rep.companyId) continue;
      const list = repsByCompany.get(rep.companyId) ?? [];
      list.push(rep.id);
      repsByCompany.set(rep.companyId, list);
    }
    return repsByCompany;
  }

  /**
   * A quote can be approved/declined while it still awaits a decision — a
   * received (SUBMITTED) quote or a PENDING placeholder (US 5.06). Quotes that
   * were already approved or declined cannot transition again from here.
   */
  private assertQuotePending(status: QuoteResponseStatus, action: string): void {
    if (status !== QuoteResponseStatus.PENDING && status !== QuoteResponseStatus.SUBMITTED) {
      throw new BadRequestException(ERR.rfqs.invalidQuoteAction(action, status));
    }
  }

  /**
   * A quote can be awarded while it is still awaiting a decision — a received
   * (SUBMITTED) quote, or a PENDING placeholder. Already-APPROVED quotes (and
   * DECLINED ones) cannot be awarded again.
   */
  private assertQuoteAwardable(status: QuoteResponseStatus): void {
    if (status !== QuoteResponseStatus.SUBMITTED && status !== QuoteResponseStatus.PENDING) {
      throw new BadRequestException(ERR.rfqs.invalidQuoteAction('award', status));
    }
  }

  private async findQuoteOrFail(quoteId: string) {
    const quote = await this.prisma.quoteResponse.findUnique({
      where: { id: quoteId },
      include: { rfq: { select: { companyId: true } } },
    });
    if (!quote) throw new NotFoundException(ERR.rfqs.quoteNotFound);
    return quote;
  }

  private applyVendorStatusFilter(
    where: Prisma.RfqWhereInput,
    vendorStatus: VendorRfqStatus,
    user: AuthenticatedUser,
  ): void {
    const vendorUserFilter = { vendor: { users: { some: { id: user.id } } } };
    switch (vendorStatus) {
      case VendorRfqStatus.INCOMING:
        where.status = { in: [RfqStatus.OPEN, RfqStatus.AWAITING_RESPONSE] };
        where.quoteResponses = {
          some: { ...vendorUserFilter, status: QuoteResponseStatus.PENDING },
        };
        break;
      case VendorRfqStatus.RESPONDED:
        where.quoteResponses = {
          some: { ...vendorUserFilter, status: QuoteResponseStatus.SUBMITTED },
        };
        break;
      case VendorRfqStatus.APPROVED:
        where.quoteResponses = {
          some: { ...vendorUserFilter, status: QuoteResponseStatus.APPROVED },
        };
        break;
      case VendorRfqStatus.REJECTED:
        where.OR = [
          { status: RfqStatus.CANCELLED, quoteResponses: { some: vendorUserFilter } },
          {
            quoteResponses: { some: { ...vendorUserFilter, status: QuoteResponseStatus.DECLINED } },
          },
        ];
        break;
      case VendorRfqStatus.CLOSED:
        where.status = RfqStatus.CLOSED;
        break;
      default: {
        const rfqStatuses = VENDOR_STATUS_TO_RFQ[vendorStatus];
        if (rfqStatuses) where.status = { in: rfqStatuses };
      }
    }
  }

  private computeVendorStatus(
    rfq: { status: RfqStatus; quoteResponses: { vendorId: string; status: QuoteResponseStatus }[] },
    _userId: string,
  ): VendorRfqStatus {
    if (rfq.status === RfqStatus.CLOSED) return VendorRfqStatus.CLOSED;
    if (rfq.status === RfqStatus.CANCELLED) return VendorRfqStatus.REJECTED;

    // quoteResponses is already filtered to the vendor's own quote (take: 1)
    const vendorQuote = rfq.quoteResponses[0];
    if (vendorQuote) {
      if (vendorQuote.status === QuoteResponseStatus.APPROVED) return VendorRfqStatus.APPROVED;
      if (vendorQuote.status === QuoteResponseStatus.DECLINED) return VendorRfqStatus.REJECTED;
      if (vendorQuote.status === QuoteResponseStatus.SUBMITTED) return VendorRfqStatus.RESPONDED;
    }

    return VENDOR_STATUS_MAP[rfq.status] ?? VendorRfqStatus.INCOMING;
  }

  private async getFilteredRfqIdsByApprovedQuotes(
    baseWhere: Prisma.RfqWhereInput,
    minApprovedQuotes?: number,
    minApprovedVendors?: number,
  ): Promise<string[]> {
    const rfqs = await this.prisma.rfq.findMany({
      where: baseWhere,
      select: {
        id: true,
        quoteResponses: {
          where: { status: QuoteResponseStatus.APPROVED },
          select: { id: true, vendorId: true },
        },
      },
    });

    return rfqs
      .filter((rfq) => {
        const approvedCount = rfq.quoteResponses.length;
        const distinctVendors = new Set(rfq.quoteResponses.map((qr) => qr.vendorId)).size;
        if (minApprovedQuotes !== undefined && approvedCount < minApprovedQuotes) return false;
        if (minApprovedVendors !== undefined && distinctVendors < minApprovedVendors) return false;
        return true;
      })
      .map((rfq) => rfq.id);
  }
}
