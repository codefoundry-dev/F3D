import { useTranslation } from '@forethread/i18n';
import { usePageTitleStore } from '@forethread/rfq-shared';
import {
  PRICE_BOOK_ROW_VIEWS,
  type PriceBookRowView,
  unitLabel,
} from '@forethread/shared-types/client';
import { Button, useDebounce } from '@forethread/ui-components';
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';

import { ROUTES } from '@/app/route-config';

import { usePriceBook, usePriceBookRows } from '../hooks/usePriceBooks';

const LIMIT = 50;
const numberFormat = new Intl.NumberFormat('en-AU');
const dateFormat = new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium', timeStyle: 'short' });
const priceFormat = new Intl.NumberFormat('en-AU', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

const isView = (value: string | null): value is PriceBookRowView =>
  (PRICE_BOOK_ROW_VIEWS as readonly string[]).includes(value ?? '');

/**
 * One Price Book (FOR-420): its prices with the catalogue item each one
 * matched, and the Unmatched Price Rows whose code the catalogue does not know
 * yet. The view is in the URL (?view=UNMATCHED) so the import report can link
 * straight to the unmatched list.
 */
export default function PriceBookDetailPage() {
  const { t } = useTranslation('priceBooks');
  const { t: tNav } = useTranslation('nav');
  const { id = '' } = useParams<{ id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const view: PriceBookRowView = isView(searchParams.get('view'))
    ? (searchParams.get('view') as PriceBookRowView)
    : 'ALL';

  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const term = useDebounce(search.trim(), 300);
  useEffect(() => setPage(1), [term, view]);

  const book = usePriceBook(id);
  const rows = usePriceBookRows(id, {
    view,
    search: term || undefined,
    page,
    limit: LIMIT,
  });

  const title = book.data
    ? book.data.branch
      ? `${book.data.vendor.name} · ${book.data.branch.name}`
      : book.data.vendor.name
    : t('title');

  const setPageTitle = usePageTitleStore((s) => s.setTitle);
  useEffect(() => {
    setPageTitle(title, null, ROUTES.priceBooks, [
      { label: tNav('settings'), to: ROUTES.settings },
      { label: t('title'), to: ROUTES.priceBooks },
      { label: title },
    ]);
    return () => setPageTitle(null);
  }, [setPageTitle, t, tNav, title]);

  if (book.isError) {
    return (
      <div className="p-4 md:p-8">
        <p role="alert" className="text-sm text-destructive">
          {t('detail.loadFailed')}
        </p>
      </div>
    );
  }

  const counts = rows.data?.counts;
  const meta = rows.data?.meta;

  return (
    <div className="space-y-6 p-4 md:p-8" data-testid="price-book-detail-page">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold text-foreground">{title}</h1>
        {book.data?.branch && (
          <p className="text-sm text-muted-foreground">{book.data.branch.code}</p>
        )}
        {book.data?.lastImportAt && (
          <p className="text-sm text-muted-foreground">
            {t('detail.lastImport', { date: dateFormat.format(new Date(book.data.lastImportAt)) })}
          </p>
        )}
      </div>

      <section className="space-y-4 rounded-2xl border border-border bg-card p-4 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" className="flex flex-wrap gap-2" data-testid="price-book-views">
            {PRICE_BOOK_ROW_VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={v === view}
                onClick={() => setSearchParams(v === 'ALL' ? {} : { view: v }, { replace: true })}
                className={`rounded-full border px-3 py-1 text-sm ${
                  v === view
                    ? 'border-foreground bg-foreground text-background'
                    : 'border-border text-foreground hover:bg-muted/40'
                }`}
                data-testid={`price-book-view-${v}`}
              >
                {t(`detail.views.${v}`)}
                {counts && ` (${numberFormat.format(counts[v])})`}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('detail.searchPlaceholder')}
            className="w-full rounded-lg border border-border bg-background px-3 py-1.5 text-sm sm:w-72"
            data-testid="price-book-search"
          />
        </div>

        {view === 'UNMATCHED' && (
          <p className="text-sm text-muted-foreground">{t('detail.unmatchedHint')}</p>
        )}

        {rows.data?.items.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="price-book-rows-empty">
            {t('detail.empty')}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm" data-testid="price-book-rows">
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th className="whitespace-nowrap py-2 pr-4 font-medium">
                    {t('detail.columns.internalId')}
                  </th>
                  <th className="py-2 pr-4 font-medium">{t('detail.columns.item')}</th>
                  <th className="whitespace-nowrap py-2 pr-4 font-medium">
                    {t('detail.columns.supplierCode')}
                  </th>
                  <th className="py-2 pr-4 font-medium">{t('detail.columns.unit')}</th>
                  <th className="py-2 text-right font-medium">{t('detail.columns.price')}</th>
                </tr>
              </thead>
              <tbody>
                {(rows.data?.items ?? []).map((r) => (
                  <tr key={r.id} className="border-t border-border" data-testid="price-book-row">
                    <td className="whitespace-nowrap py-2 pr-4">{r.item?.internalId ?? '—'}</td>
                    <td className="py-2 pr-4">
                      {r.item ? (
                        r.item.name
                      ) : (
                        <span className="text-muted-foreground">{t('detail.noItem')}</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-4 font-mono text-xs">
                      {r.supplierCode}
                    </td>
                    <td className="py-2 pr-4">{r.unit ? unitLabel(r.unit) : '—'}</td>
                    <td className="whitespace-nowrap py-2 text-right">
                      {priceFormat.format(Number(r.price))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {meta && meta.totalPages > 1 && (
          <div className="flex items-center justify-end gap-3 text-sm">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              {t('detail.previous')}
            </Button>
            <span className="text-muted-foreground">
              {t('detail.page', { page: meta.page, pages: meta.totalPages })}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => p + 1)}
            >
              {t('detail.next')}
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
