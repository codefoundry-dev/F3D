import type { InvoiceDetail, InvoicePoMatchResult } from '@forethread/api-client';
import { InvoiceReviewPanel } from '@forethread/invoice-shared';
import { notificationService } from '@forethread/ui-components';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';

const { mockGetMe, mockGetPurchaseOrders, mockPreviewInvoicePoMatch, mockReviewInvoice } =
  vi.hoisted(() => ({
    mockGetMe: vi.fn(),
    mockGetPurchaseOrders: vi.fn(),
    mockPreviewInvoicePoMatch: vi.fn(),
    mockReviewInvoice: vi.fn(),
  }));

vi.mock('@forethread/api-client', () => ({
  getMe: (...args: unknown[]) => mockGetMe(...args),
  getPurchaseOrders: (...args: unknown[]) => mockGetPurchaseOrders(...args),
  // The panel reconciles against the form's current (unsaved) state.
  previewInvoicePoMatch: (...args: unknown[]) => mockPreviewInvoicePoMatch(...args),
  getInvoicePoMatch: vi.fn(),
  reviewInvoice: (...args: unknown[]) => mockReviewInvoice(...args),
  // Pulled in by the rest of the invoice-shared barrel.
  getInvoices: vi.fn(),
  getInvoice: vi.fn(),
  getInvoiceAuditTrail: vi.fn(),
  getInvoiceIntakeAddress: vi.fn(),
  approveInvoice: vi.fn(),
  rejectInvoice: vi.fn(),
  bulkApproveInvoices: vi.fn(),
  exportInvoices: vi.fn(),
  exportSingleInvoice: vi.fn(),
  uploadInvoice: vi.fn(),
  openFileInNewTab: vi.fn(),
  downloadFile: vi.fn(),
}));

vi.mock('@forethread/i18n', () => ({
  useTranslation: () => ({
    // Interpolates {{placeholders}} so flag badges assert naturally.
    t: (_key: string, options?: { defaultValue?: string } & Record<string, unknown>) => {
      const template = options?.defaultValue ?? _key;
      return template.replace(/\{\{(\w+)\}\}/gu, (_, name: string) =>
        String((options?.[name] as string | number | undefined) ?? ''),
      );
    },
  }),
}));

vi.mock('@forethread/rfq-shared', () => ({
  usePageTitleStore: (selector: (s: { setTitle: () => void }) => unknown) =>
    selector({ setTitle: vi.fn() }),
  // Rendered by the PO comparison's line rows (FOR-402).
  MaterialImageThumb: () => null,
}));

// The nomination modal has its own suite; here it is a probe for "did saving a
// review that needs approval stop to ask who to notify". `exceedsApprovalCap`
// stays real — it is the decision under test.
vi.mock('@forethread/approval-shared', async () => {
  const { exceedsApprovalCap } = await vi.importActual<
    typeof import('@forethread/approval-shared/utils')
  >('@forethread/approval-shared/utils');
  return {
    exceedsApprovalCap,
    ApproverPoolPanel: () => <div data-testid="approver-pool-panel" />,
    NominateApproversModal: ({
      previewAmount,
      onConfirm,
      onClose,
    }: {
      previewAmount?: number | null;
      onConfirm?: (ids: string[]) => void;
      onClose: () => void;
    }) => (
      <div data-testid="nominate-modal" data-preview-amount={String(previewAmount)}>
        <button data-testid="nominate-everyone" onClick={() => onConfirm?.([])}>
          everyone
        </button>
        <button data-testid="nominate-one" onClick={() => onConfirm?.(['appr-1'])}>
          one
        </button>
        <button data-testid="nominate-cancel" onClick={onClose}>
          cancel
        </button>
      </div>
    ),
  };
});

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function makeInvoice(overrides: Partial<InvoiceDetail> = {}): InvoiceDetail {
  return {
    id: 'inv-1',
    projectName: null,
    projectId: null,
    vendorName: null,
    status: 'PENDING',
    source: 'EMAIL',
    senderEmail: 'accounts@damos.com',
    relatedPo: null,
    relatedPoNumber: null,
    totalAmount: null,
    dueDate: null,
    invoiceNumber: null,
    issuedDate: null,
    reviewedAt: null,
    lines: [],
    extraction: {
      id: 'ext-1',
      status: 'COMPLETED',
      errorCode: null,
      completedAt: '2026-07-28T09:00:00.000Z',
      result: {
        vendorName: 'DAMOS',
        invoiceNumber: 'I209927',
        poReferences: ['PO-2026-001'],
        issuedDate: '2026-07-01',
        dueDate: '2026-07-31',
        paymentTerms: 'Net 30',
        currency: 'AUD',
        subTotal: 100,
        taxLabel: 'GST 10%',
        taxRate: 10,
        taxAmount: 10,
        totalAmount: 110,
        items: [
          {
            lineId: '1',
            description: 'DN100 PVC pipe',
            quantity: 12,
            unit: 'm',
            unitPrice: 8.5,
            lineTotal: 102,
          },
        ],
        notes: null,
      },
    },
    createdAt: '2026-07-28T08:00:00.000Z',
    updatedAt: '2026-07-28T08:00:00.000Z',
    documents: [],
    ...overrides,
  };
}

