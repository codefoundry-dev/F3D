import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AccessTokenPurpose,
  AccessTokenSubject,
  ApprovalEntityType,
  AuditAction,
  ApprovalStatus,
  NotificationEntityType,
  NotificationType,
  PoStatus as PrismaPoStatus,
  PoType as PrismaPoType,
  Prisma,
  UserRole,
} from '@prisma/client';

import { ERR } from '../../common/constants/error-messages.const';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { ApprovalAuthorizationService, type ApproverPoolMember } from '../../common/permissions';
import { resolveVendorRecipientsWithState } from '../../common/utils/vendor-recipients.util';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessTokensService } from '../access-tokens/access-tokens.service';
import { ApprovalsService } from '../approvals/approvals.service';
import type { ReleasedNominee } from '../approvals/approvals.types';
import { AuditService } from '../audit/audit.service';
import { EXPECTED_DELIVERY_SELECT } from '../deliveries/expected-delivery.util';
import { BrandingService } from '../export/branding.service';
import { InventoryService } from '../inventory/inventory.service';
import { NotificationService } from '../notification-feed/notification.service';
import { SYSTEM_SENDER } from '../notification-feed/notification.types';
import { EmailService } from '../notifications/email.service';

import { DELIVERABLE_PO_STATUSES, DELIVERY_LINK_TTL_MS } from './delivery-link.const';
import { canReadPurchaseOrder } from './po-access.util';
import { acceptedStatusFor } from './po-delivery-schedule.service';
import { PoExportService } from './po-export.service';
import { assertTransition } from './po-state-machine';
import { DeclinePoDto, IssuePoDto, ReceivePoDto } from './po-status.dto';
import { PO_TOKEN_TTL_MS } from './po-token.const';
import { VendorAcceptPoDto, VendorDeclinePoDto } from './po-vendor.dto';
import { PurchaseOrdersService } from './purchase-orders.service';

/**
 * Lifetime of a public QR delivery-submission link (Epic 6). 90 days — the link
 * is printed on paperwork / shown as a QR and must outlast the whole delivery
 * window; like PO_VIEW it is validated, never consumed, and re-mintable.
 */

/**
 * Audit-trail label for a PO action taken by a vendor through a tokenised portal
 * link (FOR-247). The actor has no user account, so this human label stands in
 * for `performedById` on the audit row (mirrors the guest RFQ-submit pattern).
 */
const GUEST_VENDOR_ACTOR_LABEL = 'Vendor (portal link)';

/** Minimal PO shape the delivery-delta applier needs (close-out leg). */
export interface DeliveryDeltaPo {
  id: string;
  status: PrismaPoStatus;
  companyId: string;
  deliveryLocationId: string | null;
  lineItems: Array<{
    id: string;
    quantityOrdered: number;
    quantityDelivered: number;
    materialId: string | null;
    deliveryLocationId: string | null;
  }>;
}

/** Outcome of applying delivery deltas to a PO — drives the post-commit audit. */
export interface DeliveryDeltaOutcome {
  transitioned: boolean;
  fromStatus: PrismaPoStatus;
  nextStatus: PrismaPoStatus;
}

/** Options for the shared delivery close-out applier. */
export interface ApplyDeliveryDeltasOptions {
  /**
   * When true, the PO is held at PARTIALLY_DELIVERED even if every line's
   * cumulative delivered quantity has reached the ordered quantity. The
   * delivery-report path sets this when a report line is explicitly marked
   * PARTIALLY_DELIVERED, so an incomplete delivery cannot flip the PO to
   * DELIVERED just because the received figure (which the create forms pre-fill
   * to the full ordered qty) happened to reach ordered (FOR-287). The manual
   * receive path never sets it — that path is purely quantity-driven.
   */
  preventFullyDelivered?: boolean;
}

