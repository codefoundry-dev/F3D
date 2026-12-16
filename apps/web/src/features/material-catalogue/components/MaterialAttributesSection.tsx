import { type MaterialAttributeDto } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { Button } from '@forethread/ui-components';
import CheckedIcon from '@forethread/ui-components/assets/icons/checkcircle-icon.svg?react';
import EditIcon from '@forethread/ui-components/assets/icons/edit.svg?react';
import { useState } from 'react';

import { formatLongDate } from '../lib/format';

import { CheckAttributeModal } from './CheckAttributeModal';

export interface MaterialAttributesSectionProps {
  materialId: string;
  /** The item's type, e.g. "Building Wire". */
  type: string;
  attributes: MaterialAttributeDto[];
  /** Whether the user may check and correct the values. */
  canCheck: boolean;
}

const LEVELS = ['MUST', 'COMPARE', 'INFO'] as const;

/**
 * The attributes of the item's type, each with its checked value or else what the
 * item's name or description says. The key ones are always listed, so a gap in them is easy to see; the
 * others are listed when they have a value, and the rest open on request.
 */
export function MaterialAttributesSection({
  materialId,
  type,
  attributes,
  canCheck,
}: MaterialAttributesSectionProps) {
  const { t } = useTranslation(['materialCatalogue']);
  const [showAll, setShowAll] = useState(false);
  const [checking, setChecking] = useState<MaterialAttributeDto | null>(null);

  const hidden = attributes.filter((a) => a.level !== 'MUST' && !a.value && !a.checkedAt).length;

  return (
    <section
      className="rounded-2xl border border-border bg-card p-6"
      data-testid="material-attributes"
    >
      <h2 className="text-base font-semibold text-foreground">{t('attributes.title')}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t('attributes.subtitle', { type })}</p>

      {LEVELS.map((level) => {
        const shown = attributes.filter(
          (a) => a.level === level && (level === 'MUST' || showAll || (a.value ?? a.checkedAt)),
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
                    className={`mt-1 flex items-center gap-1.5 text-sm ${
                      a.value ? 'text-foreground' : 'text-muted-foreground'
                    }`}
                  >
                    <span className="min-w-0 break-words">
                      {a.value ??
                        (a.checkedAt ? t('attributes.notKnown') : t('attributes.notRecorded'))}
                    </span>
                    {a.checkedAt && (
                      <span
                        className="shrink-0 text-success"
                        title={t('attributes.checkedOn', { date: formatLongDate(a.checkedAt) })}
                      >
                        <CheckedIcon className="h-4 w-4" aria-hidden="true" />
                        <span className="sr-only">{t('attributes.checked')}</span>
                      </span>
                    )}
                    {canCheck && (
                      <button
                        type="button"
                        onClick={() => setChecking(a)}
                        aria-label={t('attributes.checkAria', { name: a.name })}
                        className="-my-2 shrink-0 rounded p-2 text-muted-foreground hover:text-foreground"
                      >
                        <EditIcon className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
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

      {checking && (
        <CheckAttributeModal
          materialId={materialId}
          attribute={checking}
          onClose={() => setChecking(null)}
        />
      )}
    </section>
  );
}
