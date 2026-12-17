import { type CatalogueItemSummaryDto } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { unitLabel } from '@forethread/shared-types/client';
import { useDebounce } from '@forethread/ui-components';
import { useId, useState } from 'react';

import { useCatalogueItemSearch } from '../hooks/useSupplierListingReviews';

/** One Catalogue Item on a line: Internal ID, name, who makes it and its Base Unit. */
export function CatalogueItemLine({ item }: { item: CatalogueItemSummaryDto }) {
  const { t } = useTranslation(['materialCatalogue']);
  const maker = [item.manufacturer, item.manufacturerPartNumber].filter(Boolean).join(' · ');
  return (
    <span className="min-w-0">
      <span className="block text-sm text-foreground">
        <span className="font-medium">{item.internalId ?? t('matchReview.candidates.noId')}</span>{' '}
        {item.name}
      </span>
      <span className="block text-xs text-muted-foreground">
        {[maker, item.uom && t('matchReview.candidates.baseUnit', { unit: unitLabel(item.uom) })]
          .filter(Boolean)
          .join(' · ')}
      </span>
    </span>
  );
}

/**
 * Find and choose one live Master Catalogue item by name or Internal ID
 * (FOR-415). Once an item is chosen it is shown with a button to change it.
 */
export function CatalogueItemPicker({
  label,
  value,
  onChange,
  testId,
}: {
  label: string;
  value: CatalogueItemSummaryDto | null;
  onChange: (item: CatalogueItemSummaryDto | null) => void;
  testId: string;
}) {
  const { t } = useTranslation(['materialCatalogue']);
  const inputId = useId();
  const [text, setText] = useState('');
  const search = useDebounce(text.trim(), 300);
  const results = useCatalogueItemSearch(search);

  if (value) {
    return (
      <div className="space-y-1.5" data-testid={testId}>
        <span className="text-sm font-medium text-foreground">{label}</span>
        <div className="flex items-start justify-between gap-3 rounded-lg border border-border p-3">
          <CatalogueItemLine item={value} />
          <button
            type="button"
            className="shrink-0 text-sm font-medium text-primary hover:underline"
            onClick={() => onChange(null)}
            data-testid={`${testId}-change`}
          >
            {t('matchReview.picker.change')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5" data-testid={testId}>
      <label htmlFor={inputId} className="text-sm font-medium text-foreground">
        {label}
      </label>
      <input
        id={inputId}
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('matchReview.picker.placeholder')}
        className="block w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
        data-testid={`${testId}-search`}
      />
      {search.length >= 2 && (
        <div className="rounded-lg border border-border" data-testid={`${testId}-results`}>
          {results.isLoading && (
            <p className="p-3 text-sm text-muted-foreground">{t('matchReview.picker.searching')}</p>
          )}
          {results.data?.length === 0 && (
            <p className="p-3 text-sm text-muted-foreground">{t('matchReview.picker.noItems')}</p>
          )}
          <ul className="divide-y divide-border">
            {(results.data ?? []).map((item) => (
              <li key={item.id} className="flex items-start justify-between gap-3 p-3">
                <CatalogueItemLine item={item} />
                <button
                  type="button"
                  className="shrink-0 text-sm font-medium text-primary hover:underline"
                  onClick={() => {
                    onChange(item);
                    setText('');
                  }}
                  data-testid={`${testId}-choose-${item.id}`}
                >
                  {t('matchReview.picker.choose')}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
