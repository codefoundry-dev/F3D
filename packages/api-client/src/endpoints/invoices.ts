import { AxiosRequestConfig } from 'axios';

import { getApiClient } from '../client';
import { ApiRequestError } from '../interceptors/error.interceptor';

import { INVOICES_PATHS } from './paths';
import type { PaginationMeta } from './users';

// ── Request interfaces ───────────────────────────────────────────────────────

export interface InvoiceListParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  projectId?: string;
  vendorId?: string;
  dueDateFrom?: string;
  dueDateTo?: string;
  amountMin?: number;
  amountMax?: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}

// ── Response interfaces ──────────────────────────────────────────────────────

/** How an invoice entered the system (FOR-290). */
export type InvoiceSource = 'MANUAL' | 'EMAIL';

export interface InvoiceDocument {
  id: string;
  name: string;
  fileId: string;
  /** Null for documents that arrived on the intake email inbox (FOR-290). */
  uploadedBy: {
    name: string;
    email: string;
    avatarUrl: string | null;
  } | null;
  uploadedAt: string;
}

/** One line item extracted from the invoice document (FOR-291), mirroring shared-types. */
export interface InvoiceExtractionLine {
  lineId: string | null;
  description: string;
  quantity: number | null;
  unit: string | null;
  unitPrice: number | null;
  lineTotal: number | null;
}

/** The Gemini extraction result for an invoice (FOR-291), mirroring shared-types. */
export interface InvoiceExtractionResult {
  vendorName: string | null;
  invoiceNumber: string | null;
  poReferences: string[];
  issuedDate: string | null;
  dueDate: string | null;
  paymentTerms: string | null;
  currency: string | null;
  subTotal: number | null;
  taxLabel: string | null;
  taxRate: number | null;
  taxAmount: number | null;
  totalAmount: number | null;
  items: InvoiceExtractionLine[];
  notes: string | null;
}

/** The latest extraction job for an invoice; result is null until COMPLETED. */
export interface InvoiceExtractionInfo {
  id: string;
  status: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'CONFIRMED' | 'FAILED';
  errorCode: string | null;
  completedAt: string | null;
  result: InvoiceExtractionResult | null;
}

/** A billed line as saved at review (FOR-291). */
export interface InvoiceLine {
  id: string;
  lineId: string | null;
  description: string;
  quantity: number | null;
  unit: string | null;
  unitPrice: number | null;
  lineTotal: number | null;
  /** Buyer-side cost code, entered by the reviewer (FOR-295). */
  costCode: string | null;
  /** Buyer-side GL account, entered by the reviewer (FOR-295). */
  glAccount: string | null;
}

// project/vendor/totalAmount are null on intake-created invoices that haven't
// been reviewed yet (FOR-290).
export interface InvoiceDetail {
  id: string;
  projectName: string | null;
  projectId: string | null;
  vendorName: string | null;
  status: string;
  source: InvoiceSource;
  /** The address an email-intake invoice came from; null for manual uploads. */
  senderEmail: string | null;
  relatedPo: string | null;
  /** Human-readable number of the linked PO (FOR-293); null when unlinked. */
  relatedPoNumber: string | null;
  totalAmount: number | null;
  dueDate: string | null;
  /** The vendor's own invoice number, set at review (FOR-291). */
  invoiceNumber: string | null;
  issuedDate: string | null;
  /** When a human confirmed/corrected the extracted fields; null until reviewed. */
  reviewedAt: string | null;
  lines: InvoiceLine[];
  extraction: InvoiceExtractionInfo | null;
  createdAt: string;
  updatedAt: string;
  documents: InvoiceDocument[];
}

// ── Invoice ↔ PO match (FOR-293), mirroring shared-types ────────────────────

/**
 * How the PO was (or wasn't) resolved for the invoice (FOR-293). `SELECTED` is a
 * preview of the PO the reviewer picked in the form but has not saved yet.
 */
export type InvoicePoResolution =
  | 'LINKED'
  | 'AUTO_MATCHED'
  | 'SELECTED'
  | 'AMBIGUOUS'
  | 'NOT_FOUND'
  | 'NO_REFERENCE';

export type InvoiceLineMatchFlag = 'PRICE_VARIANCE' | 'QTY_VARIANCE' | 'NOT_ON_PO';

/** Where the PO stands on delivery, derived from its line quantities. */
export type InvoicePoDeliveryStatus = 'AWAITING_DELIVERY' | 'PARTIALLY_DELIVERED' | 'DELIVERED';

