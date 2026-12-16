import { UserRole } from '@forethread/shared-types/client';
import { lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';

import { RoleSwitch } from '@/shared/role';

const BuyerPurchaseOrderCommsPage = lazyWithReload(
  () => import('./buyer/pages/PurchaseOrderCommsPage'),
);
const VendorPurchaseOrderCommsPage = lazyWithReload(
  () => import('./vendor/pages/PurchaseOrderCommsPage'),
);

export default function PurchaseOrderCommsRoleSwitch() {
  return (
    <Suspense fallback={null}>
      <RoleSwitch
        byRole={{
          [UserRole.COMPANY_ADMIN]: <BuyerPurchaseOrderCommsPage />,
          [UserRole.PROCUREMENT_OFFICER]: <BuyerPurchaseOrderCommsPage />,
          [UserRole.VENDOR]: <VendorPurchaseOrderCommsPage />,
        }}
      />
    </Suspense>
  );
}
