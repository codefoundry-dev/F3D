import { UserRole } from '@forethread/shared-types/client';
import { lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';

import { RoleSwitch } from '@/shared/role';

const BuyerBulkOrderDetailPage = lazyWithReload(() => import('./buyer/pages/BulkOrderDetailPage'));
const VendorBulkOrderDetailPage = lazyWithReload(
  () => import('./vendor/pages/BulkOrderDetailPage'),
);

export default function BulkOrderDetailRoleSwitch() {
  return (
    <Suspense fallback={null}>
      <RoleSwitch
        byRole={{
          [UserRole.COMPANY_ADMIN]: <BuyerBulkOrderDetailPage />,
          [UserRole.PROCUREMENT_OFFICER]: <BuyerBulkOrderDetailPage />,
          [UserRole.VENDOR]: <VendorBulkOrderDetailPage />,
        }}
      />
    </Suspense>
  );
}
