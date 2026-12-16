import { UserRole } from '@forethread/shared-types/client';
import { lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';

import { RoleSwitch } from '@/shared/role';

const BuyerInvoiceDetailPage = lazyWithReload(() => import('./buyer/pages/InvoiceDetailPage'));
const FinanceInvoiceDetailPage = lazyWithReload(() => import('./finance/pages/InvoiceDetailPage'));
const VendorInvoiceDetailPage = lazyWithReload(() => import('./vendor/pages/InvoiceDetailPage'));

export default function InvoiceDetailRoleSwitch() {
  return (
    <Suspense fallback={null}>
      <RoleSwitch
        byRole={{
          [UserRole.COMPANY_ADMIN]: <BuyerInvoiceDetailPage />,
          [UserRole.PROCUREMENT_OFFICER]: <BuyerInvoiceDetailPage />,
          [UserRole.FINANCIAL_OFFICER]: <FinanceInvoiceDetailPage />,
          [UserRole.VENDOR]: <VendorInvoiceDetailPage />,
        }}
      />
    </Suspense>
  );
}
