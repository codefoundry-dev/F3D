import { useTranslation } from '@forethread/i18n';
import { usePageTitleStore } from '@forethread/rfq-shared';
import { Button } from '@forethread/ui-components';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/route-config';

import { usePriceBooks } from '../hooks/usePriceBooks';

const numberFormat = new Intl.NumberFormat('en-AU');
const dateFormat = new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium' });

/**
 * The company's Price Books (FOR-420): one per vendor, or per branch where
 * the vendor has them, with how many of its prices found a catalogue item.
 */
export default function PriceBooksPage() {
  const { t } = useTranslation('priceBooks');
  const { t: tNav } = useTranslation('nav');
  const navigate = useNavigate();
  const books = usePriceBooks();

  const setPageTitle = usePageTitleStore((s) => s.setTitle);
  useEffect(() => {
    setPageTitle(t('title'), null, ROUTES.settings, [
      { label: tNav('settings'), to: ROUTES.settings },
      { label: t('title') },
    ]);
    return () => setPageTitle(null);
  }, [setPageTitle, t, tNav]);

  const open = (id: string) => void navigate(ROUTES.priceBookDetail.replace(':id', id));

  return (
    <div className="space-y-6 p-4 md:p-8" data-testid="price-books-page">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-foreground">{t('title')}</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        <Button
          type="button"
          onClick={() => void navigate(ROUTES.priceBookImport)}
          data-testid="price-books-import"
        >
          {t('importButton')}
        </Button>
      </div>

      {books.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t('loadFailed')}
        </p>
      )}

      {books.data && (
        <section className="rounded-2xl border border-border bg-card p-4 md:p-6">
          {books.data.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="price-books-empty">
              {t('list.empty')}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm" data-testid="price-books-table">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th className="py-2 pr-4 font-medium">{t('list.columns.vendor')}</th>
                    <th className="py-2 pr-4 font-medium">{t('list.columns.branch')}</th>
                    <th className="py-2 pr-4 text-right font-medium">{t('list.columns.rows')}</th>
                    <th className="py-2 pr-4 text-right font-medium">
                      {t('list.columns.matched')}
                    </th>
                    <th className="py-2 pr-4 text-right font-medium">
                      {t('list.columns.unmatched')}
                    </th>
                    <th className="whitespace-nowrap py-2 font-medium">
                      {t('list.columns.lastImport')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {books.data.map((b) => (
                    <tr
                      key={b.id}
                      className="cursor-pointer border-t border-border hover:bg-muted/40"
                      onClick={() => open(b.id)}
                      data-testid={`price-book-row-${b.id}`}
                    >
                      <td className="py-2 pr-4">
                        <button
                          type="button"
                          className="text-left font-medium text-foreground hover:underline"
                          onClick={(e) => {
                            e.stopPropagation();
                            open(b.id);
                          }}
                        >
                          {b.vendor.name}
                        </button>
                      </td>
                      <td className="py-2 pr-4">
                        {b.branch ? `${b.branch.name} (${b.branch.code})` : t('list.allBranches')}
                      </td>
                      <td className="py-2 pr-4 text-right">{numberFormat.format(b.rowCount)}</td>
                      <td className="py-2 pr-4 text-right">
                        {numberFormat.format(b.matchedCount)}
                      </td>
                      <td className="py-2 pr-4 text-right">
                        {numberFormat.format(b.unmatchedCount)}
                      </td>
                      <td className="whitespace-nowrap py-2">
                        {b.lastImportAt
                          ? dateFormat.format(new Date(b.lastImportAt))
                          : t('list.never')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