/** Delivery progress on the matched PO — context for the invoice reviewer. */
export interface InvoicePoDelivery {
  status: InvoicePoDeliveryStatus;
  quantityOrdered: number;
  quantityDelivered: number;
  linesDelivered: number;
  lineCount: number;
  /** Received / ordered as a 0–100 percentage, capped at 100. */
  percentDelivered: number;
  plannedDeliveryDate: string | null;
}

/** The Vendor Branch a PO is addressed to, with where it is paid (FOR-418). */
export interface InvoicePoBranch {
  name: string;
  code: string;
  bankAccountName: string | null;
  bankBsb: string | null;
  bankAccountNumber: string | null;
}

/** The resolved (or candidate) purchase order, header-level. */
export interface InvoiceMatchedPo {
  id: string;
  poNumber: string;
  status: string;
  vendorId: string | null;
  vendorName: string | null;
  /** The branch the PO went to, with its payment details (FOR-418). */
  vendorBranch?: InvoicePoBranch | null;
  projectId: string;
  projectName: string | null;
  currency: string;
  totalAmount: number | null;
  delivery: InvoicePoDelivery;
}

/** A PO line as compared against the invoice. */
export interface InvoicePoMatchPoLine {
  id: string;
  lineNumber: number;
  materialCode: string | null;
  description: string | null;
  /** Catalogue image of the linked material; null for free-text lines or no image. */
  imageUrl?: string | null;
  quantityOrdered: number;
  quantityDelivered: number;
  unitOfMeasure: string;
  unitPrice: number;
  lineTotal: number;
  costCode: string | null;
}

/** One saved invoice line with its PO pairing and variance flags. */
export interface InvoicePoMatchLine {
  invoiceLineId: string;
  position: number;
  description: string;
  quantity: number | null;
  unitPrice: number | null;
  lineTotal: number | null;
  poLine: InvoicePoMatchPoLine | null;
  matchConfidence: number | null;
  priceVariancePct: number | null;
  quantityDelta: number | null;
  flags: InvoiceLineMatchFlag[];
}

export interface InvoicePoMatchResult {
  resolution: InvoicePoResolution;
  po: InvoiceMatchedPo | null;
  poCandidates: InvoiceMatchedPo[];
  poReferences: string[];
  vendorMismatch: boolean;
  lines: InvoicePoMatchLine[];
  /** Every line on the resolved PO, in line-number order (billed or not). */
  poLines: InvoicePoMatchPoLine[];
  unbilledPoLines: InvoicePoMatchPoLine[];
  thresholds: { priceTolerancePct: number; quantityTolerance: number };
  summary: {
    lineCount: number;
    matchedCount: number;
    priceVarianceCount: number;
    quantityVarianceCount: number;
    unexpectedCount: number;
  };
}

/**
 * One delivery report recorded against the resolved PO (FOR-355), mirroring
 * shared-types — a summary row for the Invoice Details PO tab.
 */
export interface InvoicePoDeliveryReport {
  id: string;
  reportNumber: string;
  status: 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  source: 'INTERNAL' | 'EXTERNAL';
  /** When the goods arrived; null when the submitter left it unset. */
  deliveryDate: string | null;
  /** The delivery location's label (or address when unlabelled); null when unset. */
  locationName: string | null;
  submitterName: string;
  lineCount: number;
  /** Total quantity received across the report's lines. */
  quantityReceived: number;
  createdAt: string;
}

/**
 * The Invoice Details PO tab payload (FOR-355): the reconciliation report plus
 * the delivery reports recorded against the resolved PO.
 */
export interface InvoicePoInfoResult {
  match: InvoicePoMatchResult;
  /** Newest first; [] when no PO resolved. */
  deliveryReports: InvoicePoDeliveryReport[];
}

/** The reviewer's confirmed/corrected fields (FOR-291). Replace semantics. */
export interface ReviewInvoicePayload {
  /**
   * The PO the invoice bills against (FOR-293). Required: a review without one
   * is refused. The server takes the invoice's vendor and project from it.
   */
  relatedPoId: string;
  invoiceNumber?: string | null;
  issuedDate?: string | null;
  dueDate?: string | null;
  totalAmount?: number | null;
  lines: {
    lineId?: string | null;
    description: string;
    quantity?: number | null;
    unit?: string | null;
    unitPrice?: number | null;
    lineTotal?: number | null;
    /** Buyer-side accounting coding (FOR-295). */
    costCode?: string | null;
    glAccount?: string | null;
  }[];
  /**
   * Approver Pool members to notify, when the reviewed total goes over the
   * reviewer's own `invoice.approve` cap and the invoice is routed for approval
   * (FOR-309).
   *
   * Routing only: every Pool member keeps full authority whether nominated or
   * not, and ids outside the Pool are rejected server-side. Omitted or empty
   * notifies the whole Pool; ignored entirely when no approval is needed.
   */
  nomineeIds?: string[];
}

