import {
  getInvoices,
  getInvoice,
  getInvoiceAuditTrail,
  getInvoiceIntakeAddress,
  getInvoicePoMatch,
  getInvoicePoInfo,
  previewInvoicePoMatch,
  exportInvoiceRelatedPo,
  approveInvoice,
  rejectInvoice,
  reviewInvoice,
  bulkApproveInvoices,
  exportInvoices,
  exportSingleInvoice,
  uploadInvoice,
  getPurchaseOrders,
  type InvoiceListParams,
  type ReviewInvoicePayload,
} from '@forethread/api-client';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';

/** The approver panel (approval-shared) — it changes with every review, approve and reject. */
const INVOICE_APPROVER_POOL_KEY = ['approver-pool', 'INVOICE'];

export function useInvoices(params?: InvoiceListParams) {
  return useQuery({
    queryKey: ['invoices', params],
    queryFn: () => getInvoices(params, { skipErrorHandler: true }),
    placeholderData: keepPreviousData,
  });
}

export function useInvoice(id: string | undefined) {
  return useQuery({
    queryKey: ['invoices', id],
    queryFn: () => getInvoice(id as string),
    enabled: !!id,
    // While the intake extraction is still reading the document (FOR-291),
    // poll until it completes or fails so the review form fills itself in.
    refetchInterval: (query) => {
      const status = query.state.data?.extraction?.status;
      return status === 'PENDING' || status === 'PROCESSING' ? 3000 : false;
    },
  });
}

/**
 * Invoice ↔ PO reconciliation report (FOR-293): PO resolution plus per-line
 * price/quantity variance flags, recomputed from the saved invoice lines.
 * Lives under the ['invoices'] key so review/approve saves refresh it.
 *
 * `poId` is the PO the reviewer has selected in the form but not yet saved: it
 * keys its own cache entry so switching the selection re-reconciles against the
 * newly chosen PO (status, delivery progress and lines) without a save.
 */
export function useInvoicePoMatch(id: string | undefined, poId?: string | null) {
  return useQuery({
    queryKey: ['invoices', id, 'po-match', poId ?? null],
    queryFn: () => getInvoicePoMatch(id as string, { poId }),
    enabled: !!id,
    // The previously-selected PO's report stays on screen while the newly
    // selected one loads, so the comparison table never blanks mid-review.
    placeholderData: keepPreviousData,
  });
}

/**
 * Live invoice↔PO reconciliation against the review form's current (unsaved)
 * state: the picked PO and the lines as edited so far. The caller debounces the
 * payload — the query re-runs whenever it settles, so the comparison and
 * variance flags track the form without a save.
 */
export function useInvoicePoMatchPreview(
  id: string | undefined,
  payload: Parameters<typeof previewInvoicePoMatch>[1] | null,
) {
  return useQuery({
    queryKey: ['invoices', id, 'po-match', payload],
    queryFn: () => previewInvoicePoMatch(id as string, payload as NonNullable<typeof payload>),
    enabled: !!id && payload !== null,
    // The previous report stays on screen while the re-reconciliation loads, so
    // the comparison table never blanks mid-edit.
    placeholderData: keepPreviousData,
  });
}

/**
 * The Invoice Details PO tab payload (FOR-355): the invoice's resolved PO with
 * reconciliation, plus the delivery reports recorded against it. Keyed under
 * ['invoices'] so review/approve saves refresh it too.
 *
 * `poId` previews the PO the reviewer has picked in the review form but not yet
 * saved, so the tab shows it without waiting for the review to persist.
 */
export function useInvoicePoInfo(id: string | undefined, poId?: string | null) {
  return useQuery({
    queryKey: ['invoices', id, 'po-info', poId ?? null],
    queryFn: () => getInvoicePoInfo(id as string, { poId }),
    enabled: !!id,
  });
}

/**
 * Generate the system PDF of the invoice's resolved PO (FOR-355) and return
 * its signed URL. `poId` names the displayed PO when it is auto-matched rather
 * than saved on the invoice.
 */
