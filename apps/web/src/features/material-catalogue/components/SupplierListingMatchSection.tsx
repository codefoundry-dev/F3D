import { type SupplierListingMatchRunDto } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { Button } from '@forethread/ui-components';
import { useEffect, useRef, useState } from 'react';

import { errorMessage } from '../hooks/useMaterialMutations';
import {
  useStartSupplierListingMatch,
  useSupplierListingMatches,
} from '../hooks/useSupplierListingMatches';

const numberFormat = new Intl.NumberFormat('en-AU');
const dateFormat = new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium', timeStyle: 'short' });

/**
 * Match unmatched Supplier Listings to Catalogue Items (FOR-414): what is
 * waiting, the two choices a run takes, and the last run's report. A run
 * finishes in the background, so the section keeps reading until it is done.
 */
export function SupplierListingMatchSection({
  onFinished,
  onReview,
}: {
  onFinished?: () => void;
  /** Opens the review queue (FOR-415). The link is shown when this is given. */
  onReview?: () => void;
}) {
  const { t } = useTranslation(['materialCatalogue']);
  const overview = useSupplierListingMatches();
  const start = useStartSupplierListingMatch();
  const [createItems, setCreateItems] = useState(false);
  const [useAi, setUseAi] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const last = overview.data?.runs[0];
  const running = last?.status === 'RUNNING';

  // The supplier table above shows unmatched counts: refresh it when a run ends.
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !running) onFinished?.();
    wasRunning.current = running;
  }, [running, onFinished]);

  if (overview.isError) {
    return (
      <section className="rounded-2xl border border-border bg-card p-6">
        <p role="alert" className="text-sm text-destructive">
          {t('listingMatches.loadFailed')}
        </p>
      </section>
    );
  }
  if (!overview.data) return null;

  const { unmatched, heldForReview, aiAvailable } = overview.data;

  const run = () => {
    setError(null);
    start.mutate(
      { createItems, useAi: aiAvailable && useAi },
      { onError: (e) => setError(errorMessage(e, t('listingMatches.startFailed'))) },
    );
  };

  return (
    <section
      className="space-y-4 rounded-2xl border border-border bg-card p-6"
      data-testid="listing-match-section"
    >
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-foreground">{t('listingMatches.title')}</h2>
        <p className="max-w-3xl text-sm text-muted-foreground">{t('listingMatches.subtitle')}</p>
      </div>

      <p className="text-sm text-foreground" data-testid="listing-match-waiting">
        {unmatched === 0
          ? t('listingMatches.nothingWaiting')
          : `${t('listingMatches.waiting', { count: unmatched })} ${
              heldForReview > 0 ? t('listingMatches.held', { count: heldForReview }) : ''
            }`.trim()}
      </p>

      <div className="max-w-2xl space-y-3">
        <label className="flex items-start gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={createItems}
            disabled={running}
            onChange={(e) => setCreateItems(e.target.checked)}
            data-testid="listing-match-create-items"
          />
          <span>
            {t('listingMatches.createItems')}
            <span className="block text-xs text-muted-foreground">
              {t('listingMatches.createItemsHint')}
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={aiAvailable && useAi}
            disabled={running || !aiAvailable}
            onChange={(e) => setUseAi(e.target.checked)}
            data-testid="listing-match-use-ai"
          />
          <span>
            {t('listingMatches.useAi')}
            <span className="block text-xs text-muted-foreground">
              {aiAvailable ? t('listingMatches.useAiHint') : t('listingMatches.aiUnavailable')}
            </span>
          </span>
        </label>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive" data-testid="listing-match-error">
          {error}
        </p>
      )}
      <Button
        type="button"
        onClick={run}
        isLoading={start.isPending}
        disabled={running || unmatched === 0}
        data-testid="listing-match-start"
      >
        {start.isPending ? t('listingMatches.starting') : t('listingMatches.start')}
      </Button>

      {onReview && (
        <Button
          type="button"
          variant="outline"
          className="ml-2"
          onClick={onReview}
          data-testid="listing-match-review"
        >
          {t('listingMatches.review')}
        </Button>
      )}

      {running && (
        <p role="status" className="text-sm text-foreground" data-testid="listing-match-running">
          {t('listingMatches.running')}
        </p>
      )}
      {last && !running && <RunReport run={last} />}
    </section>
  );
}

function RunReport({ run }: { run: SupplierListingMatchRunDto }) {
  const { t } = useTranslation(['materialCatalogue']);
  const tiles: Array<
    [
      'considered' | 'attached' | 'newItems' | 'attachedToNewItems' | 'heldForReview' | 'noMatch',
      number,
    ]
  > = [
    ['considered', run.considered],
    ['attached', run.attachedByBarcode + run.attachedByPart],
    ['newItems', run.newItems],
    ['attachedToNewItems', run.attachedToNewItems],
    ['heldForReview', run.heldForReview],
    ['noMatch', run.noMatch],
  ];
  const attached = run.attachedByBarcode + run.attachedByPart;

  return (
    <div className="space-y-3 border-t border-border pt-4" data-testid="listing-match-report">
      <h3 className="text-sm font-medium text-foreground">
        {t('listingMatches.lastRun', { date: dateFormat.format(new Date(run.createdAt)) })}
      </h3>
      {run.status === 'FAILED' && (
        <p role="alert" className="text-sm text-destructive" data-testid="listing-match-failed">
          {t('listingMatches.failed', {
            error:
              run.error === 'INTERRUPTED' ? t('listingMatches.interrupted') : (run.error ?? ''),
          })}
        </p>
      )}
      {run.status === 'DONE' && (
        <>
          <dl className="grid max-w-4xl grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {tiles.map(([key, value]) => (
              <div key={key} className="rounded-lg border border-border p-3">
                <dt className="text-xs text-muted-foreground">
                  {t(`listingMatches.report.${key}`)}
                </dt>
                <dd
                  className="text-xl font-semibold text-foreground"
                  data-testid={`listing-match-report-${key}`}
                >
                  {numberFormat.format(value)}
                </dd>
              </div>
            ))}
          </dl>
          <ul className="space-y-1 text-sm text-foreground" data-testid="listing-match-notes">
            {attached > 0 && (
              <li>
                {t('listingMatches.report.attachedDetail', {
                  barcode: numberFormat.format(run.attachedByBarcode),
                  part: numberFormat.format(run.attachedByPart),
                })}
              </li>
            )}
            {run.newItemsUnitAssumed > 0 && (
              <li>{t('listingMatches.report.unitAssumed', { count: run.newItemsUnitAssumed })}</li>
            )}
            {run.withAlternatives > 0 && (
              <li>{t('listingMatches.report.alternatives', { count: run.withAlternatives })}</li>
            )}
            {run.alternativePairs > 0 && (
              <li>
                {t('listingMatches.report.alternativePairs', { count: run.alternativePairs })}
              </li>
            )}
            {run.packSuggestions > 0 && (
              <li>{t('listingMatches.report.packSuggestions', { count: run.packSuggestions })}</li>
            )}
            {run.aiJudged > 0 && (
              <li>
                {t('listingMatches.report.ai', { judged: numberFormat.format(run.aiJudged) })}
              </li>
            )}
            {run.aiFailed > 0 && (
              <li>{t('listingMatches.report.aiFailed', { count: run.aiFailed })}</li>
            )}
          </ul>
        </>
      )}
    </div>
  );
}
