import type { ProjectDetail } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { Button, ConfirmDialog, Spinner, notificationService } from '@forethread/ui-components';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { usePermissions } from '@/shared/role';

import { useProjectRequestCode, useProjectRequestCodeActions } from '../services/projects.service';

/**
 * The project's material request QR code (FOR-426): create, print, replace and
 * turn off. Shown to people who can edit the project.
 */
export default function ProjectRequestQrSection({ project }: { project: ProjectDetail }) {
  const { has } = usePermissions();
  if (!has('project.update') || project.status === 'ARCHIVED') return null;
  return <RequestQrCard project={project} />;
}

function RequestQrCard({ project }: { project: ProjectDetail }) {
  const { t } = useTranslation('projects');
  const { data, isLoading, isError } = useProjectRequestCode(project.id);
  const { create, reissue, revoke } = useProjectRequestCodeActions(project.id);
  const [confirm, setConfirm] = useState<'replace' | 'turnOff' | null>(null);

  // The sheet is mounted only while printing, so the browser's own Print still
  // prints the page. A counter lets Print work again if `afterprint` never came.
  const [printRun, setPrintRun] = useState(0);
  useEffect(() => {
    if (printRun === 0) return;
    const done = () => setPrintRun(0);
    window.addEventListener('afterprint', done);
    window.print();
    return () => window.removeEventListener('afterprint', done);
  }, [printRun]);

  const url = data?.url ?? null;

  const copyLink = () => {
    if (!url) return;
    void navigator.clipboard?.writeText(url).then(
      () => notificationService.success(t('detail.requestQr.copied')),
      () => undefined,
    );
  };

  const handleConfirm = () => {
    (confirm === 'replace' ? reissue : revoke).mutate();
    setConfirm(null);
  };

  return (
    <section
      className="bg-card rounded-lg border border-border p-4 md:p-6"
      data-testid="project-request-qr"
    >
      <h2 className="text-base font-bold text-foreground">{t('detail.requestQr.title')}</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t('detail.requestQr.helper')}</p>

      {isLoading && (
        <div className="mt-4">
          <Spinner size="md" />
        </div>
      )}
      {isError && <p className="mt-4 text-sm text-destructive">{t('detail.loadError')}</p>}

      {data && !url && (
        <Button
          variant="outline"
          className="mt-4"
          isLoading={create.isPending}
          onClick={() => create.mutate()}
          data-testid="request-qr-create"
        >
          {t('detail.requestQr.create')}
        </Button>
      )}

      {data && url && (
        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start">
          <div className="self-start rounded-[10px] border border-border bg-white p-3">
            <QRCodeSVG value={url} size={148} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            {data.issuedAt && (
              <p className="text-sm text-muted-foreground">
                {t('detail.requestQr.issuedOn', {
                  date: new Date(data.issuedAt).toLocaleDateString('en-US', {
                    month: 'short',
                    day: '2-digit',
                    year: 'numeric',
                  }),
                })}
              </p>
            )}
            <p className="break-all text-sm text-foreground" data-testid="request-qr-link">
              {url}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setPrintRun((n) => n + 1)} data-testid="request-qr-print">
                {t('detail.requestQr.print')}
              </Button>
              <Button variant="outline" onClick={copyLink}>
                {t('detail.requestQr.copyLink')}
              </Button>
              <Button
                variant="outline"
                isLoading={reissue.isPending}
                onClick={() => setConfirm('replace')}
                data-testid="request-qr-replace"
              >
                {t('detail.requestQr.replace')}
              </Button>
              <Button
                variant="outline"
                isLoading={revoke.isPending}
                onClick={() => setConfirm('turnOff')}
                data-testid="request-qr-turn-off"
              >
                {t('detail.requestQr.turnOff')}
              </Button>
            </div>
          </div>
        </div>
      )}

      {confirm && (
        <ConfirmDialog
          title={t(`detail.requestQr.${confirm}Title`)}
          message={t(`detail.requestQr.${confirm}Message`)}
          confirmLabel={t(`detail.requestQr.${confirm}`)}
          cancelLabel={t('create.cancel')}
          confirmVariant="bg-destructive hover:bg-destructive/90"
          onConfirm={handleConfirm}
          onCancel={() => setConfirm(null)}
        />
      )}

      {url && printRun > 0 && <PrintSheet project={project} url={url} />}
    </section>
  );
}

/** One page for the site notice board; replaces the app on paper only. */
function PrintSheet({ project, url }: { project: ProjectDetail; url: string }) {
  const { t } = useTranslation('projects');
  return createPortal(
    <div className="request-qr-sheet hidden" data-testid="request-qr-sheet">
      <style>{`@media print {
        body > *:not(.request-qr-sheet) { display: none !important; }
        .request-qr-sheet { display: flex !important; flex-direction: column; align-items: center;
          gap: 8mm; padding-top: 15mm; text-align: center; color: #000; }
      }`}</style>
      <h1 style={{ fontSize: '28pt', fontWeight: 700 }}>{t('detail.requestQr.printHeading')}</h1>
      <div>
        <p style={{ fontSize: '20pt', fontWeight: 600 }}>{project.name}</p>
        <p style={{ fontSize: '13pt' }}>{project.code}</p>
      </div>
      <QRCodeSVG value={url} style={{ width: '110mm', height: '110mm' }} />
      <p style={{ fontSize: '13pt', maxWidth: '140mm' }}>{t('detail.requestQr.printHint')}</p>
    </div>,
    document.body,
  );
}
