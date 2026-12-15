import type { DeliveryPortalPoResponse } from '@forethread/shared-types/client';
import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Hoisted mocks ──────────────────────────────────────────────────────────────
const mockIdentify = vi.hoisted(() => vi.fn());
const mockVerify = vi.hoisted(() => vi.fn());
const mockSubmit = vi.hoisted(() => vi.fn());
const mockFinalize = vi.hoisted(() => vi.fn());
const mockUploadLinePhoto = vi.hoisted(() => vi.fn());
const mockUploadAttachment = vi.hoisted(() => vi.fn());
const mockGetPo = vi.hoisted(() => vi.fn());
const mockUseQuery = vi.hoisted(() => vi.fn());

const MockApiRequestError = vi.hoisted(
  () =>
    class extends Error {
      constructor(
        message: string,
        readonly statusCode: number,
      ) {
        super(message);
      }
    },
);

vi.mock('react-router-dom', () => ({
  useParams: () => ({ token: 'tok-123' }),
}));

vi.mock('@tanstack/react-query', () => ({
  useQuery: (opts: { queryFn: () => unknown }) => mockUseQuery(opts),
}));

vi.mock('@forethread/api-client', () => ({
  getDeliveryPortalPo: (...a: unknown[]) => mockGetPo(...a),
  identifyDeliveryPortal: (...a: unknown[]) => mockIdentify(...a),
  verifyDeliveryPortal: (...a: unknown[]) => mockVerify(...a),
  submitDeliveryPortal: (...a: unknown[]) => mockSubmit(...a),
  finalizeDeliveryPortal: (...a: unknown[]) => mockFinalize(...a),
  uploadDeliveryPortalLinePhoto: (...a: unknown[]) => mockUploadLinePhoto(...a),
  uploadDeliveryPortalAttachment: (...a: unknown[]) => mockUploadAttachment(...a),
  ApiRequestError: MockApiRequestError,
  isApiError: (e: unknown, status?: number) =>
    status === 403 || (e instanceof MockApiRequestError && e.statusCode === status),
}));

vi.mock('@forethread/i18n', () => ({
  useTranslation: () => ({
    // Echo the key, interpolating {{count}} so summary assertions read naturally.
    t: (key: string, vars?: Record<string, unknown>) =>
      vars && 'count' in vars ? `${key}:${String(vars.count)}` : key,
  }),
}));

