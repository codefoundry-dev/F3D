import { useTranslation } from '@forethread/i18n';
import { Alert } from '@forethread/ui-components';

import { useOnlineStatus } from './deliveryApp';

/**
 * Plain "you are offline" notice for the delivery pages (FOR-425). Shown while
 * the phone has no connection; disappears by itself when it comes back.
 */
export function OfflineNotice({ keepsEntries = false }: { keepsEntries?: boolean }) {
  const { t } = useTranslation('deliveries');
  const online = useOnlineStatus();
  if (online) return null;
  return (
    <div data-testid="delivery-offline-notice">
      <Alert variant="warning" title={t('portal.offline.title')}>
        <p>{t('portal.offline.body')}</p>
        {keepsEntries && <p>{t('portal.offline.entriesKept')}</p>}
      </Alert>
    </div>
  );
}
