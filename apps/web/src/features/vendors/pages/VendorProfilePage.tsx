import { useTranslation } from '@forethread/i18n';
import { usePageTitleStore } from '@forethread/rfq-shared';
import { VendorProfilePage as SharedVendorProfilePage } from '@forethread/vendor-shared';
import { useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { ROUTES } from '@/app/route-config';
import { usePermissions } from '@/shared/role/usePermissions';

export default function VendorProfilePage() {
  const { t } = useTranslation('vendors');
  const { id } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const setPageTitle = usePageTitleStore((s) => s.setTitle);
  const { has } = usePermissions();

  // Vendor Branches are the contractor's own record of this vendor (ADR-0022).
  const branchAccess = has('vendor.branch.manage')
    ? 'manage'
    : has('vendor.branch.read')
      ? 'read'
      : undefined;

  // Surface the page title + subtitle in the global app header; back-arrow
  // returns to the vendor list (US 3.07 — every screen titles itself there).
  useEffect(() => {
    setPageTitle(t('vendorProfile.pageTitle'), t('vendorProfile.pageSubtitle'), ROUTES.vendors, [
      { label: t('title'), to: ROUTES.vendors },
      { label: t('vendorProfile.pageTitle') },
    ]);
    return () => setPageTitle(null);
  }, [setPageTitle, t]);

  if (!id) return null;

  return (
    <SharedVendorProfilePage
      vendorId={id}
      onBack={() => void navigate(-1)}
      initialEdit={searchParams.get('edit') === 'true'}
      canManageCategories
      branchAccess={branchAccess}
      onViewRepresentative={(userId) =>
        void navigate(ROUTES.vendorRepDetail.replace(':id', id).replace(':userId', userId))
      }
    />
  );
}
