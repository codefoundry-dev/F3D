import { type SupplierListingDto } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { listingConversion, unitLabel } from '@forethread/shared-types/client';
import { Button, ConfirmDialog } from '@forethread/ui-components';
import { useState } from 'react';

import { useSupplierListingMutations, useSupplierListings } from '../hooks/useSupplierListings';

import { SupplierListingModal } from './SupplierListingModal';

const DASH = '—';

export interface SupplierListingsSectionProps {
  materialId: string;
  itemName: string;
  /**
   * The code still held on the item itself. Until it has been turned into a
   * listing it is offered as the starting code of a new one.
   */
  legacyCode?: string | null;
  /** The item's Base Unit: what every listing's Pack Quantity is counted in. */
  baseUnit: string;
  canManage: boolean;
}

const quantityFormat = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 4 });

/**
 * The Supplier Listings of a Master Catalogue item (FOR-410, ADR-0021): each
 * supplier's own product code, name and selling unit for it, and what a price
 * from that supplier is a price for, in the item's Base Unit (FOR-411). A table
 * on wide screens, stacked cards on a phone.
 */
export function SupplierListingsSection({
  materialId,
  itemName,
  legacyCode,
  baseUnit,
  canManage,
}: SupplierListingsSectionProps) {
  const { t } = useTranslation(['materialCatalogue']);
  const { data, isLoading, isError } = useSupplierListings(materialId);
  const { remove } = useSupplierListingMutations(materialId);

  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<SupplierListingDto | null>(null);
  const [removing, setRemoving] = useState<SupplierListingDto | null>(null);

  const listings = data ?? [];
  const code = legacyCode?.trim();
  const startingCode = code && !listings.some((l) => l.supplierCode === code) ? code : undefined;

  // What a price from this supplier is a price for. Without a Pack Quantity a
  // price per drum cannot be read as a price per metre.
  const priceBasis = (l: SupplierListingDto, idSuffix = '') => {
    const conversion = listingConversion({
      baseUnit,
      sellingUnit: l.sellingUnit,
      packQuantity: l.packQuantity,
    });
    if (!conversion.known) {
      return (
        <span
          className="text-muted-foreground"
          data-testid={`supplier-listing-basis-${l.id}${idSuffix}`}
        >
          {t('supplierListings.priceBasis.unknown')}
        </span>
      );
    }
    return (
      <span data-testid={`supplier-listing-basis-${l.id}${idSuffix}`}>
        {conversion.sameUnit
          ? t('supplierListings.priceBasis.perBaseUnit', { baseUnit })
          : t('supplierListings.priceBasis.perPack', {
              sellingUnit: l.sellingUnit,
              quantity: quantityFormat.format(conversion.baseUnitsPerSellingUnit),
              baseUnit,
            })}
      </span>
    );
  };

  // Both layouts are in the DOM (CSS shows one), so the card's ids differ.
  const actions = (l: SupplierListingDto, idSuffix = '') =>
    canManage ? (
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => setEditing(l)}
          aria-label={t('supplierListings.editAria', { supplier: l.supplier.name })}
          data-testid={`supplier-listing-edit-${l.id}${idSuffix}`}
        >
          {t('supplierListings.edit')}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setRemoving(l)}
          aria-label={t('supplierListings.removeAria', { supplier: l.supplier.name })}
          data-testid={`supplier-listing-remove-${l.id}${idSuffix}`}
        >
          {t('supplierListings.remove')}
        </Button>
      </div>
    ) : null;

  return (
    <section
      className="rounded-2xl border border-border bg-card p-6"
      data-testid="supplier-listings"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">{t('supplierListings.title')}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t('supplierListings.subtitle')}</p>
        </div>
        {canManage && (
          <Button size="sm" onClick={() => setAdding(true)} data-testid="supplier-listing-add">
            {t('supplierListings.add')}
          </Button>
        )}
      </div>

      <div className="mt-5">
        {isLoading && (
          <p role="status" className="text-sm text-muted-foreground">
            {t('supplierListings.loading')}
          </p>
        )}
        {isError && (
          <p role="alert" className="text-sm text-destructive">
            {t('supplierListings.loadFailed')}
          </p>
        )}
        {!isLoading && !isError && listings.length === 0 && (
          <p className="text-sm text-muted-foreground" data-testid="supplier-listings-empty">
            {t('supplierListings.empty')}
          </p>
        )}

        {listings.length > 0 && (
          <>
            {/* Wide screens: a table. */}
            <div className="overflow-x-auto max-md:hidden">
              <table className="w-full text-left text-sm">
                <thead className="text-muted-foreground">
                  <tr className="border-b border-border">
                    <th className="py-2 pr-4 font-medium">
                      {t('supplierListings.columns.supplier')}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t('supplierListings.columns.supplierCode')}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t('supplierListings.columns.productName')}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t('supplierListings.columns.sellingUnit')}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t('supplierListings.columns.priceBasis')}
                    </th>
                    {canManage && (
                      <th className="py-2 font-medium">
                        <span className="sr-only">{t('supplierListings.columns.actions')}</span>
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-foreground">
                  {listings.map((l) => (
                    <tr key={l.id} data-testid={`supplier-listing-row-${l.id}`}>
                      <td className="py-2 pr-4 font-medium">{l.supplier.name}</td>
                      <td className="py-2 pr-4">{l.supplierCode}</td>
                      <td className="py-2 pr-4">{l.productName ?? DASH}</td>
                      <td className="py-2 pr-4">
                        {l.sellingUnit ? unitLabel(l.sellingUnit) : DASH}
                      </td>
                      <td className="py-2 pr-4">{priceBasis(l)}</td>
                      {canManage && (
                        <td className="py-2">
                          <div className="flex justify-end">{actions(l)}</div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Phones: one card per listing. */}
            <ul className="space-y-3 md:hidden">
              {listings.map((l) => (
                <li key={l.id} className="rounded-xl border border-border p-3">
                  <p className="text-sm font-medium text-foreground">{l.supplier.name}</p>
                  <dl className="mt-2 space-y-1 text-sm">
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">
                        {t('supplierListings.columns.supplierCode')}
                      </dt>
                      <dd className="min-w-0 break-words text-right text-foreground">
                        {l.supplierCode}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">
                        {t('supplierListings.columns.productName')}
                      </dt>
                      <dd className="min-w-0 break-words text-right text-foreground">
                        {l.productName ?? DASH}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">
                        {t('supplierListings.columns.sellingUnit')}
                      </dt>
                      <dd className="text-right text-foreground">
                        {l.sellingUnit ? unitLabel(l.sellingUnit) : DASH}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-muted-foreground">
                        {t('supplierListings.columns.priceBasis')}
                      </dt>
                      <dd className="text-right text-foreground">{priceBasis(l, '-card')}</dd>
                    </div>
                  </dl>
                  {canManage && <div className="mt-3">{actions(l, '-card')}</div>}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {(adding || editing) && (
        <SupplierListingModal
          materialId={materialId}
          itemName={itemName}
          baseUnit={baseUnit}
          listing={editing}
          listedSupplierIds={listings.map((l) => l.supplier.id)}
          defaults={{ supplierCode: startingCode }}
          onClose={() => {
            setAdding(false);
            setEditing(null);
          }}
        />
      )}

      {removing && (
        <ConfirmDialog
          title={t('supplierListings.removeDialog.title')}
          message={t('supplierListings.removeDialog.message', {
            supplier: removing.supplier.name,
            code: removing.supplierCode,
          })}
          confirmLabel={t('supplierListings.removeDialog.confirm')}
          cancelLabel={t('supplierListings.removeDialog.cancel')}
          confirmVariant="destructive"
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            remove.mutate(removing.id);
            setRemoving(null);
          }}
        />
      )}
    </section>
  );
}