export function useExportInvoiceRelatedPo() {
  return useMutation({
    mutationFn: ({ id, poId }: { id: string; poId?: string | null }) =>
      exportInvoiceRelatedPo(id, { poId }),
  });
}

/** Persist the reviewer's confirmed/corrected invoice fields (FOR-291). */
export function useReviewInvoice() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: ReviewInvoicePayload }) =>
      reviewInvoice(id, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invoices'] });
      void queryClient.invalidateQueries({ queryKey: INVOICE_APPROVER_POOL_KEY });
    },
  });
}

/** Upload an invoice file, creating a new Pending invoice (FOR-290). */
export function useUploadInvoice() {
  const queryClient = useQueryClient();

  return useMutation({
    // `poId` is the Billable PO picked by hand after the Intake Check refused
    // the document (FOR-407). The page shows the refusal itself, so the global
    // error toast is skipped.
    mutationFn: ({ file, poId }: { file: File; poId?: string }) =>
      uploadInvoice(file, poId, { skipErrorHandler: true }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invoices'] });
    },
  });
}

/**
 * Billable POs (sent to the vendor, not dead) to pick from when an upload's PO
 * number could not be matched. One page is loaded; `search` re-queries, so a PO
 * beyond the first page can still be found. Idle until `enabled`.
 */
export function useBillablePurchaseOrders(search: string, enabled: boolean) {
  return useQuery({
    queryKey: ['invoice-upload-pos', search],
    queryFn: () => getPurchaseOrders({ limit: 100, billable: true, ...(search ? { search } : {}) }),
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** The company's invoice-intake email address; email is null when not configured. */
export function useInvoiceIntakeAddress() {
  return useQuery({
    queryKey: ['invoices', 'intake-address'],
    queryFn: () => getInvoiceIntakeAddress(),
    staleTime: Infinity,
  });
}

export function useExportInvoices() {
  return useMutation({
    mutationFn: ({
      format,
      params,
    }: {
      format: 'csv' | 'xlsx' | 'pdf';
      params?: InvoiceListParams & { ids?: string };
    }) => exportInvoices(format, params),
  });
}

export function useExportSingleInvoice() {
  return useMutation({
    mutationFn: ({ id, format }: { id: string; format: 'csv' | 'xlsx' | 'pdf' }) =>
      exportSingleInvoice(id, format),
  });
}

/**
 * State history for an invoice (FOR-294): transitions with reasons, oldest
 * first. Keyed under ['invoices'] so the approve/reject invalidations below
 * refresh it too.
 */
export function useInvoiceAuditTrail(id: string | undefined) {
  return useQuery({
    queryKey: ['invoices', id, 'audit'],
    queryFn: () => getInvoiceAuditTrail(id as string),
    enabled: !!id,
  });
}

/**
 * Create invoice mutation hooks with optional extra cache invalidation keys.
 * FO app passes `extraInvalidateKeys: [['dashboard', 'finance']]`
 * The optional reason is recorded on the invoice's audit trail (FOR-294);
 * a reject reason is additionally quoted in the vendor's rejection email.
 */
export function useApproveInvoice(extraInvalidateKeys?: string[][]) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => approveInvoice(id, reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invoices'] });
      void queryClient.invalidateQueries({ queryKey: INVOICE_APPROVER_POOL_KEY });
      extraInvalidateKeys?.forEach((key) => {
        void queryClient.invalidateQueries({ queryKey: key });
      });
    },
  });
}

export function useRejectInvoice(extraInvalidateKeys?: string[][]) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) => rejectInvoice(id, reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invoices'] });
      void queryClient.invalidateQueries({ queryKey: INVOICE_APPROVER_POOL_KEY });
      extraInvalidateKeys?.forEach((key) => {
        void queryClient.invalidateQueries({ queryKey: key });
      });
    },
  });
}

export function useBulkApproveInvoices(extraInvalidateKeys?: string[][]) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (ids: string[]) => bulkApproveInvoices(ids),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['invoices'] });
      void queryClient.invalidateQueries({ queryKey: INVOICE_APPROVER_POOL_KEY });
      extraInvalidateKeys?.forEach((key) => {
        void queryClient.invalidateQueries({ queryKey: key });
      });
    },
  });
}
