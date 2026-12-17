import {
  CreatePurchaseOrderDto,
  PoListQueryDto,
  UpdatePurchaseOrderDto,
  ValidatePoItemsDto,
} from '@forethread/shared-types';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AccessTokenPurpose,
  AccessTokenSubject,
  ApprovalEntityType,
  type AccessToken,
} from '@prisma/client';

import { AuthenticatedUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { RequirePermissions } from '../../common/permissions';
import { CurrentAccessToken, RequireAccessToken } from '../access-tokens/access-token.decorators';
import { ChangeNominationDto, NominateApproversDto } from '../approvals/approvals.dto';
import { ApprovalsService } from '../approvals/approvals.service';

import { CreatePoChangeRequestDto, RejectPoChangeRequestDto } from './po-change.dto';
import { PoChangeService } from './po-change.service';
import { PoDocumentService } from './po-document.service';
import { PoExportService } from './po-export.service';
import { DeclinePoDto, IssuePoDto, ReceivePoDto } from './po-status.dto';
import { PoStatusService } from './po-status.service';
import { PoValidationService } from './po-validation.service';
import { VendorAcceptPoDto, VendorDeclinePoDto } from './po-vendor.dto';
import { PurchaseOrdersService } from './purchase-orders.service';

@ApiTags('Purchase Orders')
@ApiBearerAuth()
@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(
    private readonly purchaseOrdersService: PurchaseOrdersService,
    private readonly poExportService: PoExportService,
    private readonly poDocumentService: PoDocumentService,
    private readonly poStatusService: PoStatusService,
    private readonly poValidationService: PoValidationService,
    private readonly poChangeService: PoChangeService,
    private readonly approvalsService: ApprovalsService,
  ) {}

  // ── GET /v1/purchase-orders ────────────────────────────────────────────────

  @Get()
  @RequirePermissions('po.list')
  @ApiOperation({ summary: 'List purchase orders accessible to the current user' })
  @ApiResponse({ status: 200, description: 'Paginated list of purchase orders' })
  async listPurchaseOrders(@Query() query: PoListQueryDto, @CurrentUser() user: AuthenticatedUser) {
    return this.purchaseOrdersService.listPurchaseOrders(query, user);
  }

  // ── GET /v1/purchase-orders/pending-approval ───────────────────────────────
  // Declared before the `:id` route so the literal path is matched first.

  @Get('pending-approval')
  @RequirePermissions('po.approve')
  @ApiOperation({
    summary: 'List POs awaiting approval that the current user is entitled to approve',
  })
  @ApiResponse({ status: 200, description: 'Pending-approval purchase orders for the approver' })
  async listPendingApproval(@CurrentUser() user: AuthenticatedUser) {
    return this.poStatusService.listPendingApproval(user);
  }

  // ── Tokenised vendor PO portal (FOR-246) ───────────────────────────────────
  // Public, token-authorised reads, declared before the `:id` routes so the
  // literal `portal` path is matched first. The PO is resolved from the access
  // token's subject — the caller never names a PO id, so a token can only ever
  // reach the PO it was issued for. The token is validated, never consumed, so
  // the link stays reusable (ADR-0002 R1 PO token amendment).

  @Get('portal')
  @Public()
  @RequireAccessToken({
    expectedPurpose: AccessTokenPurpose.PO_VIEW,
    expectedSubjectType: AccessTokenSubject.PURCHASE_ORDER,
  })
  @ApiOperation({ summary: 'View a purchase order via a tokenised vendor link (no login)' })
  @ApiResponse({ status: 200, description: 'Read-only purchase order detail' })
  @ApiResponse({ status: 403, description: 'Token missing, expired, revoked, or invalid' })
  async getPublicPurchaseOrder(@CurrentAccessToken() token: AccessToken) {
    return this.purchaseOrdersService.getPurchaseOrderById(token.subjectId);
  }

  @Get('portal/pdf')
  @Public()
  @RequireAccessToken({
    expectedPurpose: AccessTokenPurpose.PO_VIEW,
    expectedSubjectType: AccessTokenSubject.PURCHASE_ORDER,
  })
  @ApiOperation({ summary: 'Download the purchase order PDF via a tokenised vendor link' })
  @ApiResponse({ status: 200, description: 'URL to the generated PO PDF' })
  @ApiResponse({ status: 403, description: 'Token missing, expired, revoked, or invalid' })
  async exportPublicPurchaseOrderPdf(@CurrentAccessToken() token: AccessToken) {
    return this.poExportService.exportPublicPoPdf(token.subjectId);
  }

  // ── Tokenised vendor PO response actions (FOR-247) ─────────────────────────
  // Acknowledge / accept / decline a PO from the public portal link, no login.
  // Same token policy as the portal reads above: PO resolved from the token's
  // subject (never a path param), validated but never consumed, so one link
  // drives the whole SENT → ACKNOWLEDGED → ACCEPTED lifecycle. Status guards in
  // the service make stale or forwarded links safe (a second action 400s).

  @Post('portal/acknowledge')
  @Public()
  @RequireAccessToken({
    expectedPurpose: AccessTokenPurpose.PO_VIEW,
    expectedSubjectType: AccessTokenSubject.PURCHASE_ORDER,
  })
  @ApiOperation({ summary: 'Vendor acknowledges a PO via a tokenised link (no login)' })
  @ApiResponse({ status: 200, description: 'PO acknowledged (SENT → ACKNOWLEDGED)' })
  @ApiResponse({ status: 400, description: 'PO is not in SENT status' })
  @ApiResponse({ status: 403, description: 'Token missing, expired, revoked, or invalid' })
  async acknowledgePublicPurchaseOrder(@CurrentAccessToken() token: AccessToken) {
    return this.poStatusService.confirmPurchaseOrderViaToken(token.subjectId);
  }

  @Patch('portal/accept')
  @Public()
  @RequireAccessToken({
    expectedPurpose: AccessTokenPurpose.PO_VIEW,
    expectedSubjectType: AccessTokenSubject.PURCHASE_ORDER,
  })
  @ApiOperation({ summary: 'Vendor accepts a PO via a tokenised link (no login)' })
  @ApiResponse({ status: 200, description: 'PO accepted (ACKNOWLEDGED → ACCEPTED)' })
  @ApiResponse({ status: 400, description: 'PO is not in ACKNOWLEDGED status' })
  @ApiResponse({ status: 403, description: 'Token missing, expired, revoked, or invalid' })
  async acceptPublicPurchaseOrder(
    @CurrentAccessToken() token: AccessToken,
    @Body() dto: VendorAcceptPoDto,
  ) {
    return this.poStatusService.acceptPurchaseOrderViaToken(token.subjectId, dto);
  }

  @Patch('portal/decline')
  @Public()
  @RequireAccessToken({
    expectedPurpose: AccessTokenPurpose.PO_VIEW,
    expectedSubjectType: AccessTokenSubject.PURCHASE_ORDER,
  })
  @ApiOperation({ summary: 'Vendor declines a PO via a tokenised link (no login)' })
  @ApiResponse({ status: 200, description: 'PO declined (→ CANCELLED_BY_VENDOR)' })
  @ApiResponse({ status: 400, description: 'PO cannot be declined in its current status' })
  @ApiResponse({ status: 403, description: 'Token missing, expired, revoked, or invalid' })
  async declinePublicPurchaseOrder(
    @CurrentAccessToken() token: AccessToken,
    @Body() dto: VendorDeclinePoDto,
  ) {
    return this.poStatusService.vendorDeclinePurchaseOrderViaToken(token.subjectId, dto);
  }

  // ── Tokenised vendor PO change requests (guest propose, no login) ──────────
  // Same token policy: the PO is resolved from the token's subject. A guest
  // vendor proposes a change; the contractor reviews it in their authenticated
  // "Changes request" tab (approve/reject already exist). Listing lets the portal
  // show the vendor its own proposal + resolution status.

  @Post('portal/change-requests')
  @Public()
  @RequireAccessToken({
    expectedPurpose: AccessTokenPurpose.PO_VIEW,
    expectedSubjectType: AccessTokenSubject.PURCHASE_ORDER,
  })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Vendor proposes a PO change via a tokenised link (no login)' })
  @ApiResponse({ status: 201, description: 'Change request created' })
  @ApiResponse({ status: 400, description: 'PO cannot receive a change in its current status' })
  @ApiResponse({ status: 403, description: 'Token missing, expired, revoked, or invalid' })
  async proposePublicPoChange(
    @CurrentAccessToken() token: AccessToken,
    @Body() dto: CreatePoChangeRequestDto,
  ) {
    return this.poChangeService.proposeChangeViaToken(token.subjectId, dto);
  }

  @Get('portal/change-requests')
  @Public()
  @RequireAccessToken({
    expectedPurpose: AccessTokenPurpose.PO_VIEW,
    expectedSubjectType: AccessTokenSubject.PURCHASE_ORDER,
  })
  @ApiOperation({ summary: 'List a PO’s change requests via a tokenised link (no login)' })
  @ApiResponse({ status: 200, description: 'List of change requests' })
  @ApiResponse({ status: 403, description: 'Token missing, expired, revoked, or invalid' })
  async listPublicPoChangeRequests(@CurrentAccessToken() token: AccessToken) {
    return this.poChangeService.listChangeRequestsViaToken(token.subjectId);
  }

  // ── POST /v1/purchase-orders ──────────────────────────────────────────────

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('po.create')
  @ApiOperation({ summary: 'Create a new purchase order' })
  @ApiResponse({ status: 201, description: 'Purchase order created' })
  async createPurchaseOrder(
    @Body() dto: CreatePurchaseOrderDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.purchaseOrdersService.createPurchaseOrder(dto, user);
  }

  // ── POST /v1/purchase-orders/validate-items ────────────────────────────

  @Post('validate-items')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('po.validateItems')
  @ApiOperation({ summary: 'Check line items against bulk orders and approved RFQs' })
  @ApiResponse({ status: 200, description: 'Validation suggestions' })
  async validateItems(@Body() dto: ValidatePoItemsDto, @CurrentUser() user: AuthenticatedUser) {
    return this.poValidationService.validateItems(dto, user);
  }

  // ── PATCH /v1/purchase-orders/:id ───────────────────────────────────────

  @Patch(':id')
  @RequirePermissions('po.update')
  @ApiOperation({ summary: 'Update a draft purchase order' })
  @ApiResponse({ status: 200, description: 'Purchase order updated' })
  @ApiResponse({ status: 400, description: 'PO is not in DRAFT status' })
  @ApiResponse({ status: 404, description: 'PO not found' })
  async updatePurchaseOrder(
    @Param('id') id: string,
    @Body() dto: UpdatePurchaseOrderDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.purchaseOrdersService.updatePurchaseOrder(id, dto, user);
  }

  // ── POST /v1/purchase-orders/:id/issue ──────────────────────────────────

  @Post(':id/issue')
  @RequirePermissions('po.issue')
  @ApiOperation({
    summary: 'Issue a draft purchase order (DRAFT → SENT, or → PENDING_APPROVAL)',
    description:
      'Over the issuer’s po.approve limit the order is routed to the Approver ' +
      'Pool instead of the vendor. The optional nomineeIds narrow who is ' +
      'notified about it; they never change who may approve it.',
  })
  @ApiResponse({ status: 200, description: 'Purchase order issued' })
  @ApiResponse({
    status: 400,
    description: 'PO is not in DRAFT status, or a nominee is outside the Approver Pool',
  })
  @ApiResponse({ status: 404, description: 'PO not found' })
  async issuePurchaseOrder(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto?: IssuePoDto,
  ) {
    return this.poStatusService.issuePurchaseOrder(id, user, dto);
  }

  // ── POST /v1/purchase-orders/:id/nominations ─────────────────────────────

  @Post(':id/nominations')
  @RequirePermissions('po.read')
  @ApiOperation({
    summary: 'Nominate further Approver Pool members on a pending purchase order',
    description:
      'Routing only — gated on po.read because nominating is not an approval ' +
      'act. Only the creator or a company admin may nominate, only while the approval is open, and ' +
      'only Pool members: a nomination can narrow who is notified, never widen ' +
      'who may approve. Re-nominating an existing nominee is a no-op.',
  })
  @ApiResponse({ status: 201, description: 'Updated Approver Pool view' })
  @ApiResponse({ status: 400, description: 'Nominee outside the Pool, or PO not pending' })
  @ApiResponse({ status: 403, description: 'Caller is neither the creator nor a company admin' })
  async nominatePurchaseOrderApprovers(
    @Param('id') id: string,
    @Body() dto: NominateApproversDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    // Routed through PoStatusService rather than ApprovalsService directly: the
    // nominee has to be *notified*, and the PO's email templates and branding
    // live with the PO. ApprovalsService stays entity-agnostic and email-free.
    return this.poStatusService.nominateApprovers(id, dto.userIds, user);
  }

  // ── PATCH /v1/purchase-orders/:id/nominations/:userId ───

  @Patch(':id/nominations/:userId')
  @RequirePermissions('po.read')
  @ApiOperation({
    summary: 'Ask a different Approver Pool member instead of a current nominee',
    description:
      'Routing only. The creator or a company admin may do this while the approval ' +
      'is open. The new nominee is notified, the previous one is told they need not ' +
      'act, and the change is recorded in the history.',
  })
  @ApiResponse({ status: 200, description: 'Updated Approver Pool view' })
  @ApiResponse({ status: 400, description: 'Outside the Pool, already nominated, or not pending' })
  @ApiResponse({ status: 403, description: 'Caller is neither the creator nor a company admin' })
  @ApiResponse({ status: 404, description: 'No such nomination' })
  async changePurchaseOrderNomination(
    @Param('id') id: string,
    @Param('userId') userId: string,
    @Body() dto: ChangeNominationDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.poStatusService.changeNominatedApprover(id, userId, dto.userId, user);
  }

  // ── DELETE /v1/purchase-orders/:id/nominations/:userId ────────────────────

  @Delete(':id/nominations/:userId')
  @RequirePermissions('po.read')
  @ApiOperation({
    summary: 'Withdraw a nomination',
    description:
      'Removes the routing hint only. The withdrawn user keeps their place in ' +
      'the Approver Pool and the PO stays in their dashboard queue.',
  })
  @ApiResponse({ status: 200, description: 'Updated Approver Pool view' })
  @ApiResponse({ status: 404, description: 'No such nomination' })
  async withdrawPurchaseOrderNomination(
    @Param('id') id: string,
    @Param('userId') userId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.poStatusService.withdrawNominatedApprover(id, userId, user);
  }

  // ── POST /v1/purchase-orders/:id/confirm ──────────────────────────────────

  @Post(':id/confirm')
  @RequirePermissions('po.confirm')
  @ApiOperation({ summary: 'Vendor confirms receipt of a purchase order' })
  @ApiResponse({ status: 200, description: 'PO confirmed by vendor' })
  @ApiResponse({ status: 400, description: 'PO is not in SENT status' })
  @ApiResponse({ status: 404, description: 'PO not found' })
  async confirmPurchaseOrder(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.poStatusService.confirmPurchaseOrder(id, user);
  }

  // ── PATCH /v1/purchase-orders/:id/accept ──────────────────────────────────

  @Patch(':id/accept')
  @RequirePermissions('po.accept')
  @ApiOperation({ summary: 'Vendor accepts a purchase order (ACKNOWLEDGED → ACCEPTED)' })
  @ApiResponse({ status: 200, description: 'PO accepted by vendor' })
  @ApiResponse({ status: 400, description: 'PO is not in ACKNOWLEDGED status' })
  @ApiResponse({ status: 404, description: 'PO not found' })
  async acceptPurchaseOrder(
    @Param('id') id: string,
    @Body() dto: VendorAcceptPoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.poStatusService.acceptPurchaseOrder(id, dto, user);
  }

  // ── PATCH /v1/purchase-orders/:id/vendor-decline ──────────────────────────

  @Patch(':id/vendor-decline')
  @RequirePermissions('po.vendorDecline')
  @ApiOperation({ summary: 'Vendor declines a purchase order' })
  @ApiResponse({ status: 200, description: 'PO declined by vendor' })
  @ApiResponse({ status: 400, description: 'PO cannot be declined in current status' })
  @ApiResponse({ status: 404, description: 'PO not found' })
  async vendorDeclinePurchaseOrder(
    @Param('id') id: string,
    @Body() dto: VendorDeclinePoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.poStatusService.vendorDeclinePurchaseOrder(id, dto, user);
  }

  // ── GET /v1/purchase-orders/export/:format ────────────────────────────────

  @Get('export/:format')
  @RequirePermissions('po.export')
  @ApiOperation({ summary: 'Export purchase orders as CSV, XLSX, or PDF' })
  @ApiResponse({ status: 200, description: 'Export file URL' })
  async exportPurchaseOrders(
    @Param('format') format: string,
    @Query() query: PoListQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.poExportService.exportPos(format, query, user);
  }

  // ── GET /v1/purchase-orders/:id/export/:format ────────────────────────────

  @Get(':id/export/:format')
  @RequirePermissions('po.exportSingle')
  @ApiOperation({ summary: 'Export a single purchase order as PDF' })
  @ApiResponse({ status: 200, description: 'Export file URL' })
  async exportSinglePo(
    @Param('id') id: string,
    @Param('format') format: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.poExportService.exportSinglePo(id, format, user);
  }

  // ── POST /v1/purchase-orders/:poId/documents ─────────────────────────────

  @Post(':poId/documents')
  @UseInterceptors(FileInterceptor('file'))
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('po.uploadDocument')
  @ApiOperation({ summary: 'Upload a document to a purchase order' })
  @ApiConsumes('multipart/form-data')
  @ApiResponse({ status: 201, description: 'Document uploaded' })
  @ApiResponse({ status: 404, description: 'PO not found' })
  async uploadDocument(
    @Param('poId') poId: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.poDocumentService.uploadDocument(poId, file, user);
  }

  // ── DELETE /v1/purchase-orders/:poId/documents/:docId ───────────────────

  @Delete(':poId/documents/:docId')
  @RequirePermissions('po.deleteDocument')
  @ApiOperation({ summary: 'Delete a PO document' })
  @ApiResponse({ status: 200, description: 'Document deleted' })
  @ApiResponse({ status: 404, description: 'Document not found' })
  async deleteDocument(
    @Param('poId') poId: string,
    @Param('docId') docId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.poDocumentService.deleteDocument(poId, docId, user);
  }

  // ── POST /v1/purchase-orders/:id/copy ─────────────────────────────────────

  @Post(':id/copy')
  @RequirePermissions('po.copy')
  @ApiOperation({ summary: 'Duplicate a purchase order as a new Draft' })
  @ApiResponse({ status: 201, description: 'PO duplicated' })
  @ApiResponse({ status: 404, description: 'PO not found' })
  async copyPurchaseOrder(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.purchaseOrdersService.copyPurchaseOrder(id, user);
  }

  // ── PATCH /v1/purchase-orders/:id/archive ───────────────────────────────

  @Patch(':id/archive')
  @RequirePermissions('po.archive')
  @ApiOperation({ summary: 'Archive a closed purchase order' })
  @ApiResponse({ status: 200, description: 'PO archived' })
  @ApiResponse({ status: 400, description: 'PO is not in CLOSED status' })
  @ApiResponse({ status: 404, description: 'PO not found' })
  async archivePurchaseOrder(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.poStatusService.archivePurchaseOrder(id, user);
  }

  // ── GET /v1/purchase-orders/:id ────────────────────────────────────────────

  @Get(':id')
  @RequirePermissions('po.read')
  @ApiOperation({ summary: 'Get a single purchase order by ID' })
  @ApiResponse({ status: 200, description: 'Purchase order detail' })
  @ApiResponse({ status: 404, description: 'Purchase order not found' })
  async getPurchaseOrder(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.purchaseOrdersService.getPurchaseOrder(id, user);
  }

  // ── GET /v1/purchase-orders/:id/audit ──────────────────────────────────────

  @Get(':id/audit')
  @RequirePermissions('po.read')
  @ApiOperation({ summary: 'Get the audit/activity trail for a purchase order' })
  @ApiResponse({ status: 200, description: 'Chronological audit entries for the PO' })
  @ApiResponse({ status: 404, description: 'PO not found' })
  async getPurchaseOrderAudit(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.poStatusService.getAuditTrail(id, user);
  }

  // ── GET /v1/purchase-orders/:id/approver-pool ─────────────────────────────

  @Get(':id/approver-pool')
  @RequirePermissions('po.read')
  @ApiOperation({
    summary: "The PO's Approver Pool, its nominees, and who resolved it",
    description:
      'Gated on po.read, not po.approve: the creator needs to see who they are ' +
      'waiting on without holding approval authority themselves. The Pool is ' +
      'recomputed live on every call and never carries a cap amount.',
  })
  @ApiResponse({ status: 200, description: 'Approver Pool view' })
  @ApiResponse({ status: 404, description: 'Purchase order not found' })
  async getPurchaseOrderApproverPool(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.approvalsService.getApproverPool(ApprovalEntityType.PURCHASE_ORDER, id, user);
  }

  // ── PATCH /v1/purchase-orders/:id/approve ────────────────────────────────

  @Patch(':id/approve')
  @RequirePermissions('po.approve')
  @ApiOperation({ summary: 'Approve a purchase order' })
  @ApiResponse({ status: 200, description: 'PO approved' })
  @ApiResponse({ status: 400, description: 'PO cannot be approved in its current status' })
  @ApiResponse({ status: 404, description: 'PO not found' })
  async approvePurchaseOrder(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.poStatusService.approvePurchaseOrder(id, user);
  }

  // ── PATCH /v1/purchase-orders/:id/decline ────────────────────────────────

  @Patch(':id/decline')
  @RequirePermissions('po.decline')
  @ApiOperation({ summary: 'Decline a purchase order (reason required)' })
  @ApiResponse({ status: 200, description: 'PO declined' })
  @ApiResponse({ status: 400, description: 'PO cannot be declined in its current status' })
  @ApiResponse({ status: 404, description: 'PO not found' })
  async declinePurchaseOrder(
    @Param('id') id: string,
    @Body() dto: DeclinePoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.poStatusService.declinePurchaseOrder(id, dto, user);
  }

  // ── PATCH /v1/purchase-orders/:id/receive ──────────────────────────────────

  @Patch(':id/receive')
  @RequirePermissions('po.receive')
  @ApiOperation({ summary: 'Record a delivery/receipt against a purchase order' })
  @ApiResponse({ status: 200, description: 'Delivery recorded; PO status advanced' })
  @ApiResponse({ status: 400, description: 'Invalid line or quantity, or illegal status' })
  @ApiResponse({ status: 404, description: 'PO not found' })
  async receivePurchaseOrder(
    @Param('id') id: string,
    @Body() dto: ReceivePoDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.poStatusService.receivePurchaseOrder(id, dto, user);
  }

  // ── POST /v1/purchase-orders/:id/delivery-link ─────────────────────────────
  // Mints a public QR delivery-submission link (Epic 6). The link carries a
  // long-lived DELIVERY_SUBMIT token the public delivery portal resolves.

  @Post(':id/delivery-link')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('delivery.generateLink')
  @ApiOperation({ summary: 'Generate a public QR delivery-submission link for a PO' })
  @ApiResponse({ status: 201, description: 'Delivery link minted' })
  @ApiResponse({ status: 400, description: 'PO is not in a deliverable status' })
  @ApiResponse({ status: 404, description: 'PO not found' })
  async generateDeliveryLink(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.poStatusService.generateDeliveryLink(id, user);
  }

  // ── PO Change Request endpoints ────────────────────────────────────────────

  @Post(':id/change-requests')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermissions('po.proposeChange')
  @ApiOperation({ summary: 'Propose a change to a purchase order' })
  @ApiResponse({ status: 201, description: 'Change request created' })
  async proposePoChange(
    @Param('id') id: string,
    @Body() dto: CreatePoChangeRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.poChangeService.proposeChange(id, dto, user);
  }

  @Get(':id/change-requests')
  @RequirePermissions('po.listChangeRequests')
  @ApiOperation({ summary: 'List change requests for a purchase order' })
  @ApiResponse({ status: 200, description: 'List of change requests' })
  async listPoChangeRequests(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.poChangeService.listChangeRequests(id, user);
  }

  @Patch(':id/change-requests/:crId/approve')
  @RequirePermissions('po.approveChange')
  @ApiOperation({ summary: 'Approve a PO change request' })
  @ApiResponse({ status: 200, description: 'Change request approved' })
  async approvePoChange(
    @Param('id') id: string,
    @Param('crId') crId: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.poChangeService.approveChange(id, crId, user);
  }

  @Patch(':id/change-requests/:crId/reject')
  @RequirePermissions('po.rejectChange')
  @ApiOperation({ summary: 'Reject a PO change request' })
  @ApiResponse({ status: 200, description: 'Change request rejected' })
  async rejectPoChange(
    @Param('id') id: string,
    @Param('crId') crId: string,
    @Body() dto: RejectPoChangeRequestDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.poChangeService.rejectChange(id, crId, dto, user);
  }
}
