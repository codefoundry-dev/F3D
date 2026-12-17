import { useTranslation } from '@forethread/i18n';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';

import { readRecentDeliveryPos, useDeliveryAppShell } from './deliveryApp';
import { InstallDeliveryAppHint } from './InstallDeliveryAppHint';
import { OfflineNotice } from './OfflineNotice';

/**
 * Start page of the installed delivery app (FOR-425), route `/delivery/` — the
 * manifest's start_url. A delivery link is per PO, so opening the app from the
 * home screen lands here: it says to scan the PO's QR code and lists the POs
 * this phone opened lately.
 */
export default function DeliveryHomePage() {
  const { t } = useTranslation('deliveries');
  useDeliveryAppShell();
  const recent = useMemo(() => readRecentDeliveryPos(), []);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-8">
      <div className="flex w-full max-w-md flex-col gap-4">
        <OfflineNotice />

        <div className="rounded-2xl border border-black/10 bg-card p-6 text-center shadow-sm">
          <img src="/icons/delivery-192.png" alt="" className="mx-auto h-14 w-14" />
          <h1 className="mt-4 text-2xl font-bold text-foreground">{t('portal.app.title')}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{t('portal.app.scanHint')}</p>
        </div>

        {recent.length > 0 && (
          <div className="rounded-2xl border border-black/10 bg-card p-4">
            <h2 className="text-sm font-semibold text-foreground">{t('portal.app.recent')}</h2>
            <ul className="mt-3 flex flex-col gap-2" data-testid="delivery-recent-list">
              {recent.map((r) => (
                <li key={r.token}>
                  <Link
                    to={`/delivery/${encodeURIComponent(r.token)}`}
                    className="flex items-center justify-between rounded-xl border border-black/10 px-4 py-3 text-sm font-medium text-foreground"
                  >
                    <span>{r.poNumber ?? t('portal.app.untitledPo')}</span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(r.openedAt).toLocaleDateString(undefined, {
                        day: '2-digit',
                        month: 'short',
                      })}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        <InstallDeliveryAppHint />
      </div>
    </div>
  );
}
