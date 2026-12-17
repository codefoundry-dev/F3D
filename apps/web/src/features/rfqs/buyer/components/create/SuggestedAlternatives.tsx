import {
  lookupSuggestedAlternatives,
  queryKeys,
  type SuggestedAlternativeDto,
  type SuggestedAlternativesForItemDto,
} from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { MaterialImageThumb } from '@forethread/rfq-shared';
import { Button, GridModal } from '@forethread/ui-components';
import InfoIcon from '@forethread/ui-components/assets/icons/info.svg?react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

/** The API's limit on items per lookup; a longer RFQ asks in parts. */
const LOOKUP_SIZE = 200;

async function lookupAll(materialIds: string[]): Promise<SuggestedAlternativesForItemDto[]> {
  const parts: string[][] = [];
  for (let i = 0; i < materialIds.length; i += LOOKUP_SIZE) {
    parts.push(materialIds.slice(i, i + LOOKUP_SIZE));
  }
  const answers = await Promise.all(parts.map((part) => lookupSuggestedAlternatives(part)));
  return answers.flatMap((answer) => answer.items);
}

/**
 * Suggested Alternatives of the lines' catalogue items (FOR-416), by material
 * id. Only Master Catalogue items are in the map: a line for a private Company
 * Catalogue material, or a line with no catalogue item, has no entry and so
 * offers nothing.
 */
export function useSuggestedAlternatives(
  items: Array<{ materialId?: string | null }>,
): Map<string, SuggestedAlternativesForItemDto> {
  const materialIds = useMemo(
    () => [...new Set(items.map((i) => i.materialId).filter((id): id is string => !!id))].sort(),
    [items],
  );
  const { data } = useQuery({
    queryKey: queryKeys.materials.suggestedAlternatives(materialIds),
    queryFn: () => lookupAll(materialIds),
    enabled: materialIds.length > 0,
    staleTime: 5 * 60_000,
    // A swap changes the ids asked about: keep the last answer meanwhile.
    placeholderData: keepPreviousData,
  });
  return useMemo(() => new Map((data ?? []).map((entry) => [entry.materialId, entry])), [data]);
}

interface ControlProps {
  /** The line's item and its alternatives. */
  entry: SuggestedAlternativesForItemDto;
  lineName: string;
  /** Put the alternative on the line in place of its item. */
  onSwap: (alternative: SuggestedAlternativeDto) => void;
  testId: string;
  /** No swap for now, e.g. while the line is being saved or checked. */
  disabled?: boolean;
}

/**
 * The line's "N similar items" control, and the list it opens. Each item is
 * shown as a similar item that nobody has checked, never as interchangeable:
 * the buyer decides, and may swap one in.
 */
export function SuggestedAlternativesControl({
  entry,
  lineName,
  onSwap,
  testId,
  disabled = false,
}: ControlProps) {
  const { t } = useTranslation('rfqs');
  const [open, setOpen] = useState(false);
  const count = entry.alternatives.length;

  if (count === 0) {
    return (
      <span className="text-xs text-muted-foreground" data-testid={`${testId}-none`}>
        {t('create.alternatives.none')}
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={disabled}
        className="text-xs font-medium text-foreground underline underline-offset-2 hover:text-primary disabled:opacity-50"
        data-testid={testId}
      >
        {t('create.alternatives.open', { count })}
      </button>
      {open && (
        <GridModal
          onClose={() => setOpen(false)}
          scrollBody
          size="lg"
          icon={<InfoIcon className="size-6 text-gray-700" />}
          title={t('create.alternatives.title')}
          description={t('create.alternatives.description', { name: lineName })}
          actions={
            <Button
              variant="outline"
              className="w-full"
              onClick={() => setOpen(false)}
              data-testid={`${testId}-keep`}
            >
              {t('create.alternatives.keep')}
            </Button>
          }
        >
          <ul
            className="divide-y divide-border rounded-lg border border-border bg-background"
            data-testid={`${testId}-list`}
          >
            {entry.alternatives.map((alternative) => (
              <li
                key={alternative.id}
                className="flex flex-col gap-3 px-3 py-3 sm:flex-row sm:items-center"
                data-testid={`${testId}-item-${alternative.id}`}
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <MaterialImageThumb plain url={alternative.imageUrl} name={alternative.name} />
                  <div className="min-w-0 flex-1">
                    <span className="inline-flex rounded-full bg-[#FFF4D6] px-2 py-0.5 text-xs font-medium text-foreground">
                      {t('create.alternatives.badge')}
                    </span>
                    <p className="mt-1 break-words text-sm font-medium text-foreground">
                      {alternative.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {[
                        alternative.internalId,
                        alternative.manufacturer,
                        alternative.manufacturerPartNumber &&
                          t('create.alternatives.partNumber', {
                            value: alternative.manufacturerPartNumber,
                          }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="shrink-0"
                  onClick={() => {
                    onSwap(alternative);
                    setOpen(false);
                  }}
                  aria-label={t('create.alternatives.swapAria', { name: alternative.name })}
                  data-testid={`${testId}-swap-${alternative.id}`}
                >
                  {t('create.alternatives.swap')}
                </Button>
              </li>
            ))}
          </ul>
        </GridModal>
      )}
    </>
  );
}
