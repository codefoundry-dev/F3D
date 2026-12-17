import {
  type CatalogueItemMergeCountsDto,
  type CatalogueItemSummaryDto,
} from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { Button } from '@forethread/ui-components';
import { useState } from 'react';

import { errorMessage } from '../hooks/useMaterialMutations';
import {
  useCatalogueItemMergePreview,
  useMergeCatalogueItems,
} from '../hooks/useSupplierListingReviews';

import { CatalogueItemPicker } from './CatalogueItemPicker';

const COUNT_KEYS: Array<keyof CatalogueItemMergeCountsDto> = [
  'listings',
  'materialRequestLines',
  'rfqLines',
  'purchaseOrderLines',
  'bomLines',
  'materialListItems',
  'favourites',
];

const idOf = (item: CatalogueItemSummaryDto) => item.internalId ?? item.name;

/**
 * Merge two Catalogue Items that are the same product (FOR-415). The person
 * chooses the item to retire and the item to keep, reads what will move, and
 * confirms twice: a merge cannot be undone.
 */
export function MergeItemsSection() {
  const { t } = useTranslation(['materialCatalogue']);
  const [retired, setRetired] = useState<CatalogueItemSummaryDto | null>(null);
  const [surviving, setSurviving] = useState<CatalogueItemSummaryDto | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const preview = useCatalogueItemMergePreview(retired?.id, surviving?.id);
  const merge = useMergeCatalogueItems();

  const choose =
    (set: (item: CatalogueItemSummaryDto | null) => void) =>
    (item: CatalogueItemSummaryDto | null) => {
      set(item);
      setConfirming(false);
      setError(null);
      if (item) setDone(null);
    };

  const onMerge = () => {
    if (!retired || !surviving) return;
    setError(null);
    merge.mutate(
      { retiredId: retired.id, survivingId: surviving.id },
      {
        onSuccess: (result) => {
          setDone(
            t('matchReview.merge.done', {
              retired: idOf(result.retired),
              surviving: idOf(result.surviving),
            }),
          );
          setRetired(null);
          setSurviving(null);
          setConfirming(false);
        },
        onError: (e) => {
          setError(errorMessage(e, t('matchReview.merge.failed')));
          setConfirming(false);
        },
      },
    );
  };

  const moving = preview.data
    ? COUNT_KEYS.filter((key) => preview.data.counts[key] > 0).map((key) =>
        t(`matchReview.merge.counts.${key}`, { count: preview.data.counts[key] }),
      )
    : [];
  const blocked = (preview.data?.blockers.length ?? 0) > 0;

  return (
    <section
      className="space-y-4 rounded-2xl border border-border bg-card p-6"
      data-testid="merge-items-section"
    >
      <div className="space-y-1">
        <h2 className="text-lg font-semibold text-foreground">{t('matchReview.merge.title')}</h2>
        <p className="max-w-3xl text-sm text-muted-foreground">{t('matchReview.merge.subtitle')}</p>
      </div>

      {done && (
        <p role="status" className="text-sm text-foreground" data-testid="merge-done">
          {done}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <CatalogueItemPicker
          label={t('matchReview.merge.retire')}
          value={retired}
          onChange={choose(setRetired)}
          testId="merge-retire"
        />
        <CatalogueItemPicker
          label={t('matchReview.merge.keep')}
          value={surviving}
          onChange={choose(setSurviving)}
          testId="merge-keep"
        />
      </div>

      {(!retired || !surviving) && !done && (
        <p className="text-sm text-muted-foreground">{t('matchReview.merge.choose')}</p>
      )}
      {retired && surviving && preview.isLoading && (
        <p className="text-sm text-muted-foreground">{t('matchReview.merge.loadingPreview')}</p>
      )}
      {retired && surviving && preview.isError && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(preview.error, t('matchReview.merge.previewFailed'))}
        </p>
      )}

      {retired && surviving && preview.data && (
        <div className="space-y-3" data-testid="merge-preview">
          {blocked ? (
            <ul className="space-y-1" data-testid="merge-blockers">
              {preview.data.blockers.map((blocker) => (
                <li key={blocker.code} role="alert" className="text-sm text-destructive">
                  {t(`matchReview.merge.blockers.${blocker.code}`, {
                    retired: preview.data.retired.uom,
                    surviving: preview.data.surviving.uom,
                    suppliers: (blocker.suppliers ?? []).join(', '),
                  })}
                </li>
              ))}
            </ul>
          ) : (
            <>
              <h3 className="text-sm font-medium text-foreground">
                {t('matchReview.merge.previewTitle', { surviving: idOf(preview.data.surviving) })}
              </h3>
              {moving.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('matchReview.merge.nothing')}</p>
              ) : (
                <ul className="list-disc space-y-0.5 pl-5 text-sm text-foreground">
                  {moving.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              )}
              <p className="text-sm text-foreground">{t('matchReview.merge.warning')}</p>
              <div className="flex flex-wrap gap-2">
                {confirming ? (
                  <>
                    <Button
                      type="button"
                      onClick={onMerge}
                      isLoading={merge.isPending}
                      data-testid="merge-confirm"
                    >
                      {t('matchReview.merge.confirmAgain')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setConfirming(false)}
                      disabled={merge.isPending}
                      data-testid="merge-cancel"
                    >
                      {t('matchReview.actions.cancel')}
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    onClick={() => setConfirming(true)}
                    data-testid="merge-start"
                  >
                    {t('matchReview.merge.confirm', {
                      retired: idOf(preview.data.retired),
                      surviving: idOf(preview.data.surviving),
                    })}
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive" data-testid="merge-error">
          {error}
        </p>
      )}
    </section>
  );
}
