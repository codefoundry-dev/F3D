import { UserRole } from '@forethread/shared-types/client';
import { lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';

import { RoleSwitch } from '@/shared/role';

const BuyerPurchaseOrderDetailPage = lazyWithReload(
  () => import('./buyer/pages/PurchaseOrderDetailPage'),
);
const VendorPurchaseOrderDetailPage = lazyWithReload(
  () => import('./vendor/pages/PurchaseOrderDetailPage'),
);

export default function PurchaseOrderDetailRoleSwitch() {
  return (
    <Suspense fallback={null}>
      <RoleSwitch
        byRole={{
          [UserRole.COMPANY_ADMIN]: <BuyerPurchaseOrderDetailPage />,
          [UserRole.PROCUREMENT_OFFICER]: <BuyerPurchaseOrderDetailPage />,
          [UserRole.VENDOR]: <VendorPurchaseOrderDetailPage />,
        }}
      />
    </Suspense>
  );
}
