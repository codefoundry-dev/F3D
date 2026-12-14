import type { VendorBranch, VendorRepresentative } from '@forethread/api-client';

const mockSave = vi.hoisted(() => vi.fn());
const mockDelete = vi.hoisted(() => vi.fn());
const mockUseBranches = vi.hoisted(() => vi.fn());

vi.mock('../services/vendors.service', () => ({
  useVendorBranches: mockUseBranches,
  useSaveVendorBranch: () => ({ mutate: mockSave, isPending: false }),
  useDeleteVendorBranch: () => ({ mutate: mockDelete, isPending: false }),
}));

vi.mock('../hooks/useAddressSearch', () => ({ useAddressSearch: () => vi.fn() }));

vi.mock('@forethread/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@forethread/ui-components', () => ({
  Spinner: () => <div data-testid="spinner" />,
  Alert: ({ children }: { children?: React.ReactNode }) => <div role="alert">{children}</div>,
  Button: ({
    children,
    onClick,
    type,
    'aria-label': ariaLabel,
  }: {
    children?: React.ReactNode;
    onClick?: () => void;
    type?: 'button' | 'submit';
    'aria-label'?: string;
  }) => (
    <button type={type ?? 'button'} onClick={onClick} aria-label={ariaLabel}>
      {children}
    </button>
  ),
  FormField: ({
    label,
    error,
    children,
  }: {
    label?: React.ReactNode;
    error?: string;
    children?: React.ReactNode;
  }) => (
    <div>
      {label}
      {children}
      {error && <span>{error}</span>}
    </div>
  ),
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  AddressInput: ({ value, onChange }: { value?: string; onChange?: (val: string) => void }) => (
    <input
      data-testid="branch-address"
      value={value ?? ''}
      onChange={(e) => onChange?.(e.target.value)}
    />
  ),
  Checkbox: ({
    checked,
    onChange,
    label,
  }: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    label?: string;
  }) => (
    <label>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  ),
  GridModal: ({
    title,
    children,
    actions,
    onSubmit,
  }: {
    title?: React.ReactNode;
    children?: React.ReactNode;
    actions?: React.ReactNode;
    onSubmit?: React.FormEventHandler<HTMLFormElement>;
  }) => (
    <form onSubmit={onSubmit} aria-label="branch-form">
      <h2>{title}</h2>
      {children}
      {actions}
    </form>
  ),
  ConfirmDialog: ({ onConfirm, confirmLabel }: { onConfirm: () => void; confirmLabel: string }) => (
    <button onClick={onConfirm}>{confirmLabel}</button>
  ),
}));

const SvgStub = vi.hoisted(() => () => null);
vi.mock('@forethread/ui-components/assets/icons/delete.svg?react', () => ({ default: SvgStub }));
vi.mock('@forethread/ui-components/assets/icons/edit-without-line.svg?react', () => ({
  default: SvgStub,
}));
vi.mock('@forethread/ui-components/assets/icons/plus.svg?react', () => ({ default: SvgStub }));
vi.mock('@forethread/ui-components/assets/icons/location.svg?react', () => ({ default: SvgStub }));

import { fireEvent, render, screen } from '@testing-library/react';

import { VendorBranchesSection } from './VendorBranchesSection';

const reps: VendorRepresentative[] = [
  {
    id: 'rep-1',
    name: 'Jo Counter',
    email: 'jo@v.com',
    phone: null,
    position: '',
    department: null,
  },
  {
    id: 'rep-2',
    name: 'Gone Rep',
    email: 'gone@v.com',
    phone: null,
    position: '',
    department: null,
    status: 'INACTIVE',
  },
];

const branch: VendorBranch = {
  id: 'b-1',
  name: 'Brisbane',
  code: 'BNE',
  address: '1 Queen St',
  region: 'QLD',
  bankAccountName: 'VendorCo Brisbane',
  bankBsb: '064-000',
  bankAccountNumber: '12345678',
  contacts: [
    {
      id: 'rep-1',
      name: 'Jo Counter',
      email: 'jo@v.com',
      phone: null,
      position: null,
      status: 'INVITED',
    },
  ],
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
};

