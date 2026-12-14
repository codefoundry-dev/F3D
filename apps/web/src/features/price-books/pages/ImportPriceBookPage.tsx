import {
  type PriceBookFilePreviewDto,
  type PriceBookImportDto,
  type PriceBookImportField,
  type PriceBookImportMapping,
  type PriceBookImportPreviewDto,
} from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { usePageTitleStore } from '@forethread/rfq-shared';
import { Button, CustomDropdown } from '@forethread/ui-components';
import { useVendorBranches } from '@forethread/vendor-shared/services';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/route-config';
import { errorMessage } from '@/features/material-catalogue/hooks/useMaterialMutations';
import { useCompanyVendors } from '@/features/purchase-orders/buyer/services/purchase-orders.service';

import { usePriceBookImport } from '../hooks/usePriceBooks';

const FIELDS: PriceBookImportField[] = ['supplierCode', 'price', 'unit'];
const REQUIRED: PriceBookImportField[] = ['supplierCode', 'price'];

const numberFormat = new Intl.NumberFormat('en-AU');

type Step = 'file' | 'mapping' | 'preview' | 'report';
const STEPS: Step[] = ['file', 'mapping', 'preview', 'report'];
const PREVIEW_COUNTS = ['changed', 'created', 'unchanged', 'unmatched'] as const;

/**
 * Import a vendor's price list into the company's Price Book (FOR-420,
 * FOR-421). Four steps: choose the vendor (and branch, when the company has
 * recorded branches of it) and the CSV file, match the file's columns to the
 * fields, see what the file would change, then read the import's report.
 * Nothing is saved before the user confirms the preview; a first import goes
 * through the same preview.
 */
