import { UserRole } from '@forethread/shared-types/client';
import { lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';

import { RoleSwitch } from '@/shared/role';

const BuyerRfqListPage = lazyWithReload(() => import('./buyer/pages/RfqListPage'));
const VendorRfqListPage = lazyWithReload(() => import('./vendor/pages/RfqListPage'));

export default function RfqListRoleSwitch() {
  return (
    <Suspense fallback={null}>
      <RoleSwitch
        byRole={{
          [UserRole.COMPANY_ADMIN]: <BuyerRfqListPage />,
          [UserRole.PROCUREMENT_OFFICER]: <BuyerRfqListPage />,
          [UserRole.VENDOR]: <VendorRfqListPage />,
        }}
      />
    </Suspense>
  );
}
