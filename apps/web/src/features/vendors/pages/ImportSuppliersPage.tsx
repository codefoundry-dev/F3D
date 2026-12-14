import {
  ApiRequestError,
  previewVendorImport,
  queryKeys,
  reviewVendorImport,
  runVendorImport,
  type VendorImportField,
  type VendorImportInput,
  type VendorImportMapping,
  type VendorImportPreviewDto,
  type VendorImportReviewDto,
} from '@forethread/api-client';
import { useTranslation } from '@forethread/i18n';
import { usePageTitleStore } from '@forethread/rfq-shared';
import { Button, CustomDropdown } from '@forethread/ui-components';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isAxiosError } from 'axios';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { ROUTES } from '@/app/route-config';
import { usePermissions } from '@/shared/role';

const GROUPS: Array<{ key: 'vendor' | 'branch' | 'contact'; fields: VendorImportField[] }> = [
  { key: 'vendor', fields: ['vendorName', 'vendorEmail', 'vendorPhone', 'vendorAddress'] },
  { key: 'branch', fields: ['branchName', 'branchCode', 'branchAddress', 'branchRegion'] },
  { key: 'contact', fields: ['contactName', 'contactEmail', 'contactPhone', 'contactPosition'] },
];
const COUNTS = [
  'vendorsCreated',
  'vendorsAdded',
  'branchesCreated',
  'contactsCreated',
  'rowsSkipped',
] as const;
/** Vendors listed in the review. A long file is summed up by its counts. */
const VENDORS_SHOWN = 200;

const numberFormat = new Intl.NumberFormat('en-AU');

type Step = 'file' | 'mapping' | 'review' | 'done';

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiRequestError) return error.message.trim() || fallback;
  if (isAxiosError(error)) {
    const message = (error.response?.data as { message?: string | string[] } | undefined)?.message;
    if (Array.isArray(message)) return message[0] ?? fallback;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return fallback;
}

/**
 * Import a company's supplier list from a CSV file (FOR-419). Four steps:
 * choose the file, check which column is which field, review what the import
 * will create and what it skips, then the result. Nothing is saved before the
 * review is confirmed, and no emails or invitations are sent at any step.
 */