@Injectable()
export class PoStatusService {
  private readonly logger = new Logger(PoStatusService.name);
  private readonly webAppUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(forwardRef(() => PurchaseOrdersService))
    private readonly purchaseOrdersService: PurchaseOrdersService,
    private readonly emailService: EmailService,
    private readonly poExportService: PoExportService,
    private readonly approvalAuth: ApprovalAuthorizationService,
    private readonly auditService: AuditService,
    private readonly inventoryService: InventoryService,
    private readonly accessTokens: AccessTokensService,
    config: ConfigService,
    private readonly branding: BrandingService,
    private readonly notifications: NotificationService,
    private readonly approvals: ApprovalsService,
  ) {
    this.webAppUrl = config.get<string>('WEB_APP_URL', 'http://localhost:5179');
  }

  /**
   * Best-effort audit of a PO status transition. Never throws — a logging
   * failure must not fail the (already persisted) status change, matching the
   * fire-and-forget convention used elsewhere (po-change.service.ts).
   */
  private async auditTransition(
    action: AuditAction,
    poId: string,
    user: AuthenticatedUser,
    from: PrismaPoStatus,
    to: PrismaPoStatus,
    extra?: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.auditService.log({
        action,
        performedById: user.id,
        targetType: 'PurchaseOrder',
        targetId: poId,
        metadata: { from, to, ...(extra ?? {}) },
      });
    } catch (err) {
      this.logger.debug(
        `Failed to audit PO transition ${from}→${to}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  /**
   * Best-effort audit of a PO transition performed by a guest (tokenised) vendor
   * with no user account (FOR-247): `performedById` is null and the actor is
   * captured via `performedByLabel`. Never throws, matching {@link auditTransition}.
   */
  private async auditGuestTransition(
    action: AuditAction,
    poId: string,
    from: PrismaPoStatus,
    to: PrismaPoStatus,
    extra?: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.auditService.log({
        action,
        performedById: null,
        performedByLabel: GUEST_VENDOR_ACTOR_LABEL,
        targetType: 'PurchaseOrder',
        targetId: poId,
        metadata: { from, to, ...(extra ?? {}) },
      });
    } catch (err) {
      this.logger.debug(
        `Failed to audit guest PO transition ${from}→${to}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }
  }

  // ── Issue Purchase Order ───────────────────────────────────────────────

  async issuePurchaseOrder(id: string, user: AuthenticatedUser, dto?: IssuePoDto) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        poType: true,
        companyId: true,
        totalAmount: true,
        currency: true,
      },
    });

    if (!po) throw new NotFoundException(ERR.purchaseOrders.notFound);

    if (user.role !== UserRole.SUPER_ADMIN && user.companyId !== po.companyId) {
      throw new ForbiddenException(ERR.general.accessDenied);
    }

    // A SPLIT parent is a vendorless consolidated container — issue its
    // per-vendor child POs individually, never the parent (US 5.19).
    if (po.poType === PrismaPoType.SPLIT) {
      throw new BadRequestException(ERR.purchaseOrders.cannotIssueSplitParent);
    }

    if (po.status !== PrismaPoStatus.DRAFT) {
      throw new BadRequestException(ERR.purchaseOrders.cannotIssue(po.status));
    }

    // FOR-210: approval-gated sending. SUPER_ADMIN always sends directly.
    // Otherwise evaluate the user's `po.approve` threshold against the PO total:
    //  - allowed       → send the PO to the vendor (DRAFT → SENT)
    //  - belowThreshold → over the cap; route for internal approval
    //  - notGranted     → role can't self-approve; route for internal approval
    let requiresApproval = false;
    if (user.role !== UserRole.SUPER_ADMIN) {
      const decision = await this.approvalAuth.evaluate(user, 'po.approve', po.totalAmount);
      requiresApproval = decision.outcome !== 'allowed';
    }

    if (requiresApproval) {
      // Hold for internal approval — do NOT notify the vendor or set issuedAt.
      assertTransition(po.status, PrismaPoStatus.PENDING_APPROVAL);

      // FOR-306: resolve the Pool and vet the nominees BEFORE the transition, so
      // an id outside the Pool is a 400 on a still-DRAFT order rather than a
      // half-submitted one. The Pool depends on company + total only, so it is
      // the same set either side of the status change.
      const nomineeIds = dto?.nomineeIds ?? [];
      const pool = await this.approvalAuth.resolveApproverPool(
        po.companyId,
        'po.approve',
        po.totalAmount,
      );
      if (nomineeIds.length > 0) {
        await this.approvals.assertNomineesInPool(po.companyId, pool, nomineeIds);
      }

      await this.prisma.purchaseOrder.update({
        where: { id },
        data: {
          status: PrismaPoStatus.PENDING_APPROVAL,
          approvalStatus: ApprovalStatus.PENDING,
          lastModifiedById: user.id,
        },
      });

      await this.auditTransition(
        AuditAction.PO_ISSUED,
        id,
        user,
        po.status,
        PrismaPoStatus.PENDING_APPROVAL,
        { requiresApproval: true },
      );

      // Persist the routing choice before notifying, and await it: a Nomination
      // is part of the document's record ("Kwame asked Ama on the 9th"), not a
      // best-effort side effect like the email itself.
      if (nomineeIds.length > 0) {
        await this.approvals.recordNominationsAtSubmit(
          ApprovalEntityType.PURCHASE_ORDER,
          id,
          po.companyId,
          pool,
          nomineeIds,
          user.id,
        );
      }

      // Notify the company users entitled to approve this PO (fire-and-forget).
      // Nominees, when the submitter chose any, narrow *who is notified* —
      // never who may approve.
      this.notifyApproversOfPendingPo(id, po.companyId, po.totalAmount, po.currency, pool).catch(
        () => {},
      );

      return this.purchaseOrdersService.getPurchaseOrder(id, user);
    }

    assertTransition(po.status, PrismaPoStatus.SENT);
    // Mint the tokenised vendor PO link in the same transaction as the
    // DRAFT→SENT transition so a later best-effort email failure cannot leave
    // the PO sent without a usable link (ADR-0002 R1 PO token amendment).
    const { updated, poViewToken } = await this.prisma.$transaction(async (tx) => {
      const sent = await tx.purchaseOrder.update({
        where: { id },
        data: {
          status: PrismaPoStatus.SENT,
          issuedAt: new Date(),
          lastModifiedById: user.id,
        },
        include: {
          vendor: {
            select: {
              id: true,
              contactEmail: true,
              users: { where: { role: UserRole.VENDOR }, select: { email: true, status: true } },
            },
          },
        },
      });
      const issued = await this.accessTokens.issueTokenIfNoneLive(
        {
          subjectType: AccessTokenSubject.PURCHASE_ORDER,
          subjectId: id,
          purpose: AccessTokenPurpose.PO_VIEW,
          ttlMs: PO_TOKEN_TTL_MS,
          createdByUserId: user.id,
        },
        tx,
      );
      return { updated: sent, poViewToken: issued.token };
    });

    await this.auditTransition(AuditAction.PO_ISSUED, id, user, po.status, PrismaPoStatus.SENT);

    // Send email notification to vendor with PDF attachment (fire-and-forget).
    // The "View" link is chosen per vendor state inside notifyVendorOfPo.
    this.notifyVendorOfPo(id, updated.poNumber, updated.vendor, user, poViewToken).catch(() => {});

    return this.purchaseOrdersService.getPurchaseOrder(id, user);
  }

  // ── Confirm Purchase Order (Vendor) ──────────────────────────────────────

  async confirmPurchaseOrder(id: string, user: AuthenticatedUser) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      select: { id: true, status: true, vendorId: true },
    });

    if (!po) throw new NotFoundException(ERR.purchaseOrders.notFound);

    // Vendor can only confirm POs addressed to their company
    if (user.companyId !== po.vendorId) {
      throw new ForbiddenException(ERR.general.accessDenied);
    }

    if (po.status !== PrismaPoStatus.SENT) {
      throw new BadRequestException(ERR.purchaseOrders.cannotConfirm(po.status));
    }

    assertTransition(po.status, PrismaPoStatus.ACKNOWLEDGED);
    await this.prisma.purchaseOrder.update({
      where: { id },
      data: {
        status: PrismaPoStatus.ACKNOWLEDGED,
        lastModifiedById: user.id,
      },
    });

    await this.auditTransition(
      AuditAction.PO_ACKNOWLEDGED,
      id,
      user,
      po.status,
      PrismaPoStatus.ACKNOWLEDGED,
    );

    return this.purchaseOrdersService.getPurchaseOrder(id, user);
  }

  // ── Confirm Purchase Order via tokenised portal link (FOR-247) ───────────

  /**
   * Vendor acknowledges a PO from the tokenised portal link (FOR-247). The
   * validated PO_VIEW access token already binds the request to this exact PO
   * (the caller never names an id), so the token IS the authorization — there is
   * no user / ownership check. Otherwise mirrors {@link confirmPurchaseOrder}:
   * SENT → ACKNOWLEDGED, attributed to the guest vendor in the audit trail.
   */
  async confirmPurchaseOrderViaToken(poId: string) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id: poId },
      select: { id: true, status: true },
    });

    if (!po) throw new NotFoundException(ERR.purchaseOrders.notFound);

    if (po.status !== PrismaPoStatus.SENT) {
      throw new BadRequestException(ERR.purchaseOrders.cannotConfirm(po.status));
    }

    assertTransition(po.status, PrismaPoStatus.ACKNOWLEDGED);
    await this.prisma.purchaseOrder.update({
      where: { id: poId },
      data: { status: PrismaPoStatus.ACKNOWLEDGED, lastModifiedById: null },
    });

    await this.auditGuestTransition(
      AuditAction.PO_ACKNOWLEDGED,
      poId,
      po.status,
      PrismaPoStatus.ACKNOWLEDGED,
    );

    return this.purchaseOrdersService.getPurchaseOrderById(poId);
  }

  // ── Approve Purchase Order ───────────────────────────────────────────────

  async approvePurchaseOrder(id: string, user: AuthenticatedUser) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        companyId: true,
        totalAmount: true,
        currency: true,
      },
    });

    if (!po) throw new NotFoundException(ERR.purchaseOrders.notFound);

    if (user.role !== UserRole.SUPER_ADMIN && user.companyId !== po.companyId) {
      throw new ForbiddenException(ERR.general.accessDenied);
    }

    if (
      po.status !== PrismaPoStatus.DRAFT &&
      po.status !== PrismaPoStatus.SENT &&
      po.status !== PrismaPoStatus.PENDING_APPROVAL
    ) {
      throw new BadRequestException(ERR.purchaseOrders.cannotApprove(po.status));
    }

    // SUPER_ADMIN bypasses threshold checks — the role exists to break the
    // glass on otherwise-locked workflows, and approval still records who
    // performed it via approvedById for audit. For everyone else the approver
    // must be authorized for the PO total.
    if (user.role !== UserRole.SUPER_ADMIN) {
      const decision = await this.approvalAuth.evaluate(user, 'po.approve', po.totalAmount);
      if (decision.outcome === 'belowThreshold') {
        throw new ForbiddenException(
          ERR.purchaseOrders.approvalThresholdExceeded(
            (po.totalAmount ?? 0).toString(),
            decision.threshold.toString(),
            po.currency,
          ),
        );
      }
      if (decision.outcome === 'notGranted') {
        throw new ForbiddenException(ERR.general.accessDenied);
      }
    }

    // FOR-210: approving a PENDING_APPROVAL PO completes the held send — the PO
    // goes out to the vendor (→ SENT, issuedAt set, vendor notified). Any other
    // approvable status keeps the legacy → ACKNOWLEDGED behavior.
    const isPendingApprovalSend = po.status === PrismaPoStatus.PENDING_APPROVAL;
    const nextStatus = isPendingApprovalSend ? PrismaPoStatus.SENT : PrismaPoStatus.ACKNOWLEDGED;

    assertTransition(po.status, nextStatus);
    const { updated, poViewToken } = await this.prisma.$transaction(async (tx) => {
      const approved = await tx.purchaseOrder.update({
        where: { id },
        data: {
          status: nextStatus,
          approvalStatus: ApprovalStatus.APPROVED,
          approvedById: user.id,
          lastModifiedById: user.id,
          ...(isPendingApprovalSend && { issuedAt: new Date() }),
        },
        include: {
          project: { select: { name: true } },
          vendor: {
            select: {
              legalName: true,
              contactEmail: true,
              users: { where: { role: UserRole.VENDOR }, select: { email: true, status: true } },
            },
          },
        },
      });

      // Approving a held PO completes the send (→ SENT): mint the tokenised
      // vendor link atomically, mirroring the direct-issue path. Other approvable
      // statuses (→ ACKNOWLEDGED) do not send to the vendor, so no token.
      const issuedToken = isPendingApprovalSend
        ? (
            await this.accessTokens.issueTokenIfNoneLive(
              {
                subjectType: AccessTokenSubject.PURCHASE_ORDER,
                subjectId: id,
                purpose: AccessTokenPurpose.PO_VIEW,
                ttlMs: PO_TOKEN_TTL_MS,
                createdByUserId: user.id,
              },
              tx,
            )
          ).token
        : null;

      return { updated: approved, poViewToken: issuedToken };
    });

    await this.auditTransition(AuditAction.PO_APPROVED, id, user, po.status, nextStatus);

    if (isPendingApprovalSend) {
      // Send email notification to vendor with PDF attachment (fire-and-forget).
      this.notifyVendorOfPo(id, updated.poNumber, updated.vendor, user, poViewToken).catch(
        () => {},
      );
    }

    return {
      id: updated.id,
      projectName: updated.project.name,
      status: updated.status,
      vendorName: updated.vendor?.legalName ?? null,
    };
  }

  // ── Decline Purchase Order ───────────────────────────────────────────────

  async declinePurchaseOrder(id: string, dto: DeclinePoDto, user: AuthenticatedUser) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      select: { id: true, status: true, companyId: true },
    });

    if (!po) throw new NotFoundException(ERR.purchaseOrders.notFound);

    if (user.role !== UserRole.SUPER_ADMIN && user.companyId !== po.companyId) {
      throw new ForbiddenException(ERR.general.accessDenied);
    }

    if (po.status === PrismaPoStatus.CANCELLED || po.status === PrismaPoStatus.CLOSED) {
      throw new BadRequestException(ERR.purchaseOrders.cannotDecline(po.status));
    }

    assertTransition(po.status, PrismaPoStatus.CANCELLED);
    const updated = await this.prisma.purchaseOrder.update({
      where: { id },
      data: {
        status: PrismaPoStatus.CANCELLED,
        approvalStatus: ApprovalStatus.REJECTED,
        cancellationReason: dto.reason,
        lastModifiedById: user.id,
      },
      include: {
        project: { select: { name: true } },
        vendor: { select: { legalName: true } },
      },
    });

    await this.auditTransition(
      AuditAction.PO_DECLINED,
      id,
      user,
      po.status,
      PrismaPoStatus.CANCELLED,
      { reason: dto.reason },
    );

    return {
      id: updated.id,
      projectName: updated.project.name,
      status: updated.status,
      vendorName: updated.vendor?.legalName ?? null,
    };
  }

  // ── Accept Purchase Order (Vendor) ──────────────────────────────────────

  async acceptPurchaseOrder(
    id: string,
    dto: VendorAcceptPoDto | undefined,
    user: AuthenticatedUser,
  ) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      select: { id: true, status: true, vendorId: true, ...EXPECTED_DELIVERY_SELECT },
    });

    if (!po) throw new NotFoundException(ERR.purchaseOrders.notFound);

    // Vendor can only accept POs addressed to their company
    if (user.companyId !== po.vendorId) {
      throw new ForbiddenException(ERR.general.accessDenied);
    }

    if (po.status !== PrismaPoStatus.ACKNOWLEDGED) {
      throw new BadRequestException(ERR.purchaseOrders.cannotAccept(po.status));
    }

    const target = acceptedStatusFor(po);
    assertTransition(po.status, target);
    const updateData: Record<string, unknown> = {
      status: target,
      lastModifiedById: user.id,
    };

    if (dto?.paymentTermsDays !== undefined) {
      updateData.paymentTermsDays = dto.paymentTermsDays;
    }

    if (dto?.warehouseLocationId) {
      updateData.warehouseLocationId = dto.warehouseLocationId;
    }

    await this.prisma.purchaseOrder.update({
      where: { id },
      data: updateData,
    });

    await this.auditTransition(
      AuditAction.PO_ACCEPTED,
      id,
      user,
      po.status,
      PrismaPoStatus.ACCEPTED,
    );
    if (target === PrismaPoStatus.SCHEDULED_FOR_DELIVERY) {
      await this.auditTransition(
        AuditAction.PO_SCHEDULED,
        id,
        user,
        PrismaPoStatus.ACCEPTED,
        PrismaPoStatus.SCHEDULED_FOR_DELIVERY,
      );
    }

    return this.purchaseOrdersService.getPurchaseOrder(id, user);
  }

  // ── Accept Purchase Order via tokenised portal link (FOR-247) ────────────

  /**
   * Vendor accepts a PO from the tokenised portal link (FOR-247). Token-authorised
   * and user-less (see {@link confirmPurchaseOrderViaToken}); otherwise mirrors
   * {@link acceptPurchaseOrder}: ACKNOWLEDGED → ACCEPTED (or straight on to
   * SCHEDULED_FOR_DELIVERY when it has a delivery date) with optional
   * payment-terms / warehouse overrides.
   */
  async acceptPurchaseOrderViaToken(poId: string, dto: VendorAcceptPoDto | undefined) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id: poId },
      select: { id: true, status: true, ...EXPECTED_DELIVERY_SELECT },
    });

    if (!po) throw new NotFoundException(ERR.purchaseOrders.notFound);

    if (po.status !== PrismaPoStatus.ACKNOWLEDGED) {
      throw new BadRequestException(ERR.purchaseOrders.cannotAccept(po.status));
    }

    const target = acceptedStatusFor(po);
    assertTransition(po.status, target);
    const updateData: Record<string, unknown> = {
      status: target,
      lastModifiedById: null,
    };
    if (dto?.paymentTermsDays !== undefined) updateData.paymentTermsDays = dto.paymentTermsDays;
    if (dto?.warehouseLocationId) updateData.warehouseLocationId = dto.warehouseLocationId;

    await this.prisma.purchaseOrder.update({ where: { id: poId }, data: updateData });

    await this.auditGuestTransition(
      AuditAction.PO_ACCEPTED,
      poId,
      po.status,
      PrismaPoStatus.ACCEPTED,
    );
    if (target === PrismaPoStatus.SCHEDULED_FOR_DELIVERY) {
      await this.auditGuestTransition(
        AuditAction.PO_SCHEDULED,
        poId,
        PrismaPoStatus.ACCEPTED,
        PrismaPoStatus.SCHEDULED_FOR_DELIVERY,
      );
    }

    return this.purchaseOrdersService.getPurchaseOrderById(poId);
  }

  // ── Vendor Decline Purchase Order ─────────────────────────────────────────

  async vendorDeclinePurchaseOrder(
    id: string,
    dto: VendorDeclinePoDto | undefined,
    user: AuthenticatedUser,
  ) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        vendorId: true,
        poNumber: true,
        companyId: true,
        vendor: { select: { legalName: true } },
        company: {
          select: {
            users: {
              where: { role: UserRole.COMPANY_ADMIN },
              select: { email: true },
            },
          },
        },
      },
    });

    if (!po) throw new NotFoundException(ERR.purchaseOrders.notFound);

    // Vendor can only decline POs addressed to their company
    if (user.companyId !== po.vendorId) {
      throw new ForbiddenException(ERR.general.accessDenied);
    }

    if (po.status !== PrismaPoStatus.SENT && po.status !== PrismaPoStatus.ACKNOWLEDGED) {
      throw new BadRequestException(ERR.purchaseOrders.cannotVendorDecline(po.status));
    }

    assertTransition(po.status, PrismaPoStatus.CANCELLED_BY_VENDOR);
    await this.prisma.purchaseOrder.update({
      where: { id },
      data: {
        status: PrismaPoStatus.CANCELLED_BY_VENDOR,
        lastModifiedById: user.id,
        // cancellationReason is the canonical store; deliveryNotes is kept in
        // sync for backward-compat with readers that predate the new column.
        ...(dto?.reason && {
          cancellationReason: dto.reason,
          deliveryNotes: dto.reason,
        }),
      },
    });

    await this.auditTransition(
      AuditAction.PO_DECLINED_BY_VENDOR,
      id,
      user,
      po.status,
      PrismaPoStatus.CANCELLED_BY_VENDOR,
      { reason: dto?.reason ?? null },
    );

    // Notify contractor that vendor declined the PO (fire-and-forget)
    this.notifyContractorOfDecline(
      id,
      po.poNumber,
      po.vendor?.legalName ?? 'Vendor',
      po.company?.users ?? [],
      dto?.reason,
      user.id,
    ).catch(() => {});

    return this.purchaseOrdersService.getPurchaseOrder(id, user);
  }

  // ── Vendor Decline Purchase Order via tokenised portal link (FOR-247) ────

  /**
   * Vendor declines a PO from the tokenised portal link (FOR-247). Token-authorised
   * and user-less (see {@link confirmPurchaseOrderViaToken}); otherwise mirrors
   * {@link vendorDeclinePurchaseOrder}: SENT | ACKNOWLEDGED → CANCELLED_BY_VENDOR,
   * stores the reason, and notifies the contractor.
   */
  async vendorDeclinePurchaseOrderViaToken(poId: string, dto: VendorDeclinePoDto | undefined) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id: poId },
      select: {
        id: true,
        status: true,
        poNumber: true,
        vendor: { select: { legalName: true } },
        company: {
          select: {
            users: { where: { role: UserRole.COMPANY_ADMIN }, select: { email: true } },
          },
        },
      },
    });

    if (!po) throw new NotFoundException(ERR.purchaseOrders.notFound);

    if (po.status !== PrismaPoStatus.SENT && po.status !== PrismaPoStatus.ACKNOWLEDGED) {
      throw new BadRequestException(ERR.purchaseOrders.cannotVendorDecline(po.status));
    }

    assertTransition(po.status, PrismaPoStatus.CANCELLED_BY_VENDOR);
    await this.prisma.purchaseOrder.update({
      where: { id: poId },
      data: {
        status: PrismaPoStatus.CANCELLED_BY_VENDOR,
        lastModifiedById: null,
        // cancellationReason is canonical; deliveryNotes kept in sync for readers
        // that predate the column (matches the authed vendor-decline path).
        ...(dto?.reason && { cancellationReason: dto.reason, deliveryNotes: dto.reason }),
      },
    });

    await this.auditGuestTransition(
      AuditAction.PO_DECLINED_BY_VENDOR,
      poId,
      po.status,
      PrismaPoStatus.CANCELLED_BY_VENDOR,
      { reason: dto?.reason ?? null },
    );

    this.notifyContractorOfDecline(
      poId,
      po.poNumber,
      po.vendor?.legalName ?? 'Vendor',
      po.company?.users ?? [],
      dto?.reason,
      null,
    ).catch(() => {});

    return this.purchaseOrdersService.getPurchaseOrderById(poId);
  }

  // ── Archive Purchase Order ─────────────────────────────────────────────

  async archivePurchaseOrder(id: string, user: AuthenticatedUser) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      select: { id: true, status: true, companyId: true },
    });

    if (!po) throw new NotFoundException(ERR.purchaseOrders.notFound);

    if (user.role !== UserRole.SUPER_ADMIN && user.companyId !== po.companyId) {
      throw new ForbiddenException(ERR.general.accessDenied);
    }

    if (po.status !== PrismaPoStatus.CLOSED) {
      throw new BadRequestException(ERR.purchaseOrders.onlyClosedCanArchive);
    }

    // Archive is a soft-delete, not a lifecycle transition: it intentionally
    // repurposes CANCELLED as the archived sentinel for a CLOSED PO. CLOSED is a
    // terminal state in the state machine, so this deliberately does NOT route
    // through assertTransition; it is gated by the onlyClosedCanArchive check
    // above instead.
    await this.prisma.purchaseOrder.update({
      where: { id },
      data: { status: PrismaPoStatus.CANCELLED, lastModifiedById: user.id },
    });

    await this.auditTransition(
      AuditAction.PO_ARCHIVED,
      id,
      user,
      PrismaPoStatus.CLOSED,
      PrismaPoStatus.CANCELLED,
    );

    return { success: true };
  }

  // ── Receive / record delivery ──────────────────────────────────────────────

  /**
   * Record a delivery against a PO (Week-3 delivery leg / inventory hook). Sets
   * the cumulative delivered quantity per line, then moves the PO to
   * PARTIALLY_DELIVERED, or DELIVERED when every line is fully delivered, via
   * the state machine. A no-progress receipt (nothing delivered on any line)
   * leaves the status untouched.
   */
  async receivePurchaseOrder(id: string, dto: ReceivePoDto, user: AuthenticatedUser) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        companyId: true,
        deliveryLocationId: true,
        lineItems: {
          select: {
            id: true,
            quantityOrdered: true,
            quantityDelivered: true,
            materialId: true,
            deliveryLocationId: true,
          },
        },
      },
    });

    if (!po) throw new NotFoundException(ERR.purchaseOrders.notFound);

    if (user.role !== UserRole.SUPER_ADMIN && user.companyId !== po.companyId) {
      throw new ForbiddenException(ERR.general.accessDenied);
    }

    const lineById = new Map(po.lineItems.map((li) => [li.id, li]));

    // Validate every referenced line belongs to this PO and is not over-received
    // before mutating anything. The manual receive path stays strict: a
    // cumulative figure above the ordered quantity is rejected (the
    // delivery-report approval path, by contrast, ALLOWS over-receipt).
    for (const line of dto.lines) {
      const existing = lineById.get(line.lineItemId);
      if (!existing) {
        throw new BadRequestException(ERR.purchaseOrders.lineNotFound(line.lineItemId));
      }
      if (line.quantityDelivered > existing.quantityOrdered) {
        throw new BadRequestException(
          ERR.purchaseOrders.deliveredExceedsOrdered(
            line.quantityDelivered,
            existing.quantityOrdered,
          ),
        );
      }
    }

    // Convert the cumulative figures the manual path supplies into per-line
    // positive deltas (existing + (new − existing) === new), then delegate to the
    // shared delta-based applier. A re-post of the same figures yields delta 0 on
    // every line → no inventory movement and no status change (idempotent).
    const deltas = new Map<string, number>();
    for (const line of dto.lines) {
      const existing = lineById.get(line.lineItemId);
      deltas.set(line.lineItemId, line.quantityDelivered - (existing?.quantityDelivered ?? 0));
    }

    const outcome = await this.prisma.$transaction((tx) =>
      this.applyDeliveryDeltasTx(tx, po, deltas, user.id),
    );

    // Audit the transition (best-effort) after the receipt commits — matches the
    // original post-commit ordering of receivePurchaseOrder.
    if (outcome.transitioned) {
      const action =
        outcome.nextStatus === PrismaPoStatus.DELIVERED
          ? AuditAction.PO_DELIVERED
          : AuditAction.PO_PARTIALLY_DELIVERED;
      await this.auditTransition(action, id, user, outcome.fromStatus, outcome.nextStatus, {
        lines: dto.lines.map((l) => ({
          lineItemId: l.lineItemId,
          quantityDelivered: l.quantityDelivered,
        })),
      });
    }

    return this.purchaseOrdersService.getPurchaseOrder(id, user);
  }

  /**
   * Apply per-line delivered DELTAS to a PO inside an open transaction (the
   * shared close-out leg used by both the manual receive path and the
   * delivery-report approval path). For each line with a positive delta it bumps
   * `poLineItem.quantityDelivered` by the delta (write is the projected
   * cumulative), pushes that delta into inventory when the line resolves a
   * catalogue material + location (line override, else the PO header), then
   * recomputes the PO status from the projected cumulative quantities —
   * DELIVERED when every line is delivered ≥ ordered, else PARTIALLY_DELIVERED
   * when any is delivered, gated by `assertTransition` and only written when the
   * status actually moves. Returns the transition outcome so the caller can emit
   * a best-effort transition audit AFTER the surrounding transaction commits.
   *
   * `options.preventFullyDelivered` holds the PO at PARTIALLY_DELIVERED even when
   * the quantities have reached ordered — the delivery-report path passes it when
   * a line is explicitly reported PARTIALLY_DELIVERED so an incomplete delivery
   * cannot complete the PO on a full pre-filled figure (FOR-287).
   *
   * Callers are responsible for their own validation (e.g. the manual path's
   * over-receipt guard) before invoking this. Deltas of 0 are no-ops.
   */
  private async applyDeliveryDeltasTx(
    tx: Prisma.TransactionClient,
    po: DeliveryDeltaPo,
    deltas: Map<string, number>,
    actorUserId: string,
    options: ApplyDeliveryDeltasOptions = {},
  ): Promise<DeliveryDeltaOutcome> {
    const lineById = new Map(po.lineItems.map((li) => [li.id, li]));

    // Project post-update cumulative delivered quantities to decide the status.
    const nextDelivered = new Map(po.lineItems.map((li) => [li.id, li.quantityDelivered]));
    for (const [lineId, delta] of deltas) {
      const existing = lineById.get(lineId);
      if (!existing) continue;
      nextDelivered.set(lineId, existing.quantityDelivered + delta);
    }

    // An explicit "partially delivered" report line holds the whole PO at
    // PARTIALLY_DELIVERED even when the received figure reaches ordered (FOR-287):
    // honour the reported outcome over the raw quantity.
    const allFullyDelivered =
      !options.preventFullyDelivered &&
      po.lineItems.every((li) => (nextDelivered.get(li.id) ?? 0) >= li.quantityOrdered);
    const anyDelivered = po.lineItems.some((li) => (nextDelivered.get(li.id) ?? 0) > 0);

    const nextStatus = allFullyDelivered
      ? PrismaPoStatus.DELIVERED
      : anyDelivered
        ? PrismaPoStatus.PARTIALLY_DELIVERED
        : po.status;

    // Only assert/transition when the status actually moves — a re-post of the
    // same partial figures should be idempotent rather than an illegal
    // PARTIALLY_DELIVERED → PARTIALLY_DELIVERED self-loop rejection.
    if (nextStatus !== po.status) {
      assertTransition(po.status, nextStatus);
    }

    for (const [lineId, delta] of deltas) {
      const existing = lineById.get(lineId);
      if (!existing) continue;

      // Write the projected cumulative; only a positive delta changes anything.
      await tx.poLineItem.update({
        where: { id: lineId },
        data: { quantityDelivered: existing.quantityDelivered + delta },
      });

      // Push the newly-received quantity into inventory. Only the positive delta
      // counts (a re-post of the same figures yields delta 0 → no movement), and
      // only when the line carries a catalogue material and a resolvable location
      // (line-level override, else the PO header). Lines without material or
      // location simply aren't tracked — quantityDelivered still updates.
      const locationId = existing.deliveryLocationId ?? po.deliveryLocationId;
      if (delta > 0 && existing.materialId && locationId) {
        await this.inventoryService.applyIn(tx, {
          companyId: po.companyId,
          materialId: existing.materialId,
          locationId,
          quantity: delta,
          sourceType: 'PURCHASE_ORDER',
          sourceId: po.id,
          sourceLineId: lineId,
          createdById: actorUserId,
        });
      }
    }

    if (nextStatus !== po.status) {
      await tx.purchaseOrder.update({
        where: { id: po.id },
        data: { status: nextStatus, lastModifiedById: actorUserId },
      });
    }

    return {
      transitioned: nextStatus !== po.status,
      fromStatus: po.status,
      nextStatus,
    };
  }

  /**
   * Public entry point onto the shared delivery close-out leg, used by the
   * delivery-report APPROVAL path (DeliveriesService.approveDeliveryReport). The
   * caller supplies an open transaction `tx`, the PO snapshot, the per-line
   * received DELTAS to apply, and the approving user — exactly the same
   * machinery the manual receive path runs, but the caller decides the deltas
   * (over-receipt is permitted on the approval path). Returns the transition
   * outcome so the caller can audit AFTER its transaction commits via
   * {@link auditDeliveryTransition}. Inventory is append-only and the line bump
   * is an `increment`-equivalent absolute write of the projected cumulative, so
   * idempotency must be enforced by the caller (re-read the report status inside
   * the same tx before applying).
   *
   * `options.preventFullyDelivered` keeps the PO at PARTIALLY_DELIVERED when the
   * report explicitly marks a line partially delivered (FOR-287).
   */
  async applyDeliveryDeltasInTx(
    tx: Prisma.TransactionClient,
    po: DeliveryDeltaPo,
    deltas: Map<string, number>,
    actorUserId: string,
    options: ApplyDeliveryDeltasOptions = {},
  ): Promise<DeliveryDeltaOutcome> {
    return this.applyDeliveryDeltasTx(tx, po, deltas, actorUserId, options);
  }

  /**
   * Mint (or reuse) a long-lived public QR delivery-submission link for a PO
   * (Epic 6). The PO must be in a deliverable status. The token is a 90-day
   * DELIVERY_SUBMIT grant, idempotent per (PO, purpose) via issueTokenIfNoneLive
   * — like PO_VIEW it is validated, never consumed, so the QR stays reusable.
   * Returns { token, url, poNumber }. When a live token already exists its
   * plaintext cannot be reconstructed, so a fresh one is force-minted to keep the
   * caller's QR functional.
   */
  async generateDeliveryLink(
    id: string,
    user: AuthenticatedUser,
  ): Promise<{ token: string; url: string; poNumber: string | null }> {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      select: { id: true, poNumber: true, companyId: true, status: true },
    });
    if (!po) throw new NotFoundException(ERR.purchaseOrders.notFound);

    if (user.role !== UserRole.SUPER_ADMIN && user.companyId !== po.companyId) {
      throw new ForbiddenException(ERR.general.accessDenied);
    }

    if (!DELIVERABLE_PO_STATUSES.includes(po.status)) {
      throw new BadRequestException(
        `A delivery link cannot be generated for a PO in status ${po.status}.`,
      );
    }

    const issued = await this.accessTokens.issueTokenIfNoneLive({
      subjectType: AccessTokenSubject.PURCHASE_ORDER,
      subjectId: po.id,
      purpose: AccessTokenPurpose.DELIVERY_SUBMIT,
      ttlMs: DELIVERY_LINK_TTL_MS,
      createdByUserId: user.id,
    });

    // A reused live token can't expose its plaintext (only its hash is stored);
    // force-mint a fresh one so the QR the caller renders actually resolves.
    const token =
      issued.token ??
      (
        await this.accessTokens.issueToken({
          subjectType: AccessTokenSubject.PURCHASE_ORDER,
          subjectId: po.id,
          purpose: AccessTokenPurpose.DELIVERY_SUBMIT,
          ttlMs: DELIVERY_LINK_TTL_MS,
          createdByUserId: user.id,
        })
      ).token;

    return {
      token,
      url: `${this.webAppUrl}/delivery/${token}`,
      poNumber: po.poNumber,
    };
  }

  /**
   * Emit the best-effort PO status-transition audit for a delivery-driven
   * close-out, AFTER the surrounding transaction has committed. No-op when the
   * status did not move. Reuses PO_DELIVERED / PO_PARTIALLY_DELIVERED.
   */
  async auditDeliveryTransition(
    poId: string,
    actorUserId: string,
    outcome: DeliveryDeltaOutcome,
    extra?: Record<string, unknown>,
  ): Promise<void> {
    if (!outcome.transitioned) return;
    const action =
      outcome.nextStatus === PrismaPoStatus.DELIVERED
        ? AuditAction.PO_DELIVERED
        : AuditAction.PO_PARTIALLY_DELIVERED;
    await this.auditTransition(
      action,
      poId,
      { id: actorUserId } as AuthenticatedUser,
      outcome.fromStatus,
      outcome.nextStatus,
      extra,
    );
  }

  // ── Pending-approval queue ──────────────────────────────────────────────────

  /**
   * POs in PENDING_APPROVAL within the caller's company that the CURRENT user is
   * actually entitled to approve (po.approve permission + threshold ≥ the PO
   * total). Reuses the standard PO list serialization via getPurchaseOrder so
   * the inbox UI gets the same detail shape it already renders.
   */
  async listPendingApproval(user: AuthenticatedUser) {
    const where: Prisma.PurchaseOrderWhereInput = { status: PrismaPoStatus.PENDING_APPROVAL };
    // SUPER_ADMIN sees the whole queue; everyone else is scoped to their company.
    if (user.role !== UserRole.SUPER_ADMIN) {
      if (!user.companyId) return { items: [] };
      where.companyId = user.companyId;
    }

    const pos = await this.prisma.purchaseOrder.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      select: { id: true, totalAmount: true },
    });

    const entitled: Array<{ id: string }> = [];
    for (const po of pos) {
      if (user.role === UserRole.SUPER_ADMIN) {
        entitled.push(po);
        continue;
      }
      const decision = await this.approvalAuth.evaluate(user, 'po.approve', po.totalAmount);
      if (decision.outcome === 'allowed') entitled.push(po);
    }

    const items = await Promise.all(
      entitled.map((po) => this.purchaseOrdersService.getPurchaseOrder(po.id, user)),
    );

    return { items };
  }

  // ── Audit / activity trail ──────────────────────────────────────────────────

  /**
   * Chronological audit trail for a single PO (Week-3 activity timeline feed).
   * Returns every `PurchaseOrder`-targeted audit entry oldest-first, with the
   * performing user resolved. Access is scoped the same way the lifecycle
   * mutations are: SUPER_ADMIN sees any PO, the owning contractor company sees
   * its own, and the addressed vendor company sees POs sent to it.
   */
  async getAuditTrail(id: string, user: AuthenticatedUser) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      select: { id: true, companyId: true, vendorId: true },
    });

    if (!po) throw new NotFoundException(ERR.purchaseOrders.notFound);

    if (!canReadPurchaseOrder(po, user)) throw new ForbiddenException(ERR.general.accessDenied);

    const logs = await this.prisma.auditLog.findMany({
      where: {
        targetType: 'PurchaseOrder',
        targetId: id,
        // Who the buyer asks to approve is their internal business (FOR-427).
        ...(user.role === UserRole.VENDOR && {
          action: { not: AuditAction.NOMINATED_APPROVER_CHANGED },
        }),
      },
      orderBy: { createdAt: 'asc' },
      include: { performedBy: { select: { id: true, name: true, email: true } } },
    });

    return logs.map((log) => ({
      id: log.id,
      action: log.action,
      metadata: log.metadata,
      performedBy: log.performedBy
        ? { id: log.performedBy.id, name: log.performedBy.name, email: log.performedBy.email }
        : null,
      // Guest (tokenised) actions have no user — the label names the actor (FOR-247).
      performedByLabel: log.performedByLabel,
      createdAt: log.createdAt.toISOString(),
    }));
  }

  // ── Email notification helpers ──────────────────────────────────────────

  private async notifyVendorOfPo(
    poId: string,
    poNumber: string,
    vendor:
      | { users: Array<{ email: string; status: string }>; contactEmail: string | null }
      | null
      | undefined,
    user: AuthenticatedUser,
    poViewToken?: string | null,
  ): Promise<void> {
    // companyId feeds the email log/brand; rfqId+vendorId locate the buyer's
    // sales-rep selection on the source RFQ.
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id: poId },
      select: {
        companyId: true,
        rfqId: true,
        vendorId: true,
        // The branch the PO is addressed to (FOR-418) and the reps assigned to it.
        vendorBranch: {
          select: {
            name: true,
            code: true,
            contacts: { select: { user: { select: { email: true, status: true } } } },
          },
        },
      },
    });

    // The sales reps selected on the source RFQ govern the whole RFQ→PO thread
    // (CONTEXT.md) — resolved live here, not snapshotted at award, so a
    // selection fixed on the RFQ before issue changes who receives the PO. A
    // manual PO (no rfqId) or an empty selection falls back to the vendor's
    // user accounts, then the company contact email (US-3.01 quick-add).
    const rfqReps =
      po?.rfqId && po.vendorId
        ? (
            await this.prisma.rfqVendorContact.findMany({
              where: { rfqVendor: { rfqId: po.rfqId, vendorId: po.vendorId } },
              select: { user: { select: { email: true, status: true } } },
            })
          ).map((c) => c.user)
        : [];
    // With no selection from an RFQ, a PO addressed to a branch goes to the
    // reps assigned to that branch (FOR-418) before falling back to the vendor.
    const selectedReps =
      rfqReps.length > 0 ? rfqReps : (po?.vendorBranch?.contacts ?? []).map((c) => c.user);

    const recipients = resolveVendorRecipientsWithState(
      selectedReps,
      vendor?.users ?? [],
      vendor?.contactEmail,
    );
    if (recipients.length === 0) return;

    // Generate PDF buffer for email attachment
    let pdfBuffer: Buffer | undefined;
    try {
      pdfBuffer = await this.poExportService.generatePoPdfBuffer(poId, user);
    } catch {
      // PDF generation failure is non-critical — send email without attachment
    }

    // The "View" link is chosen per recipient (ADR-0001 / CONTEXT.md), not per
    // vendor: an activated rep (ACTIVE user) gets the authenticated app route;
    // an unactivated rep (INVITED, no credentials) or contact-email recipient
    // gets the tokenised public PO portal so they can view (and act on) the PO
    // with no login. All unactivated recipients share the one PO-scoped token
    // (ADR-0002 — authority is (vendor, document), never per-person).
    const authenticatedUrl = `${this.webAppUrl}/purchase-orders/${poId}`;
    const tokenisedUrl = poViewToken ? `${this.webAppUrl}/po/${poViewToken}` : null;

    // Track each vendor email so it surfaces on the PO email log (FOR-213).
    const log = po
      ? { companyId: po.companyId, purchaseOrderId: poId, sentByUserId: user.id }
      : undefined;

    // The issuing company's logo, shown atop the PO email (FOR-267).
    const brand = po ? await this.branding.getEmailBrand(po.companyId) : undefined;

    // The email names the branch only when the PO is addressed to one (FOR-418).
    const branchArg = po?.vendorBranch
      ? ([{ name: po.vendorBranch.name, code: po.vendorBranch.code }] as const)
      : ([] as const);

    await Promise.all(
      recipients.map((r) =>
        this.emailService.sendPoIssuedEmail(
          r.email,
          poNumber,
          !r.activated && tokenisedUrl ? tokenisedUrl : authenticatedUrl,
          pdfBuffer,
          log,
          brand,
          ...branchArg,
        ),
      ),
    );

    // Mirror into the in-app feed for the vendor's activated reps.
    await this.notifications.createForEmails(
      recipients.map((r) => r.email),
      {
        type: NotificationType.PO_ISSUED,
        title: 'Purchase order received',
        body: `You have received purchase order ${poNumber}.`,
        entityType: NotificationEntityType.PURCHASE_ORDER,
        entityId: poId,
        sender: { userId: user.id },
      },
    );
  }

  private async notifyContractorOfDecline(
    poId: string,
    poNumber: string,
    vendorName: string,
    companyAdmins: Array<{ email: string }>,
    reason: string | undefined,
    /** Null for a guest declining through the portal link. */
    declinedByUserId: string | null,
  ): Promise<void> {
    if (companyAdmins.length === 0) return;

    const viewUrl = `${this.webAppUrl}/purchase-orders/${poId}`;

    // Track the decline notification on the PO email log (FOR-213).
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id: poId },
      select: { companyId: true },
    });
    const log = po ? { companyId: po.companyId, purchaseOrderId: poId } : undefined;

    // The issuing company's logo + name, shown atop the decline email (FOR-288).
    const brand = po ? await this.branding.getEmailBrand(po.companyId) : undefined;

    await Promise.all(
      companyAdmins.map((u) =>
        this.emailService.sendPoDeclinedByVendorEmail(
          u.email,
          poNumber,
          vendorName,
          viewUrl,
          reason,
          log,
          brand,
        ),
      ),
    );

    await this.notifications.createForEmails(
      companyAdmins.map((u) => u.email),
      {
        type: NotificationType.PO_DECLINED,
        title: 'Purchase order declined',
        body: `${vendorName} declined purchase order ${poNumber}.`,
        entityType: NotificationEntityType.PURCHASE_ORDER,
        entityId: poId,
        // A guest has no account — the vendor company stands in.
        sender: declinedByUserId ? { userId: declinedByUserId } : { companyName: vendorName },
      },
    );
  }

  // ── Nomination (FOR-308) ─────────────────────────────────────────────────

  /**
   * Nominate further Approver Pool members on a PO already awaiting approval,
   * and notify exactly the people newly added.
   *
   * The persistence and its rules (creator-only, pending-only, in-Pool-only)
   * belong to `ApprovalsService`, which is shared with invoices; the *email*
   * belongs here, where the PO's templates and branding live. Re-nominating
   * someone already asked returns no one to notify, so it costs them no second
   * email — the "no re-notification storm" requirement.
   */
  async nominateApprovers(poId: string, userIds: string[], user: AuthenticatedUser) {
    const { view, notify } = await this.approvals.addNominations(
      ApprovalEntityType.PURCHASE_ORDER,
      poId,
      userIds,
      user,
    );

    if (notify.length > 0) {
      // Best-effort, like every other notification on this path: a mail failure
      // must not undo a nomination that is already recorded.
      this.notifyNominatedApprovers(poId, notify, user.id).catch(() => {});
    }

    return view;
  }

  /** Ask a different Pool member instead of a current nominee (FOR-427). */
  async changeNominatedApprover(
    poId: string,
    fromUserId: string,
    toUserId: string,
    user: AuthenticatedUser,
  ) {
    const { view, notify, released } = await this.approvals.changeNomination(
      ApprovalEntityType.PURCHASE_ORDER,
      poId,
      fromUserId,
      toUserId,
      user,
    );
    this.notifyNominatedApprovers(poId, notify, user.id).catch(() => {});
    this.notifyReleasedApprover(poId, released, user.id).catch(() => {});
    return view;
  }

  /** Withdraw a nomination and tell that person they need not act (FOR-427). */
  async withdrawNominatedApprover(poId: string, userId: string, user: AuthenticatedUser) {
    const { view, released } = await this.approvals.withdrawNomination(
      ApprovalEntityType.PURCHASE_ORDER,
      poId,
      userId,
      user,
    );
    this.notifyReleasedApprover(poId, released, user.id).catch(() => {});
    return view;
  }

  /** Tell a former nominee they no longer need to act on a PO (FOR-427). */
  private async notifyReleasedApprover(
    poId: string,
    released: ReleasedNominee | null,
    changedByUserId: string,
  ): Promise<void> {
    if (!released) return;

    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id: poId },
      select: { poNumber: true, companyId: true },
    });
    if (!po) return;

    await this.emailService.sendApprovalNoLongerNeededEmail(
      released.email,
      `purchase order ${po.poNumber}`,
      `${this.webAppUrl}/purchase-orders/${poId}`,
      { companyId: po.companyId, purchaseOrderId: poId },
      await this.branding.getEmailBrand(po.companyId),
    );
    await this.notifications.createForEmails([released.email], {
      type: NotificationType.APPROVAL_NO_LONGER_NEEDED,
      title: 'Your approval is no longer needed',
      body: `You no longer need to act on purchase order ${po.poNumber}.`,
      entityType: NotificationEntityType.PURCHASE_ORDER,
      entityId: poId,
      sender: { userId: changedByUserId },
    });
  }

  /**
   * Tell newly nominated Pool members that a PO is waiting on them.
   *
   * Deliberately the same PO_PENDING_APPROVAL notification the submit-time
   * fan-out sends: from the nominee's side nothing is different — a PO needs
   * their approval — and a separate "you were nominated" type would imply the
   * nomination granted them something. It did not.
   */
  private async notifyNominatedApprovers(
    poId: string,
    nominees: ApproverPoolMember[],
    nominatedByUserId: string,
  ): Promise<void> {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id: poId },
      select: { poNumber: true, companyId: true, totalAmount: true, currency: true },
    });
    if (!po) return;

    const amountLabel = `${(po.totalAmount ?? 0).toString()} ${po.currency}`;
    const viewUrl = `${this.webAppUrl}/purchase-orders/${poId}`;
    const log = { companyId: po.companyId, purchaseOrderId: poId };
    const brand = await this.branding.getEmailBrand(po.companyId);
    const recipients = [...new Set(nominees.map((n) => n.email))];

    await Promise.all(
      recipients.map((email) =>
        this.emailService.sendPoPendingApprovalEmail(
          email,
          po.poNumber,
          amountLabel,
          viewUrl,
          log,
          brand,
        ),
      ),
    );

    await this.notifications.createForEmails(recipients, {
      type: NotificationType.PO_PENDING_APPROVAL,
      title: 'Purchase order awaiting approval',
      body: `Purchase order ${po.poNumber} (${amountLabel}) needs your approval.`,
      entityType: NotificationEntityType.PURCHASE_ORDER,
      entityId: poId,
      sender: { userId: nominatedByUserId },
    });
  }

  /**
   * Email the company users entitled to approve a PO that has been routed to
   * PENDING_APPROVAL (Week-3 approver notification). "Entitled" = an ACTIVE user
   * in the PO's company whose effective `po.approve` grant covers the PO total
   * (custom-role-first per FOR-253/FOR-286: an assigned custom role's cap
   * replaces the built-in role's). Best-effort.
   */
  private async notifyApproversOfPendingPo(
    poId: string,
    companyId: string,
    totalAmount: Prisma.Decimal | null,
    currency: string,
    resolvedPool?: ApproverPoolMember[],
  ): Promise<void> {
    // The submit path has already resolved the Pool to vet nominees against it;
    // re-resolving here would be a second identical set of queries.
    const pool =
      resolvedPool ??
      (await this.approvalAuth.resolveApproverPool(companyId, 'po.approve', totalAmount));

    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id: poId },
      select: { poNumber: true, createdByUserId: true },
    });
    if (!po) return;

    const amountLabel = `${(totalAmount ?? 0).toString()} ${currency}`;
    const viewUrl = `${this.webAppUrl}/purchase-orders/${poId}`;
    const log = { companyId, purchaseOrderId: poId };

    // The issuing company's logo + name, shown atop the approval-request email
    // (FOR-288). companyId is the PO's own company (the approvers' company).
    const brand = await this.branding.getEmailBrand(companyId);

    // FOR-302: an empty Pool means the PO is already committed to
    // PENDING_APPROVAL with nobody able to approve it. Returning silently here
    // stranded it permanently. Tell the Company Admins so a limit can be raised
    // (or the order reduced), and tell the creator so the submit is not a silent
    // success. Neither is granted authority — Pool membership always means
    // "this cap covers this amount", with no exceptions.
    if (pool.length === 0) {
      await this.notifyPoApprovalUnroutable(
        poId,
        companyId,
        po.poNumber,
        po.createdByUserId,
        amountLabel,
        viewUrl,
        log,
        brand,
      );
      return;
    }

    // FOR-306: nominating narrows the fan-out to the nominees. Everyone else in
    // the Pool keeps full authority and still sees the PO in the dashboard's
    // entitlement-filtered "Awaiting approval" queue — that queue is the safety
    // net this narrowing leans on.
    const targets = await this.approvals.resolveNotificationTargets(
      ApprovalEntityType.PURCHASE_ORDER,
      poId,
      pool,
    );
    const recipients = [...new Set(targets.map((m) => m.email))];

    await Promise.all(
      recipients.map((email) =>
        this.emailService.sendPoPendingApprovalEmail(
          email,
          po.poNumber,
          amountLabel,
          viewUrl,
          log,
          brand,
        ),
      ),
    );

    await this.notifications.createForEmails(recipients, {
      type: NotificationType.PO_PENDING_APPROVAL,
      title: 'Purchase order awaiting approval',
      body: `Purchase order ${po.poNumber} (${amountLabel}) needs your approval.`,
      entityType: NotificationEntityType.PURCHASE_ORDER,
      entityId: poId,
      sender: { userId: po.createdByUserId },
    });
  }

  /**
   * Fallback fan-out for a PO whose Approver Pool is empty (FOR-302). Company
   * Admins are notified as *recipients* — they are told nobody can approve the
   * order and that the way out is raising an approval limit under Roles &
   * permissions or reducing the order. Their own cap is untouched, so this can
   * never let them approve past it.
   *
   * The creator is notified too (in-app), so submitting into a dead state is
   * never a silent success. Best-effort, like the rest of the notify path.
   */
  private async notifyPoApprovalUnroutable(
    poId: string,
    companyId: string,
    poNumber: string,
    createdByUserId: string,
    amountLabel: string,
    viewUrl: string,
    log: { companyId: string; purchaseOrderId: string },
    brand: Awaited<ReturnType<BrandingService['getEmailBrand']>>,
  ): Promise<void> {
    const admins = await this.approvalAuth.findCompanyAdminRecipients(companyId);
    const adminEmails = [...new Set(admins.map((a) => a.email))];

    const title = 'Purchase order has no eligible approver';
    const body =
      `Purchase order ${poNumber} (${amountLabel}) is awaiting approval, but no one in ` +
      `your company has an approval limit that covers this amount. Raise an approval ` +
      `limit or reduce the order to move it forward.`;

    await Promise.all(
      adminEmails.map((email) =>
        this.emailService.sendPoApprovalUnroutableEmail(
          email,
          poNumber,
          amountLabel,
          viewUrl,
          log,
          brand,
        ),
      ),
    );

    await this.notifications.createForEmails(adminEmails, {
      type: NotificationType.PO_APPROVAL_UNROUTABLE,
      title,
      body,
      entityType: NotificationEntityType.PURCHASE_ORDER,
      entityId: poId,
      sender: SYSTEM_SENDER,
    });

    // The creator gets the same signal in-app even when they are not an admin.
    // createForUsers de-duplicates nothing across calls, so skip it when the
    // creator was already reached as an admin.
    const creatorIsAdmin = admins.some((a) => a.id === createdByUserId);
    if (!creatorIsAdmin) {
      await this.notifications.createForUsers({
        userIds: [createdByUserId],
        type: NotificationType.PO_APPROVAL_UNROUTABLE,
        title,
        body,
        entityType: NotificationEntityType.PURCHASE_ORDER,
        entityId: poId,
        sender: SYSTEM_SENDER,
      });
    }
  }
}