/** Invoice↔PO match report (FOR-293); defaults to an auto-matched PO with no saved lines. */
function makeMatch(overrides: Partial<InvoicePoMatchResult> = {}): InvoicePoMatchResult {
  return {
    resolution: 'AUTO_MATCHED',
    po: {
      id: 'po-1',
      poNumber: 'PO-00042',
      status: 'SENT',
      vendorId: 'v-1',
      vendorName: 'DAMOS Pty Ltd',
      projectId: 'p-1',
      projectName: 'Plant Upgrade',
      currency: 'AUD',
      totalAmount: 110,
      delivery: {
        status: 'PARTIALLY_DELIVERED',
        quantityOrdered: 10,
        quantityDelivered: 4,
        linesDelivered: 0,
        lineCount: 1,
        percentDelivered: 40,
        plannedDeliveryDate: '2026-08-14T00:00:00.000Z',
      },
    },
    poCandidates: [],
    poReferences: ['PO-2026-001'],
    vendorMismatch: false,
    lines: [],
    poLines: [],
    unbilledPoLines: [],
    thresholds: { priceTolerancePct: 2, quantityTolerance: 0 },
    summary: {
      lineCount: 0,
      matchedCount: 0,
      priceVarianceCount: 0,
      quantityVarianceCount: 0,
      unexpectedCount: 0,
    },
    ...overrides,
  };
}

/**
 * Wait until the auto-matched PO is the form's selection. Save stays disabled
 * until a Related PO is picked, and the pre-selection lands an effect after the
 * match report arrives — clicking Save before this would do nothing.
 */
const poPrefilled = () => within(screen.getByTestId('invoice-review-po')).findByText('PO-00042');

