import { type MaterialCategoryDto } from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { isUnitCode, type MaterialFormValues } from '@forethread/shared-types/client';
import {
  Button,
  CustomDropdown,
  type DropdownOption,
  FormField,
  Input,
  onDecimalOnly,
  Textarea,
} from '@forethread/ui-components';
import ImageIcon from '@forethread/ui-components/assets/icons/image.svg?react';
import { Controller, useFormContext } from 'react-hook-form';

import { materialTypesFor, useMaterialFacets } from '../../hooks/useMaterialFacets';
import { FieldIcon } from '../../icons/fieldIcons';
import { TrashSimpleIcon, UploadSimpleIcon } from '../../icons/phosphor';
import {
  colourOptions,
  countryOptions,
  currencyOptions,
  gradeClassOptions,
  itemTypeOptions,
  standardNormOptions,
  unitListOptions,
  uomOptions,
  withValue,
} from '../../lib/materialFormOptions';

export interface CoreIdentificationFieldsProps {
  categories: MaterialCategoryDto[];
  /** Render the "Core Identification" card heading (create wizard step 1). The
   *  edit page hides it — the page header already names the material. */
  heading?: boolean;
  /** The material is a company's private one, so its code is the Company Code
   *  (FOR-409): labelled as such, and generated when left empty. */
  companyCode?: boolean;
  /** The material is a Master Catalogue item, so its unit is its Base Unit
   *  (FOR-411): labelled as such and chosen from the fixed unit list only. */
  baseUnit?: boolean;
  /** Country of origin is required for a new item, optional when editing one. */
  countryRequired?: boolean;
}

/**
 * The "Core Identification" card — shared by the create wizard's Step 1 and the
 * Edit page (US 4.02). Binds to the surrounding `useForm<MaterialFormValues>`
 * context. Each control carries the Figma leading glyph (node 6625:151979).
 *
 * Photo upload has no backend yet, so the "Upload photo" button is a disabled,
 * non-functional affordance; `imageUrl` stays on the form but there is no
 * uploader.
 */