export interface InvoiceListItem {
  id: string;
  projectName: string | null;
  projectId: string | null;
  /** Human-readable project code (PRJ-YYYY-NNN); shown wherever a "Project ID" is labelled. */
  projectCode: string | null;
  vendorName: string | null;
  status: string;
  source: InvoiceSource;
  relatedPo: string | null;
  totalAmount: number | null;
  dueDate: string | null;
  /** The vendor's own invoice number, set at review (FOR-291). */
  invoiceNumber: string | null;
}

/** Result of POST /invoices/upload — the invoice created from the file (FOR-290). */
export interface UploadedInvoice {
  id: string;
  status: string;
  source: InvoiceSource;
  createdAt: string;
  /** The Billable PO the invoice was linked to on upload (FOR-407). */
  relatedPoId: string;
  documents: { id: string; name: string; fileId: string }[];
}

/**
 * Why the Intake Check refused an upload (FOR-407), mirroring shared-types.
 * Sent as the `details` of the 422; nothing is stored for a refused upload.
 */
export interface InvoiceIntakeRefusal {
  code:
    | 'NOT_AN_INVOICE'
    | 'NO_PO_NUMBER'
    | 'PO_NOT_FOUND'
    | 'PO_NOT_BILLABLE'
    | 'SEVERAL_POS'
    | 'UNREADABLE';
  /** Whether the uploader may pick a Billable PO by hand and upload again. */
  canPickPo: boolean;
  /** The PO numbers read off the document, as written. */
  poNumbersRead: string[];
  /** What the document appears to be, when it is not an invoice. */
  documentKind: string | null;
}

/**
 * The refusal carried by a failed upload, with the server's reason, or null
 * when the upload failed for another cause (network, file type, permissions).
 * Reads the error the client's error interceptor rejects with.
 */
export function getInvoiceIntakeRefusal(
  error: unknown,
): { reason: string; refusal: InvoiceIntakeRefusal } | null {
  if (!(error instanceof ApiRequestError)) return null;
  const details = error.details as Partial<InvoiceIntakeRefusal> | null | undefined;
  if (!details || typeof details.code !== 'string' || typeof details.canPickPo !== 'boolean') {
    return null;
  }
  return {
    reason: error.message,
    refusal: {
      code: details.code,
      canPickPo: details.canPickPo,
      poNumbersRead: Array.isArray(details.poNumbersRead) ? details.poNumbersRead : [],
      documentKind: details.documentKind ?? null,
    },
  };
}

/** The company's invoice-intake inbox; email is null when not configured. */
export interface InvoiceIntakeAddress {
  email: string | null;
}

export interface PaginatedInvoicesResponse {
  items: InvoiceListItem[];
  meta: PaginationMeta;
}

// ── Endpoint functions ───────────────────────────────────────────────────────

export async function getInvoices(
  params?: InvoiceListParams,
  config?: AxiosRequestConfig,
): Promise<PaginatedInvoicesResponse> {
  const { data } = await getApiClient().get<{ data: PaginatedInvoicesResponse }>(
    INVOICES_PATHS.ROOT,
    { params, ...config },
  );
  return data.data;
}

export async function getInvoice(id: string, config?: AxiosRequestConfig): Promise<InvoiceDetail> {
  const { data } = await getApiClient().get<{ data: InvoiceDetail }>(
    INVOICES_PATHS.byId(id),
    config,
  );
  return data.data;
}

/**
 * Persist the reviewer's confirmed/corrected fields and line items (FOR-291).
 * Replace semantics: every save writes the full set of reviewed fields.
 */
export async function reviewInvoice(
  id: string,
  payload: ReviewInvoicePayload,
  config?: AxiosRequestConfig,
): Promise<InvoiceDetail> {
  const { data } = await getApiClient().patch<{ data: InvoiceDetail }>(
    INVOICES_PATHS.review(id),
    payload,
    config,
  );
  return data.data;
}

