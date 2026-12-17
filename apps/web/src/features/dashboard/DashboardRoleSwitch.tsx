import { UserRole } from '@forethread/shared-types/client';
import { PageLoader, lazyWithReload } from '@forethread/ui-components';
import { Suspense } from 'react';

import { ComingSoon } from '@/shared/components/ComingSoon';
import { RoleSwitch } from '@/shared/role';

/**
 * Renders the per-role dashboard at `/`. Each role's dashboard is lazy-loaded
 * so unused bundles aren't shipped.
 *
 * Every internal role lands on `/` and gets its dashboard here. SUPER_ADMIN
 * and FINANCIAL_OFFICER used to bounce to `/admin-panel` and `/invoices`;
 * those pages are now opened from the sidebar instead, and `/` is their home.
 *
 * FOREMAN lands on `/` too, but the field-worker surface is the offline Field
 * PWA (ADR-0008), deferred to Phase 2. Until then FOREMAN gets a "Field App"
 * placeholder here instead of falling through to `/forbidden`. Tracked in
 * apps/web/MIGRATION.md.
 */
const BuyerDashboard = lazyWithReload(() => import('./pages/buyer/DashboardPage'));
const FinanceDashboard = lazyWithReload(() => import('./pages/finance/DashboardPage'));
const WarehouseDashboard = lazyWithReload(() => import('./pages/warehouse/DashboardPage'));
const VendorDashboard = lazyWithReload(() => import('./pages/vendor/DashboardPage'));
const SuperAdminDashboard = lazyWithReload(() => import('./pages/super-admin/DashboardPage'));

export function DashboardRoleSwitch() {
  return (
    <Suspense fallback={<PageLoader />}>
      <RoleSwitch
        byRole={{
          [UserRole.COMPANY_ADMIN]: <BuyerDashboard />,
          [UserRole.PROCUREMENT_OFFICER]: <BuyerDashboard />,
          [UserRole.WAREHOUSE_OFFICER]: <WarehouseDashboard />,
          [UserRole.FOREMAN]: <ComingSoon page="Field App" />,
          [UserRole.VENDOR]: <VendorDashboard />,
          [UserRole.FINANCIAL_OFFICER]: <FinanceDashboard />,
          [UserRole.SUPER_ADMIN]: <SuperAdminDashboard />,
        }}
      />
    </Suspense>
  );
}
