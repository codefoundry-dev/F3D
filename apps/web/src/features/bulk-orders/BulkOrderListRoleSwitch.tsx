import { UserRole } from '@forethread/shared-types/client';
import { lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';

import { RoleSwitch } from '@/shared/role';

const BuyerBulkOrderListPage = lazyWithReload(() => import('./buyer/pages/BulkOrderListPage'));
const VendorBulkOrderListPage = lazyWithReload(() => import('./vendor/pages/BulkOrderListPage'));

export default function BulkOrderListRoleSwitch() {
  return (
    <Suspense fallback={null}>
      <RoleSwitch
        byRole={{
          [UserRole.COMPANY_ADMIN]: <BuyerBulkOrderListPage />,
          [UserRole.PROCUREMENT_OFFICER]: <BuyerBulkOrderListPage />,
          [UserRole.VENDOR]: <VendorBulkOrderListPage />,
        }}
      />
    </Suspense>
  );
}
