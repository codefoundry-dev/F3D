import { UserRole } from '@forethread/shared-types/client';
import { lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';

import { RoleSwitch } from '@/shared/role';

const BuyerCompanyProfilePage = lazyWithReload(() => import('./buyer/pages/CompanyProfilePage'));
const VendorCompanyProfilePage = lazyWithReload(() => import('./vendor/pages/CompanyProfilePage'));

export default function CompanyProfileRoleSwitch() {
  return (
    <Suspense fallback={null}>
      <RoleSwitch
        byRole={{
          [UserRole.COMPANY_ADMIN]: <BuyerCompanyProfilePage />,
          [UserRole.VENDOR]: <VendorCompanyProfilePage />,
        }}
      />
    </Suspense>
  );
}
