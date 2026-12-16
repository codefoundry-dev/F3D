import { type MaterialAttributeDto } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { Button } from '@forethread/ui-components';
import { useState } from 'react';

export interface MaterialAttributesSectionProps {
  /** The item's type, e.g. "Building Wire". */
  type: string;
  attributes: MaterialAttributeDto[];
}

const LEVELS = ['MUST', 'COMPARE', 'INFO'] as const;

/**
 * The attributes of the item's type and what its name or description says about
 * each. The key ones are always listed, so a gap in them is easy to see; the
 * others are listed when they have a value, and the rest open on request.
 */
export function MaterialAttributesSection({ type, attributes }: MaterialAttributesSectionProps) {
  const { t } = useTranslation(['materialCatalogue']);
  const [showAll, setShowAll] = useState(false);

  const hidden = attributes.filter((a) => a.level !== 'MUST' && !a.value).length;

  return (
    <section
      className="rounded-2xl border border-border bg-card p-6"
      data-testid="material-attributes"
    >
      <h2 className="text-base font-semibold text-foreground">{t('attributes.title')}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t('attributes.subtitle', { type })}</p>

      {LEVELS.map((level) => {
        const shown = attributes.filter(
          (a) => a.level === level && (level === 'MUST' || showAll || a.value),
        );
        if (shown.length === 0) return null;
        return (
          <div
            key={level}
            className="mt-5 space-y-4 border-t border-border pt-4"
            data-testid={`material-attributes-${level.toLowerCase()}`}
          >
            <h3 className="text-sm font-semibold text-foreground">
              {t(`attributes.levels.${level}`)}
            </h3>
            <dl className="grid grid-cols-2 gap-x-8 gap-y-5 sm:grid-cols-3 lg:grid-cols-4">
              {shown.map((a) => (
                <div key={a.name} className="min-w-0">
                  <dt className="text-sm text-muted-foreground">{a.name}</dt>
                  <dd
                    className={`mt-1 break-words text-sm ${
                      a.value ? 'text-foreground' : 'text-muted-foreground'
                    }`}
                  >
                    {a.value ?? t('attributes.notRecorded')}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        );
      })}

      {hidden > 0 && (
        <Button
          variant="outline"
          size="sm"
          className="mt-5"
          onClick={() => setShowAll((open) => !open)}
          aria-expanded={showAll}
          data-testid="material-attributes-toggle"
        >
          {showAll ? t('attributes.hideEmpty') : t('attributes.showEmpty', { count: hidden })}
        </Button>
      )}
    </section>
  );
}
