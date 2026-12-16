import { type MaterialDetailDto, type MaterialDimensions } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { usePageTitleStore } from '@forethread/rfq-shared';
import { isUnitCode, unitLabel } from '@forethread/shared-types/client';
import { Button } from '@forethread/ui-components';
import BackArrowIcon from '@forethread/ui-components/assets/icons/back-arrow.svg?react';
import EditIcon from '@forethread/ui-components/assets/icons/edit.svg?react';
import ImageIcon from '@forethread/ui-components/assets/icons/image.svg?react';
import { type ReactNode, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { ROUTES } from '@/app/route-config';
import { usePermissions } from '@/shared/role';

import { ConfirmMaterialModal } from '../components/ConfirmMaterialModal';
import { MaterialAttributesSection } from '../components/MaterialAttributesSection';
import { MaterialStatusBadge } from '../components/MaterialStatusBadge';
import { SupplierListingsSection } from '../components/SupplierListingsSection';
import { useMaterial } from '../hooks/useMaterial';
import { useMaterialMutations } from '../hooks/useMaterialMutations';
import { FieldIcon } from '../icons/fieldIcons';
import { TrashSimpleIcon } from '../icons/phosphor';
import { formatLongDate, formatPrice } from '../lib/format';
import { specificDataLabel } from '../lib/specificDataSchema';

const DASH = '—';

function val(v: string | number | null | undefined): string {
  if (v === null || v === undefined || v === '') return DASH;
  return String(v);
}

function dim(d: MaterialDimensions | null, key: keyof MaterialDimensions): string {
  if (!d) return DASH;
  const entry = d[key];
  if (!entry || typeof entry !== 'object') return DASH;
  if ('value' in entry) {
    if (entry.value === null || entry.value === undefined) return DASH;
    return entry.uom ? `${entry.value} ${entry.uom}` : String(entry.value);
  }
  return DASH;
}

function Field({ label, field, children }: { label: string; field?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-sm text-muted-foreground">{label}</p>
      <div className="mt-1 flex items-center gap-2 text-sm text-foreground">
        {field && (
          <span className="shrink-0 text-gray-500">
            <FieldIcon field={field} />
          </span>
        )}
        <span className="min-w-0 break-words">{children}</span>
      </div>
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="text-sm font-semibold text-foreground">{children}</h3>;
}

export default function MaterialDetailPage() {
  const { t } = useTranslation(['materialCatalogue']);
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { has } = usePermissions();
  const { data, isLoading, isError } = useMaterial(id);
  const { remove } = useMaterialMutations();
  const [showDelete, setShowDelete] = useState(false);

  // App-bar breadcrumb: Material Catalogue › <material name> (set once loaded).
  const setPageTitle = usePageTitleStore((s) => s.setTitle);
  useEffect(() => {
    if (data) {
      setPageTitle(data.name, null, ROUTES.materialCatalogue, [
        { label: t('page.title'), to: ROUTES.materialCatalogue },
        { label: data.name },
      ]);
    }
    return () => setPageTitle(null);
  }, [data, setPageTitle, t]);

  if (isLoading) {
    return (
      <div className="p-8">
        <p role="status" className="text-muted-foreground">
          {t('detail.loading')}
        </p>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="p-8 space-y-4">
        <button
          type="button"
          onClick={() => void navigate(ROUTES.materialCatalogue)}
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <BackArrowIcon className="w-4 h-4" />
          {t('detail.back')}
        </button>
        <p role="alert" className="text-destructive">
          {t('detail.notFound')}
        </p>
      </div>
    );
  }

  const material: MaterialDetailDto = data;
  const editCorePath = ROUTES.materialCatalogueEdit.replace(':id', material.id);
  const editAdditionalPath = ROUTES.materialCatalogueEditAdditional.replace(':id', material.id);
  const canEdit = has('material.update');
  const canDelete = has('material.delete');
  // Supplier Listings (FOR-410) belong to Master Catalogue items only, and the
  // super admin curates them.
  const showSupplierListings = !material.companyId && has('material.listSupplierListings');

  const EditButton = ({ to }: { to: string }) =>
    canEdit ? (
      <Button
        variant="ghost"
        size="sm"
        leftIcon={<EditIcon className="w-4 h-4" />}
        onClick={() => void navigate(to)}
        data-testid="material-detail-edit"
      >
        {t('detail.edit')}
      </Button>
    ) : null;

  const properties = material.properties
    ? Object.entries(material.properties).filter(
        ([, v]) => v !== null && v !== undefined && v !== '',
      )
    : [];

  return (
    <div className="p-8 space-y-6" data-testid="material-detail">
      {/* ── Header ──────────────────────────────────────────────────── */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void navigate(ROUTES.materialCatalogue)}
            // Phones: the top bar already has the back arrow.
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground max-md:hidden"
            aria-label={t('detail.back')}
            data-testid="material-detail-back"
          >
            <BackArrowIcon className="h-4 w-4" />
          </button>
          <h1 className="text-2xl font-semibold text-foreground">{material.name}</h1>
        </div>
        {canDelete && (
          <Button
            variant="destructive"
            leftIcon={<TrashSimpleIcon className="size-4" />}
            onClick={() => setShowDelete(true)}
            data-testid="material-detail-delete"
          >
            {t('detail.delete')}
          </Button>
        )}
      </div>

      {/* ── Core identification ─────────────────────────────────────── */}
      <section className="rounded-2xl border border-border bg-card p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-foreground">
            {t('detail.coreIdentification')}
          </h2>
          <EditButton to={editCorePath} />
        </div>

        <div className="mt-5 flex flex-col gap-6 lg:flex-row">
          <div className="lg:w-64 flex-shrink-0">
            {material.imageUrl ? (
              <img
                src={material.imageUrl}
                alt={material.name}
                className="w-full aspect-[4/5] object-cover rounded-xl border border-[#e8eaed]"
              />
            ) : (
              <div className="flex aspect-[4/5] w-full items-center justify-center rounded-xl border border-[#e8eaed] bg-[#f9f9fa] text-gray-300">
                <ImageIcon className="size-14" />
              </div>
            )}
          </div>

          <div className="flex-1 grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
            <Field label={t('detail.fields.internalId')} field="internalId">
              {val(material.internalId)}
            </Field>
            {/* No dedicated "material code" column exists on the catalogue model;
                the SKU is the material's code, so we surface it here too. */}
            <Field
              label={t(
                material.companyId ? 'detail.fields.companyCode' : 'detail.fields.materialCode',
              )}
              field="materialCode"
            >
              {val(material.sku)}
            </Field>
            <Field label={t('detail.fields.materialName')} field="name">
              {val(material.name)}
            </Field>
            <Field label={t('detail.fields.status')}>
              <MaterialStatusBadge status={material.status} />
            </Field>
            <Field label={t('detail.fields.categories')} field="category">
              {val(material.categoryName)}
            </Field>
            {/* On Master Catalogue items the type is held in the sub-category. */}
            <Field label={t('detail.fields.materialType')} field="materialType">
              {val(material.materialType ?? material.subCategory)}
            </Field>
            {material.companyId ? (
              <Field label={t('detail.fields.unitOfMeasure')} field="uom">
                {val(material.uom)}
              </Field>
            ) : (
              // A Master Catalogue item is counted in one Base Unit (FOR-411).
              <Field label={t('detail.fields.baseUnit')} field="uom">
                <span data-testid="material-detail-base-unit">
                  {isUnitCode(material.uom) ? unitLabel(material.uom) : val(material.uom)}
                </span>
                {!isUnitCode(material.uom) && (
                  <span
                    className="ml-2 inline-flex rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive"
                    data-testid="material-detail-unit-not-in-list"
                  >
                    {t('detail.unitNotInList')}
                  </span>
                )}
              </Field>
            )}
            <Field label={t('detail.fields.itemType')} field="itemType">
              {val(material.itemType)}
            </Field>
            <Field label={t('detail.fields.countryOfOrigin')} field="countryOfOrigin">
              {val(material.countryOfOrigin)}
            </Field>
            <Field label={t('detail.fields.manufacturer')} field="manufacturer">
              {val(material.manufacturer ?? material.brand)}
            </Field>
            <Field label={t('detail.fields.mpn')} field="mpn">
              {val(material.manufacturerPartNumber)}
            </Field>
            <Field label={t('detail.fields.seriesModel')} field="seriesModel">
              {val(material.manufacturerSeriesModel)}
            </Field>
            <Field label={t('detail.fields.upc')} field="upc">
              {val(material.upc)}
            </Field>
            <Field label={t('detail.fields.sku')} field="sku">
              {val(material.sku)}
            </Field>
            <Field label={t('detail.fields.gradeClass')} field="gradeClass">
              {val(material.gradeClass)}
            </Field>
            <Field label={t('detail.fields.colourFinish')} field="colourFinish">
              {val(material.colourFinish)}
            </Field>
            <Field label={t('detail.fields.size')} field="size">
              {val(material.size)}
            </Field>
            <Field label={t('detail.fields.pricePerUnit')} field="pricePerUnit">
              {material.pricePerUnit
                ? `${formatPrice(material.pricePerUnit, material.currency)}${
                    material.currency ? ` ${material.currency}` : ''
                  }`
                : DASH}
            </Field>
            <Field label={t('detail.fields.costCode')} field="costCode">
              {val(material.costCode)}
            </Field>
            <Field label={t('detail.fields.taxCode')} field="taxCode">
              {val(material.taxCode)}
            </Field>
            <Field label={t('detail.fields.lastModified')} field="lastModified">
              {formatLongDate(material.updatedAt)}
            </Field>
          </div>
        </div>

        <div className="mt-6 border-t border-border pt-4">
          <Field label={t('detail.fields.description')} field="description">
            {val(material.description)}
          </Field>
        </div>
      </section>

      {material.subCategory && !!material.attributes?.length && (
        <MaterialAttributesSection
          materialId={material.id}
          type={material.subCategory}
          attributes={material.attributes}
          canCheck={!material.companyId && has('material.manageAttributes')}
        />
      )}

      {showSupplierListings && (
        <SupplierListingsSection
          materialId={material.id}
          itemName={material.name}
          legacyCode={material.sku}
          baseUnit={material.uom}
          canManage={has('material.manageSupplierListings')}
        />
      )}

      {/* ── Additional properties ───────────────────────────────────── */}
      <section className="rounded-2xl border border-border bg-card p-6 space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-foreground">
            {t('detail.additionalProperties')}
          </h2>
          <EditButton to={editAdditionalPath} />
        </div>

        <div className="space-y-4">
          <SectionTitle>{t('detail.dimensions')}</SectionTitle>
          <div className="grid grid-cols-2 gap-x-8 gap-y-5 sm:grid-cols-3 lg:grid-cols-4">
            <Field label={t('detail.fields.length')} field="length">
              {dim(material.dimensions, 'length')}
            </Field>
            <Field label={t('detail.fields.width')} field="width">
              {dim(material.dimensions, 'width')}
            </Field>
            <Field label={t('detail.fields.height')} field="height">
              {dim(material.dimensions, 'height')}
            </Field>
            <Field label={t('detail.fields.diameter')} field="diameter">
              {dim(material.dimensions, 'diameter')}
            </Field>
            <Field label={t('detail.fields.thickness')} field="thickness">
              {dim(material.dimensions, 'thickness')}
            </Field>
            <Field label={t('detail.fields.weightPerUnit')} field="weightPerUnit">
              {dim(material.dimensions, 'weightPerUnit')}
            </Field>
          </div>
        </div>

        <div className="space-y-4 border-t border-border pt-4">
          <SectionTitle>{t('detail.packaging')}</SectionTitle>
          <div className="grid grid-cols-2 gap-x-8 gap-y-5 sm:grid-cols-3">
            <Field label={t('detail.fields.unitsPerPackage')} field="unitsPerPackage">
              {val(material.dimensions?.packaging?.unitsPerPackage)}
            </Field>
            <Field label={t('detail.fields.packagingUnit')} field="packagingUnit">
              {val(material.dimensions?.packaging?.packagingUnit)}
            </Field>
            <Field label={t('detail.fields.weightPerPackage')} field="weightPerPackage">
              {val(material.dimensions?.packaging?.weightPerPackage)}
            </Field>
          </div>
        </div>

        {properties.length > 0 && (
          <div className="space-y-4 border-t border-border pt-4">
            <SectionTitle>{t('detail.specificData')}</SectionTitle>
            <div className="grid grid-cols-2 gap-x-8 gap-y-5 sm:grid-cols-3 lg:grid-cols-4">
              {properties.map(([key, value]) => (
                <Field key={key} label={specificDataLabel(key)} field={key}>
                  {val(value)}
                </Field>
              ))}
            </div>
          </div>
        )}
      </section>

      {showDelete && (
        <ConfirmMaterialModal
          action="delete"
          isLoading={remove.isPending}
          onClose={() => setShowDelete(false)}
          onConfirm={() =>
            remove.mutate(material.id, {
              onSuccess: () => {
                setShowDelete(false);
                void navigate(ROUTES.materialCatalogue);
              },
            })
          }
        />
      )}
    </div>
  );
}
