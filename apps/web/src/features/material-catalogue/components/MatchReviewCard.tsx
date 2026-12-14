import {
  type CatalogueItemSummaryDto,
  type ListingPackInput,
  type SupplierListingReviewDto,
  type SupplierListingReviewView,
} from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { unitLabel, UNITS } from '@forethread/shared-types/client';
import { Button } from '@forethread/ui-components';
import { useState } from 'react';

import { errorMessage } from '../hooks/useMaterialMutations';
import { useMaterialCategories } from '../hooks/useMaterials';
import { useSupplierListingReviewMutations } from '../hooks/useSupplierListingReviews';

import { CatalogueItemLine, CatalogueItemPicker } from './CatalogueItemPicker';

const numberFormat = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 4 });
const INPUT =
  'block w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground';

/** An item is counted in a unit that is not itself a kind of pack. */
const BASE_UNITS = UNITS.filter((u) => u.kind !== 'pack');

/**
 * One listing in the review queue (FOR-415), with the decisions a person can
 * make on it. A held listing is attached to a suggested item or to another
 * one, made into a new item, or its suggestions are rejected. An attached
 * listing with a pack quantity read from its name has that confirmed,
 * corrected or dismissed. The pack quantity is never filled in for the person:
 * they press "Use this" or type it.
 */
