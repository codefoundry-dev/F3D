import {
  type SupplierListingLoadDto,
  type SupplierListingLoadField,
  type SupplierListingLoadMapping,
  type SupplierListingLoadPreviewDto,
  type SupplierListingLoadSource,
} from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { Button, CustomDropdown, useDebounce } from '@forethread/ui-components';
import BackArrowIcon from '@forethread/ui-components/assets/icons/back-arrow.svg?react';
import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/route-config';
import { usePermissions } from '@/shared/role';

import { SupplierListingMatchSection } from '../components/SupplierListingMatchSection';
import { errorMessage } from '../hooks/useMaterialMutations';
import {
  useSupplierListingLoadMutations,
  useSupplierListingLoads,
} from '../hooks/useSupplierListingLoads';
import { useSupplierOptions } from '../hooks/useSupplierListings';

const FIELDS: SupplierListingLoadField[] = [
  'supplierCode',
  'productName',
  'sellingUnit',
  'manufacturer',
  'manufacturerPartNumber',
  'barcode',
  'imageUrl',
];
const REQUIRED: SupplierListingLoadField[] = ['supplierCode', 'productName'];
const SOURCES: SupplierListingLoadSource[] = ['FILE', 'WEBSITE'];

const numberFormat = new Intl.NumberFormat('en-AU');
const dateFormat = new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium', timeStyle: 'short' });

type Step = 'file' | 'mapping' | 'report';

/**
 * Load a supplier's products into Supplier Listings (FOR-413). Three steps:
 * choose the supplier and the file, match the file's columns to the listing
 * fields, then read the run's report. Below, the listings each supplier has
 * and the recent runs. Super admin only.
 */
