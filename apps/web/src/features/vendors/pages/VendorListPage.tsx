import { VendorListPage as SharedVendorListPage } from '@forethread/vendor-shared';
import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/route-config';
import { usePermissions } from '@/shared/role/usePermissions';

/** The vendor list, with the supplier list import for those who may use it (FOR-419). */
export default function VendorListPage() {
  const navigate = useNavigate();
  const { has } = usePermissions();

  return (
    <SharedVendorListPage
      onImportSuppliers={
        has('vendor.import') ? () => void navigate(ROUTES.vendorImport) : undefined
      }
    />
  );
}
