import { UserRole } from '@forethread/shared-types/client';
import { lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';

import { RoleSwitch } from '@/shared/role';

const SuperAdminUserListPage = lazyWithReload(() => import('./super-admin/ui/UserListPage'));
const CompanyAdminUserListPage = lazyWithReload(() => import('./company-admin/ui/UserListPage'));
const VendorUserListPage = lazyWithReload(() => import('./vendor/ui/VendorUserListPage'));

export default function UserListRoleSwitch() {
  return (
    <Suspense fallback={null}>
      <RoleSwitch
        byRole={{
          [UserRole.SUPER_ADMIN]: <SuperAdminUserListPage />,
          [UserRole.COMPANY_ADMIN]: <CompanyAdminUserListPage />,
          [UserRole.VENDOR]: <VendorUserListPage />,
        }}
      />
    </Suspense>
  );
}
