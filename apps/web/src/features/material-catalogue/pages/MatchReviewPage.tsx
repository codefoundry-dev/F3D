import { type SupplierListingReviewView } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { Button, useDebounce } from '@forethread/ui-components';
import BackArrowIcon from '@forethread/ui-components/assets/icons/back-arrow.svg?react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/route-config';
import { usePermissions } from '@/shared/role';

import { MatchReviewCard } from '../components/MatchReviewCard';
import { MergeItemsSection } from '../components/MergeItemsSection';
import { useSupplierListingReviews } from '../hooks/useSupplierListingReviews';

const VIEWS: SupplierListingReviewView[] = ['REVIEW', 'NO_MATCH', 'PACK'];
const PAGE_SIZE = 10;
const numberFormat = new Intl.NumberFormat('en-AU');
const FIELD = 'rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground';

/**
 * The match review queue (FOR-415). Three lists: listings held with suggested
 * items (the surest first), listings a run found nothing for, and attached
 * listings whose pack quantity was read from the name. Each can be filtered by
 * supplier and searched. Below, two Catalogue Items can be merged. Super admin
 * only.
 */
export default function MatchReviewPage() {
  const { t } = useTranslation(['materialCatalogue']);
  const navigate = useNavigate();
  const { has } = usePermissions();
  const allowed = has('material.manageSupplierListings');

  const [view, setView] = useState<SupplierListingReviewView>('REVIEW');
  const [supplierId, setSupplierId] = useState('');
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);
  const [done, setDone] = useState<string | null>(null);
  const search = useDebounce(searchText.trim(), 300);

  const queue = useSupplierListingReviews(
    {
      view,
      page,
      limit: PAGE_SIZE,
      ...(supplierId && { supplierId }),
      ...(search && { search }),
    },
    allowed,
  );

  if (!allowed) {
    return (
      <div className="p-8">
        <p role="alert" className="text-destructive">
          {t('matchReview.notAllowed')}
        </p>
      </div>
    );
  }

  const data = queue.data;
  const totalPages = Math.max(1, data?.meta.totalPages ?? 1);

  return (
    <div className="space-y-6 p-8" data-testid="match-review-page">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => void navigate(ROUTES.materialCatalogueSupplierListings)}
          className="mt-1 rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label={t('matchReview.back')}
          data-testid="match-review-back"
        >
          <BackArrowIcon className="h-4 w-4" />
        </button>
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-foreground">{t('matchReview.title')}</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">{t('matchReview.subtitle')}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist">
        {VIEWS.map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={v === view}
            onClick={() => {
              setView(v);
              setPage(1);
              setDone(null);
            }}
            className={`rounded-lg border px-3 py-1.5 text-sm ${
              v === view
                ? 'border-foreground bg-foreground text-background'
                : 'border-border text-foreground hover:bg-accent'
            }`}
            data-testid={`match-review-view-${v}`}
          >
            {t(`matchReview.views.${v}`)}
            {data ? ` (${numberFormat.format(data.counts[v])})` : ''}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1.5 text-sm text-foreground">
          <span className="block">{t('matchReview.filters.supplier')}</span>
          <select
            className={FIELD}
            value={supplierId}
            onChange={(e) => {
              setSupplierId(e.target.value);
              setPage(1);
            }}
            data-testid="match-review-supplier"
          >
            <option value="">{t('matchReview.filters.allSuppliers')}</option>
            {(data?.suppliers ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <input
          type="search"
          className={`${FIELD} w-full max-w-md`}
          value={searchText}
          onChange={(e) => {
            setSearchText(e.target.value);
            setPage(1);
          }}
          placeholder={t('matchReview.filters.search')}
          aria-label={t('matchReview.filters.search')}
          data-testid="match-review-search"
        />
      </div>

      {done && (
        <p role="status" className="text-sm text-foreground" data-testid="match-review-done">
          {done}
        </p>
      )}
      {queue.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t('matchReview.loadFailed')}
        </p>
      )}
      {queue.isLoading && (
        <p className="text-sm text-muted-foreground">{t('matchReview.loading')}</p>
      )}

      {data && (
        <>
          {data.items.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="match-review-empty">
              {t(`matchReview.empty.${view}`)}
            </p>
          ) : (
            <div className="space-y-4" data-testid="match-review-list">
              {data.items.map((listing) => (
                <MatchReviewCard
                  key={`${view}-${listing.id}`}
                  listing={listing}
                  view={view}
                  onDone={setDone}
                />
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 text-sm text-foreground">
            <span data-testid="match-review-total">
              {t('matchReview.pagination.total', { count: data.meta.total })}
            </span>
            <span className="text-muted-foreground">
              {t('matchReview.pagination.page', { page, total: totalPages })}
            </span>
            <Button
              type="button"
              variant="outline"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
              data-testid="match-review-previous"
            >
              {t('matchReview.pagination.previous')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={page >= totalPages}
              onClick={() => setPage(page + 1)}
              data-testid="match-review-next"
            >
              {t('matchReview.pagination.next')}
            </Button>
          </div>
        </>
      )}

      <MergeItemsSection />
    </div>
  );
}