export function MatchReviewCard({
  listing,
  view,
  onDone,
}: {
  listing: SupplierListingReviewDto;
  view: SupplierListingReviewView;
  onDone: (message: string) => void;
}) {
  const { t } = useTranslation(['materialCatalogue']);
  const { attach, createItem, reject, setPack } = useSupplierListingReviewMutations();
  const categories = useMaterialCategories();

  const [candidateId, setCandidateId] = useState(listing.candidates[0]?.item.id ?? '');
  const [picking, setPicking] = useState(false);
  const [other, setOther] = useState<CatalogueItemSummaryDto | null>(null);
  const [sellingUnit, setSellingUnit] = useState(listing.sellingUnit ?? '');
  const [quantity, setQuantity] = useState(
    listing.packQuantity === null ? '' : String(listing.packQuantity),
  );
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState(listing.productName ?? '');
  const [baseUnit, setBaseUnit] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [manufacturer, setManufacturer] = useState(listing.manufacturer ?? '');
  const [partNumber, setPartNumber] = useState(listing.manufacturerPartNumber ?? '');
  const [error, setError] = useState<string | null>(null);

  const chosen: CatalogueItemSummaryDto | null =
    view === 'PACK'
      ? listing.item
      : picking
        ? other
        : (listing.candidates.find((c) => c.item.id === candidateId)?.item ?? null);
  // What the pack quantity is counted in: the chosen item's unit, or the new item's.
  const countedIn = creating ? baseUnit : (chosen?.uom ?? '');
  const busy = attach.isPending || createItem.isPending || reject.isPending || setPack.isPending;
  const fail = (e: unknown) => setError(errorMessage(e, t('matchReview.errors.failed')));
  const itemLabel = (item: CatalogueItemSummaryDto | null) =>
    item ? `${item.internalId ?? ''} ${item.name}`.trim() : '';

  /** The pack fields as they are sent, or null (with the error shown) when they cannot be. */
  const readPack = (): ListingPackInput | null => {
    const typed = quantity.trim();
    if (!typed) return sellingUnit ? { sellingUnit } : {};
    const packQuantity = Number(typed);
    if (!Number.isFinite(packQuantity) || packQuantity <= 0) {
      setError(t('matchReview.errors.quantity'));
      return null;
    }
    if (!sellingUnit) {
      setError(t('matchReview.errors.unit'));
      return null;
    }
    return { sellingUnit, packQuantity };
  };

  const onAttach = () => {
    setError(null);
    if (!chosen) return setError(t('matchReview.errors.chooseItem'));
    const pack = readPack();
    if (!pack) return;
    attach.mutate(
      { id: listing.id, input: { materialId: chosen.id, ...pack } },
      {
        onSuccess: (result) =>
          onDone(
            t('matchReview.done.attached', {
              code: listing.supplierCode,
              item: itemLabel(result.item),
            }),
          ),
        onError: fail,
      },
    );
  };

  const onCreate = () => {
    setError(null);
    if (!name.trim()) return setError(t('matchReview.errors.name'));
    if (!baseUnit) return setError(t('matchReview.errors.baseUnit'));
    const pack = readPack();
    if (!pack) return;
    createItem.mutate(
      {
        id: listing.id,
        input: {
          name: name.trim(),
          uom: baseUnit,
          ...(categoryId && { categoryId }),
          manufacturer: manufacturer.trim() || null,
          manufacturerPartNumber: partNumber.trim() || null,
          ...pack,
        },
      },
      {
        onSuccess: (result) =>
          onDone(
            t('matchReview.done.created', {
              code: listing.supplierCode,
              item: itemLabel(result.item),
            }),
          ),
        onError: fail,
      },
    );
  };

  const onReject = () => {
    setError(null);
    reject.mutate(listing.id, {
      onSuccess: () => onDone(t('matchReview.done.rejected', { code: listing.supplierCode })),
      onError: fail,
    });
  };

  const onSavePack = () => {
    setError(null);
    if (!quantity.trim()) return setError(t('matchReview.errors.quantity'));
    const pack = readPack();
    if (!pack) return;
    setPack.mutate(
      { id: listing.id, input: pack },
      {
        onSuccess: () => onDone(t('matchReview.done.pack', { code: listing.supplierCode })),
        onError: fail,
      },
    );
  };

  const onDismissPack = () => {
    setError(null);
    setPack.mutate(
      { id: listing.id, input: {} },
      {
        onSuccess: () =>
          onDone(t('matchReview.done.packDismissed', { code: listing.supplierCode })),
        onError: fail,
      },
    );
  };

  const facts = [
    [t('matchReview.listing.manufacturer'), listing.manufacturer],
    [t('matchReview.listing.partNumber'), listing.manufacturerPartNumber],
    [t('matchReview.listing.barcode'), listing.barcode],
  ].filter((fact): fact is [string, string] => Boolean(fact[1]));

  const suggested = listing.suggestedPackQuantity;
  const tid = `review-${listing.id}`;

  return (
    <article className="space-y-4 rounded-2xl border border-border bg-card p-5" data-testid={tid}>
      <header className="flex items-start gap-3">
        {listing.imageUrl && (
          <img
            src={listing.imageUrl}
            alt=""
            className="h-14 w-14 shrink-0 rounded-lg border border-border object-cover"
          />
        )}
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-base font-semibold text-foreground">
            {listing.productName ?? listing.supplierCode}
          </h3>
          <p className="text-sm text-muted-foreground">
            {listing.supplier.name} ·{' '}
            {t('matchReview.listing.code', { code: listing.supplierCode })}
          </p>
          {facts.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {facts.map(([label, value]) => `${label}: ${value}`).join(' · ')}
            </p>
          )}
        </div>
      </header>

      {view === 'PACK' && listing.item && (
        <div className="space-y-1.5">
          <span className="text-sm font-medium text-foreground">
            {t('matchReview.listing.attachedTo')}
          </span>
          <div className="rounded-lg border border-border p-3">
            <CatalogueItemLine item={listing.item} />
          </div>
        </div>
      )}

      {view !== 'PACK' && !creating && (
        <fieldset className="space-y-2" disabled={busy}>
          <legend className="text-sm font-medium text-foreground">
            {t('matchReview.candidates.title')}
          </legend>
          {listing.candidates.length === 0 && (
            <p className="text-sm text-muted-foreground" data-testid={`${tid}-no-candidates`}>
              {t('matchReview.candidates.none')}
            </p>
          )}
          {listing.candidates.map((candidate) => (
            <label
              key={candidate.item.id}
              className="flex items-start gap-3 rounded-lg border border-border p-3"
            >
              <input
                type="radio"
                name={`${tid}-item`}
                className="mt-1"
                checked={!picking && candidateId === candidate.item.id}
                onChange={() => {
                  setCandidateId(candidate.item.id);
                  setPicking(false);
                }}
                data-testid={`${tid}-candidate-${candidate.item.id}`}
              />
              <span className="min-w-0 flex-1">
                <CatalogueItemLine item={candidate.item} />
                <span className="block text-xs text-muted-foreground">
                  {t('matchReview.candidates.confidence', {
                    percent: Math.round(candidate.confidence * 100),
                  })}
                  {' · '}
                  {t(`matchReview.reasons.${candidate.reason}`)}
                </span>
              </span>
            </label>
          ))}
          {picking ? (
            <CatalogueItemPicker
              label={t('matchReview.picker.label')}
              value={other}
              onChange={setOther}
              testId={`${tid}-picker`}
            />
          ) : (
            <button
              type="button"
              className="text-sm font-medium text-primary hover:underline"
              onClick={() => setPicking(true)}
              data-testid={`${tid}-other`}
            >
              {t('matchReview.picker.open')}
            </button>
          )}
        </fieldset>
      )}

      {creating && (
        <fieldset className="space-y-3" disabled={busy} data-testid={`${tid}-new-item`}>
          <legend className="text-sm font-medium text-foreground">
            {t('matchReview.newItem.title')}
          </legend>
          <label className="block space-y-1.5 text-sm text-foreground">
            {t('matchReview.newItem.name')}
            <input
              className={INPUT}
              value={name}
              maxLength={255}
              onChange={(e) => setName(e.target.value)}
              data-testid={`${tid}-name`}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm text-foreground">
              {t('matchReview.newItem.baseUnit')}
              <select
                className={INPUT}
                value={baseUnit}
                onChange={(e) => setBaseUnit(e.target.value)}
                data-testid={`${tid}-base-unit`}
              >
                <option value="">{t('matchReview.newItem.chooseUnit')}</option>
                {BASE_UNITS.map((u) => (
                  <option key={u.code} value={u.code}>
                    {unitLabel(u.code)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5 text-sm text-foreground">
              {t('matchReview.newItem.category')}
              <select
                className={INPUT}
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                data-testid={`${tid}-category`}
              >
                <option value="">{t('matchReview.newItem.uncategorised')}</option>
                {(categories.data ?? [])
                  .filter((c) => c.isActive)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="block space-y-1.5 text-sm text-foreground">
              {t('matchReview.newItem.manufacturer')}
              <input
                className={INPUT}
                value={manufacturer}
                maxLength={255}
                onChange={(e) => setManufacturer(e.target.value)}
                data-testid={`${tid}-manufacturer`}
              />
            </label>
            <label className="block space-y-1.5 text-sm text-foreground">
              {t('matchReview.newItem.partNumber')}
              <input
                className={INPUT}
                value={partNumber}
                maxLength={255}
                onChange={(e) => setPartNumber(e.target.value)}
                data-testid={`${tid}-part-number`}
              />
            </label>
          </div>
        </fieldset>
      )}

      <fieldset className="space-y-2" disabled={busy}>
        <legend className="text-sm font-medium text-foreground">
          {t('matchReview.pack.title')}
        </legend>
        {suggested !== null && (
          <p className="text-sm text-muted-foreground" data-testid={`${tid}-suggestion`}>
            {t('matchReview.pack.suggested', {
              quantity: numberFormat.format(suggested),
              // Unit codes read best inside a sentence: "100 m per drum".
              baseUnit: listing.suggestedBaseUnit ?? '',
              sellingUnit: listing.suggestedSellingUnit ?? '',
            })}{' '}
            <button
              type="button"
              className="font-medium text-primary hover:underline"
              onClick={() => {
                setQuantity(String(suggested));
                setSellingUnit(listing.suggestedSellingUnit ?? sellingUnit);
                setError(null);
              }}
              data-testid={`${tid}-use-suggestion`}
            >
              {t('matchReview.pack.use')}
            </button>
          </p>
        )}
        {suggested !== null &&
          countedIn &&
          listing.suggestedBaseUnit &&
          listing.suggestedBaseUnit !== countedIn && (
            <p
              role="alert"
              className="text-sm text-destructive"
              data-testid={`${tid}-unit-differs`}
            >
              {t('matchReview.pack.differs', {
                suggested: unitLabel(listing.suggestedBaseUnit),
                baseUnit: unitLabel(countedIn),
              })}
            </p>
          )}
        <div className="grid max-w-xl gap-3 sm:grid-cols-2">
          <label className="block space-y-1.5 text-sm text-foreground">
            {t('matchReview.pack.sellingUnit')}
            <select
              className={INPUT}
              value={sellingUnit}
              onChange={(e) => setSellingUnit(e.target.value)}
              data-testid={`${tid}-selling-unit`}
            >
              <option value="">{t('matchReview.pack.noUnit')}</option>
              {UNITS.map((u) => (
                <option key={u.code} value={u.code}>
                  {unitLabel(u.code)}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5 text-sm text-foreground">
            {countedIn
              ? t('matchReview.pack.quantity', { baseUnit: unitLabel(countedIn) })
              : t('matchReview.pack.quantityNoUnit')}
            <input
              className={INPUT}
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              data-testid={`${tid}-pack-quantity`}
            />
          </label>
        </div>
      </fieldset>

      {error && (
        <p role="alert" className="text-sm text-destructive" data-testid={`${tid}-error`}>
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {view === 'PACK' && (
          <>
            <Button
              type="button"
              onClick={onSavePack}
              isLoading={setPack.isPending}
              disabled={busy}
              data-testid={`${tid}-save-pack`}
            >
              {t('matchReview.actions.savePack')}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={onDismissPack}
              disabled={busy}
              data-testid={`${tid}-dismiss-pack`}
            >
              {t('matchReview.actions.dismissPack')}
            </Button>
          </>
        )}
        {view !== 'PACK' && !creating && (
          <>
            <Button
              type="button"
              onClick={onAttach}
              isLoading={attach.isPending}
              disabled={busy}
              data-testid={`${tid}-attach`}
            >
              {t('matchReview.actions.attach')}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCreating(true);
                setError(null);
              }}
              disabled={busy}
              data-testid={`${tid}-create`}
            >
              {t('matchReview.actions.newItem')}
            </Button>
            {view === 'REVIEW' && (
              <Button
                type="button"
                variant="outline"
                onClick={onReject}
                disabled={busy}
                data-testid={`${tid}-reject`}
              >
                {t('matchReview.actions.reject')}
              </Button>
            )}
          </>
        )}
        {creating && (
          <>
            <Button
              type="button"
              onClick={onCreate}
              isLoading={createItem.isPending}
              disabled={busy}
              data-testid={`${tid}-create-confirm`}
            >
              {t('matchReview.actions.create')}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCreating(false);
                setError(null);
              }}
              disabled={busy}
              data-testid={`${tid}-create-cancel`}
            >
              {t('matchReview.actions.cancel')}
            </Button>
          </>
        )}
      </div>
    </article>
  );
}
