import { ApiRequestError } from '@forethread/api-client';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const mockUpload = { mutateAsync: vi.fn(), isPending: false };
let mockIntakeEmail: string | null = 'invoices-abc123@in.test.com';

const mockBillablePos = vi.fn();

vi.mock('@forethread/invoice-shared', () => ({
  useUploadInvoice: () => mockUpload,
  useInvoiceIntakeAddress: () => ({ data: { email: mockIntakeEmail } }),
  useBillablePurchaseOrders: (search: string, enabled: boolean) =>
    mockBillablePos(search, enabled) as unknown,
}));

// A native select stands in for the searchable dropdown, so a PO can be picked
// with a plain change event.
vi.mock('@forethread/ui-components', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@forethread/ui-components')>()),
  CustomDropdown: ({
    options,
    value,
    onChange,
  }: {
    options: { value: string; label: string }[];
    value?: string;
    onChange: (value: string) => void;
  }) => (
    <select data-testid="po-select" value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">—</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  ),
  useDebounce: <T,>(value: T) => value,
  notificationService: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@forethread/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key,
  }),
}));

vi.mock('@forethread/rfq-shared', () => ({
  usePageTitleStore: (selector: (s: { setTitle: () => void }) => unknown) =>
    selector({ setTitle: vi.fn() }),
}));

import UploadInvoicePage from './UploadInvoicePage';

/** The 422 the Intake Check answers a refused upload with, as the API client rejects it. */
const refusal = (message: string, details: Record<string, unknown>) =>
  new ApiRequestError({ message, statusCode: 422, details });

async function queueAndUpload() {
  const file = new File(['pdf'], 'docket.pdf', { type: 'application/pdf' });
  fireEvent.change(screen.getByTestId('upload-invoice-file-input'), { target: { files: [file] } });
  fireEvent.click(screen.getByTestId('upload-invoice-submit'));
  return file;
}

function renderPage() {
  return render(
    <MemoryRouter>
      <UploadInvoicePage />
    </MemoryRouter>,
  );
}

describe('UploadInvoicePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIntakeEmail = 'invoices-abc123@in.test.com';
    mockBillablePos.mockReturnValue({
      data: { items: [{ id: 'po-42', poNumber: 'PO-00042', projectName: 'Tower A' }] },
    });
  });

  it('renders the dropzone and upload controls', () => {
    renderPage();
    expect(screen.getByTestId('upload-invoice-page')).toBeInTheDocument();
    expect(screen.getByTestId('upload-invoice-dropzone')).toBeInTheDocument();
    expect(screen.getByTestId('upload-invoice-submit')).toBeDisabled();
  });

  it('shows the company intake email address with a copy button', () => {
    renderPage();
    expect(screen.getByTestId('upload-invoice-inbox-address')).toHaveTextContent(
      'invoices-abc123@in.test.com',
    );
    expect(screen.getByTestId('upload-invoice-inbox-copy')).toBeInTheDocument();
  });

  it('hides the inbox panel when inbound email is not configured', () => {
    mockIntakeEmail = null;
    renderPage();
    expect(screen.queryByTestId('upload-invoice-inbox')).not.toBeInTheDocument();
  });

  // ── Intake Check (FOR-407) ─────────────────────────────────────────────────

  it('uploads a file and links to the created invoice', async () => {
    mockUpload.mutateAsync.mockResolvedValue({ id: 'inv-1' });
    renderPage();

    const file = await queueAndUpload();

    expect(await screen.findByTestId('upload-invoice-file-done')).toBeInTheDocument();
    expect(mockUpload.mutateAsync).toHaveBeenCalledWith({ file, poId: undefined });
  });

  it('shows why a non-invoice was refused and offers no PO pick', async () => {
    mockUpload.mutateAsync.mockRejectedValue(
      refusal(
        'This document looks like a delivery docket, not an invoice, so it was not uploaded.',
        {
          code: 'NOT_AN_INVOICE',
          canPickPo: false,
          poNumbersRead: [],
          documentKind: 'delivery docket',
        },
      ),
    );
    renderPage();

    await queueAndUpload();

    expect(await screen.findByTestId('upload-invoice-file-refused')).toBeInTheDocument();
    expect(screen.getByTestId('upload-invoice-refusal-f1')).toHaveTextContent('delivery docket');
    expect(screen.queryByTestId('po-select')).not.toBeInTheDocument();
    // A refused file is not retried by the main Upload button.
    expect(screen.getByTestId('upload-invoice-submit')).toBeDisabled();
  });

  it('lets the uploader pick a PO by hand after an unmatched PO number', async () => {
    mockUpload.mutateAsync.mockRejectedValueOnce(
      refusal('No purchase order matches the number read from this invoice (PO-00O42).', {
        code: 'PO_NOT_FOUND',
        canPickPo: true,
        poNumbersRead: ['PO-00O42'],
        documentKind: null,
      }),
    );
    renderPage();

    const file = await queueAndUpload();

    expect(await screen.findByTestId('upload-invoice-refusal-f1')).toHaveTextContent('PO-00O42');
    // The list is asked for only once a refusal offers the pick.
    expect(mockBillablePos).toHaveBeenLastCalledWith('', true);
    const uploadWithPo = screen.getByTestId('upload-invoice-with-po-f1');
    expect(uploadWithPo).toBeDisabled();

    mockUpload.mutateAsync.mockResolvedValueOnce({ id: 'inv-2' });
    fireEvent.change(screen.getByTestId('po-select'), { target: { value: 'po-42' } });
    fireEvent.click(uploadWithPo);

    await waitFor(() =>
      expect(mockUpload.mutateAsync).toHaveBeenLastCalledWith({ file, poId: 'po-42' }),
    );
    expect(await screen.findByTestId('upload-invoice-file-done')).toBeInTheDocument();
  });

  it('marks an upload that failed for another reason as failed, not refused', async () => {
    mockUpload.mutateAsync.mockRejectedValue(new Error('Network Error'));
    renderPage();

    await queueAndUpload();

    expect(await screen.findByTestId('upload-invoice-file-failed')).toBeInTheDocument();
    expect(mockBillablePos).toHaveBeenLastCalledWith('', false);
  });
});