export default function ImportPriceBookPage() {
  const { t } = useTranslation('priceBooks');
  const { t: tNav } = useTranslation('nav');
  const navigate = useNavigate();

  const [step, setStep] = useState<Step>('file');
  const [vendorId, setVendorId] = useState('');
  const [branchId, setBranchId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<PriceBookFilePreviewDto | null>(null);
  const [mapping, setMapping] = useState<PriceBookImportMapping | null>(null);
  const [changes, setChanges] = useState<PriceBookImportPreviewDto | null>(null);
  const [report, setReport] = useState<PriceBookImportDto | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const vendors = useCompanyVendors();
  const branches = useVendorBranches(vendorId);
  const {
    preview: previewMutation,
    previewChanges: changesMutation,
    run: runMutation,
  } = usePriceBookImport();

  const setPageTitle = usePageTitleStore((s) => s.setTitle);
  useEffect(() => {
    setPageTitle(t('import.title'), null, ROUTES.priceBooks, [
      { label: tNav('settings'), to: ROUTES.settings },
      { label: t('title'), to: ROUTES.priceBooks },
      { label: t('import.title') },
    ]);
    return () => setPageTitle(null);
  }, [setPageTitle, t, tNav]);

  const vendorOptions = useMemo(
    () =>
      (vendors.data ?? [])
        .map((v) => ({ value: v.id, label: v.legalName }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [vendors.data],
  );
  const branchOptions = useMemo(
    () => (branches.data ?? []).map((b) => ({ value: b.id, label: `${b.name} (${b.code})` })),
    [branches.data],
  );
  const vendorName = vendorOptions.find((o) => o.value === vendorId)?.label ?? '';
  const hasBranches = branchOptions.length > 0;

  const columnOptions = useMemo(
    () => [
      { value: '', label: t('import.noColumn') },
      ...(preview?.headers ?? []).filter(Boolean).map((h) => ({ value: h, label: h })),
    ],
    [preview, t],
  );

  const readFile = () => {
    if (!vendorId) return setFormError(t('import.errors.vendor'));
    if (hasBranches && !branchId) return setFormError(t('import.errors.branch'));
    if (!file) return setFormError(t('import.errors.file'));
    setFormError(null);
    previewMutation.mutate(file, {
      onSuccess: (result) => {
        setPreview(result);
        setMapping(result.suggestedMapping);
        setStep('mapping');
      },
      onError: (error) => setFormError(errorMessage(error, t('import.errors.previewFailed'))),
    });
  };

  const previewChanges = () => {
    if (!file || !mapping) return;
    if (!mapping.supplierCode) return setFormError(t('import.errors.code'));
    if (!mapping.price) return setFormError(t('import.errors.price'));
    setFormError(null);
    changesMutation.mutate(
      { file, vendorId, branchId: hasBranches ? branchId : '', mapping },
      {
        onSuccess: (result) => {
          setChanges(result);
          setStep('preview');
        },
        onError: (error) => setFormError(errorMessage(error, t('import.errors.changesFailed'))),
      },
    );
  };

  const runImport = () => {
    if (!file || !mapping) return;
    setFormError(null);
    runMutation.mutate(
      { file, vendorId, branchId: hasBranches ? branchId : '', mapping },
      {
        onSuccess: (result) => {
          setReport(result);
          setStep('report');
        },
        onError: (error) => setFormError(errorMessage(error, t('import.errors.importFailed'))),
      },
    );
  };

  const startAgain = () => {
    setStep('file');
    setFile(null);
    setPreview(null);
    setMapping(null);
    setChanges(null);
    setReport(null);
    setFormError(null);
  };

  const stepClass = (s: Step) =>
    s === step ? 'font-semibold text-foreground' : 'text-muted-foreground';
  const bookRoute = (id: string) => ROUTES.priceBookDetail.replace(':id', id);

  const errorLine = formError && (
    <p role="alert" className="text-sm text-destructive" data-testid="price-import-error">
      {formError}
    </p>
  );

  return (
    <div className="space-y-6 p-4 md:p-8" data-testid="import-price-book-page">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold text-foreground">{t('import.title')}</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">{t('import.subtitle')}</p>
      </div>

      <section className="space-y-5 rounded-2xl border border-border bg-card p-4 md:p-6">
        <ol className="flex flex-wrap gap-x-6 gap-y-1 text-sm" data-testid="price-import-steps">
          {STEPS.map((s) => (
            <li key={s} className={stepClass(s)}>
              {t(`import.steps.${s}`)}
            </li>
          ))}
        </ol>

        {step === 'file' && (
          <div className="max-w-xl space-y-4" data-testid="price-import-step-file">
            <div className="space-y-1.5">
              <span className="text-sm font-medium text-foreground">{t('import.vendorLabel')}</span>
              <div data-testid="price-import-vendor">
                <CustomDropdown
                  options={vendorOptions}
                  value={vendorId}
                  onChange={(value) => {
                    setVendorId(value);
                    setBranchId('');
                    setFormError(null);
                  }}
                  placeholder={t('import.vendorPlaceholder')}
                  searchable
                  searchPlaceholder={t('import.vendorSearch')}
                />
              </div>
              {vendors.data && vendorOptions.length === 0 && (
                <p className="text-xs text-muted-foreground">{t('import.vendorsEmpty')}</p>
              )}
            </div>

            {vendorId && branches.isLoading && (
              <p className="text-xs text-muted-foreground">{t('import.branchesLoading')}</p>
            )}
            {vendorId && hasBranches && (
              <div className="space-y-1.5">
                <span className="text-sm font-medium text-foreground">
                  {t('import.branchLabel')}
                </span>
                <div data-testid="price-import-branch">
                  <CustomDropdown
                    options={branchOptions}
                    value={branchId}
                    onChange={(value) => {
                      setBranchId(value);
                      setFormError(null);
                    }}
                    placeholder={t('import.branchPlaceholder')}
                  />
                </div>
                <p className="text-xs text-muted-foreground">{t('import.branchHint')}</p>
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="price-import-file" className="text-sm font-medium text-foreground">
                {t('import.fileLabel')}
              </label>
              <input
                id="price-import-file"
                type="file"
                accept=".csv,text/csv"
                className="block w-full text-sm text-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-background file:px-3 file:py-1.5 file:text-sm"
                data-testid="price-import-file"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setFormError(null);
                }}
              />
              <p className="text-xs text-muted-foreground">{t('import.fileHint')}</p>
            </div>

            {errorLine}
            <Button
              type="button"
              onClick={readFile}
              isLoading={previewMutation.isPending}
              disabled={!!vendorId && branches.isLoading}
              data-testid="price-import-read"
            >
              {previewMutation.isPending ? t('import.reading') : t('import.readFile')}
            </Button>
          </div>
        )}

        {step === 'mapping' && preview && mapping && (
          <div className="space-y-5" data-testid="price-import-step-mapping">
            <p className="text-sm text-foreground">
              {t('import.mappingIntro', { fileName: preview.fileName, count: preview.rowCount })}
            </p>

            <div className="grid max-w-3xl gap-4 sm:grid-cols-3">
              {FIELDS.map((field) => (
                <div key={field} className="space-y-1.5">
                  <span className="text-sm font-medium text-foreground">
                    {t(`import.fields.${field}`)}
                    {REQUIRED.includes(field) && (
                      <span className="ml-1 text-xs font-normal text-muted-foreground">
                        ({t('import.required')})
                      </span>
                    )}
                  </span>
                  <div data-testid={`price-import-map-${field}`}>
                    <CustomDropdown
                      options={columnOptions}
                      value={mapping[field] ?? ''}
                      onChange={(value) => {
                        setMapping({ ...mapping, [field]: value || null });
                        setFormError(null);
                      }}
                      placeholder={t('import.noColumn')}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <h2 className="text-sm font-medium text-foreground">{t('import.sampleTitle')}</h2>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs" data-testid="price-import-sample">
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

            {errorLine}
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                onClick={previewChanges}
                isLoading={changesMutation.isPending}
                data-testid="price-import-preview"
              >
                {changesMutation.isPending ? t('import.previewing') : t('import.previewChanges')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={startAgain}
                disabled={changesMutation.isPending}
                data-testid="price-import-change-file"
              >
                {t('import.changeFile')}
              </Button>
            </div>
          </div>
        )}

        {step === 'preview' && changes && (
          <div className="space-y-4" data-testid="price-import-step-preview">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-foreground">
                {t('import.preview.title', { vendor: vendorName })}
              </h2>
              <p className="max-w-3xl text-sm text-muted-foreground">
                {changes.priceBookId ? t('import.preview.intro') : t('import.preview.introFirst')}
              </p>
            </div>
            <dl className="grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-4">
              {PREVIEW_COUNTS.map((key) => (
                <div key={key} className="rounded-lg border border-border p-3">
                  <dt className="text-xs text-muted-foreground">{t(`import.preview.${key}`)}</dt>
                  <dd
                    className="text-xl font-semibold text-foreground"
                    data-testid={`price-import-preview-${key}`}
                  >
                    {numberFormat.format(changes[key])}
                  </dd>
                </div>
              ))}
            </dl>
            {changes.notInFile > 0 && (
              <p className="text-sm text-foreground" data-testid="price-import-preview-kept">
                {t('import.preview.keptNote', { count: changes.notInFile })}
              </p>
            )}
            {changes.skipped > 0 && (
              <p className="text-sm text-foreground" data-testid="price-import-preview-skipped">
                {t('import.preview.skippedNote', { count: changes.skipped })}
              </p>
            )}
            {changes.unitNotRecognised > 0 && (
              <p className="text-sm text-foreground">
                {t('import.preview.unitNote', { count: changes.unitNotRecognised })}
              </p>
            )}

            {errorLine}
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                onClick={runImport}
                isLoading={runMutation.isPending}
                data-testid="price-import-run"
              >
                {runMutation.isPending ? t('import.importing') : t('import.runImport')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setFormError(null);
                  setStep('mapping');
                }}
                disabled={runMutation.isPending}
                data-testid="price-import-back"
              >
                {t('import.preview.back')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => void navigate(ROUTES.priceBooks)}
                disabled={runMutation.isPending}
                data-testid="price-import-cancel"
              >
                {t('import.preview.cancel')}
              </Button>
            </div>
          </div>
        )}

        {step === 'report' && report && (
          <div className="space-y-4" data-testid="price-import-step-report">
            <h2 className="text-lg font-semibold text-foreground">
              {t('import.report.title', { vendor: vendorName })}
            </h2>
            <dl className="grid max-w-xl grid-cols-3 gap-3">
              {(['matched', 'unmatched', 'skipped'] as const).map((key) => (
                <div key={key} className="rounded-lg border border-border p-3">
                  <dt className="text-xs text-muted-foreground">{t(`import.report.${key}`)}</dt>
                  <dd
                    className="text-xl font-semibold text-foreground"
                    data-testid={`price-import-report-${key}`}
                  >
                    {numberFormat.format(report[key])}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="text-sm text-muted-foreground" data-testid="price-import-report-changes">
              {t('import.report.changes', {
                created: numberFormat.format(report.created),
                updated: numberFormat.format(report.updated),
                unchanged: numberFormat.format(report.unchanged),
              })}
            </p>
            {report.unmatched > 0 && (
              <p
                className="text-sm text-foreground"
                data-testid="price-import-report-unmatched-note"
              >
                {t('import.report.unmatchedNote', { count: report.unmatched })}
              </p>
            )}
            {report.unitNotRecognised > 0 && (
              <p className="text-sm text-foreground" data-testid="price-import-report-units">
                {t('import.report.unitNote', { count: report.unitNotRecognised })}
              </p>
            )}

            {report.skippedRows.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-foreground">
                  {t('import.report.skippedTitle')}
                </h3>
                {report.skipped > report.skippedRows.length && (
                  <p className="text-xs text-muted-foreground">
                    {t('import.report.skippedMore', {
                      shown: report.skippedRows.length,
                      count: report.skipped,
                    })}
                  </p>
                )}
                <div className="max-h-80 overflow-auto rounded-lg border border-border">
                  <table className="w-full text-left text-sm" data-testid="price-import-skipped">
                    <thead className="bg-muted/50 text-xs text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2 font-medium">{t('import.report.columns.row')}</th>
                        <th className="px-3 py-2 font-medium">
                          {t('import.report.columns.supplierCode')}
                        </th>
                        <th className="px-3 py-2 font-medium">
                          {t('import.report.columns.reason')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.skippedRows.map((s) => (
                        <tr key={s.row} className="border-t border-border">
                          <td className="px-3 py-2">{s.row}</td>
                          <td className="px-3 py-2">{s.supplierCode ?? '—'}</td>
                          <td className="px-3 py-2">{t(`import.report.reasons.${s.reason}`)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              {report.unmatched > 0 && (
                <Button
                  type="button"
                  onClick={() => void navigate(`${bookRoute(report.priceBookId)}?view=UNMATCHED`)}
                  data-testid="price-import-open-unmatched"
                >
                  {t('import.report.openUnmatched')}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => void navigate(bookRoute(report.priceBookId))}
                data-testid="price-import-open-book"
              >
                {t('import.report.openBook')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={startAgain}
                data-testid="price-import-another"
              >
                {t('import.report.importAnother')}
              </Button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
