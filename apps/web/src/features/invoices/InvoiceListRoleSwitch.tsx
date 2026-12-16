import { UserRole } from '@forethread/shared-types/client';
import { lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';

import { RoleSwitch } from '@/shared/role';

const BuyerInvoiceListPage = lazyWithReload(() => import('./buyer/pages/InvoiceListPage'));
const FinanceInvoiceListPage = lazyWithReload(() => import('./finance/pages/InvoiceListPage'));

export default function InvoiceListRoleSwitch() {
  return (
    <Suspense fallback={null}>
      <RoleSwitch
        byRole={{
          [UserRole.COMPANY_ADMIN]: <BuyerInvoiceListPage />,
          [UserRole.PROCUREMENT_OFFICER]: <BuyerInvoiceListPage />,
          [UserRole.FINANCIAL_OFFICER]: <FinanceInvoiceListPage />,
        }}
      />
    </Suspense>
  );
}