const renderSection = (canManage = true) =>
  render(<VendorBranchesSection vendorId="v-1" representatives={reps} canManage={canManage} />);

const type = (testId: string, value: string) =>
  fireEvent.change(screen.getByTestId(testId), { target: { value } });

describe('VendorBranchesSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUseBranches.mockReturnValue({ data: [branch], isLoading: false, isError: false });
  });

  it('lists a branch with its code, contacts and payment details', () => {
    renderSection();
    expect(screen.getByText('Brisbane')).toBeInTheDocument();
    expect(screen.getByText('BNE')).toBeInTheDocument();
    expect(screen.getByText('Jo Counter')).toBeInTheDocument();
    expect(screen.getByText(/064-000/)).toBeInTheDocument();
  });

  it('says so when the vendor has no branches', () => {
    mockUseBranches.mockReturnValue({ data: [], isLoading: false, isError: false });
    renderSection();
    expect(screen.getByText('branches.empty')).toBeInTheDocument();
  });

  it('offers no add, edit or remove to a user who can only read', () => {
    renderSection(false);
    expect(screen.queryByText('branches.add')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('branches.edit')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('branches.remove')).not.toBeInTheDocument();
  });

  it('will not save a branch without a name, code and address', () => {
    renderSection();
    fireEvent.click(screen.getByText('branches.add'));
    fireEvent.submit(screen.getByRole('form', { name: 'branch-form' }));

    expect(screen.getByText('branches.modal.nameRequired')).toBeInTheDocument();
    expect(screen.getByText('branches.modal.codeRequired')).toBeInTheDocument();
    expect(screen.getByText('branches.modal.addressRequired')).toBeInTheDocument();
    expect(mockSave).not.toHaveBeenCalled();
  });

  it('adds a branch with the chosen rep; a deactivated rep is not offered', () => {
    renderSection();
    fireEvent.click(screen.getByText('branches.add'));

    expect(screen.queryByText(/Gone Rep/)).not.toBeInTheDocument();

    type('branch-name', ' Sydney ');
    type('branch-code', 'SYD');
    type('branch-address', '2 George St');
    fireEvent.click(screen.getByLabelText(/Jo Counter/));
    fireEvent.submit(screen.getByRole('form', { name: 'branch-form' }));

    expect(mockSave).toHaveBeenCalledWith(
      {
        vendorId: 'v-1',
        branchId: undefined,
        input: {
          name: 'Sydney',
          code: 'SYD',
          address: '2 George St',
          region: undefined,
          bankAccountName: undefined,
          bankBsb: undefined,
          bankAccountNumber: undefined,
          contactIds: ['rep-1'],
        },
      },
      expect.anything(),
    );
  });

  it('edits a branch starting from its saved values', () => {
    renderSection();
    fireEvent.click(screen.getByLabelText('branches.edit'));

    expect(screen.getByTestId('branch-code')).toHaveValue('BNE');
    type('branch-account-number', '87654321');
    fireEvent.submit(screen.getByRole('form', { name: 'branch-form' }));

    const [saved] = mockSave.mock.calls[0];
    expect(saved.branchId).toBe('b-1');
    expect(saved.input).toMatchObject({
      name: 'Brisbane',
      bankAccountNumber: '87654321',
      contactIds: ['rep-1'],
    });
  });

  it('puts a duplicate code on the code field', () => {
    mockSave.mockImplementation((_vars, opts: { onError: (e: unknown) => void }) =>
      opts.onError({ statusCode: 409 }),
    );
    renderSection();
    fireEvent.click(screen.getByLabelText('branches.edit'));
    fireEvent.submit(screen.getByRole('form', { name: 'branch-form' }));

    expect(screen.getByText('branches.modal.codeInUse')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('removes a branch after confirmation', () => {
    renderSection();
    fireEvent.click(screen.getByLabelText('branches.remove'));
    fireEvent.click(screen.getByText('branches.removeConfirm.confirm'));

    expect(mockDelete).toHaveBeenCalledWith({ vendorId: 'v-1', branchId: 'b-1' });
  });
});
