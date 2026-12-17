import { UserRole } from '@forethread/shared-types/client';
import { lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';

import { RoleSwitch } from '@/shared/role';

const BuyerRfqDetailPage = lazyWithReload(() => import('./buyer/pages/RfqDetailPage'));
const VendorRfqDetailPage = lazyWithReload(() => import('./vendor/pages/RfqDetailPage'));

export default function RfqDetailRoleSwitch() {
  return (
    <Suspense fallback={null}>
      <RoleSwitch
        byRole={{
          [UserRole.COMPANY_ADMIN]: <BuyerRfqDetailPage />,
          [UserRole.PROCUREMENT_OFFICER]: <BuyerRfqDetailPage />,
          [UserRole.VENDOR]: <VendorRfqDetailPage />,
        }}
      />
    </Suspense>
  );
}