export default function ImportSuppliersPage() {
  const { t } = useTranslation('vendors');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { has } = usePermissions();
  const allowed = has('vendor.import');

  const setPageTitle = usePageTitleStore((s) => s.setTitle);
  useEffect(() => {
    setPageTitle(t('import.title'), null, ROUTES.vendors, [
      { label: t('title'), to: ROUTES.vendors },
      { label: t('import.title') },
    ]);
    return () => setPageTitle(null);
  }, [setPageTitle, t]);

  const [step, setStep] = useState<Step>('file');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<VendorImportPreviewDto | null>(null);
  const [mapping, setMapping] = useState<VendorImportMapping | null>(null);
  const [review, setReview] = useState<VendorImportReviewDto | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Errors are shown next to the step that failed, not as a toast.
  const previewMutation = useMutation({
    mutationFn: (f: File) => previewVendorImport(f, { skipErrorHandler: true }),
  });
  const reviewMutation = useMutation({
    mutationFn: (input: VendorImportInput) => reviewVendorImport(input, { skipErrorHandler: true }),
  });
  const runMutation = useMutation({
    mutationFn: (input: VendorImportInput) => runVendorImport(input, { skipErrorHandler: true }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.vendors.all() });
      void queryClient.invalidateQueries({ queryKey: queryKeys.companies.all() });
    },
  });

  const columnOptions = useMemo(
    () => [
      { value: '', label: t('import.noColumn') },
      ...(preview?.headers ?? []).filter(Boolean).map((h) => ({ value: h, label: h })),
    ],
    [preview, t],
  );

  if (!allowed) {
    return (
      <div className="p-4 md:p-8">
        <p role="alert" className="text-destructive">
          {t('import.notAllowed')}
        </p>
      </div>
    );
  }

  const readFile = () => {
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

  const checkFile = () => {
    if (!file || !mapping) return;
    if (!mapping.vendorName) return setFormError(t('import.errors.vendorName'));
    setFormError(null);
    reviewMutation.mutate(
      { file, mapping },
      {
        onSuccess: (result) => {
          setReview(result);
          setStep('review');
        },
        onError: (error) => setFormError(errorMessage(error, t('import.errors.reviewFailed'))),
      },
    );
  };

  const confirm = () => {
    if (!file || !mapping) return;
    setFormError(null);
    runMutation.mutate(
      { file, mapping },
      {
        onSuccess: (result) => {
          setReview(result);
          setStep('done');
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
    setReview(null);
    setFormError(null);
  };

  const stepClass = (s: Step) =>
    s === step ? 'font-semibold text-foreground' : 'text-muted-foreground';

  const error = formError && (
    <p role="alert" className="text-sm text-destructive" data-testid="vendor-import-error">
      {formError}
    </p>
  );

  const nothingToImport =
    review !== null &&
    review.counts.vendorsCreated +
      review.counts.vendorsAdded +
      review.counts.branchesCreated +
      review.counts.contactsCreated ===
      0;

  return (
    <div className="space-y-6 p-4 md:p-8" data-testid="import-suppliers-page">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold text-foreground">{t('import.title')}</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">{t('import.subtitle')}</p>
      </div>

      <section className="space-y-5 rounded-2xl border border-border bg-card p-4 md:p-6">
        <ol className="flex flex-wrap gap-x-6 gap-y-1 text-sm" data-testid="vendor-import-steps">
          {(['file', 'mapping', 'review', 'done'] as const).map((s) => (
            <li
              key={s}
              className={stepClass(s)}
              aria-current={s === step ? 'step' : undefined}
              data-testid={`vendor-import-step-label-${s}`}
            >
              {t(`import.steps.${s}`)}
            </li>
          ))}
        </ol>

        {step === 'file' && (
          <div className="max-w-xl space-y-4" data-testid="vendor-import-step-file">
            <div className="space-y-1.5">
              <label htmlFor="vendor-import-file" className="text-sm font-medium text-foreground">
                {t('import.fileLabel')}
              </label>
              <input
                id="vendor-import-file"
                type="file"
                accept=".csv,text/csv"
                className="block w-full text-sm text-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-background file:px-3 file:py-1.5 file:text-sm"
                data-testid="vendor-import-file"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setFormError(null);
                }}
              />
              <p className="text-xs text-muted-foreground">{t('import.fileHint')}</p>
            </div>
            {error}
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                onClick={readFile}
                isLoading={previewMutation.isPending}
                data-testid="vendor-import-read"
              >
                {previewMutation.isPending ? t('import.reading') : t('import.readFile')}
              </Button>
              <Button type="button" variant="outline" onClick={() => void navigate(ROUTES.vendors)}>
                {t('import.back')}
              </Button>
            </div>
          </div>
        )}

        {step === 'mapping' && preview && mapping && (
          <div className="space-y-5" data-testid="vendor-import-step-mapping">
            <div className="space-y-1">
              <p className="text-sm text-foreground" data-testid="vendor-import-mapping-intro">
                {t('import.mappingIntro', { fileName: preview.fileName, count: preview.rowCount })}
              </p>
              <p className="text-sm text-muted-foreground" data-testid="vendor-import-suggested-by">
                {t(`import.suggestedBy.${preview.suggestedBy}`)}
              </p>
            </div>

            <div className="grid gap-6 lg:grid-cols-3">
              {GROUPS.map((group) => (
                <fieldset key={group.key} className="space-y-3">
                  <legend className="text-sm font-semibold text-foreground">
                    {t(`import.groups.${group.key}`)}
                  </legend>
                  {group.key !== 'vendor' && (
                    <p className="text-xs text-muted-foreground">
                      {t(`import.groups.${group.key}Hint`)}
                    </p>
                  )}
                  {group.fields.map((field) => (
                    <div key={field} className="space-y-1.5">
                      <span className="text-sm font-medium text-foreground">
                        {t(`import.fields.${field}`)}
                        {field === 'vendorName' && (
                          <span className="ml-1 text-xs font-normal text-muted-foreground">
                            ({t('import.required')})
                          </span>
                        )}
                      </span>
                      <div data-testid={`vendor-import-map-${field}`}>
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
                </fieldset>
              ))}
            </div>

            <div className="space-y-2">
              <h2 className="text-sm font-medium text-foreground">{t('import.sampleTitle')}</h2>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs" data-testid="vendor-import-sample">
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

            {error}
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                onClick={checkFile}
                isLoading={reviewMutation.isPending}
                data-testid="vendor-import-review"
              >
                {reviewMutation.isPending ? t('import.reviewing') : t('import.reviewButton')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={startAgain}
                disabled={reviewMutation.isPending}
                data-testid="vendor-import-change-file"
              >
                {t('import.changeFile')}
              </Button>
            </div>
          </div>
        )}

        {(step === 'review' || step === 'done') && review && (
          <div className="space-y-5" data-testid={`vendor-import-step-${step}`}>
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-foreground">
                {t(step === 'review' ? 'import.review.title' : 'import.done.title')}
              </h2>
              <p className="text-sm text-foreground" data-testid="vendor-import-no-emails">
                {step === 'review'
                  ? `${t('import.review.nothingSaved')} ${t('import.review.noEmails')}`
                  : t('import.done.noEmails')}
              </p>
            </div>

            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {COUNTS.map((key) => (
                <div key={key} className="rounded-lg border border-border p-3">
                  <dt className="text-xs text-muted-foreground">{t(`import.counts.${key}`)}</dt>
                  <dd
                    className="text-xl font-semibold text-foreground"
                    data-testid={`vendor-import-count-${key}`}
                  >
                    {numberFormat.format(review.counts[key])}
                  </dd>
                </div>
              ))}
            </dl>

            {step === 'review' && nothingToImport && (
              <p className="text-sm text-foreground" data-testid="vendor-import-nothing">
                {t('import.review.nothingToImport')}
              </p>
            )}

            {review.vendors.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-foreground">{t('import.vendors.title')}</h3>
                <ul className="space-y-3" data-testid="vendor-import-vendors">
                  {review.vendors.slice(0, VENDORS_SHOWN).map((vendor, index) => (
                    <li
                      key={`${vendor.name}-${index}`}
                      className="space-y-2 rounded-lg border border-border p-3 text-sm"
                      data-testid="vendor-import-vendor"
                    >
                      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="font-semibold text-foreground">{vendor.name}</span>
                        <span className="text-muted-foreground">
                          {vendor.email ?? t('import.vendors.noEmail')}
                        </span>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-foreground">
                          {t(`import.vendorAction.${vendor.action}`)}
                        </span>
                      </div>
                      {vendor.branches.length > 0 && (
                        <div>
                          <p className="text-xs font-medium text-muted-foreground">
                            {t('import.vendors.branches')}
                          </p>
                          <ul>
                            {vendor.branches.map((branch) => (
                              <li key={branch.code} className="text-foreground">
                                {branch.name} ({branch.code}), {branch.address}
                                <span className="ml-2 text-xs text-muted-foreground">
                                  {t(`import.itemAction.${branch.action}`)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {vendor.contacts.length > 0 && (
                        <div>
                          <p className="text-xs font-medium text-muted-foreground">
                            {t('import.vendors.contacts')}
                          </p>
                          <ul>
                            {vendor.contacts.map((contact) => (
                              <li key={contact.email} className="break-words text-foreground">
                                {contact.name}, {contact.email}
                                {contact.branchCodes.length > 0 &&
                                  ` ${t('import.vendors.atBranches', {
                                    codes: contact.branchCodes.join(', '),
                                  })}`}
                                <span className="ml-2 text-xs text-muted-foreground">
                                  {t(`import.itemAction.${contact.action}`)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
                {review.vendors.length > VENDORS_SHOWN && (
                  <p className="text-xs text-muted-foreground">
                    {t('import.vendors.more', { count: review.vendors.length - VENDORS_SHOWN })}
                  </p>
                )}
              </div>
            )}

            {review.skippedRows.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-medium text-foreground">{t('import.skipped.title')}</h3>
                <p className="text-xs text-muted-foreground">{t('import.skipped.hint')}</p>
                <div className="max-h-80 overflow-auto rounded-lg border border-border">
                  <table className="w-full text-left text-sm" data-testid="vendor-import-skipped">
                    <thead className="bg-muted/50 text-xs text-muted-foreground">
                      <tr>
                        {(['row', 'vendor', 'reason'] as const).map((c) => (
                          <th key={c} className="px-3 py-2 font-medium">
                            {t(`import.skipped.columns.${c}`)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {review.skippedRows.map((s) => (
                        <tr key={s.row} className="border-t border-border align-top">
                          <td className="px-3 py-2">{s.row}</td>
                          <td className="px-3 py-2">{s.vendorName ?? '—'}</td>
                          <td className="px-3 py-2">
                            {s.reasons.map((r) => t(`import.skipped.reasons.${r}`)).join('. ')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {error}
            {step === 'review' ? (
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  onClick={confirm}
                  isLoading={runMutation.isPending}
                  disabled={nothingToImport}
                  data-testid="vendor-import-confirm"
                >
                  {runMutation.isPending
                    ? t('import.review.importing')
                    : t('import.review.confirm')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setStep('mapping');
                    setFormError(null);
                  }}
                  disabled={runMutation.isPending}
                  data-testid="vendor-import-back-to-mapping"
                >
                  {t('import.backToMapping')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={startAgain}
                  disabled={runMutation.isPending}
                >
                  {t('import.changeFile')}
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  onClick={() => void navigate(ROUTES.vendors)}
                  data-testid="vendor-import-view-vendors"
                >
                  {t('import.done.viewVendors')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={startAgain}
                  data-testid="vendor-import-another"
                >
                  {t('import.done.importAnother')}
                </Button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