export function CoreIdentificationFields({
  categories,
  heading = true,
  companyCode = false,
  baseUnit = false,
  countryRequired = true,
}: CoreIdentificationFieldsProps) {
  const { t } = useTranslation(['materialCatalogue']);
  const {
    control,
    register,
    setValue,
    getValues,
    watch,
    formState: { errors },
  } = useFormContext<MaterialFormValues>();

  // The types already used in the chosen category; a category with none yet
  // offers every type (FOR-434).
  const { facets } = useMaterialFacets();
  const typesOfCategory = materialTypesFor(facets, watch('categoryId'));
  const materialTypeOptions: DropdownOption[] = (
    typesOfCategory.length > 0 ? typesOfCategory : facets.materialTypes
  ).map((type) => ({ value: type, label: type }));

  const categoryOptions: DropdownOption[] = categories.map((c) => ({
    value: c.id,
    label: c.name,
  }));

  const f = (key: string) => t(`form.fields.${key}` as 'form.fields.materialName');

  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      {heading && (
        <h2 className="text-base font-semibold text-foreground">{t('form.coreIdentification')}</h2>
      )}

      {/* ── Photo + top fields ─────────────────────────────────────────── */}
      <div className={`flex flex-col gap-8 lg:flex-row ${heading ? 'mt-5' : ''}`}>
        {/* Photo */}
        <div className="flex flex-shrink-0 items-start gap-5">
          <div className="flex size-[150px] items-center justify-center rounded-xl border border-[#e8eaed] bg-[#f9f9fa] text-gray-300">
            <ImageIcon className="size-12" />
          </div>
          <div className="flex flex-col items-start gap-2 pt-2">
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled
                leftIcon={<UploadSimpleIcon className="size-4" />}
                data-testid="material-form-upload-photo"
              >
                {t('form.uploadPhoto')}
              </Button>
              <Button
                type="button"
                variant="destructive"
                iconOnly
                disabled
                aria-label={t('form.removePhoto')}
                data-testid="material-form-remove-photo"
              >
                <TrashSimpleIcon className="size-4" />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{t('form.uploadHint')}</p>
          </div>
        </div>

        {/* Name + the two paired dropdown rows */}
        <div className="flex-1 space-y-5">
          <FormField
            label={f('materialName')}
            required
            error={errors.name?.message}
            htmlFor="material-name"
          >
            <Input
              id="material-name"
              leftIcon={<FieldIcon field="name" />}
              {...register('name')}
              placeholder={f('materialNamePlaceholder')}
              data-testid="material-form-name"
            />
          </FormField>

          <div className="grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
            <FormField label={f('category')} required error={errors.categoryId?.message}>
              <Controller
                name="categoryId"
                control={control}
                render={({ field }) => (
                  <CustomDropdown
                    leftIcon={<FieldIcon field="category" />}
                    options={categoryOptions}
                    value={field.value}
                    onChange={(categoryId) => {
                      field.onChange(categoryId);
                      // A type belongs to its category, so it does not move along.
                      const types = materialTypesFor(facets, categoryId);
                      if (types.length > 0 && !types.includes(getValues('materialType') ?? '')) {
                        setValue('materialType', '', { shouldDirty: true });
                      }
                    }}
                    placeholder={t('form.selectCategory')}
                    error={Boolean(errors.categoryId)}
                    searchable
                  />
                )}
              />
            </FormField>

            <FormField label={f('materialType')} optional>
              <Controller
                name="materialType"
                control={control}
                render={({ field }) => (
                  <CustomDropdown
                    leftIcon={<FieldIcon field="materialType" />}
                    options={withValue(materialTypeOptions, field.value)}
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    placeholder={t('form.selectMaterialType')}
                    searchable
                  />
                )}
              />
            </FormField>

            <FormField
              label={f(baseUnit ? 'baseUnit' : 'unitOfMeasure')}
              required
              error={errors.uom?.message}
            >
              <Controller
                name="uom"
                control={control}
                render={({ field }) => {
                  // An item from before the unit list may hold a unit that is
                  // not on it. It is not offered again: the list is the only choice.
                  const notInList = baseUnit && Boolean(field.value) && !isUnitCode(field.value);
                  return (
                    <>
                      <CustomDropdown
                        leftIcon={<FieldIcon field="uom" />}
                        options={baseUnit ? unitListOptions : withValue(uomOptions, field.value)}
                        value={notInList ? '' : field.value}
                        onChange={field.onChange}
                        placeholder={t(baseUnit ? 'form.selectBaseUnit' : 'form.selectUom')}
                        error={Boolean(errors.uom) || notInList}
                        searchable={baseUnit}
                      />
                      {baseUnit && (
                        <p
                          className={`mt-1.5 text-xs ${notInList ? 'text-destructive' : 'text-muted-foreground'}`}
                          role={notInList ? 'alert' : undefined}
                          data-testid="material-form-base-unit-hint"
                        >
                          {notInList
                            ? t('form.unitNotInList', { unit: field.value })
                            : t('form.baseUnitHint')}
                        </p>
                      )}
                    </>
                  );
                }}
              />
            </FormField>

            <FormField label={f('itemType')} optional>
              <Controller
                name="itemType"
                control={control}
                render={({ field }) => (
                  <CustomDropdown
                    leftIcon={<FieldIcon field="itemType" />}
                    options={withValue(itemTypeOptions, field.value)}
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    placeholder={t('form.selectItemType')}
                  />
                )}
              />
            </FormField>
          </div>
        </div>
      </div>

      {/* ── Remaining identification fields (full-width 4-up grid) ───────── */}
      <div className="mt-5 grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
        <FormField label={f('manufacturer')} optional>
          <Input
            leftIcon={<FieldIcon field="manufacturer" />}
            {...register('manufacturer')}
            placeholder={f('manufacturerPlaceholder')}
          />
        </FormField>
        <FormField label={f('seriesModel')} optional>
          <Input
            leftIcon={<FieldIcon field="seriesModel" />}
            {...register('manufacturerSeriesModel')}
            placeholder={f('seriesModelPlaceholder')}
          />
        </FormField>
        <FormField label={f('mpn')} optional>
          <Input
            leftIcon={<FieldIcon field="mpn" />}
            {...register('manufacturerPartNumber')}
            placeholder={f('mpnPlaceholder')}
          />
        </FormField>
        <FormField
          label={f('countryOfOrigin')}
          required={countryRequired}
          optional={!countryRequired}
          error={errors.countryOfOrigin?.message}
        >
          <Controller
            name="countryOfOrigin"
            control={control}
            render={({ field }) => (
              <CustomDropdown
                leftIcon={<FieldIcon field="countryOfOrigin" />}
                options={withValue(countryOptions, field.value)}
                value={field.value}
                onChange={field.onChange}
                placeholder={t('form.selectCountry')}
                error={Boolean(errors.countryOfOrigin)}
                searchable
              />
            )}
          />
        </FormField>

        <FormField label={f('upc')} optional>
          <Input
            leftIcon={<FieldIcon field="upc" />}
            {...register('upc')}
            placeholder={f('upcPlaceholder')}
          />
        </FormField>
        <FormField label={f(companyCode ? 'companyCode' : 'sku')} optional>
          <Input
            leftIcon={<FieldIcon field="sku" />}
            {...register('sku')}
            placeholder={f(companyCode ? 'companyCodePlaceholder' : 'skuPlaceholder')}
          />
        </FormField>
        <FormField label={f('gradeClass')} optional>
          <Controller
            name="gradeClass"
            control={control}
            render={({ field }) => (
              <CustomDropdown
                leftIcon={<FieldIcon field="gradeClass" />}
                options={withValue(gradeClassOptions, field.value)}
                value={field.value ?? ''}
                onChange={field.onChange}
                placeholder={t('form.selectGradeClass')}
              />
            )}
          />
        </FormField>
        <FormField label={f('standardNorm')} optional>
          <Controller
            name="standardNorm"
            control={control}
            render={({ field }) => (
              <CustomDropdown
                leftIcon={<FieldIcon field="standardNorm" />}
                options={withValue(standardNormOptions, field.value)}
                value={field.value ?? ''}
                onChange={field.onChange}
                placeholder={t('form.selectStandardNorm')}
              />
            )}
          />
        </FormField>

        <FormField label={f('colourFinish')} optional>
          <Controller
            name="colourFinish"
            control={control}
            render={({ field }) => (
              <CustomDropdown
                leftIcon={<FieldIcon field="colourFinish" />}
                options={withValue(colourOptions, field.value)}
                value={field.value ?? ''}
                onChange={field.onChange}
                placeholder={t('form.selectColour')}
              />
            )}
          />
        </FormField>
        <FormField label={f('size')} optional>
          <Input
            leftIcon={<FieldIcon field="size" />}
            {...register('size')}
            placeholder={f('sizePlaceholder')}
          />
        </FormField>
        <FormField label={f('pricePerUnit')} optional error={errors.pricePerUnit?.message}>
          <Input
            leftIcon={<FieldIcon field="pricePerUnit" />}
            inputMode="decimal"
            pattern="[0-9]*\.?[0-9]*"
            onKeyDown={onDecimalOnly}
            {...register('pricePerUnit')}
            placeholder={f('pricePlaceholder')}
            data-testid="material-form-price"
          />
        </FormField>
        <FormField label={f('currency')} optional>
          <Controller
            name="currency"
            control={control}
            render={({ field }) => (
              <CustomDropdown
                leftIcon={<FieldIcon field="currency" />}
                options={withValue(currencyOptions, field.value)}
                value={field.value ?? 'AUD'}
                onChange={field.onChange}
              />
            )}
          />
        </FormField>
        <FormField label={f('costCode')} optional>
          <Input
            leftIcon={<FieldIcon field="costCode" />}
            {...register('costCode')}
            placeholder={f('costCodePlaceholder')}
            data-testid="material-form-cost-code"
          />
        </FormField>
        <FormField label={f('taxCode')} optional>
          <Input
            leftIcon={<FieldIcon field="taxCode" />}
            {...register('taxCode')}
            placeholder={f('taxCodePlaceholder')}
            data-testid="material-form-tax-code"
          />
        </FormField>
      </div>

      {/* ── Description ─────────────────────────────────────────────────── */}
      <div className="mt-5">
        <FormField label={f('description')} optional>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-3 text-gray-500">
              <FieldIcon field="description" />
            </span>
            <Textarea
              {...register('description')}
              rows={3}
              placeholder={f('descriptionPlaceholder')}
              className="pl-9"
            />
          </div>
        </FormField>
      </div>
    </section>
  );
}
