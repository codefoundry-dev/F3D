import { type SupplierListingDto } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { isUnitCode } from '@forethread/shared-types/client';
import {
  Button,
  CustomDropdown,
  GridModal,
  Input,
  onDecimalOnly,
  useDebounce,
} from '@forethread/ui-components';
import MaterialCatalogueIcon from '@forethread/ui-components/assets/icons/material-catalogue.svg?react';
import { type FormEvent, useMemo, useState } from 'react';

import { useSupplierListingMutations, useSupplierOptions } from '../hooks/useSupplierListings';
import { unitListOptions, withValue } from '../lib/materialFormOptions';

export interface SupplierListingModalProps {
  materialId: string;
  /** The item's name, for the modal's subtitle. */
  itemName: string;
  /** The item's Base Unit: what the Pack Quantity is counted in. */
  baseUnit: string;
  /** When provided, the modal edits this listing; otherwise it adds one. */
  listing?: SupplierListingDto | null;
  /** Suppliers that already have a listing on this item (one per supplier). */
  listedSupplierIds?: string[];
  /** Starting values for a new listing. */
  defaults?: { supplierCode?: string; productName?: string; sellingUnit?: string };
  onClose: () => void;
}

/**
 * Add or edit a Supplier Listing (FOR-410): which supplier, their own product
 * code, the name they use and the unit they sell in. The supplier is fixed
 * once the listing exists.
 *
 * The selling unit comes from the fixed unit list, and the Pack Quantity says
 * how many of the item's Base Unit one selling unit holds (FOR-411). It is
 * optional: left empty, the listing's conversion is simply not known yet.
 */
