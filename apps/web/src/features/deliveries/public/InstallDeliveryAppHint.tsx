import { useTranslation } from '@forethread/i18n';
import { Button } from '@forethread/ui-components';
import { useEffect, useState } from 'react';

/** Chrome's install event (not in the DOM lib types). */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  // iPadOS reports itself as a Mac; touch points tell them apart.
  return (
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/**
 * "Add to home screen" hint for the delivery page (FOR-425). Android/Chrome gets
 * an Install button that opens the browser's own install prompt; iOS Safari has
 * no such prompt, so it gets the Share → Add to Home Screen steps instead.
 * Hidden once the page already runs from the home screen.
 */
export function InstallDeliveryAppHint() {
  const { t } = useTranslation('deliveries');
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isStandalone);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed) return null;

  if (installEvent) {
    return (
      <div
        className="flex items-center justify-between gap-3 rounded-2xl border border-black/10 bg-card p-4"
        data-testid="delivery-install-hint"
      >
        <p className="text-sm text-foreground">{t('portal.app.installPrompt')}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void installEvent.prompt();
            void installEvent.userChoice.then(({ outcome }) => {
              if (outcome === 'accepted') setInstalled(true);
              setInstallEvent(null);
            });
          }}
          data-testid="delivery-install-button"
        >
          {t('portal.app.install')}
        </Button>
      </div>
    );
  }

  if (isIos()) {
    return (
      <div
        className="rounded-2xl border border-black/10 bg-card p-4 text-sm text-foreground"
        data-testid="delivery-install-hint"
      >
        {t('portal.app.installIos')}
      </div>
    );
  }

  return null;
}
