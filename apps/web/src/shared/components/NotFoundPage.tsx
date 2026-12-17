import { useTranslation } from '@forethread/i18n';
import { ErrorFallback } from '@forethread/ui-components';
import { useNavigate } from 'react-router-dom';

import { homePathForRole, useUserRole } from '@/shared/role';

/** Shown for an address that matches no page (FOR-433). */
export function NotFoundPage() {
  const { t } = useTranslation(['common']);
  const navigate = useNavigate();
  const role = useUserRole();

  return (
    <ErrorFallback
      title={t('common:notFoundTitle')}
      message={t('common:notFoundMessage')}
      retryLabel={t('common:notFoundHome')}
      onRetry={() => void navigate(homePathForRole(role), { replace: true })}
    />
  );
}
