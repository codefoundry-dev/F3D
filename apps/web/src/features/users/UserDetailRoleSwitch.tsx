import { UserRole } from '@forethread/shared-types/client';
import { lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';

import { RoleSwitch } from '@/shared/role';

const SuperAdminUserDetailPage = lazyWithReload(() => import('./super-admin/ui/UserDetailPage'));
const CompanyAdminUserDetailPage = lazyWithReload(
  () => import('./company-admin/ui/UserDetailPage'),
);
const VendorUserDetailPage = lazyWithReload(() => import('./vendor/ui/VendorUserDetailPage'));

export default function UserDetailRoleSwitch() {
  return (
    <Suspense fallback={null}>
      <RoleSwitch
        byRole={{
          [UserRole.SUPER_ADMIN]: <SuperAdminUserDetailPage />,
          [UserRole.COMPANY_ADMIN]: <CompanyAdminUserDetailPage />,
          [UserRole.VENDOR]: <VendorUserDetailPage />,
        }}
      />
    </Suspense>
  );
}