export function SupplierListingModal({
  materialId,
  itemName,
  baseUnit,
  listing,
  listedSupplierIds = [],
  defaults,
  onClose,
}: SupplierListingModalProps) {
  const { t } = useTranslation(['materialCatalogue']);
  const isEdit = Boolean(listing);
  const { create, update, saveErrorText } = useSupplierListingMutations(materialId);

  const [supplierId, setSupplierId] = useState(listing?.supplier.id ?? '');
  const [supplierCode, setSupplierCode] = useState(
    listing?.supplierCode ?? defaults?.supplierCode ?? '',
  );
  const [productName, setProductName] = useState(
    listing ? (listing.productName ?? '') : (defaults?.productName ?? ''),
  );
  const [sellingUnit, setSellingUnit] = useState(
    listing ? (listing.sellingUnit ?? '') : (defaults?.sellingUnit ?? ''),
  );
  const [packQuantity, setPackQuantity] = useState(
    listing?.packQuantity === null || listing?.packQuantity === undefined
      ? ''
      : String(listing.packQuantity),
  );
  const [fieldError, setFieldError] = useState<{
    supplier?: string;
    code?: string;
    packQuantity?: string;
  }>({});
  const [saveError, setSaveError] = useState<string | null>(null);

  const [supplierSearch, setSupplierSearch] = useState('');
  const debouncedSearch = useDebounce(supplierSearch.trim(), 300);
  const suppliers = useSupplierOptions(isEdit ? '' : debouncedSearch);

  // A supplier has one listing per item, so those already listed are not offered.
  const supplierOptions = useMemo(() => {
    const listed = new Set(listedSupplierIds);
    return (suppliers.data ?? []).filter((o) => !listed.has(o.value));
  }, [suppliers.data, listedSupplierIds]);

  const nothingToOffer =
    !isEdit && suppliers.isSuccess && supplierOptions.length === 0 && debouncedSearch === '';

  // A unit an older listing holds that is not on the list stays selectable,
  // so the listing can be saved without changing it.
  const sellingUnitOptions = useMemo(
    () => [
      { value: '', label: t('supplierListings.modal.sellingUnitNone') },
      ...withValue(unitListOptions, sellingUnit),
    ],
    [sellingUnit, t],
  );

  // A Pack Quantity counts the Base Unit inside one selling unit, so it needs
  // both, and there is nothing to convert when they are the same unit.
  const sameUnit = sellingUnit !== '' && sellingUnit === baseUnit;
  const baseUnitListed = isUnitCode(baseUnit);
  const packQuantityOff = sellingUnit === '' || sameUnit || !baseUnitListed;
  const packQuantityHint = !baseUnitListed
    ? t('supplierListings.modal.packQuantityNeedsBaseUnit')
    : sellingUnit === ''
      ? t('supplierListings.modal.packQuantityNoUnit')
      : sameUnit
        ? t('supplierListings.modal.packQuantitySameUnit')
        : t('supplierListings.modal.packQuantityHint', { baseUnit, sellingUnit });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const code = supplierCode.trim();
    const typedQuantity = packQuantityOff ? '' : packQuantity.trim();
    const quantity = typedQuantity === '' ? null : Number(typedQuantity);
    const errors: { supplier?: string; code?: string; packQuantity?: string } = {};
    if (!isEdit && !supplierId) errors.supplier = t('supplierListings.errors.supplierRequired');
    if (!code) errors.code = t('supplierListings.errors.codeRequired');
    if (quantity !== null && !(Number.isFinite(quantity) && quantity > 0)) {
      errors.packQuantity = t('supplierListings.errors.packQuantityInvalid');
    }
    setFieldError(errors);
    if (errors.supplier || errors.code || errors.packQuantity) return;

    setSaveError(null);
    const fields = {
      supplierCode: code,
      productName: productName.trim(),
      sellingUnit,
      packQuantity: quantity,
    };
    const handlers = {
      onSuccess: onClose,
      onError: (err: unknown) => setSaveError(saveErrorText(err)),
    };
    if (listing) update.mutate({ listingId: listing.id, ...fields }, handlers);
    else create.mutate({ supplierId, ...fields }, handlers);
  };

  return (
    <GridModal
      onClose={onClose}
      icon={<MaterialCatalogueIcon className="size-6 text-gray-700" />}
      title={isEdit ? t('supplierListings.modal.editTitle') : t('supplierListings.modal.addTitle')}
      description={t('supplierListings.modal.subtitle', { item: itemName })}
    >
      <form
        onSubmit={handleSubmit}
        className="space-y-4"
        data-testid="supplier-listing-form"
        noValidate
      >
        <div className="space-y-1.5">
          <span className="text-sm font-medium text-foreground">
            {t('supplierListings.modal.supplierLabel')}
          </span>
          {listing ? (
            <p className="text-sm text-foreground" data-testid="supplier-listing-supplier">
              {listing.supplier.name}
            </p>
          ) : (
            <div data-testid="supplier-listing-supplier">
              <CustomDropdown
                options={supplierOptions}
                value={supplierId}
                onChange={(value) => {
                  setSupplierId(value);
                  setFieldError((f) => ({ ...f, supplier: undefined }));
                }}
                placeholder={t('supplierListings.modal.supplierPlaceholder')}
                searchable
                searchPlaceholder={t('supplierListings.modal.supplierSearch')}
                onSearchChange={setSupplierSearch}
                error={Boolean(fieldError.supplier)}
              />
            </div>
          )}
          {nothingToOffer && (
            <p className="text-sm text-muted-foreground">
              {t('supplierListings.modal.allSuppliersListed')}
            </p>
          )}
          {fieldError.supplier && (
            <p role="alert" className="text-sm text-destructive">
              {fieldError.supplier}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="supplier-listing-code" className="text-sm font-medium text-foreground">
            {t('supplierListings.modal.codeLabel')}
          </label>
          <Input
            id="supplier-listing-code"
            value={supplierCode}
            onChange={(e) => {
              setSupplierCode(e.target.value);
              setFieldError((f) => ({ ...f, code: undefined }));
            }}
            placeholder={t('supplierListings.modal.codePlaceholder')}
            maxLength={100}
            data-testid="supplier-listing-code"
          />
          {fieldError.code && (
            <p role="alert" className="text-sm text-destructive">
              {fieldError.code}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="supplier-listing-name" className="text-sm font-medium text-foreground">
            {t('supplierListings.modal.productNameLabel')}
          </label>
          <Input
            id="supplier-listing-name"
            value={productName}
            onChange={(e) => setProductName(e.target.value)}
            maxLength={255}
            data-testid="supplier-listing-name"
          />
        </div>

        <div className="space-y-1.5">
          <span className="text-sm font-medium text-foreground">
            {t('supplierListings.modal.sellingUnitLabel')}
          </span>
          <div data-testid="supplier-listing-unit">
            <CustomDropdown
              options={sellingUnitOptions}
              value={sellingUnit}
              onChange={setSellingUnit}
              placeholder={t('supplierListings.modal.sellingUnitPlaceholder')}
              searchable
              searchPlaceholder={t('supplierListings.modal.sellingUnitSearch')}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="supplier-listing-pack-quantity"
            className="text-sm font-medium text-foreground"
          >
            {t('supplierListings.modal.packQuantityLabel')}
          </label>
          <Input
            id="supplier-listing-pack-quantity"
            inputMode="decimal"
            onKeyDown={onDecimalOnly}
            value={packQuantityOff ? '' : packQuantity}
            onChange={(e) => {
              setPackQuantity(e.target.value);
              setFieldError((f) => ({ ...f, packQuantity: undefined }));
            }}
            placeholder={packQuantityOff ? '' : t('supplierListings.modal.packQuantityPlaceholder')}
            disabled={packQuantityOff}
            aria-describedby="supplier-listing-pack-quantity-hint"
            data-testid="supplier-listing-pack-quantity"
          />
          <p
            id="supplier-listing-pack-quantity-hint"
            className="text-xs text-muted-foreground"
            data-testid="supplier-listing-pack-quantity-hint"
          >
            {packQuantityHint}
          </p>
          {fieldError.packQuantity && (
            <p role="alert" className="text-sm text-destructive">
              {fieldError.packQuantity}
            </p>
          )}
        </div>

        {saveError && (
          <p role="alert" className="text-sm text-destructive" data-testid="supplier-listing-error">
            {saveError}
          </p>
        )}

        <div className="space-y-2 pt-2">
          <Button
            type="submit"
            className="w-full"
            isLoading={create.isPending || update.isPending}
            data-testid="supplier-listing-submit"
          >
            {isEdit ? t('supplierListings.modal.save') : t('supplierListings.modal.create')}
          </Button>
          <Button type="button" variant="outline" className="w-full" onClick={onClose}>
            {t('supplierListings.modal.cancel')}
          </Button>
        </div>
      </form>
    </GridModal>
  );
}
