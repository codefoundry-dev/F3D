import { UserRole } from '@forethread/shared-types/client';
import { lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';

import { RoleSwitch } from '@/shared/role';

const BuyerBulkOrderReviewChangePage = lazyWithReload(
  () => import('./buyer/pages/BulkOrderReviewChangePage'),
);
const VendorBulkOrderReviewChangePage = lazyWithReload(
  () => import('./vendor/pages/BulkOrderReviewChangePage'),
);

export default function BulkOrderReviewChangeRoleSwitch() {
  return (
    <Suspense fallback={null}>
      <RoleSwitch
        byRole={{
          [UserRole.COMPANY_ADMIN]: <BuyerBulkOrderReviewChangePage />,
          [UserRole.PROCUREMENT_OFFICER]: <BuyerBulkOrderReviewChangePage />,
          [UserRole.VENDOR]: <VendorBulkOrderReviewChangePage />,
        }}
      />
    </Suspense>
  );
}