describe('InvoiceReviewPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetMe.mockResolvedValue({ id: 'u-1', companyId: 'comp-1' });
    mockGetPurchaseOrders.mockResolvedValue({
      items: [{ id: 'po-1', poNumber: 'PO-00042' }],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    mockPreviewInvoicePoMatch.mockResolvedValue(makeMatch());
    mockReviewInvoice.mockResolvedValue(makeInvoice());
  });

  // ── FOR-309: review completion is the invoice's submit-for-approval moment ─
  describe('approver nomination at review completion', () => {
    /**
     * Render and wait until the profile query has landed and the PO is picked.
     *
     * The routing decision reads `invoiceApprovalThreshold` off `me`, and the
     * panel renders before that query resolves — clicking Save too early would
     * see an undefined (= unlimited) cap and skip the modal.
     */
    const renderSettled = async (invoice = makeInvoice()) => {
      render(<InvoiceReviewPanel invoice={invoice} />, { wrapper });
      await screen.findByTestId('invoice-review-panel');
      await poPrefilled();
      await waitFor(() => expect(mockGetMe).toHaveBeenCalled());
      await act(async () => {
        await mockGetMe.mock.results[0].value;
      });
    };

    /** A reviewer whose own invoice.approve cap is below the reviewed total. */
    const cappedReviewer = () =>
      mockGetMe.mockResolvedValue({
        id: 'u-1',
        companyId: 'comp-1',
        invoiceApprovalThreshold: 50,
      });

    it('saves straight away when the reviewer could approve the total themselves', async () => {
      mockGetMe.mockResolvedValue({
        id: 'u-1',
        companyId: 'comp-1',
        invoiceApprovalThreshold: 5000,
      });
      await renderSettled();

      fireEvent.click(screen.getByTestId('invoice-review-save'));

      await waitFor(() => expect(mockReviewInvoice).toHaveBeenCalledTimes(1));
      expect(screen.queryByTestId('nominate-modal')).not.toBeInTheDocument();
    });

    it('asks who to notify when the review will route the invoice for approval', async () => {
      cappedReviewer();
      await renderSettled();

      fireEvent.click(screen.getByTestId('invoice-review-save'));

      expect(screen.getByTestId('nominate-modal')).toBeInTheDocument();
      expect(mockReviewInvoice).not.toHaveBeenCalled();
    });

    it('previews the pool against the total being saved, not the stored one', async () => {
      cappedReviewer();
      // Stored total is null; the reviewer has typed 110 via the extraction.
      await renderSettled();

      fireEvent.change(screen.getByTestId('invoice-review-total'), { target: { value: '900' } });
      fireEvent.click(screen.getByTestId('invoice-review-save'));

      // Showing the old total's Pool would offer people who cannot approve the
      // figure about to be written.
      expect(screen.getByTestId('nominate-modal')).toHaveAttribute('data-preview-amount', '900');
    });

    it('sends no nominees when the reviewer keeps "notify everyone"', async () => {
      cappedReviewer();
      await renderSettled();

      fireEvent.click(screen.getByTestId('invoice-review-save'));
      fireEvent.click(screen.getByTestId('nominate-everyone'));

      await waitFor(() => expect(mockReviewInvoice).toHaveBeenCalledTimes(1));
      const [, payload] = mockReviewInvoice.mock.calls[0] as [string, Record<string, unknown>];
      // Omitted entirely, so the backend notifies the whole Pool.
      expect(payload.nomineeIds).toBeUndefined();
    });

    it('carries the nominees in the same request as the review', async () => {
      cappedReviewer();
      await renderSettled();

      fireEvent.click(screen.getByTestId('invoice-review-save'));
      fireEvent.click(screen.getByTestId('nominate-one'));

      await waitFor(() => expect(mockReviewInvoice).toHaveBeenCalledTimes(1));
      const [, payload] = mockReviewInvoice.mock.calls[0] as [string, Record<string, unknown>];
      // One request: the routing decision and the review are the same event.
      expect(payload.nomineeIds).toEqual(['appr-1']);
      expect(payload).toMatchObject({ totalAmount: 110 });
    });

    it('saves nothing when the reviewer cancels', async () => {
      cappedReviewer();
      await renderSettled();

      fireEvent.click(screen.getByTestId('invoice-review-save'));
      fireEvent.click(screen.getByTestId('nominate-cancel'));

      expect(screen.queryByTestId('nominate-modal')).not.toBeInTheDocument();
      expect(mockReviewInvoice).not.toHaveBeenCalled();
    });
  });

  it('prefills the form from the completed extraction', async () => {
    render(<InvoiceReviewPanel invoice={makeInvoice()} />, { wrapper });

    expect(await screen.findByTestId('invoice-review-panel')).toBeInTheDocument();
    expect(screen.getByTestId('invoice-review-number')).toHaveValue('I209927');
    expect(screen.getByTestId('invoice-review-total')).toHaveValue('110');
    expect(screen.getByDisplayValue('DN100 PVC pipe')).toBeInTheDocument();
  });

  it('shows only the progress banner while the extraction is still running', () => {
    render(
      <InvoiceReviewPanel
        invoice={makeInvoice({
          extraction: {
            id: 'ext-1',
            status: 'PROCESSING',
            errorCode: null,
            completedAt: null,
            result: null,
          },
        })}
      />,
      { wrapper },
    );

    expect(screen.getByTestId('invoice-review-extracting')).toBeInTheDocument();
    expect(screen.queryByTestId('invoice-review-panel')).not.toBeInTheDocument();
  });

  it('offers manual entry when the extraction failed', async () => {
    render(
      <InvoiceReviewPanel
        invoice={makeInvoice({
          extraction: {
            id: 'ext-1',
            status: 'FAILED',
            errorCode: 'TIMEOUT',
            completedAt: '2026-07-28T09:00:00.000Z',
            result: null,
          },
        })}
      />,
      { wrapper },
    );

    expect(await screen.findByTestId('invoice-review-extraction-failed')).toBeInTheDocument();
    // The blank form still renders so details can be typed in by hand.
    expect(screen.getByTestId('invoice-review-panel')).toBeInTheDocument();
    expect(screen.getByTestId('invoice-review-no-lines')).toBeInTheDocument();
  });

  it('saves the corrected fields; vendor and project are read off the picked PO', async () => {
    render(<InvoiceReviewPanel invoice={makeInvoice()} />, { wrapper });
    await screen.findByTestId('invoice-review-panel');

    // Vendor and project are not picked: they show what the PO says, read-only.
    await poPrefilled();
    await waitFor(() =>
      expect(screen.getByTestId('invoice-review-vendor')).toHaveValue('DAMOS Pty Ltd'),
    );
    expect(screen.getByTestId('invoice-review-vendor')).toBeDisabled();
    expect(screen.getByTestId('invoice-review-project')).toHaveValue('Plant Upgrade');
    expect(screen.getByTestId('invoice-review-project')).toBeDisabled();

    fireEvent.change(screen.getByTestId('invoice-review-number'), {
      target: { value: 'I209927-A' },
    });
    fireEvent.click(screen.getByTestId('invoice-review-save'));

    await waitFor(() => expect(mockReviewInvoice).toHaveBeenCalledTimes(1));
    const [id, payload] = mockReviewInvoice.mock.calls[0] as [string, Record<string, unknown>];
    expect(id).toBe('inv-1');
    // The server takes vendor and project from the PO — they are not sent.
    expect(payload).not.toHaveProperty('vendorId');
    expect(payload).not.toHaveProperty('projectId');
    expect(payload).toMatchObject({
      relatedPoId: 'po-1',
      invoiceNumber: 'I209927-A',
      issuedDate: '2026-07-01',
      dueDate: '2026-07-31',
      totalAmount: 110,
    });
    expect(payload.lines).toEqual([
      {
        lineId: '1',
        description: 'DN100 PVC pipe',
        quantity: 12,
        unit: 'm',
        unitPrice: 8.5,
        lineTotal: 102,
        // Accounting coding is reviewer-entered, never extracted (FOR-295).
        costCode: null,
        glAccount: null,
      },
    ]);
  });

  // ── Cost code + GL account per line (FOR-295) ──────────────────────────────

  it('saves reviewer-entered cost code and GL account per line', async () => {
    render(<InvoiceReviewPanel invoice={makeInvoice()} />, { wrapper });
    await screen.findByTestId('invoice-review-panel');
    await poPrefilled();

    fireEvent.change(screen.getByLabelText('Cost code'), { target: { value: ' 03-100 ' } });
    fireEvent.change(screen.getByLabelText('GL account'), { target: { value: '5010' } });
    fireEvent.click(screen.getByTestId('invoice-review-save'));

    await waitFor(() => expect(mockReviewInvoice).toHaveBeenCalledTimes(1));
    const [, payload] = mockReviewInvoice.mock.calls[0] as [string, Record<string, unknown>];
    expect(payload.lines).toMatchObject([{ costCode: '03-100', glAccount: '5010' }]);
  });

  it('seeds cost code and GL account from the saved lines', async () => {
    render(
      <InvoiceReviewPanel
        invoice={makeInvoice({
          reviewedAt: '2026-07-28T10:00:00.000Z',
          lines: [
            {
              id: 'il-1',
              lineId: '1',
              description: 'DN100 PVC pipe',
              quantity: 10,
              unit: 'm',
              unitPrice: 8.5,
              lineTotal: 85,
              costCode: '03-100',
              glAccount: '5010',
            },
          ],
        })}
      />,
      { wrapper },
    );
    await screen.findByTestId('invoice-review-panel');

    expect(screen.getByLabelText('Cost code')).toHaveValue('03-100');
    expect(screen.getByLabelText('GL account')).toHaveValue('5010');
  });

  it('adds and removes line rows', async () => {
    render(<InvoiceReviewPanel invoice={makeInvoice()} />, { wrapper });
    await screen.findByTestId('invoice-review-panel');

    fireEvent.click(screen.getByTestId('invoice-review-add-line'));
    expect(screen.getByTestId('invoice-review-lines').children).toHaveLength(2);

    fireEvent.click(screen.getAllByLabelText('Remove line')[1]);
    expect(screen.getByTestId('invoice-review-lines').children).toHaveLength(1);
  });

  // ── Phones (ADR-0019 B10, FOR-376): cards + edit sheet, same fields ────────
  it('edits a line in the phone sheet and saves it', async () => {
    const realMatchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })) as unknown as typeof window.matchMedia;
    try {
      render(<InvoiceReviewPanel invoice={makeInvoice()} />, { wrapper });
      await screen.findByTestId('invoice-review-panel');
      await poPrefilled();
      expect(screen.queryByTestId('invoice-review-lines')).not.toBeInTheDocument();

      fireEvent.click(screen.getAllByTestId('line-item-card')[0]);
      const sheet = screen.getByTestId('line-item-sheet').closest('[role="dialog"]') as HTMLElement;
      fireEvent.change(within(sheet).getByLabelText('Cost code'), { target: { value: '03-100' } });
      fireEvent.click(within(sheet).getByRole('button', { name: 'Save' }));
      expect(screen.queryByTestId('line-item-sheet')).not.toBeInTheDocument();
      expect(screen.getAllByTestId('line-item-card')[0]).toHaveTextContent('03-100');

      fireEvent.click(screen.getByTestId('invoice-review-save'));
      await waitFor(() => expect(mockReviewInvoice).toHaveBeenCalledTimes(1));
      const [, payload] = mockReviewInvoice.mock.calls[0] as [string, Record<string, unknown>];
      expect(payload.lines).toMatchObject([{ costCode: '03-100' }]);
    } finally {
      window.matchMedia = realMatchMedia;
    }
  });

  // ── Invoice ↔ PO matching (FOR-293) ────────────────────────────────────────

  it('pre-selects the auto-matched PO and saves it as relatedPoId', async () => {
    render(<InvoiceReviewPanel invoice={makeInvoice()} />, { wrapper });
    await screen.findByTestId('invoice-review-panel');

    // The reconciler resolved the document's reference to PO-00042.
    expect(await screen.findByTestId('invoice-review-match-auto')).toBeInTheDocument();
    // The badge renders straight from the match result; the selection lands in
    // form state one effect later. Wait for the visible pre-selection so save
    // can't race it.
    await within(screen.getByTestId('invoice-review-po')).findByText('PO-00042');

    fireEvent.click(screen.getByTestId('invoice-review-save'));

    await waitFor(() => expect(mockReviewInvoice).toHaveBeenCalledTimes(1));
    const [, payload] = mockReviewInvoice.mock.calls[0] as [string, Record<string, unknown>];
    expect(payload.relatedPoId).toBe('po-1');
  });

  it('opens an uploaded invoice with the PO it was linked to already picked (FOR-407)', async () => {
    // The Intake Check linked the PO on upload; the invoice is not reviewed yet.
    mockPreviewInvoicePoMatch.mockResolvedValue(makeMatch({ resolution: 'LINKED' }));

    render(
      <InvoiceReviewPanel
        invoice={makeInvoice({ relatedPo: 'po-1', relatedPoNumber: 'PO-00042' })}
      />,
      { wrapper },
    );
    await screen.findByTestId('invoice-review-panel');

    await within(screen.getByTestId('invoice-review-po')).findByText('PO-00042');
    expect(screen.queryByTestId('invoice-review-po-required')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('invoice-review-save'));

    await waitFor(() => expect(mockReviewInvoice).toHaveBeenCalledTimes(1));
    const [, payload] = mockReviewInvoice.mock.calls[0] as [string, Record<string, unknown>];
    expect(payload.relatedPoId).toBe('po-1');
  });

  it('warns when the invoice cites no PO reference', async () => {
    mockPreviewInvoicePoMatch.mockResolvedValue(
      makeMatch({ resolution: 'NO_REFERENCE', po: null, poReferences: [] }),
    );

    render(<InvoiceReviewPanel invoice={makeInvoice()} />, { wrapper });
    await screen.findByTestId('invoice-review-panel');

    expect(await screen.findByTestId('invoice-review-match-no-reference')).toBeInTheDocument();
  });

  it('offers only billable POs in the picker', async () => {
    render(<InvoiceReviewPanel invoice={makeInvoice()} />, { wrapper });
    await screen.findByTestId('invoice-review-panel');

    await waitFor(() => expect(mockGetPurchaseOrders).toHaveBeenCalled());
    expect(mockGetPurchaseOrders.mock.calls[0][0]).toMatchObject({ billable: true });
  });

  it('blocks saving until a related PO is picked', async () => {
    mockPreviewInvoicePoMatch.mockResolvedValue(
      makeMatch({ resolution: 'NO_REFERENCE', po: null, poReferences: [] }),
    );

    render(<InvoiceReviewPanel invoice={makeInvoice()} />, { wrapper });
    await screen.findByTestId('invoice-review-panel');
    await screen.findByTestId('invoice-review-match-no-reference');

    expect(screen.getByTestId('invoice-review-po-required')).toBeInTheDocument();
    expect(screen.getByTestId('invoice-review-save')).toBeDisabled();
    // With no PO there is nothing to read vendor and project from.
    expect(screen.getByTestId('invoice-review-vendor')).toHaveValue('');
    expect(screen.getByTestId('invoice-review-project')).toHaveValue('');

    fireEvent.click(screen.getByTestId('invoice-review-save'));
    expect(mockReviewInvoice).not.toHaveBeenCalled();
  });

  it('warns when the cited reference matches no purchase order', async () => {
    mockPreviewInvoicePoMatch.mockResolvedValue(
      makeMatch({ resolution: 'NOT_FOUND', po: null, poReferences: ['PO 999'] }),
    );

    render(<InvoiceReviewPanel invoice={makeInvoice()} />, { wrapper });
    await screen.findByTestId('invoice-review-panel');

    const banner = await screen.findByTestId('invoice-review-match-not-found');
    expect(banner).toHaveTextContent('PO 999');
  });

  it('renders per-line variance flags and the issues summary for saved lines', async () => {
    const savedInvoice = makeInvoice({
      reviewedAt: '2026-07-28T10:00:00.000Z',
      relatedPo: 'po-1',
      relatedPoNumber: 'PO-00042',
      lines: [
        {
          id: 'il-1',
          lineId: '1',
          description: 'DN100 PVC pipe',
          quantity: 10,
          unit: 'm',
          unitPrice: 8.5,
          lineTotal: 85,
          costCode: null,
          glAccount: null,
        },
        {
          id: 'il-2',
          lineId: '2',
          description: 'Weekend crane hire',
          quantity: 1,
          unit: 'ea',
          unitPrice: 500,
          lineTotal: 500,
          costCode: null,
          glAccount: null,
        },
      ],
    });
    const poLine = {
      id: 'pol-1',
      lineNumber: 1,
      materialCode: 'PVC-100',
      description: 'DN100 PVC pipe',
      quantityOrdered: 10,
      quantityDelivered: 10,
      unitOfMeasure: 'm',
      unitPrice: 8.5,
      lineTotal: 85,
      costCode: null,
    };
    mockPreviewInvoicePoMatch.mockResolvedValue(
      makeMatch({
        resolution: 'LINKED',
        poLines: [poLine],
        lines: [
          {
            invoiceLineId: 'il-1',
            position: 0,
            description: 'DN100 PVC pipe',
            quantity: 10,
            unitPrice: 9.35,
            lineTotal: 93.5,
            poLine,
            matchConfidence: 0.7,
            priceVariancePct: 10,
            quantityDelta: 0,
            flags: ['PRICE_VARIANCE'],
          },
          {
            invoiceLineId: 'il-2',
            position: 1,
            description: 'Weekend crane hire',
            quantity: 1,
            unitPrice: 500,
            lineTotal: 500,
            poLine: null,
            matchConfidence: null,
            priceVariancePct: null,
            quantityDelta: null,
            flags: ['NOT_ON_PO'],
          },
        ],
        summary: {
          lineCount: 2,
          matchedCount: 1,
          priceVarianceCount: 1,
          quantityVarianceCount: 0,
          unexpectedCount: 1,
        },
      }),
    );

    render(<InvoiceReviewPanel invoice={savedInvoice} />, { wrapper });
    await screen.findByTestId('invoice-review-panel');

    const summary = await screen.findByTestId('invoice-review-match-issues');
    expect(summary).toHaveTextContent(
      'Checked against PO-00042: 1 of 2 line(s) matched, 1 price variance(s), 0 quantity variance(s), 1 not on the PO.',
    );
    // Scoped to the editable line table — the PO comparison below repeats the
    // same badges against the PO's own lines.
    const lineRows = within(screen.getByTestId('invoice-review-lines'));
    expect(lineRows.getByText('Price +10%')).toBeInTheDocument();
    expect(lineRows.getByText('Not on PO')).toBeInTheDocument();
  });

  it('shows the all-clear summary and Matched badges when every line matches', async () => {
    const savedInvoice = makeInvoice({
      reviewedAt: '2026-07-28T10:00:00.000Z',
      relatedPo: 'po-1',
      relatedPoNumber: 'PO-00042',
      lines: [
        {
          id: 'il-1',
          lineId: '1',
          description: 'DN100 PVC pipe',
          quantity: 10,
          unit: 'm',
          unitPrice: 8.5,
          lineTotal: 85,
          costCode: null,
          glAccount: null,
        },
      ],
    });
    const poLine = {
      id: 'pol-1',
      lineNumber: 1,
      materialCode: 'PVC-100',
      description: 'DN100 PVC pipe',
      quantityOrdered: 10,
      quantityDelivered: 10,
      unitOfMeasure: 'm',
      unitPrice: 8.5,
      lineTotal: 85,
      costCode: null,
    };
    mockPreviewInvoicePoMatch.mockResolvedValue(
      makeMatch({
        resolution: 'LINKED',
        poLines: [poLine],
        lines: [
          {
            invoiceLineId: 'il-1',
            position: 0,
            description: 'DN100 PVC pipe',
            quantity: 10,
            unitPrice: 8.5,
            lineTotal: 85,
            poLine,
            matchConfidence: 0.7,
            priceVariancePct: 0,
            quantityDelta: 0,
            flags: [],
          },
        ],
        summary: {
          lineCount: 1,
          matchedCount: 1,
          priceVarianceCount: 0,
          quantityVarianceCount: 0,
          unexpectedCount: 0,
        },
      }),
    );

    render(<InvoiceReviewPanel invoice={savedInvoice} />, { wrapper });
    await screen.findByTestId('invoice-review-panel');

    const summary = await screen.findByTestId('invoice-review-match-clean');
    expect(summary).toHaveTextContent('All 1 line(s) match PO-00042 — no variances.');
    expect(
      within(screen.getByTestId('invoice-review-lines')).getByText('Matched'),
    ).toBeInTheDocument();
  });

  // ── Matched-PO comparison ──────────────────────────────────────────────────
  // The reviewer decides against the PO, so the PO's own state — lifecycle
  // status, how much of it actually arrived, and every line it ordered — has to
  // sit beside the invoice rather than a page away.

  describe('matched PO comparison', () => {
    const poLine = (overrides: Record<string, unknown> = {}) => ({
      id: 'pol-1',
      lineNumber: 1,
      materialCode: 'PVC-100',
      description: 'DN100 PVC pipe',
      quantityOrdered: 10,
      quantityDelivered: 4,
      unitOfMeasure: 'm',
      unitPrice: 8.5,
      lineTotal: 85,
      costCode: null,
      ...overrides,
    });

    const reviewedInvoice = () =>
      makeInvoice({
        reviewedAt: '2026-07-28T10:00:00.000Z',
        relatedPo: 'po-1',
        relatedPoNumber: 'PO-00042',
        lines: [
          {
            id: 'il-1',
            lineId: '1',
            description: 'DN100 PVC pipe',
            quantity: 10,
            unit: 'm',
            unitPrice: 8.5,
            lineTotal: 85,
            costCode: null,
            glAccount: null,
          },
        ],
      });

    it('shows the PO status, its delivery status and delivery progress', async () => {
      mockPreviewInvoicePoMatch.mockResolvedValue(
        makeMatch({ resolution: 'LINKED', poLines: [poLine()] }),
      );

      render(<InvoiceReviewPanel invoice={reviewedInvoice()} />, { wrapper });

      const card = await screen.findByTestId('invoice-po-comparison');
      expect(within(card).getByTestId('invoice-po-comparison-status')).toHaveTextContent('Sent');
      expect(within(card).getByTestId('invoice-po-comparison-delivery')).toHaveTextContent(
        'Partially delivered',
      );
      expect(within(card).getByTestId('invoice-po-comparison-progress')).toHaveTextContent(
        '4 of 10 units (40%)',
      );
    });

    it("lists the PO's line items beside what the invoice bills for them", async () => {
      const billed = poLine();
      const unbilled = poLine({
        id: 'pol-2',
        lineNumber: 2,
        materialCode: 'FIT-90',
        description: '90° elbow fitting',
        quantityOrdered: 4,
        quantityDelivered: 0,
        unitOfMeasure: 'ea',
        unitPrice: 12,
        lineTotal: 48,
      });
      mockPreviewInvoicePoMatch.mockResolvedValue(
        makeMatch({
          resolution: 'LINKED',
          poLines: [billed, unbilled],
          lines: [
            {
              invoiceLineId: 'il-1',
              position: 0,
              description: 'DN100 PVC pipe',
              quantity: 10,
              unitPrice: 8.5,
              lineTotal: 85,
              poLine: billed,
              matchConfidence: 0.9,
              priceVariancePct: 0,
              quantityDelta: 0,
              flags: [],
            },
          ],
          unbilledPoLines: [unbilled],
          summary: {
            lineCount: 1,
            matchedCount: 1,
            priceVarianceCount: 0,
            quantityVarianceCount: 0,
            unexpectedCount: 0,
          },
        }),
      );

      render(<InvoiceReviewPanel invoice={reviewedInvoice()} />, { wrapper });

      const card = await screen.findByTestId('invoice-po-comparison');
      const rows = within(card).getByTestId('invoice-po-comparison-rows');
      // Every PO line is listed, billed or not.
      expect(within(rows).getByText('DN100 PVC pipe')).toBeInTheDocument();
      expect(within(rows).getByText('90° elbow fitting')).toBeInTheDocument();
      // The line the invoice never billed is called out rather than left blank.
      expect(within(rows).getByText('Not billed')).toBeInTheDocument();
    });

    it('hides the PO lines behind the toggle and brings them back', async () => {
      mockPreviewInvoicePoMatch.mockResolvedValue(
        makeMatch({ resolution: 'LINKED', poLines: [poLine()] }),
      );

      render(<InvoiceReviewPanel invoice={reviewedInvoice()} />, { wrapper });
      const card = await screen.findByTestId('invoice-po-comparison');
      const toggle = within(card).getByTestId('invoice-po-comparison-toggle');

      fireEvent.click(toggle);
      expect(within(card).queryByTestId('invoice-po-comparison-rows')).not.toBeInTheDocument();

      fireEvent.click(toggle);
      expect(within(card).getByTestId('invoice-po-comparison-rows')).toBeInTheDocument();
    });

    it('reconciles against a PO the reviewer picks by hand, before any save', async () => {
      mockGetPurchaseOrders.mockResolvedValue({
        items: [
          { id: 'po-1', poNumber: 'PO-00042' },
          { id: 'po-9', poNumber: 'PO-00099' },
        ],
        meta: { page: 1, limit: 100, total: 2, totalPages: 1 },
      });
      // The report answers for whichever PO is asked about — that is the whole
      // point of the manual selection: no save, but the real comparison.
      mockPreviewInvoicePoMatch.mockImplementation(
        (_id: string, params?: { poId?: string | null }) =>
          Promise.resolve(
            params?.poId === 'po-9'
              ? makeMatch({
                  resolution: 'SELECTED',
                  po: { ...makeMatch().po!, id: 'po-9', poNumber: 'PO-00099', status: 'DELIVERED' },
                  poLines: [poLine()],
                })
              : makeMatch({ resolution: 'NO_REFERENCE', po: null, poReferences: [] }),
          ),
      );

      render(<InvoiceReviewPanel invoice={makeInvoice()} />, { wrapper });
      await screen.findByTestId('invoice-review-match-no-reference');

      const poField = within(screen.getByTestId('invoice-review-po'));
      fireEvent.click(poField.getAllByRole('button')[0]);
      fireEvent.click(await poField.findByRole('option', { name: 'PO-00099' }));

      await waitFor(() =>
        // The form's current (unsaved) lines ride along, so the report's
        // variance flags answer for what is on screen, not the saved rows.
        expect(mockPreviewInvoicePoMatch).toHaveBeenCalledWith('inv-1', {
          poId: 'po-9',
          lines: [
            {
              lineId: '1',
              description: 'DN100 PVC pipe',
              quantity: 12,
              unitPrice: 8.5,
              lineTotal: 102,
            },
          ],
        }),
      );
      const card = await screen.findByTestId('invoice-po-comparison');
      expect(card).toHaveTextContent('PO-00099');
      expect(within(card).getByTestId('invoice-po-comparison-status')).toHaveTextContent(
        'Delivered',
      );
      expect(mockReviewInvoice).not.toHaveBeenCalled();
    });

    it('re-reconciles with the edited lines after a line edit, without saving', async () => {
      render(<InvoiceReviewPanel invoice={makeInvoice()} />, { wrapper });
      await screen.findByTestId('invoice-review-panel');

      fireEvent.change(screen.getAllByLabelText('Description')[0], {
        target: { value: 'DN150 PVC pipe' },
      });

      // The refetch settles behind the keystroke debounce, then carries the
      // form's current text — no save involved.
      await waitFor(
        () =>
          expect(mockPreviewInvoicePoMatch).toHaveBeenCalledWith(
            'inv-1',
            expect.objectContaining({
              lines: [expect.objectContaining({ description: 'DN150 PVC pipe' })],
            }),
          ),
        { timeout: 3000 },
      );
      expect(mockReviewInvoice).not.toHaveBeenCalled();
    });
  });

  // ── Approve-readiness messaging ────────────────────────────────────────────
  // Approval requires vendor + project + amount on the record; a review save
  // that leaves any of them empty must not present itself as complete.

  it('warns instead of showing the green banner when a reviewed invoice is missing approve fields', async () => {
    render(
      <InvoiceReviewPanel
        invoice={makeInvoice({
          reviewedAt: '2026-07-28T10:00:00.000Z',
          vendorName: 'DAMOS Pty Ltd',
          projectId: 'p-1',
          projectName: 'Plant Upgrade',
          relatedPo: null, // reviewed before a related PO became mandatory
          totalAmount: 110,
        })}
      />,
      { wrapper },
    );
    await screen.findByTestId('invoice-review-panel');

    const banner = screen.getByTestId('invoice-review-incomplete');
    expect(banner).toHaveTextContent('vendor, project, related PO, and total amount');
    expect(screen.queryByTestId('invoice-review-reviewed')).not.toBeInTheDocument();
  });

  it('keeps the green reviewed banner when vendor, project, PO, and amount are all saved', async () => {
    render(
      <InvoiceReviewPanel
        invoice={makeInvoice({
          reviewedAt: '2026-07-28T10:00:00.000Z',
          vendorName: 'DAMOS Pty Ltd',
          projectId: 'p-1',
          projectName: 'Plant Upgrade',
          relatedPo: 'po-1',
          relatedPoNumber: 'PO-00042',
          totalAmount: 110,
        })}
      />,
      { wrapper },
    );
    await screen.findByTestId('invoice-review-panel');

    expect(screen.getByTestId('invoice-review-reviewed')).toBeInTheDocument();
    expect(screen.queryByTestId('invoice-review-incomplete')).not.toBeInTheDocument();
  });

  it('saves an incomplete review with an info toast, not a bare success', async () => {
    const infoSpy = vi.spyOn(notificationService, 'info').mockImplementation(() => '');
    const successSpy = vi.spyOn(notificationService, 'success').mockImplementation(() => '');

    // The PO supplies vendor and project, so the total is the one
    // approve-critical field a save can still lack.
    render(<InvoiceReviewPanel invoice={makeInvoice()} />, { wrapper });
    await screen.findByTestId('invoice-review-panel');
    await poPrefilled();
    fireEvent.change(screen.getByTestId('invoice-review-total'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('invoice-review-save'));

    await waitFor(() => expect(mockReviewInvoice).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(infoSpy).toHaveBeenCalled());
    expect(infoSpy.mock.calls[0][0]).toContain('before this invoice can be approved');
    expect(successSpy).not.toHaveBeenCalled();

    infoSpy.mockRestore();
    successSpy.mockRestore();
  });
});