const phone = vi.hoisted(() => ({ value: false }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('@forethread/ui-components', () => ({
  useIsPhone: () => phone.value,
  useHideMobileNav: () => {},
  MobileActionBar: ({ children }: { children: ReactNode }) => (
    <div data-testid="mobile-action-bar">{children}</div>
  ),
  Button: ({ children, onClick, disabled, ...props }: Record<string, unknown>) => (
    <button onClick={onClick as () => void} disabled={disabled as boolean} {...stripBtn(props)}>
      {children as ReactNode}
    </button>
  ),
  Input: (props: Record<string, unknown>) => <input {...props} />,
  Textarea: (props: Record<string, unknown>) => <textarea {...props} />,
  Alert: ({ children }: { children: ReactNode }) => <div role="alert">{children}</div>,
  Spinner: () => <div data-testid="spinner" />,
  cn: (...c: unknown[]) => c.filter(Boolean).join(' '),
  notificationService: notify,
}));

// PortalLineItem is exercised on its own via portalLines.test.ts; here it is a
// stub that exposes a button to flip a line to a given status so we can assert
// the submitted payload + summary react to it.
vi.mock('./PortalLineItem', () => ({
  PortalLineItem: ({
    line,
    onChange,
  }: {
    line: { id: string; materialName: string };
    onChange: (p: Record<string, unknown>) => void;
  }) => (
    <div data-testid={`line-${line.id}`}>
      <span>{line.materialName}</span>
      <button type="button" onClick={() => onChange({ status: 'REJECTED' })}>
        reject-{line.id}
      </button>
    </div>
  ),
}));

vi.mock('@forethread/ui-components/assets/icons/back-arrow.svg?react', () => ({
  default: () => <svg />,
}));
vi.mock('@forethread/ui-components/assets/icons/clock-icon.svg?react', () => ({
  default: () => <svg />,
}));
vi.mock('@forethread/ui-components/assets/icons/cross.svg?react', () => ({
  default: () => <svg />,
}));
vi.mock('@forethread/ui-components/assets/icons/eye-closed.svg?react', () => ({
  default: () => <svg />,
}));
vi.mock('@forethread/ui-components/assets/icons/eye-opened.svg?react', () => ({
  default: () => <svg />,
}));
vi.mock('@forethread/ui-components/assets/icons/file-text.svg?react', () => ({
  default: () => <svg />,
}));
vi.mock('@forethread/ui-components/assets/icons/paperclip.svg?react', () => ({
  default: () => <svg />,
}));

function stripBtn(props: Record<string, unknown>) {
  const { isLoading: _il, variant: _v, size: _s, leftIcon: _l, rightIcon: _r, ...rest } = props;
  return rest;
}

import PublicDeliveryPage from './PublicDeliveryPage';

function poResponse(overrides: Partial<DeliveryPortalPoResponse> = {}): DeliveryPortalPoResponse {
  return {
    poNumber: 'PO-2024-001',
    projectName: 'Downtown',
    vendorName: 'BuildSupply',
    deliveryLocationName: 'Yard A',
    deliveryDate: null,
    lines: [
      {
        id: 'li-1',
        lineItemRef: 'STL-6M-002',
        materialName: 'Steel Beams 6m',
        description: '12ft',
        uom: 'pcs',
        quantityOrdered: 10,
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  phone.value = false;
  mockUseQuery.mockReturnValue({
    data: poResponse(),
    isLoading: false,
    isError: false,
    error: null,
  });
  mockIdentify.mockResolvedValue({ ok: true });
  mockVerify.mockResolvedValue({ sessionToken: 'sess-abc' });
  mockSubmit.mockResolvedValue({ deliveryReportId: 'd-1', reportNumber: 'DR-1' });
  mockFinalize.mockResolvedValue({ deliveryReportId: 'd-1', reportNumber: 'DR-1' });
});

describe('PublicDeliveryPage', () => {
  it('renders the identify step first', () => {
    render(<PublicDeliveryPage />);
    expect(screen.getByText('portal.identify.title')).toBeInTheDocument();
    expect(screen.getByTestId('portal-identify-submit')).toBeInTheDocument();
  });

  it('validates name + email before sending the access code', async () => {
    render(<PublicDeliveryPage />);
    fireEvent.click(screen.getByTestId('portal-identify-submit'));
    // Invalid → identify not called, still on identify step.
    await waitFor(() =>
      expect(screen.getByText('portal.identify.nameRequired')).toBeInTheDocument(),
    );
    expect(mockIdentify).not.toHaveBeenCalled();
  });

  it('identify → code → form → submitted happy path', async () => {
    render(<PublicDeliveryPage />);

    // Step 1: identify
    fireEvent.change(screen.getByTestId('portal-identify-name'), {
      target: { value: 'Alex Johnson' },
    });
    fireEvent.change(screen.getByTestId('portal-identify-email'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.click(screen.getByTestId('portal-identify-submit'));

    await waitFor(() =>
      expect(mockIdentify).toHaveBeenCalledWith('tok-123', {
        name: 'Alex Johnson',
        email: 'alex@example.com',
      }),
    );

    // Step 2: enter the 6-digit code
    await screen.findByText('portal.code.title');
    for (let i = 0; i < 6; i++) {
      fireEvent.change(screen.getByTestId(`portal-code-digit-${i}`), { target: { value: '1' } });
    }
    fireEvent.click(screen.getByTestId('portal-code-verify'));

    await waitFor(() =>
      expect(mockVerify).toHaveBeenCalledWith('tok-123', {
        email: 'alex@example.com',
        code: '111111',
      }),
    );

    // Step 3: report form — submit straight away (line defaults to delivered)
    await screen.findByTestId('portal-submit');
    expect(screen.getByText('Steel Beams 6m')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('portal-submit'));

    await waitFor(() => expect(mockSubmit).toHaveBeenCalled());
    expect(mockSubmit).toHaveBeenCalledWith(
      'sess-abc',
      expect.objectContaining({
        lines: [
          expect.objectContaining({
            poLineItemId: 'li-1',
            quantityReceived: 10,
            outcome: 'DELIVERED',
          }),
        ],
      }),
    );
    await waitFor(() => expect(mockFinalize).toHaveBeenCalledWith('sess-abc'));

    // Step 4: submitted summary
    await screen.findByText('portal.submitted.title');
    expect(screen.getByTestId('portal-summary-delivered')).toHaveTextContent('1');
  });

  it('puts Submit in the fixed bottom bar on phones (FOR-380)', async () => {
    phone.value = true;
    render(<PublicDeliveryPage />);
    fireEvent.change(screen.getByTestId('portal-identify-name'), {
      target: { value: 'Alex Johnson' },
    });
    fireEvent.change(screen.getByTestId('portal-identify-email'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.click(screen.getByTestId('portal-identify-submit'));
    await screen.findByText('portal.code.title');
    for (let i = 0; i < 6; i++) {
      fireEvent.change(screen.getByTestId(`portal-code-digit-${i}`), { target: { value: '1' } });
    }
    fireEvent.click(screen.getByTestId('portal-code-verify'));
    const submit = await screen.findByTestId('portal-submit');
    expect(screen.getByTestId('mobile-action-bar')).toContainElement(submit);
  });

  it('"Change email" returns to the identify step', async () => {
    render(<PublicDeliveryPage />);
    fireEvent.change(screen.getByTestId('portal-identify-name'), { target: { value: 'Alex' } });
    fireEvent.change(screen.getByTestId('portal-identify-email'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.click(screen.getByTestId('portal-identify-submit'));

    await screen.findByText('portal.code.title');
    fireEvent.click(screen.getByTestId('portal-code-change-email'));
    expect(screen.getByText('portal.identify.title')).toBeInTheDocument();
  });

  it('shows an invalid-code error and stays on the code step when verify fails', async () => {
    mockVerify.mockRejectedValueOnce(new Error('bad'));
    render(<PublicDeliveryPage />);
    fireEvent.change(screen.getByTestId('portal-identify-name'), { target: { value: 'Alex' } });
    fireEvent.change(screen.getByTestId('portal-identify-email'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.click(screen.getByTestId('portal-identify-submit'));

    await screen.findByText('portal.code.title');
    for (let i = 0; i < 6; i++) {
      fireEvent.change(screen.getByTestId(`portal-code-digit-${i}`), { target: { value: '9' } });
    }
    fireEvent.click(screen.getByTestId('portal-code-verify'));

    await screen.findByText('portal.code.invalid');
    expect(screen.getByText('portal.code.title')).toBeInTheDocument();
  });

  it('reflects a per-line status change in the submitted payload + summary', async () => {
    render(<PublicDeliveryPage />);
    fireEvent.change(screen.getByTestId('portal-identify-name'), { target: { value: 'Alex' } });
    fireEvent.change(screen.getByTestId('portal-identify-email'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.click(screen.getByTestId('portal-identify-submit'));

    await screen.findByText('portal.code.title');
    for (let i = 0; i < 6; i++) {
      fireEvent.change(screen.getByTestId(`portal-code-digit-${i}`), { target: { value: '1' } });
    }
    fireEvent.click(screen.getByTestId('portal-code-verify'));

    await screen.findByTestId('portal-submit');
    // Flip the line to REJECTED via the stubbed child.
    fireEvent.click(screen.getByText('reject-li-1'));
    fireEvent.click(screen.getByTestId('portal-submit'));

    await waitFor(() => expect(mockSubmit).toHaveBeenCalled());
    expect(mockSubmit).toHaveBeenCalledWith(
      'sess-abc',
      expect.objectContaining({
        lines: [
          expect.objectContaining({
            poLineItemId: 'li-1',
            quantityReceived: 0,
            outcome: 'REJECTED',
          }),
        ],
      }),
    );
    await screen.findByText('portal.submitted.title');
    expect(screen.getByTestId('portal-summary-rejected')).toHaveTextContent('1');
  });

  it('"View PO" opens a read-only PO details sheet built from the loaded PO (no navigation)', async () => {
    render(<PublicDeliveryPage />);
    fireEvent.change(screen.getByTestId('portal-identify-name'), { target: { value: 'Alex' } });
    fireEvent.change(screen.getByTestId('portal-identify-email'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.click(screen.getByTestId('portal-identify-submit'));

    await screen.findByText('portal.code.title');
    for (let i = 0; i < 6; i++) {
      fireEvent.change(screen.getByTestId(`portal-code-digit-${i}`), { target: { value: '1' } });
    }
    fireEvent.click(screen.getByTestId('portal-code-verify'));

    await screen.findByTestId('portal-submit');
    // No sheet yet.
    expect(screen.queryByTestId('portal-po-details')).not.toBeInTheDocument();

    // Opening "View PO" reveals the already-loaded PO data inline — it must NOT
    // be an anchor to /po/:token (that route needs a PO_VIEW token, not the
    // DELIVERY_SUBMIT QR token, so it would 403).
    const viewPo = screen.getByTestId('portal-view-po');
    expect(viewPo.tagName).toBe('BUTTON');
    fireEvent.click(viewPo);

    const sheet = await screen.findByTestId('portal-po-details');
    expect(sheet).toHaveTextContent('PO-2024-001');
    // The default line has no catalogue image, so no thumbnail (FOR-402).
    expect(within(sheet).queryByTestId('material-image-thumb')).not.toBeInTheDocument();
    expect(sheet).toHaveTextContent('Downtown');
    expect(sheet).toHaveTextContent('BuildSupply');

    // Closing dismisses it.
    fireEvent.click(screen.getByTestId('portal-po-details-close'));
    expect(screen.queryByTestId('portal-po-details')).not.toBeInTheDocument();
  });

  it('shows catalogue images in the PO details sheet (FOR-402)', async () => {
    const base = poResponse();
    mockUseQuery.mockReturnValue({
      data: poResponse({
        lines: [{ ...base.lines[0], imageUrl: 'https://cdn.example/steel-beams.png' }],
      }),
      isLoading: false,
      isError: false,
      error: null,
    });
    render(<PublicDeliveryPage />);
    fireEvent.change(screen.getByTestId('portal-identify-name'), { target: { value: 'Alex' } });
    fireEvent.change(screen.getByTestId('portal-identify-email'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.click(screen.getByTestId('portal-identify-submit'));
    await screen.findByText('portal.code.title');
    for (let i = 0; i < 6; i++) {
      fireEvent.change(screen.getByTestId(`portal-code-digit-${i}`), { target: { value: '1' } });
    }
    fireEvent.click(screen.getByTestId('portal-code-verify'));
    await screen.findByTestId('portal-submit');
    fireEvent.click(screen.getByTestId('portal-view-po'));

    const sheet = await screen.findByTestId('portal-po-details');
    expect(within(sheet).getByRole('img', { name: 'Steel Beams 6m' })).toHaveAttribute(
      'src',
      'https://cdn.example/steel-beams.png',
    );

    // Display only: the submitted report carries no imageUrl.
    fireEvent.click(screen.getByTestId('portal-po-details-close'));
    fireEvent.click(screen.getByTestId('portal-submit'));
    await waitFor(() => expect(mockSubmit).toHaveBeenCalled());
    expect(JSON.stringify(mockSubmit.mock.calls[0])).not.toContain('imageUrl');
  });

  it('renders the locked-link error on a 429 (FOR-386)', () => {
    mockUseQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: new MockApiRequestError('Too many attempts', 429),
    });
    render(<PublicDeliveryPage />);
    expect(screen.getByText('portal.lockedToken')).toBeInTheDocument();
  });

  it('verifies with the same trimmed email it identified with (FOR-386)', async () => {
    render(<PublicDeliveryPage />);
    fireEvent.change(screen.getByTestId('portal-identify-name'), { target: { value: 'Alex' } });
    fireEvent.change(screen.getByTestId('portal-identify-email'), {
      target: { value: 'alex@example.com ' },
    });
    fireEvent.click(screen.getByTestId('portal-identify-submit'));

    await screen.findByText('portal.code.title');
    for (let i = 0; i < 6; i++) {
      fireEvent.change(screen.getByTestId(`portal-code-digit-${i}`), { target: { value: '1' } });
    }
    fireEvent.click(screen.getByTestId('portal-code-verify'));

    await waitFor(() =>
      expect(mockVerify).toHaveBeenCalledWith('tok-123', {
        email: 'alex@example.com',
        code: '111111',
      }),
    );
  });

  it("shows the server's reason when the submit is rejected (FOR-386)", async () => {
    mockSubmit.mockRejectedValueOnce(
      new MockApiRequestError('A delivery cannot be recorded for a PO in status DRAFT.', 400),
    );
    render(<PublicDeliveryPage />);
    fireEvent.change(screen.getByTestId('portal-identify-name'), { target: { value: 'Alex' } });
    fireEvent.change(screen.getByTestId('portal-identify-email'), {
      target: { value: 'alex@example.com' },
    });
    fireEvent.click(screen.getByTestId('portal-identify-submit'));
    await screen.findByText('portal.code.title');
    for (let i = 0; i < 6; i++) {
      fireEvent.change(screen.getByTestId(`portal-code-digit-${i}`), { target: { value: '1' } });
    }
    fireEvent.click(screen.getByTestId('portal-code-verify'));
    fireEvent.click(await screen.findByTestId('portal-submit'));

    await waitFor(() =>
      expect(notify.error).toHaveBeenCalledWith(
        'A delivery cannot be recorded for a PO in status DRAFT.',
      ),
    );
    expect(mockFinalize).not.toHaveBeenCalled();
  });

  describe('no connection (FOR-425)', () => {
    const networkError = () => new MockApiRequestError('Network error', 0);

    async function goToForm() {
      fireEvent.change(screen.getByTestId('portal-identify-name'), { target: { value: 'Alex' } });
      fireEvent.change(screen.getByTestId('portal-identify-email'), {
        target: { value: 'alex@example.com' },
      });
      fireEvent.click(screen.getByTestId('portal-identify-submit'));
      await screen.findByText('portal.code.title');
      for (let i = 0; i < 6; i++) {
        fireEvent.change(screen.getByTestId(`portal-code-digit-${i}`), {
          target: { value: '1' },
        });
      }
      fireEvent.click(screen.getByTestId('portal-code-verify'));
      return screen.findByTestId('portal-submit');
    }

    function setOnline(value: boolean) {
      Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => value });
    }

    beforeEach(() => {
      localStorage.clear();
      setOnline(true);
    });

    it('says a connection is needed (not "invalid link") when the PO cannot load, and retries', () => {
      const refetch = vi.fn();
      mockUseQuery.mockReturnValue({
        data: undefined,
        isLoading: false,
        isError: true,
        error: networkError(),
        refetch,
      });
      render(<PublicDeliveryPage />);

      expect(screen.getByText('portal.offline.openTitle')).toBeInTheDocument();
      expect(screen.queryByText('portal.invalidToken')).not.toBeInTheDocument();
      fireEvent.click(screen.getByTestId('portal-retry'));
      expect(refetch).toHaveBeenCalled();
    });

    it('remembers an opened PO for the home-screen app', () => {
      render(<PublicDeliveryPage />);
      expect(JSON.parse(localStorage.getItem('forethread.delivery.recent') ?? '[]')).toEqual([
        expect.objectContaining({ token: 'tok-123', poNumber: 'PO-2024-001' }),
      ]);
    });

    it('shows the offline notice while the phone is offline', () => {
      setOnline(false);
      render(<PublicDeliveryPage />);
      expect(screen.getByTestId('delivery-offline-notice')).toBeInTheDocument();
    });

    it('says the code was not sent when identify has no connection', async () => {
      mockIdentify.mockRejectedValueOnce(networkError());
      render(<PublicDeliveryPage />);
      fireEvent.change(screen.getByTestId('portal-identify-name'), { target: { value: 'Alex' } });
      fireEvent.change(screen.getByTestId('portal-identify-email'), {
        target: { value: 'alex@example.com' },
      });
      fireEvent.click(screen.getByTestId('portal-identify-submit'));

      expect(await screen.findByText('portal.offline.sendCode')).toBeInTheDocument();
      expect(notify.error).not.toHaveBeenCalled();
      expect(screen.getByTestId('portal-identify-name')).toHaveValue('Alex');
    });

    it('keeps the code and does not call it incorrect when verify has no connection', async () => {
      mockVerify.mockRejectedValueOnce(networkError());
      render(<PublicDeliveryPage />);
      fireEvent.change(screen.getByTestId('portal-identify-name'), { target: { value: 'Alex' } });
      fireEvent.change(screen.getByTestId('portal-identify-email'), {
        target: { value: 'alex@example.com' },
      });
      fireEvent.click(screen.getByTestId('portal-identify-submit'));
      await screen.findByText('portal.code.title');
      for (let i = 0; i < 6; i++) {
        fireEvent.change(screen.getByTestId(`portal-code-digit-${i}`), { target: { value: '4' } });
      }
      fireEvent.click(screen.getByTestId('portal-code-verify'));

      expect(await screen.findByText('portal.offline.verify')).toBeInTheDocument();
      expect(screen.queryByText('portal.code.invalid')).not.toBeInTheDocument();
      expect(screen.getByTestId('portal-code-digit-0')).toHaveValue('4');
    });

    it('does not send while offline and keeps what was entered', async () => {
      render(<PublicDeliveryPage />);
      await goToForm();
      fireEvent.change(screen.getByTestId('portal-overall-notes'), {
        target: { value: 'Gate 2' },
      });
      fireEvent.click(screen.getByText('reject-li-1'));

      setOnline(false);
      act(() => {
        window.dispatchEvent(new Event('offline'));
      });
      fireEvent.click(screen.getByTestId('portal-submit'));

      expect(await screen.findByText('portal.offline.submit')).toBeInTheDocument();
      expect(mockSubmit).not.toHaveBeenCalled();
      expect(screen.getByTestId('portal-overall-notes')).toHaveValue('Gate 2');

      // Back online: the same entries go out.
      setOnline(true);
      act(() => {
        window.dispatchEvent(new Event('online'));
      });
      fireEvent.click(screen.getByTestId('portal-submit'));
      await waitFor(() =>
        expect(mockSubmit).toHaveBeenCalledWith(
          'sess-abc',
          expect.objectContaining({
            overallNotes: 'Gate 2',
            lines: [expect.objectContaining({ outcome: 'REJECTED' })],
          }),
        ),
      );
      await screen.findByText('portal.submitted.title');
    });

    it('keeps the entries when the submit fails for lack of a connection', async () => {
      mockSubmit.mockRejectedValueOnce(networkError());
      render(<PublicDeliveryPage />);
      await goToForm();
      fireEvent.change(screen.getByTestId('portal-overall-notes'), {
        target: { value: 'Gate 2' },
      });
      fireEvent.click(screen.getByTestId('portal-submit'));

      expect(await screen.findByText('portal.offline.submit')).toBeInTheDocument();
      expect(screen.getByTestId('portal-overall-notes')).toHaveValue('Gate 2');
      expect(mockFinalize).not.toHaveBeenCalled();
    });

    it('does not create a second report when the connection dropped after the report was saved', async () => {
      mockFinalize.mockRejectedValueOnce(networkError());
      render(<PublicDeliveryPage />);
      await goToForm();
      fireEvent.click(screen.getByTestId('portal-submit'));

      expect(await screen.findByText('portal.offline.submitPartly')).toBeInTheDocument();
      expect(mockSubmit).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId('portal-submit'));
      await screen.findByText('portal.submitted.title');
      expect(mockSubmit).toHaveBeenCalledTimes(1);
      expect(mockFinalize).toHaveBeenCalledTimes(2);
    });
  });

  it('renders the expired-token error on a 403', () => {
    mockUseQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { response: { status: 403 } },
    });
    render(<PublicDeliveryPage />);
    expect(screen.getByText('portal.expiredToken')).toBeInTheDocument();
  });
});