/**
 * Reconcile the invoice against its PO (FOR-293): PO resolution plus per-line
 * price/quantity variance and unexpected-line flags, computed from the saved
 * invoice lines. Recomputed server-side on every call.
 *
 * `poId` previews the report against a PO the reviewer has selected in the review
 * form but not yet saved, so its status, delivery progress and lines can be
 * compared side by side before the link is committed.
 */
export async function getInvoicePoMatch(
  id: string,
  params?: { poId?: string | null },
  config?: AxiosRequestConfig,
): Promise<InvoicePoMatchResult> {
  const { data } = await getApiClient().get<{ data: InvoicePoMatchResult }>(
    INVOICES_PATHS.poMatch(id),
    { params: params?.poId ? { poId: params.poId } : undefined, ...config },
  );
  return data.data;
}

/** The review form's current (unsaved) state, for the live match preview. */
export interface PreviewInvoicePoMatchPayload {
  /** The PO selected in the form; null/omitted falls back to the invoice's own resolution. */
  poId?: string | null;
  lines: ReviewInvoicePayload['lines'];
}

/**
 * Preview the invoice↔PO reconciliation against the review form's current PO
 * pick and unsaved lines. Same report as getInvoicePoMatch, but pairing and
 * variance flags are computed from the supplied lines instead of the saved
 * ones, so the comparison is live while the reviewer edits. Nothing is written.
 */
export async function previewInvoicePoMatch(
  id: string,
  payload: PreviewInvoicePoMatchPayload,
  config?: AxiosRequestConfig,
): Promise<InvoicePoMatchResult> {
  const { data } = await getApiClient().post<{ data: InvoicePoMatchResult }>(
    INVOICES_PATHS.poMatch(id),
    payload,
    config,
  );
  return data.data;
}

/**
 * The Invoice Details PO tab payload (FOR-355): PO resolution + reconciliation
 * plus the delivery reports recorded against the resolved PO. Read-gated, so it
 * serves viewers who cannot review.
 *
 * `poId` previews the PO the reviewer has picked in the review form but not yet
 * saved; it must belong to the invoice's company, otherwise it is ignored.
 */
export async function getInvoicePoInfo(
  id: string,
  params?: { poId?: string | null },
  config?: AxiosRequestConfig,
): Promise<InvoicePoInfoResult> {
  const { data } = await getApiClient().get<{ data: InvoicePoInfoResult }>(
    INVOICES_PATHS.poInfo(id),
    { params: params?.poId ? { poId: params.poId } : undefined, ...config },
  );
  return data.data;
}

/**
 * Generate the system PO PDF for the invoice's resolved purchase order
 * (FOR-355) and return its signed URL. Served through the invoice scope because
 * invoice viewers (e.g. finance) do not necessarily hold `po.exportSingle`.
 *
 * `poId` names the PO the tab is displaying when it is auto-matched rather than
 * saved on the invoice; it must belong to the invoice's company.
 */
export async function exportInvoiceRelatedPo(
  id: string,
  params?: { poId?: string | null },
  config?: AxiosRequestConfig,
): Promise<{ url: string }> {
  const { data } = await getApiClient().get<{ data: { url: string } }>(
    INVOICES_PATHS.poExport(id),
    { params: params?.poId ? { poId: params.poId } : undefined, ...config },
  );
  return data.data;
}

/**
 * Approve an invoice. The optional reason/note is recorded on the invoice's
 * audit trail (FOR-294).
 */
export async function approveInvoice(
  id: string,
  reason?: string,
  config?: AxiosRequestConfig,
): Promise<void> {
  await getApiClient().patch(INVOICES_PATHS.approve(id), reason ? { reason } : {}, config);
}

/**
 * Reject an invoice / raise a discrepancy. The optional reason is persisted on
 * the invoice, quoted back to the vendor in the rejection email, and recorded
 * on the audit trail (FOR-294).
 */
export async function rejectInvoice(
  id: string,
  reason?: string,
  config?: AxiosRequestConfig,
): Promise<void> {
  await getApiClient().patch(INVOICES_PATHS.reject(id), reason ? { reason } : {}, config);
}

/**
 * One entry in an invoice's audit/state history (FOR-294). `action` is an
 * AuditAction enum value (e.g. 'INVOICE_APPROVED'); `metadata` carries
 * transition context such as `{ from, to, reason }`.
 */
