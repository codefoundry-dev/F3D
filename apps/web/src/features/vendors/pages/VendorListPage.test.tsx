const navigate = vi.fn();
vi.mock('react-router-dom', () => ({ useNavigate: () => navigate }));

vi.mock('@forethread/vendor-shared', () => ({
  VendorListPage: ({ onImportSuppliers }: { onImportSuppliers?: () => void }) => (
    <div data-testid="shared-vendor-list">
      {onImportSuppliers && (
        <button type="button" onClick={onImportSuppliers}>
          import
        </button>
      )}
    </div>
  ),
}));

const permissionSet = { current: new Set<string>() };
vi.mock('@/shared/role/usePermissions', () => ({
  usePermissions: () => ({ has: (k: string) => permissionSet.current.has(k) }),
}));

import { fireEvent, render, screen } from '@testing-library/react';

import VendorListPage from './VendorListPage';

describe('VendorListPage', () => {
  beforeEach(() => {
    navigate.mockClear();
    permissionSet.current = new Set();
  });

  it('renders the shared vendor list page', () => {
    render(<VendorListPage />);
    expect(screen.getByTestId('shared-vendor-list')).toBeInTheDocument();
  });

  it('offers no import to a user without the permission', () => {
    render(<VendorListPage />);
    expect(screen.queryByRole('button', { name: 'import' })).not.toBeInTheDocument();
  });

  it('opens the supplier list import for a user who may import', () => {
    permissionSet.current = new Set(['vendor.import']);
    render(<VendorListPage />);
    fireEvent.click(screen.getByRole('button', { name: 'import' }));
    expect(navigate).toHaveBeenCalledWith('/vendors/import');
  });
});
