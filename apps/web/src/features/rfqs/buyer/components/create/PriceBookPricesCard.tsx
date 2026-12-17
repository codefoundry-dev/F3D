import {
  lookupPriceBookPrices,
  queryKeys,
  type PriceBookItemPriceDto,
  type VendorListItem,
} from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { normalizeUnit, suggestPacks } from '@forethread/shared-types/client';
import { formatCurrency, ScrollTable } from '@forethread/ui-components';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { TABLE_BODY_ROW, TABLE_HEADER_ROW, TABLE_TH } from './tableStyles';
import type { WizardLineItem } from './wizard-types';

/** "100" not "100.0000". */
function qty(value: number): string {
  return String(Math.round(value * 1e4) / 1e4);
}

interface Props {
  items: WizardLineItem[];
  /** The chosen vendors, in the order they were picked. */
  vendors: Pick<VendorListItem, 'companyId' | 'companyName'>[];
  /** The branch chosen for a vendor (FOR-418), by vendor company id. */
  vendorBranches: Record<string, { id?: string; name: string; code: string }>;
}

/**
 * Review step (FOR-422): what each chosen vendor charges for each line in the
 * company's Price Book, so the buyer sees it before the quotes come back.
 * Read only: an RFQ line carries no price.
 */
export function PriceBookPricesCard({ items, vendors, vendorBranches }: Props) {
  const { t } = useTranslation('rfqs');

  const materialIds = useMemo(
    () => [...new Set(items.map((i) => i.materialId).filter((id): id is string => !!id))].sort(),
    [items],
  );
  const targets = useMemo(
    () =>
      vendors.map((v) => ({
        vendorId: v.companyId,
        branchId: vendorBranches[v.companyId]?.id ?? null,
      })),
    [vendors, vendorBranches],
  );
  const input = useMemo(() => ({ targets, materialIds }), [targets, materialIds]);

  const { data, isError } = useQuery({
    queryKey: queryKeys.priceBooks.linePrices(input),
    queryFn: () => lookupPriceBookPrices(input),
    enabled: targets.length > 0 && materialIds.length > 0,
    staleTime: 60_000,
  });

  const priceOf = useMemo(() => {
    const map = new Map<string, PriceBookItemPriceDto>();
    for (const target of data?.targets ?? []) {
      for (const item of target.items) map.set(`${target.vendorId}|${item.materialId}`, item);
    }
    return map;
  }, [data]);

  // Nothing to price, or prices this user may not see: no card at all.
  if (targets.length === 0 || materialIds.length === 0 || isError) return null;

  const cell = (item: WizardLineItem, vendorId: string) => {
    if (!item.materialId) {
      return <Muted>{t('create.review.priceBook.reason.NO_ITEM')}</Muted>;
    }
    const price = priceOf.get(`${vendorId}|${item.materialId}`);
    if (!price) return <Muted>…</Muted>;
    if (price.status !== 'PRICED' || price.price === null) {
      const reason = price.status === 'PRICED' ? 'NO_PRICE' : price.status;
      return <Muted>{t(`create.review.priceBook.reason.${reason}`)}</Muted>;
    }

    const amount = formatCurrency(Number(price.price));
    const perUnit = t('create.review.priceBook.perUnit', {
      price: amount,
      unit: price.sellingUnit ?? '',
    });
    const lineUnit = normalizeUnit(item.uom);
    if (lineUnit === price.sellingUnit) return <span>{perUnit}</span>;
    if (lineUnit !== null && lineUnit === price.baseUnit) {
      const packs = suggestPacks(item.quantity, Number(price.packQuantity));
      return (
        <span className="flex flex-col">
          <span>{perUnit}</span>
          {packs && (
            <span className="text-xs text-muted-foreground">
              {t('create.review.priceBook.conversion', {
                needed: qty(item.quantity),
                baseUnit: price.baseUnit,
                packQuantity: qty(Number(price.packQuantity)),
                sellingUnit: price.sellingUnit,
                packs: packs.packs,
                covered: qty(packs.covered),
              })}
            </span>
          )}
        </span>
      );
    }
    return (
      <span className="flex flex-col">
        <span>{perUnit}</span>
        <span className="text-xs text-muted-foreground">
          {t('create.review.priceBook.otherUnit')}
        </span>
      </span>
    );
  };

  return (
    <section className="bg-card rounded-lg border border-border" data-testid="price-book-prices">
      <div className="px-5 py-4 border-b border-border">
        <h3 className="text-base font-semibold text-foreground">
          {t('create.review.priceBook.title')}
        </h3>
        <p className="text-xs text-muted-foreground mt-1">
          {t('create.review.priceBook.subtitle')}
        </p>
      </div>
      <div className="p-5">
        <div className="rounded-lg border border-border overflow-hidden">
          <ScrollTable>
            <table className="w-full text-sm" style={{ minWidth: 240 + vendors.length * 200 }}>
              <thead>
                <tr className={TABLE_HEADER_ROW}>
                  <th className={TABLE_TH}>{t('create.review.colItemMaterial')}</th>
                  {vendors.map((v) => {
                    const branch = vendorBranches[v.companyId];
                    return (
                      <th key={v.companyId} className={TABLE_TH}>
                        {v.companyName}
                        {branch && (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {branch.name} ({branch.code})
                          </span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.key} className={TABLE_BODY_ROW}>
                    <td className="py-2.5 px-3 text-foreground">
                      {item.materialName}
                      <span className="block text-xs text-muted-foreground">
                        {qty(item.quantity)} {item.uom}
                      </span>
                    </td>
                    {vendors.map((v) => (
                      <td
                        key={v.companyId}
                        className="py-2.5 px-3 align-top"
                        data-testid={`price-book-cell-${item.key}-${v.companyId}`}
                      >
                        {cell(item, v.companyId)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        </div>
      </div>
    </section>
  );
}

function Muted({ children }: { children: React.ReactNode }) {
  return <span className="text-xs text-muted-foreground">{children}</span>;
}