export interface InvoiceAuditEntry {
  id: string;
  action: string;
  metadata: Record<string, unknown> | null;
  performedBy: { id: string; name: string; email: string } | null;
  createdAt: string;
}

/** Fetch an invoice's audit/state history (oldest event first). FOR-294. */
export async function getInvoiceAuditTrail(
  id: string,
  config?: AxiosRequestConfig,
): Promise<InvoiceAuditEntry[]> {
  const { data } = await getApiClient().get<{ data: InvoiceAuditEntry[] }>(
    INVOICES_PATHS.audit(id),
    config,
  );
  return data.data;
}

export interface BulkApproveInvoicesResult {
  /** Rows actually moved to APPROVED. */
  approvedCount: number;
  /** Ids the caller submitted, including ones that did not qualify. */
  requestedCount: number;
  /**
   * FOR-303: qualifying rows left untouched because their total was above the
   * caller's `invoice.approve` cap. They need a higher-tier approver.
   */
  skippedOverLimitCount: number;
}

export async function bulkApproveInvoices(
  ids: string[],
  config?: AxiosRequestConfig,
): Promise<BulkApproveInvoicesResult> {
  const { data } = await getApiClient().post<{ data: BulkApproveInvoicesResult }>(
    INVOICES_PATHS.BULK_APPROVE,
    { ids },
    config,
  );
  return data.data;
}

// ── Export ───────────────────────────────────────────────────────────────

export async function exportInvoices(
  format: 'csv' | 'xlsx' | 'pdf',
  params?: InvoiceListParams & { ids?: string },
  config?: AxiosRequestConfig,
): Promise<{ url: string }> {
  const { data } = await getApiClient().get<{ data: { url: string } }>(
    INVOICES_PATHS.export(format),
    { params, ...config },
  );
  return data.data;
}

export async function exportSingleInvoice(
  id: string,
  format: 'csv' | 'xlsx' | 'pdf',
  config?: AxiosRequestConfig,
): Promise<{ url: string }> {
  const { data } = await getApiClient().get<{ data: { url: string } }>(
    INVOICES_PATHS.exportSingle(id, format),
    config,
  );
  return data.data;
}

// ── Intake (FOR-290) ─────────────────────────────────────────────────────

/**
 * The server reads the document before it answers (Intake Check, FOR-407), so
 * an upload takes as long as the read does — well past the default timeout.
 */
const UPLOAD_INVOICE_TIMEOUT_MS = 180_000;

/**
 * Upload an invoice file, creating a new Pending invoice linked to the PO it
 * names. Rejects with a 422 when the Intake Check refuses the document; read
 * the reason with {@link getInvoiceIntakeRefusal}. `poId` is the Billable PO
 * picked by hand after such a refusal.
 */
export async function uploadInvoice(
  file: File,
  poId?: string,
  config?: AxiosRequestConfig,
): Promise<UploadedInvoice> {
  const formData = new FormData();
  formData.append('file', file);
  if (poId) formData.append('poId', poId);
  const { data } = await getApiClient().post<{ data: UploadedInvoice }>(
    INVOICES_PATHS.UPLOAD,
    formData,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: UPLOAD_INVOICE_TIMEOUT_MS,
      ...config,
    },
  );
  return data.data;
}

/** The company's invoice-intake email address (null when not configured). */
export async function getInvoiceIntakeAddress(
  config?: AxiosRequestConfig,
): Promise<InvoiceIntakeAddress> {
  const { data } = await getApiClient().get<{ data: InvoiceIntakeAddress }>(
    INVOICES_PATHS.INTAKE_ADDRESS,
    config,
  );
  return data.data;
}

// ── Document CRUD ────────────────────────────────────────────────────────

export async function uploadInvoiceDocument(
  invoiceId: string,
  file: File,
  config?: AxiosRequestConfig,
): Promise<InvoiceDocument> {
  const formData = new FormData();
  formData.append('file', file);
  const { data } = await getApiClient().post<{ data: InvoiceDocument }>(
    INVOICES_PATHS.documents(invoiceId),
    formData,
    { headers: { 'Content-Type': 'multipart/form-data' }, ...config },
  );
  return data.data;
}

export async function deleteInvoiceDocument(
  invoiceId: string,
  docId: string,
  config?: AxiosRequestConfig,
): Promise<void> {
  await getApiClient().delete(INVOICES_PATHS.document(invoiceId, docId), config);
}
