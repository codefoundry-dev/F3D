import { UserRole } from '@forethread/shared-types/client';
import { lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';

import { RoleSwitch } from '@/shared/role';

const BuyerPurchaseOrderListPage = lazyWithReload(
  () => import('./buyer/pages/PurchaseOrderListPage'),
);
const VendorPurchaseOrderListPage = lazyWithReload(
  () => import('./vendor/pages/PurchaseOrderListPage'),
);

export default function PurchaseOrderListRoleSwitch() {
  return (
    <Suspense fallback={null}>
      <RoleSwitch
        byRole={{
          [UserRole.COMPANY_ADMIN]: <BuyerPurchaseOrderListPage />,
          [UserRole.PROCUREMENT_OFFICER]: <BuyerPurchaseOrderListPage />,
          [UserRole.VENDOR]: <VendorPurchaseOrderListPage />,
        }}
      />
    </Suspense>
  );
}
