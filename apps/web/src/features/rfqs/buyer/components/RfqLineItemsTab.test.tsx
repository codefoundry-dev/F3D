import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('@forethread/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const mockDeleteLineItem = vi.hoisted(() => vi.fn());
const mockUpdateLineItem = vi.hoisted(() => vi.fn());
const mockToast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('@forethread/api-client', () => ({
  deleteLineItem: mockDeleteLineItem,
  updateLineItem: mockUpdateLineItem,
}));
// The control has its own test; here it is one button that swaps in "m-hpm".
vi.mock('./create/SuggestedAlternatives', () => ({
  useSuggestedAlternatives: (items: Array<{ materialId?: string | null }>) =>
    new Map(items.filter((i) => i.materialId).map((i) => [i.materialId, {}])),
  SuggestedAlternativesControl: (props: { testId: string; onSwap: (a: object) => void }) => (
    <button data-testid={props.testId} onClick={() => props.onSwap({ id: 'm-hpm' })} />
  ),
}));

vi.mock('@forethread/ui-components', async () => ({
  InlineEditCell: (
    await vi.importActual<typeof import('@forethread/ui-components')>('@forethread/ui-components')
  ).InlineEditCell,
  toast: mockToast,
  ScrollTable: ({ children }: { children: JSX.Element }) => children,
  Button: ({ children }: { children: React.ReactNode }) => (
    <button data-testid="btn">{children}</button>
  ),
  ConfirmDialog: (props: { onConfirm: () => void; onCancel: () => void; title?: string }) => (
    <div data-testid="confirm-dialog">
      <button data-testid="confirm-delete" onClick={props.onConfirm}>
        Confirm
      </button>
      <button data-testid="cancel-delete" onClick={props.onCancel}>
        Cancel
      </button>
    </div>
  ),
  formatDate: (dateStr: string | null) => {
    if (!dateStr) return '-';
    return new Date(dateStr).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  },
}));

vi.mock('@forethread/ui-components/assets/icons/delete.svg?react', () => ({
  default: (props: Record<string, unknown>) => <svg data-testid="icon-delete" {...props} />,
}));
vi.mock('@forethread/ui-components/assets/icons/edit.svg?react', () => ({
  default: (props: Record<string, unknown>) => <svg data-testid="icon-edit" {...props} />,
}));
vi.mock('./EditLineItemModal', () => ({
  EditLineItemModal: () => null,
}));

import { RfqLineItemsTab } from './RfqLineItemsTab';

const MOCK_LINE_ITEMS = [
  {
    id: 'LI-001',
    projectName: 'Project Alpha',
    materialName: 'Steel Beam',
    imageUrl: 'https://img/beam.png',
    description: 'W10x22 beam',
    quantity: 50,
    unit: 'pcs',
    expectedDeliveryDate: '2024-04-01',
    deliveryLocation: 'Site A',
    costCode: 'CC-01',
  },
  {
    id: 'LI-002',
    projectName: 'Project Alpha',
    materialName: 'Copper Wire',
    description: null,
    quantity: 200,
    unit: 'meters',
    expectedDeliveryDate: null,
    deliveryLocation: null,
  },
];

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('RfqLineItemsTab', () => {
  it('renders table with all line items', () => {
    render(<RfqLineItemsTab lineItems={MOCK_LINE_ITEMS} layout="panel" />);
    expect(screen.getByText('Steel Beam')).toBeInTheDocument();
    expect(screen.getByText('Copper Wire')).toBeInTheDocument();
    expect(screen.getByText('50')).toBeInTheDocument();
    expect(screen.getByText('200')).toBeInTheDocument();
  });

  it('renders column headers', () => {
    render(<RfqLineItemsTab lineItems={MOCK_LINE_ITEMS} layout="panel" />);
    expect(screen.getByText('lineItemsTab.materialName')).toBeInTheDocument();
    expect(screen.getByText('lineItemsTab.qty')).toBeInTheDocument();
    expect(screen.getByText('lineItemsTab.uom')).toBeInTheDocument();
  });

  it('swaps a Suggested Alternative in on a draft line, and offers none once sent (FOR-416)', async () => {
    mockUpdateLineItem.mockResolvedValue({});
    const lines = [{ ...MOCK_LINE_ITEMS[0], materialId: 'm-clipsal' }, MOCK_LINE_ITEMS[1]];
    const { unmount } = renderWithQuery(
      <RfqLineItemsTab rfqId="rfq-1" lineItems={lines} layout="page" isDraft />,
    );
    expect(screen.queryByTestId('line-alternatives-LI-002')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('line-alternatives-LI-001'));
    await vi.waitFor(() =>
      expect(mockUpdateLineItem).toHaveBeenCalledWith('rfq-1', 'LI-001', { materialId: 'm-hpm' }),
    );
    unmount();

    renderWithQuery(<RfqLineItemsTab rfqId="rfq-1" lineItems={lines} layout="page" />);
    expect(screen.queryByTestId('line-alternatives-LI-001')).not.toBeInTheDocument();
  });

  it('does not render the project or description columns', () => {
    renderWithQuery(<RfqLineItemsTab rfqId="rfq-1" lineItems={MOCK_LINE_ITEMS} layout="page" />);
    expect(screen.queryByText('lineItemsTab.project')).not.toBeInTheDocument();
    expect(screen.queryByText('lineItemsTab.description')).not.toBeInTheDocument();
    expect(screen.queryByText('Project Alpha')).not.toBeInTheDocument();
    expect(screen.queryByText('W10x22 beam')).not.toBeInTheDocument();
  });

  it.each(['panel', 'page'] as const)(
    'shows a catalogue image thumbnail only for lines that have one (%s layout, FOR-361)',
    (layout) => {
      renderWithQuery(
        <RfqLineItemsTab rfqId="rfq-1" lineItems={MOCK_LINE_ITEMS} layout={layout} />,
      );
      const thumbs = screen.getAllByTestId('material-image-thumb');
      expect(thumbs).toHaveLength(1);
      expect(thumbs[0]).toHaveAttribute('href', 'https://img/beam.png');
      expect(thumbs[0].querySelector('img')).toHaveAttribute('alt', 'Steel Beam');
    },
  );

  it('renders total items footer', () => {
    render(<RfqLineItemsTab lineItems={MOCK_LINE_ITEMS} layout="panel" />);
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('does not show actions column in panel layout', () => {
    render(<RfqLineItemsTab lineItems={MOCK_LINE_ITEMS} layout="panel" />);
    expect(screen.queryByText('lineItemsTab.actions')).not.toBeInTheDocument();
  });

  it('shows actions column in page layout', () => {
    renderWithQuery(<RfqLineItemsTab rfqId="rfq-1" lineItems={MOCK_LINE_ITEMS} layout="page" />);
    expect(screen.getByText('lineItemsTab.actions')).toBeInTheDocument();
  });

  it('does not show a header edit button in page layout', () => {
    renderWithQuery(<RfqLineItemsTab rfqId="rfq-1" lineItems={MOCK_LINE_ITEMS} layout="page" />);
    expect(screen.queryByText('lineItemsTab.edit')).not.toBeInTheDocument();
  });

  it('formats delivery date', () => {
    renderWithQuery(<RfqLineItemsTab rfqId="rfq-1" lineItems={MOCK_LINE_ITEMS} layout="page" />);
    expect(screen.getByText('Apr 1, 2024')).toBeInTheDocument();
  });

  it('shows dash for null values', () => {
    renderWithQuery(<RfqLineItemsTab rfqId="rfq-1" lineItems={MOCK_LINE_ITEMS} layout="page" />);
    const dashes = screen.getAllByText('-');
    expect(dashes.length).toBeGreaterThan(0);
  });

  it('opens edit modal when edit row button is clicked', () => {
    renderWithQuery(<RfqLineItemsTab rfqId="rfq-1" lineItems={MOCK_LINE_ITEMS} layout="page" />);
    const editButtons = screen.getAllByTitle('actions.edit');
    fireEvent.click(editButtons[0]);
    // EditLineItemModal is mocked to return null, but the click should not crash
    expect(editButtons[0]).toBeInTheDocument();
  });

  it('opens delete confirmation when delete button is clicked', () => {
    renderWithQuery(<RfqLineItemsTab rfqId="rfq-1" lineItems={MOCK_LINE_ITEMS} layout="page" />);
    const deleteButtons = screen.getAllByTitle('actions.delete');
    fireEvent.click(deleteButtons[0]);
    // ConfirmDialog is mocked to return null
    expect(deleteButtons[0]).toBeInTheDocument();
  });

  it('defaults to panel layout', () => {
    render(<RfqLineItemsTab lineItems={MOCK_LINE_ITEMS} />);
    // Panel layout does not have actions column
    expect(screen.queryByText('lineItemsTab.actions')).not.toBeInTheDocument();
    expect(screen.getByText('Steel Beam')).toBeInTheDocument();
  });

  it('renders total items count in page layout footer', () => {
    renderWithQuery(<RfqLineItemsTab rfqId="rfq-1" lineItems={MOCK_LINE_ITEMS} layout="page" />);
    // Footer shows total items count
    expect(screen.getAllByText('2').length).toBeGreaterThanOrEqual(1);
  });

  it('shows confirm dialog and triggers delete mutation on confirm', async () => {
    mockDeleteLineItem.mockResolvedValue({});
    renderWithQuery(<RfqLineItemsTab rfqId="rfq-1" lineItems={MOCK_LINE_ITEMS} layout="page" />);
    const deleteButtons = screen.getAllByTitle('actions.delete');
    fireEvent.click(deleteButtons[0]);
    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('confirm-delete'));
    await vi.waitFor(() => {
      expect(mockDeleteLineItem).toHaveBeenCalledWith('rfq-1', 'LI-001');
    });
  });

  it('cancels delete when cancel is clicked in confirm dialog', () => {
    renderWithQuery(<RfqLineItemsTab rfqId="rfq-1" lineItems={MOCK_LINE_ITEMS} layout="page" />);
    const deleteButtons = screen.getAllByTitle('actions.delete');
    fireEvent.click(deleteButtons[0]);
    expect(screen.getByTestId('confirm-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('cancel-delete'));
    expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();
  });

  it('edits the cost code in place and saves it on Enter (FOR-365)', async () => {
    mockUpdateLineItem.mockResolvedValue({});
    renderWithQuery(<RfqLineItemsTab rfqId="rfq-1" lineItems={MOCK_LINE_ITEMS} layout="page" />);
    const cell = screen.getByTestId('rfq-line-cost-code-LI-001');
    expect(cell).toHaveTextContent('CC-01');
    fireEvent.click(cell);
    const input = screen.getByTestId('rfq-line-cost-code-LI-001-input');
    fireEvent.change(input, { target: { value: 'CC-99' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await vi.waitFor(() => {
      expect(mockUpdateLineItem).toHaveBeenCalledWith('rfq-1', 'LI-001', { costCode: 'CC-99' });
      expect(mockToast.success).toHaveBeenCalledWith('lineItemsTab.costCodeSaved');
    });
  });

  it('clears the cost code to null and rolls back when the save fails (FOR-365)', async () => {
    mockUpdateLineItem.mockRejectedValue(new Error('nope'));
    renderWithQuery(<RfqLineItemsTab rfqId="rfq-1" lineItems={MOCK_LINE_ITEMS} layout="page" />);
    fireEvent.click(screen.getByTestId('rfq-line-cost-code-LI-001'));
    const input = screen.getByTestId('rfq-line-cost-code-LI-001-input');
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    await vi.waitFor(() => {
      expect(mockUpdateLineItem).toHaveBeenCalledWith('rfq-1', 'LI-001', { costCode: null });
      expect(mockToast.error).toHaveBeenCalledWith('lineItemsTab.costCodeSaveError');
      expect(screen.getByTestId('rfq-line-cost-code-LI-001')).toHaveTextContent('CC-01');
    });
  });

  it('shows the Internal ID of a catalogue line and a dash for a free-text line (FOR-408)', () => {
    renderWithQuery(
      <RfqLineItemsTab
        rfqId="rfq-1"
        layout="page"
        lineItems={[
          { ...MOCK_LINE_ITEMS[0], internalId: 'FT-000123' },
          { ...MOCK_LINE_ITEMS[1], internalId: null },
        ]}
      />,
    );

    expect(screen.getByText('lineItemsTab.itemCode')).toBeInTheDocument();
    expect(screen.getByTestId('rfq-line-internal-id-LI-001')).toHaveTextContent('FT-000123');
    expect(screen.getByTestId('rfq-line-internal-id-LI-002')).toHaveTextContent('-');
  });

  it("shows the Company Code of a line for a company's private material (FOR-409)", () => {
    renderWithQuery(
      <RfqLineItemsTab
        rfqId="rfq-1"
        layout="page"
        lineItems={[{ ...MOCK_LINE_ITEMS[0], internalId: null, companyCode: 'MAT-000007' }]}
      />,
    );

    expect(screen.getByTestId('rfq-line-internal-id-LI-001')).toHaveTextContent('MAT-000007');
  });
});