export default function LoadSupplierListingsPage() {
  const { t } = useTranslation(['materialCatalogue']);
  const navigate = useNavigate();
  const { has } = usePermissions();
  const allowed = has('material.manageSupplierListings');

  const [step, setStep] = useState<Step>('file');
  const [supplierId, setSupplierId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [source, setSource] = useState<SupplierListingLoadSource>('FILE');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<SupplierListingLoadPreviewDto | null>(null);
  const [mapping, setMapping] = useState<SupplierListingLoadMapping | null>(null);
  const [report, setReport] = useState<SupplierListingLoadDto | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [supplierSearch, setSupplierSearch] = useState('');
  const suppliers = useSupplierOptions(useDebounce(supplierSearch.trim(), 300));
  const overview = useSupplierListingLoads(allowed);
  const { refetch } = overview;
  const refetchOverview = useCallback(() => void refetch(), [refetch]);
  const { preview: previewMutation, run: runMutation } = useSupplierListingLoadMutations();

  const columnOptions = useMemo(
    () => [
      { value: '', label: t('listingLoads.noColumn') },
      ...(preview?.headers ?? []).filter(Boolean).map((h) => ({ value: h, label: h })),
    ],
    [preview, t],
  );

  if (!allowed) {
    return (
      <div className="p-8">
        <p role="alert" className="text-destructive">
          {t('listingLoads.notAllowed')}
        </p>
      </div>
    );
  }

  const readFile = () => {
    if (!supplierId) return setFormError(t('listingLoads.errors.supplier'));
    if (!file) return setFormError(t('listingLoads.errors.file'));
    setFormError(null);
    previewMutation.mutate(file, {
      onSuccess: (result) => {
        setPreview(result);
        setMapping(result.suggestedMapping);
        setStep('mapping');
      },
      onError: (error) => setFormError(errorMessage(error, t('listingLoads.errors.previewFailed'))),
    });
  };

  const load = () => {
    if (!file || !mapping) return;
    if (!mapping.supplierCode) return setFormError(t('listingLoads.errors.code'));
    if (!mapping.productName) return setFormError(t('listingLoads.errors.name'));
    setFormError(null);
    runMutation.mutate(
      { file, supplierId, source, mapping },
      {
        onSuccess: (result) => {
          setReport(result);
          setStep('report');
        },
        onError: (error) => setFormError(errorMessage(error, t('listingLoads.errors.loadFailed'))),
      },
    );
  };

  const startAgain = () => {
    setStep('file');
    setFile(null);
    setPreview(null);
    setMapping(null);
    setReport(null);
    setFormError(null);
  };

  const stepClass = (s: Step) =>
    s === step ? 'font-semibold text-foreground' : 'text-muted-foreground';

  return (
    <div className="space-y-6 p-8" data-testid="load-supplier-listings-page">
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={() => void navigate(ROUTES.materialCatalogue)}
          className="mt-1 rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          aria-label={t('listingLoads.back')}
          data-testid="listing-load-back"
        >
          <BackArrowIcon className="h-4 w-4" />
        </button>
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold text-foreground">{t('listingLoads.title')}</h1>
          <p className="max-w-3xl text-sm text-muted-foreground">{t('listingLoads.subtitle')}</p>
        </div>
      </div>

      <section className="space-y-5 rounded-2xl border border-border bg-card p-6">
        <ol className="flex flex-wrap gap-x-6 gap-y-1 text-sm" data-testid="listing-load-steps">
          <li className={stepClass('file')}>{t('listingLoads.steps.file')}</li>
          <li className={stepClass('mapping')}>{t('listingLoads.steps.mapping')}</li>
          <li className={stepClass('report')}>{t('listingLoads.steps.report')}</li>
        </ol>

        {step === 'file' && (
          <div className="max-w-xl space-y-4" data-testid="listing-load-step-file">
            <div className="space-y-1.5">
              <span className="text-sm font-medium text-foreground">
                {t('listingLoads.supplierLabel')}
              </span>
              <div data-testid="listing-load-supplier">
                <CustomDropdown
                  options={suppliers.data ?? []}
                  value={supplierId}
                  onChange={(value) => {
                    setSupplierId(value);
                    setSupplierName(
                      (suppliers.data ?? []).find((o) => o.value === value)?.label ?? '',
                    );
                    setFormError(null);
                  }}
                  placeholder={t('listingLoads.supplierPlaceholder')}
                  searchable
                  searchPlaceholder={t('listingLoads.supplierSearch')}
                  onSearchChange={setSupplierSearch}
                />
              </div>
              <p className="text-xs text-muted-foreground">{t('listingLoads.supplierHint')}</p>
            </div>

            <fieldset className="space-y-1.5">
              <legend className="text-sm font-medium text-foreground">
                {t('listingLoads.sourceLabel')}
              </legend>
              {SOURCES.map((s) => (
                <label key={s} className="flex items-center gap-2 text-sm text-foreground">
                  <input
                    type="radio"
                    name="listing-load-source"
                    value={s}
                    checked={source === s}
                    onChange={() => setSource(s)}
                    data-testid={`listing-load-source-${s}`}
                  />
                  {t(`listingLoads.sources.${s}`)}
                </label>
              ))}
            </fieldset>

            <div className="space-y-1.5">
              <label htmlFor="listing-load-file" className="text-sm font-medium text-foreground">
                {t('listingLoads.fileLabel')}
              </label>
              <input
                id="listing-load-file"
                type="file"
                accept=".csv,.xlsx"
                className="block w-full text-sm text-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-background file:px-3 file:py-1.5 file:text-sm"
                data-testid="listing-load-file"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setFormError(null);
                }}
              />
              <p className="text-xs text-muted-foreground">{t('listingLoads.fileHint')}</p>
            </div>

            {formError && (
              <p role="alert" className="text-sm text-destructive" data-testid="listing-load-error">
                {formError}
              </p>
            )}
            <Button
              type="button"
              onClick={readFile}
              isLoading={previewMutation.isPending}
              data-testid="listing-load-read"
            >
              {previewMutation.isPending ? t('listingLoads.reading') : t('listingLoads.readFile')}
            </Button>
          </div>
        )}

        {step === 'mapping' && preview && mapping && (
          <div className="space-y-5" data-testid="listing-load-step-mapping">
            <p className="text-sm text-foreground" data-testid="listing-load-mapping-intro">
              {t('listingLoads.mappingIntro', {
                fileName: preview.fileName,
                count: preview.rowCount,
              })}
            </p>

            <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
              {FIELDS.map((field) => (
                <div key={field} className="space-y-1.5">
                  <span className="text-sm font-medium text-foreground">
                    {t(`listingLoads.fields.${field}`)}
                    {REQUIRED.includes(field) && (
                      <span className="ml-1 text-xs font-normal text-muted-foreground">
                        ({t('listingLoads.required')})
                      </span>
                    )}
                  </span>
                  <div data-testid={`listing-load-map-${field}`}>
                    <CustomDropdown
                      options={columnOptions}
                      value={mapping[field] ?? ''}
                      onChange={(value) => {
                        setMapping({ ...mapping, [field]: value || null });
                        setFormError(null);
                      }}
                      placeholder={t('listingLoads.noColumn')}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <h2 className="text-sm font-medium text-foreground">
                {t('listingLoads.sampleTitle')}
              </h2>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs" data-testid="listing-load-sample">
                  <thead className="bg-muted/50 text-muted-foreground">
                    <tr>
                      {preview.headers.map((h, i) => (
                        <th key={`${h}-${i}`} className="whitespace-nowrap px-3 py-2 font-medium">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {preview.sampleRows.map((row, r) => (
                      <tr key={r} className="border-t border-border">
                        {row.map((cell, c) => (
                          <td key={c} className="max-w-[16rem] truncate px-3 py-2" title={cell}>
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {formError && (
              <p role="alert" className="text-sm text-destructive" data-testid="listing-load-error">
                {formError}
              </p>
            )}
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                onClick={load}
                isLoading={runMutation.isPending}
                data-testid="listing-load-run"
              >
                {runMutation.isPending ? t('listingLoads.loading') : t('listingLoads.load')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={startAgain}
                disabled={runMutation.isPending}
                data-testid="listing-load-change-file"
              >
                {t('listingLoads.changeFile')}
              </Button>
            </div>
          </div>
        )}

        {step === 'report' && report && (
          <div className="space-y-4" data-testid="listing-load-step-report">
            <h2 className="text-lg font-semibold text-foreground">
              {t('listingLoads.report.title', { supplier: report.supplier.name || supplierName })}
            </h2>
            <dl className="grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-4">
              {(['created', 'updated', 'unchanged', 'skipped'] as const).map((key) => (
                <div key={key} className="rounded-lg border border-border p-3">
                  <dt className="text-xs text-muted-foreground">
                    {t(`listingLoads.report.${key}`)}
                  </dt>
                  <dd
                    className="text-xl font-semibold text-foreground"
                    data-testid={`listing-load-report-${key}`}
                  >
                    {numberFormat.format(report[key])}
                  </dd>
                </div>
              ))}
            </dl>
            {report.created > 0 && (
              <p className="text-sm text-foreground" data-testid="listing-load-report-unmatched">
                {t('listingLoads.report.unmatchedNote', { count: report.created })}
              </p>
            )}
            {report.unitNotRecognised > 0 && (
              <p className="text-sm text-foreground" data-testid="listing-load-report-units">
                {t('listingLoads.report.unitNote', { count: report.unitNotRecognised })}
              </p>
            )}

            {report.skippedRows.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-foreground">
                  {t('listingLoads.report.skippedTitle')}
                </h3>
                {report.skipped > report.skippedRows.length && (
                  <p className="text-xs text-muted-foreground">
                    {t('listingLoads.report.skippedMore', {
                      shown: report.skippedRows.length,
                      count: report.skipped,
                    })}
                  </p>
                )}
                <div className="max-h-80 overflow-auto rounded-lg border border-border">
                  <table className="w-full text-left text-sm" data-testid="listing-load-skipped">
                    <thead className="bg-muted/50 text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">
                          {t('listingLoads.report.columns.row')}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {t('listingLoads.report.columns.supplierCode')}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {t('listingLoads.report.columns.reason')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.skippedRows.map((s) => (
                        <tr key={s.row} className="border-t border-border">
                          <td className="px-3 py-2">{s.row}</td>
                          <td className="px-3 py-2">{s.supplierCode ?? '—'}</td>
                          <td className="px-3 py-2">
                            {t(`listingLoads.report.reasons.${s.reason}`)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <Button
              type="button"
              variant="outline"
              onClick={startAgain}
              data-testid="listing-load-another"
            >
              {t('listingLoads.report.loadAnother')}
            </Button>
          </div>
        )}
      </section>

      <SupplierListingMatchSection
        onFinished={refetchOverview}
        onReview={() => void navigate(ROUTES.materialCatalogueMatchReview)}
      />

      {overview.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t('listingLoads.loadFailedOverview')}
        </p>
      )}

      {overview.data && (
        <>
          <section className="space-y-3 rounded-2xl border border-border bg-card p-6">
            <h2 className="text-lg font-semibold text-foreground">
              {t('listingLoads.suppliers.title')}
            </h2>
            {overview.data.suppliers.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('listingLoads.suppliers.empty')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm" data-testid="listing-load-suppliers">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="py-2 pr-4 font-medium">
                        {t('listingLoads.suppliers.columns.supplier')}
                      </th>
                      <th className="py-2 pr-4 text-right font-medium">
                        {t('listingLoads.suppliers.columns.listings')}
                      </th>
                      <th className="py-2 text-right font-medium">
                        {t('listingLoads.suppliers.columns.unmatched')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.data.suppliers.map((s) => (
                      <tr key={s.supplier.id} className="border-t border-border">
                        <td className="py-2 pr-4">{s.supplier.name}</td>
                        <td className="py-2 pr-4 text-right">{numberFormat.format(s.listings)}</td>
                        <td
                          className="py-2 text-right"
                          data-testid={`listing-load-unmatched-${s.supplier.id}`}
                        >
                          {numberFormat.format(s.unmatched)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="space-y-3 rounded-2xl border border-border bg-card p-6">
            <h2 className="text-lg font-semibold text-foreground">
              {t('listingLoads.history.title')}
            </h2>
            {overview.data.loads.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('listingLoads.history.empty')}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm" data-testid="listing-load-history">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      {(['date', 'supplier', 'source', 'file'] as const).map((c) => (
                        <th key={c} className="whitespace-nowrap py-2 pr-4 font-medium">
                          {t(`listingLoads.history.columns.${c}`)}
                        </th>
                      ))}
                      {(['created', 'updated', 'unchanged', 'skipped'] as const).map((c) => (
                        <th key={c} className="py-2 pl-4 text-right font-medium">
                          {t(`listingLoads.history.columns.${c}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {overview.data.loads.map((l) => (
                      <tr key={l.id} className="border-t border-border">
                        <td className="whitespace-nowrap py-2 pr-4">
                          {dateFormat.format(new Date(l.createdAt))}
                        </td>
                        <td className="py-2 pr-4">{l.supplier.name}</td>
                        <td className="whitespace-nowrap py-2 pr-4">
                          {t(`listingLoads.history.sources.${l.source}`)}
                        </td>
                        <td className="max-w-[14rem] truncate py-2 pr-4" title={l.fileName ?? ''}>
                          {l.fileName ?? '—'}
                        </td>
                        <td className="py-2 pl-4 text-right">{numberFormat.format(l.created)}</td>
                        <td className="py-2 pl-4 text-right">{numberFormat.format(l.updated)}</td>
                        <td className="py-2 pl-4 text-right">{numberFormat.format(l.unchanged)}</td>
                        <td className="py-2 pl-4 text-right">{numberFormat.format(l.skipped)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
