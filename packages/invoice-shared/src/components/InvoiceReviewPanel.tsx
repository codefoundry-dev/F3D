import {
  getMe,
  getPurchaseOrders,
  type InvoiceDetail,
  type InvoiceExtractionResult,
  type InvoicePoMatchLine,
  type InvoicePoMatchResult,
  type ReviewInvoicePayload,
} from '@forethread/api-client';
import { NominateApproversModal, exceedsApprovalCap } from '@forethread/approval-shared';
import { useTranslation } from '@forethread/i18n';
import {
  Alert,
  Badge,
  Button,
  CustomDropdown,
  DatePicker,
  Input,
  LineItemEditor,
  notificationService,
  ScrollTable,
  useDebounce,
  useIsPhone,
  type LineItemField,
} from '@forethread/ui-components';
import CheckCircleIcon from '@forethread/ui-components/assets/icons/checkcircle-icon.svg?react';
import DeleteIcon from '@forethread/ui-components/assets/icons/delete.svg?react';
import InfoTriangleIcon from '@forethread/ui-components/assets/icons/info-in-triangle.svg?react';
import PlusIcon from '@forethread/ui-components/assets/icons/plus.svg?react';
import SpinnerIcon from '@forethread/ui-components/assets/icons/spinner.svg?react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';

import { useInvoicePoMatchPreview, useReviewInvoice } from '../hooks/useInvoices';

import { InvoicePoComparison } from './InvoicePoComparison';

// ── Form state ───────────────────────────────────────────────────────────────
// Every value is kept as a string while editing (numbers parse on save), so
// clearing a field can never silently become NaN mid-edit.

interface ReviewLineForm {
  /** Local list key — lines have no stable id until saved. */
  key: string;
  /**
   * The line number printed on the document. Not shown or editable — it was
   * noise for reviewers — but carried through save because the review PATCH
   * replaces the line set and PO matching (FOR-293) falls back to it.
   */
  lineId: string;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  lineTotal: string;
  /** Buyer-side accounting coding (FOR-295) — reviewer-entered, never extracted. */
  costCode: string;
  glAccount: string;
}

interface ReviewFormState {
  /** What the form was seeded from, so a late-arriving extraction can re-seed. */
  seededFrom: 'saved' | 'extraction' | 'blank';
  /**
   * The PO the invoice bills against (FOR-293). Vendor and project are not
   * form fields: the PO determines both, and the server sets them from it.
   */
  relatedPoId: string;
  invoiceNumber: string;
  issuedDate: string;
  dueDate: string;
  totalAmount: string;
  lines: ReviewLineForm[];
}

/** ISO-ish date → the YYYY-MM-DD the DatePicker takes; anything else → ''. */
function toDateInput(value: string | null | undefined): string {
  if (!value) return '';
  const match = value.match(/^\d{4}-\d{2}-\d{2}/u);
  return match ? match[0] : '';
}

function numToStr(value: number | null | undefined): string {
  return value === null || value === undefined ? '' : String(value);
}

/** Forgiving numeric parse: strips currency symbols / thousands separators. */
function parseNum(raw: string): number | null {
  const cleaned = raw.trim().replace(/[^0-9.-]/gu, '');
  if (cleaned === '') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export interface InvoiceReviewPanelProps {
  invoice: InvoiceDetail;
  /**
   * Seed for the Related PO field when the form has no saved or extracted PO of
   * its own — the pick made before a tab switch unmounted the form (FOR-355).
   */
  initialPoId?: string | null;
  /**
   * Reports the form's current PO pick, so the detail page can preview it on
   * the Purchase Order tab before the review is saved (FOR-355).
   */
  onPoPreviewChange?: (poId: string | null) => void;
}

/**
 * The debounced value: the first non-null payload applies immediately (the
 * initial reconciliation should not wait), later ones settle for `delayMs` so
 * per-keystroke line edits don't refetch the match on every character.
 */
function useSettledValue<T>(value: T | null, delayMs: number): T | null {
  const [settled, setSettled] = useState<T | null>(value);
  const hadValue = useRef(value !== null);

  useEffect(() => {
    if (value === null || !hadValue.current) {
      hadValue.current = value !== null;
      setSettled(value);
      return undefined;
    }
    const timer = setTimeout(() => setSettled(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return settled;
}

/**
 * Review & confirm an intake invoice (FOR-291): every extracted field —
 * vendor, invoice #, dates, total, line items — shown editable, seeded from
 * the Gemini extraction, and saved onto the invoice record.
 */
export function InvoiceReviewPanel({
  invoice,
  initialPoId,
  onPoPreviewChange,
}: InvoiceReviewPanelProps) {
  const { t } = useTranslation('invoices');
  const reviewMutation = useReviewInvoice();
  const [showNominate, setShowNominate] = useState(false);

  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe() });
  // The Related PO picker lists only Billable POs (sent to the vendor, not
  // dead) — the server refuses any other. One page is loaded; typing in the
  // picker re-queries, so a PO beyond the first page can still be found.
  const [poSearch, setPoSearch] = useState('');
  const debouncedPoSearch = useDebounce(poSearch.trim(), 300);
  const pos = useQuery({
    queryKey: ['invoice-review-pos', debouncedPoSearch],
    queryFn: () =>
      getPurchaseOrders({
        limit: 100,
        billable: true,
        ...(debouncedPoSearch ? { search: debouncedPoSearch } : {}),
      }),
    placeholderData: (previous) => previous,
  });

  const extraction = invoice.extraction;
  const extractionRunning = extraction?.status === 'PENDING' || extraction?.status === 'PROCESSING';
  const extracted: InvoiceExtractionResult | null = extraction?.result ?? null;

  const [form, setForm] = useState<ReviewFormState | null>(null);
  const [dirty, setDirty] = useState(false);
  const lineKey = useRef(0);

  // Invoice↔PO reconciliation (FOR-293): PO suggestion + per-line variance
  // flags, live against the form's *current* state — the PO picked and the
  // lines as edited so far — so the side-by-side comparison and flags render
  // without saving first. `keys` remembers which form row each submitted line
  // came from, so the returned flags land back on the right rows.
  const preview = useMemo(() => {
    if (!form) return null;
    const included = form.lines.filter((line) => line.description.trim() !== '');
    return {
      keys: included.map((line) => line.key),
      payload: {
        poId: form.relatedPoId || null,
        lines: included.map((line) => ({
          lineId: line.lineId.trim() || null,
          description: line.description.trim(),
          quantity: parseNum(line.quantity),
          unitPrice: parseNum(line.unitPrice),
          lineTotal: parseNum(line.lineTotal),
        })),
      },
    };
  }, [form]);
  const settledPreview = useSettledValue(preview, 400);
  const poMatch = useInvoicePoMatchPreview(invoice.id, settledPreview?.payload ?? null);
  const matchResult: InvoicePoMatchResult | undefined = poMatch.data;

  // Let the detail page (and its Purchase Order tab) see the pick immediately.
  const formRelatedPoId = form?.relatedPoId;
  useEffect(() => {
    if (formRelatedPoId === undefined) return;
    onPoPreviewChange?.(formRelatedPoId || null);
  }, [formRelatedPoId, onPoPreviewChange]);

  const nextKey = () => {
    lineKey.current += 1;
    return `line-${lineKey.current}`;
  };

  // Seed (or re-seed) the form from the best available source: the saved
  // review, else the completed extraction, else blank. A late-completing
  // extraction may replace an untouched blank form, never the user's edits.
  useEffect(() => {
    const buildFromSaved = (): ReviewFormState => ({
      seededFrom: 'saved',
      relatedPoId: invoice.relatedPo ?? initialPoId ?? '',
      invoiceNumber: invoice.invoiceNumber ?? '',
      issuedDate: toDateInput(invoice.issuedDate),
      dueDate: toDateInput(invoice.dueDate),
      totalAmount: numToStr(invoice.totalAmount),
      lines: invoice.lines.map((line) => ({
        key: nextKey(),
        lineId: line.lineId ?? '',
        description: line.description,
        quantity: numToStr(line.quantity),
        unit: line.unit ?? '',
        unitPrice: numToStr(line.unitPrice),
        lineTotal: numToStr(line.lineTotal),
        costCode: line.costCode ?? '',
        glAccount: line.glAccount ?? '',
      })),
    });

    const buildFromExtraction = (result: InvoiceExtractionResult): ReviewFormState => ({
      seededFrom: 'extraction',
      // An uploaded invoice arrives already linked to its PO (Intake Check,
      // FOR-407); only an emailed one has none yet.
      relatedPoId: invoice.relatedPo ?? initialPoId ?? '',
      invoiceNumber: result.invoiceNumber ?? '',
      issuedDate: toDateInput(result.issuedDate),
      dueDate: toDateInput(result.dueDate),
      totalAmount: numToStr(result.totalAmount),
      lines: result.items.map((item) => ({
        key: nextKey(),
        lineId: item.lineId ?? '',
        description: item.description,
        quantity: numToStr(item.quantity),
        unit: item.unit ?? '',
        unitPrice: numToStr(item.unitPrice),
        lineTotal: numToStr(item.lineTotal),
        // Accounting coding is internal to the buyer — never on the document.
        costCode: '',
        glAccount: '',
      })),
    });

    if (invoice.reviewedAt) {
      if (form === null) setForm(buildFromSaved());
      return;
    }
    if (extracted) {
      if (form === null || (!dirty && form.seededFrom === 'blank')) {
        setForm(buildFromExtraction(extracted));
      }
      return;
    }
    if (form === null && !extractionRunning) {
      setForm({
        seededFrom: 'blank',
        relatedPoId: invoice.relatedPo ?? initialPoId ?? '',
        invoiceNumber: '',
        issuedDate: '',
        dueDate: '',
        totalAmount: '',
        lines: [],
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seed-once semantics; re-runs only on new data
  }, [invoice, extracted, extractionRunning]);

  // Billable POs, guaranteed to include the auto-matched/candidate/linked PO
  // even when it falls outside the loaded page. Every PO the picker has shown
  // is remembered, so one found by searching keeps its label after the search
  // clears and the list falls back to the first page.
  const seenPos = useRef(new Map<string, string>());
  const poOptions = useMemo(() => {
    const byId = seenPos.current;
    (pos.data?.items ?? []).forEach((po) => byId.set(po.id, po.poNumber ?? po.id));
    matchResult?.poCandidates.forEach((po) => byId.set(po.id, po.poNumber));
    if (matchResult?.po) byId.set(matchResult.po.id, matchResult.po.poNumber);
    if (invoice.relatedPo)
      byId.set(invoice.relatedPo, invoice.relatedPoNumber ?? invoice.relatedPo);
    return [...byId.entries()].map(([value, label]) => ({ value, label }));
  }, [pos.data, matchResult, invoice.relatedPo, invoice.relatedPoNumber]);

  // Pre-select the PO the reconciler resolved from the document's PO reference
  // (FOR-293), as long as the user hasn't chosen one. Keyed on seededFrom: a
  // match that resolves before the form seeds
  // (cached query + slow extraction) must re-apply once the form exists.
  useEffect(() => {
    if (dirty) return;
    if (matchResult?.resolution !== 'AUTO_MATCHED' || !matchResult.po) return;
    const poId = matchResult.po.id;
    setForm((prev) => (prev && !prev.relatedPoId ? { ...prev, relatedPoId: poId } : prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one-shot prefill; the functional update never clobbers a user choice
  }, [matchResult, dirty, form?.seededFrom]);

  // PO-match flags land back on the form rows they were computed from: the
  // report's lines come back in submission order, and `settledPreview.keys`
  // remembers which form row sat at each position.
  const matchByKey = useMemo(() => {
    const map = new Map<string, InvoicePoMatchLine>();
    matchResult?.lines.forEach((line, index) => {
      const key = settledPreview?.keys[index];
      if (key) map.set(key, line);
    });
    return map;
  }, [matchResult, settledPreview]);

  const update = (patch: Partial<ReviewFormState>) => {
    setForm((prev) => (prev ? { ...prev, ...patch } : prev));
    setDirty(true);
  };

  const updateLine = (key: string, patch: Partial<ReviewLineForm>) => {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            lines: prev.lines.map((line) => (line.key === key ? { ...line, ...patch } : line)),
          }
        : prev,
    );
    setDirty(true);
  };

  const addLine = () => {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            lines: [
              ...prev.lines,
              {
                key: nextKey(),
                lineId: '',
                description: '',
                quantity: '',
                unit: '',
                unitPrice: '',
                lineTotal: '',
                costCode: '',
                glAccount: '',
              },
            ],
          }
        : prev,
    );
    setDirty(true);
  };

  const removeLine = (key: string) => {
    setForm((prev) =>
      prev ? { ...prev, lines: prev.lines.filter((line) => line.key !== key) } : prev,
    );
    setDirty(true);
  };

  // Approval is refused server-side until vendor, project, related PO and
  // amount are all persisted (FOR-290/291); the banner and save toast below
  // must not read as "done" while any of them is still missing.
  const reviewComplete =
    invoice.vendorName !== null &&
    invoice.projectId !== null &&
    invoice.relatedPo !== null &&
    invoice.totalAmount !== null;

  /**
   * FOR-309: will saving this review hand the invoice to the Approver Pool?
   *
   * An invoice arrives from a vendor rather than being raised by a spender, so
   * review completion is its "submit for approval" moment and the *reviewer's*
   * cap is what decides. Mirrors the button-labelling logic on `PoSendButton`,
   * and like it is advisory only — the backend re-decides authoritatively.
   */
  const reviewedTotal = form ? parseNum(form.totalAmount) : null;
  const routesForApproval = exceedsApprovalCap(me.data?.invoiceApprovalThreshold, reviewedTotal);

  /**
   * Save the review, optionally routing it at specific approvers (FOR-309).
   *
   * `nomineeIds` only means anything when the reviewed total is over the
   * reviewer's own `invoice.approve` cap — the backend ignores it otherwise,
   * because there is no approval to route.
   */
  const onSave = (nomineeIds?: string[]) => {
    // Every invoice bills against a PO — the server refuses a review without
    // one, and the Save button is disabled until it is picked.
    if (!form || !form.relatedPoId) return;
    const payload: ReviewInvoicePayload = {
      relatedPoId: form.relatedPoId,
      invoiceNumber: form.invoiceNumber.trim() || null,
      issuedDate: form.issuedDate || null,
      dueDate: form.dueDate || null,
      totalAmount: parseNum(form.totalAmount),
      lines: form.lines
        .filter((line) => line.description.trim() !== '')
        .map((line) => ({
          lineId: line.lineId.trim() || null,
          description: line.description.trim(),
          quantity: parseNum(line.quantity),
          unit: line.unit.trim() || null,
          unitPrice: parseNum(line.unitPrice),
          lineTotal: parseNum(line.lineTotal),
          costCode: line.costCode.trim() || null,
          glAccount: line.glAccount.trim() || null,
        })),
    };
    reviewMutation.mutate(
      { id: invoice.id, payload: nomineeIds?.length ? { ...payload, nomineeIds } : payload },
      {
        onSuccess: () => {
          setDirty(false);
          setShowNominate(false);
          // The PO supplies vendor and project, so the total is the only
          // approve-critical field a save can still be missing. Without it the
          // save is a draft, not a done review — say so.
          if (payload.totalAmount === null) {
            notificationService.info(
              t('review.savedIncompleteToast', {
                defaultValue:
                  'Details saved. Set the total amount before this invoice can be approved.',
              }),
            );
          } else {
            notificationService.success(
              t('review.savedToast', { defaultValue: 'Invoice details saved.' }),
            );
          }
        },
      },
    );
  };

  // ── Extraction status banner ───────────────────────────────────────────────

  const banner = extractionRunning ? (
    <div data-testid="invoice-review-extracting">
      <Alert variant="info" icon={<SpinnerIcon className="size-4 animate-spin" />}>
        {t('review.extracting', {
          defaultValue: 'Reading the invoice… extracted details will appear here shortly.',
        })}
      </Alert>
    </div>
  ) : extraction?.status === 'FAILED' ? (
    <div data-testid="invoice-review-extraction-failed">
      <Alert variant="warning" icon={<InfoTriangleIcon className="size-4" />}>
        {t('review.extractionFailed', {
          defaultValue: 'The invoice could not be read automatically. Enter the details manually.',
        })}
      </Alert>
    </div>
  ) : invoice.reviewedAt && !reviewComplete ? (
    <div data-testid="invoice-review-incomplete">
      <Alert variant="warning" icon={<InfoTriangleIcon className="size-4" />}>
        {t('review.reviewedIncomplete', {
          defaultValue:
            'Reviewed on {{date}}, but the vendor, project, related PO, and total amount must all be set and saved before this invoice can be approved.',
          date: new Date(invoice.reviewedAt).toLocaleDateString('en-AU'),
        })}
      </Alert>
    </div>
  ) : invoice.reviewedAt ? (
    <div data-testid="invoice-review-reviewed">
      <Alert variant="success" icon={<CheckCircleIcon className="size-4" />}>
        {t('review.reviewedOn', {
          defaultValue: 'Reviewed on {{date}}. You can still correct the details until approval.',
          date: new Date(invoice.reviewedAt).toLocaleDateString('en-AU'),
        })}
      </Alert>
    </div>
  ) : extracted ? (
    <Alert variant="info" icon={<InfoTriangleIcon className="size-4" />}>
      {t('review.confirmHint', {
        defaultValue:
          'These details were read from the document automatically. Confirm or correct each field, then save.',
      })}
    </Alert>
  ) : null;

  // Phones get cards + an edit sheet instead of the line grid (ADR-0019 B10).
  const isPhone = useIsPhone();

  if (!form) {
    return <div className="space-y-4 p-6">{banner}</div>;
  }

  const fieldLabel = 'text-xs font-medium text-muted-foreground';
  const extractedHint = (value: string | null | undefined) =>
    value ? (
      <p className="mt-1 text-xs text-muted-foreground">
        {t('review.extractedValue', { defaultValue: 'Extracted: {{value}}', value })}
      </p>
    ) : null;

  // ── PO match banner (FOR-293) ──────────────────────────────────────────────
  // Surfaces how the PO was resolved and the per-line variance totals; the
  // flags themselves sit on each line row below.

  const showLineFlags = !!matchResult?.po && matchResult.lines.length > 0;

  // Vendor and project are read off the Related PO, never picked: the preview
  // report carries the PO being looked at; before it loads, the saved link's
  // own names stand in.
  const pickedPo =
    form.relatedPoId && matchResult?.po?.id === form.relatedPoId ? matchResult.po : null;
  const showingSavedPo = !!form.relatedPoId && form.relatedPoId === invoice.relatedPo;
  const poVendorName = pickedPo ? pickedPo.vendorName : showingSavedPo ? invoice.vendorName : null;
  const poProjectName = pickedPo
    ? pickedPo.projectName
    : showingSavedPo
      ? invoice.projectName
      : null;
  const fromPoPlaceholder = t('review.fromPo', { defaultValue: 'Set by the purchase order' });

  const matchBanner = (() => {
    if (!matchResult) return null;
    const warnIcon = <InfoTriangleIcon className="size-4" />;

    if (matchResult.resolution === 'NO_REFERENCE') {
      return (
        <div data-testid="invoice-review-match-no-reference">
          <Alert variant="warning" icon={warnIcon}>
            {t('review.match.noReference', {
              defaultValue:
                'No PO reference was found on this invoice. Select the purchase order manually if one exists.',
            })}
          </Alert>
        </div>
      );
    }
    if (matchResult.resolution === 'NOT_FOUND') {
      return (
        <div data-testid="invoice-review-match-not-found">
          <Alert variant="warning" icon={warnIcon}>
            {t('review.match.notFound', {
              defaultValue:
                'The document cites "{{refs}}", but no matching purchase order was found.',
              refs: matchResult.poReferences.join(', '),
            })}
          </Alert>
        </div>
      );
    }
    if (matchResult.resolution === 'AMBIGUOUS') {
      return (
        <div data-testid="invoice-review-match-ambiguous">
          <Alert variant="warning" icon={warnIcon}>
            {t('review.match.ambiguous', {
              defaultValue:
                "The document's PO references match several purchase orders — select the right one.",
            })}
          </Alert>
        </div>
      );
    }

    // LINKED / AUTO_MATCHED / SELECTED
    if (!matchResult.po) return null;
    const poNumber = matchResult.po.poNumber;
    const { lineCount, matchedCount, priceVarianceCount, quantityVarianceCount, unexpectedCount } =
      matchResult.summary;
    const issueCount = priceVarianceCount + quantityVarianceCount + unexpectedCount;

    return (
      <div className="space-y-2" data-testid="invoice-review-match-banner">
        {lineCount === 0 ? (
          matchResult.resolution === 'AUTO_MATCHED' ? (
            <div data-testid="invoice-review-match-auto">
              <Alert variant="info" icon={warnIcon}>
                {t('review.match.autoMatched', {
                  defaultValue:
                    'This invoice cites {{poNumber}} — confirmed automatically from the document. Save to link it.',
                  poNumber,
                })}
              </Alert>
            </div>
          ) : matchResult.resolution === 'SELECTED' ? (
            <div data-testid="invoice-review-match-selected">
              <Alert variant="info" icon={warnIcon}>
                {t('review.match.selected', {
                  defaultValue:
                    'Comparing this invoice against {{poNumber}} — saving the review links it.',
                  poNumber,
                })}
              </Alert>
            </div>
          ) : null
        ) : issueCount > 0 ? (
          <div data-testid="invoice-review-match-issues">
            <Alert variant="warning" icon={warnIcon}>
              {t('review.match.summaryIssues', {
                defaultValue:
                  'Checked against {{poNumber}}: {{matched}} of {{count}} line(s) matched, {{price}} price variance(s), {{qty}} quantity variance(s), {{unexpected}} not on the PO.',
                poNumber,
                matched: matchedCount,
                count: lineCount,
                price: priceVarianceCount,
                qty: quantityVarianceCount,
                unexpected: unexpectedCount,
              })}
            </Alert>
          </div>
        ) : (
          <div data-testid="invoice-review-match-clean">
            <Alert variant="success" icon={<CheckCircleIcon className="size-4" />}>
              {t('review.match.summaryClean', {
                defaultValue: 'All {{count}} line(s) match {{poNumber}} — no variances.',
                count: lineCount,
                poNumber,
              })}
            </Alert>
          </div>
        )}
        {lineCount > 0 && matchResult.resolution !== 'LINKED' && (
          <p className="text-xs text-muted-foreground" data-testid="invoice-review-match-unsaved">
            {t('review.match.unsavedLink', {
              defaultValue:
                'This purchase order is not linked to the invoice yet — saving the review links it.',
            })}
          </p>
        )}
        {matchResult.unbilledPoLines.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {t('review.match.unbilled', {
              defaultValue: '{{count}} PO line(s) are not billed on this invoice.',
              count: matchResult.unbilledPoLines.length,
            })}
          </p>
        )}
      </div>
    );
  })();

  const signed = (value: number): string => (value > 0 ? `+${value}` : `${value}`);

  const lineFlagBadges = (line: ReviewLineForm) => {
    const lineMatch = matchByKey.get(line.key);
    if (!lineMatch) return <span className="text-muted-foreground">—</span>;
    if (lineMatch.flags.length === 0) {
      return (
        <Badge color="success">{t('review.match.flag.matched', { defaultValue: 'Matched' })}</Badge>
      );
    }
    return (
      <div className="flex flex-wrap gap-1">
        {lineMatch.flags.includes('PRICE_VARIANCE') && lineMatch.priceVariancePct !== null && (
          <Badge color="warning">
            {t('review.match.flag.price', {
              defaultValue: 'Price {{pct}}%',
              pct: signed(lineMatch.priceVariancePct),
            })}
          </Badge>
        )}
        {lineMatch.flags.includes('QTY_VARIANCE') && lineMatch.quantityDelta !== null && (
          <Badge color="warning">
            {t('review.match.flag.qty', {
              defaultValue: 'Qty {{delta}}',
              delta: signed(lineMatch.quantityDelta),
            })}
          </Badge>
        )}
        {lineMatch.flags.includes('NOT_ON_PO') && (
          <Badge color="red">{t('review.match.flag.notOnPo', { defaultValue: 'Not on PO' })}</Badge>
        )}
      </div>
    );
  };

  // The line fields, defined once: the desktop grid renders each `input` in a
  // cell, the phone sheet stacks them (B10).
  const lineInput = (
    line: ReviewLineForm,
    field: keyof Omit<ReviewLineForm, 'key' | 'lineId'>,
    label: string,
    decimal = false,
  ) => (
    <Input
      inputSize={isPhone ? 'md' : 'sm'}
      inputMode={decimal ? 'decimal' : undefined}
      value={line[field]}
      onChange={(e) => updateLine(line.key, { [field]: e.target.value })}
      aria-label={label}
    />
  );
  const lineFieldDefs: {
    field: keyof Omit<ReviewLineForm, 'key' | 'lineId'>;
    label: string;
    decimal?: boolean;
    width?: string;
    onCard?: boolean;
  }[] = [
    { field: 'description', label: t('review.line.description', { defaultValue: 'Description' }) },
    {
      field: 'quantity',
      label: t('review.line.quantity', { defaultValue: 'Qty' }),
      decimal: true,
      width: 'w-24',
      onCard: true,
    },
    {
      field: 'unit',
      label: t('review.line.unit', { defaultValue: 'Unit' }),
      width: 'w-20',
      onCard: true,
    },
    {
      field: 'unitPrice',
      label: t('review.line.unitPrice', { defaultValue: 'Unit price' }),
      decimal: true,
      width: 'w-28',
      onCard: true,
    },
    {
      field: 'lineTotal',
      label: t('review.line.lineTotal', { defaultValue: 'Line total' }),
      decimal: true,
      width: 'w-28',
      onCard: true,
    },
    // Buyer-side accounting coding (FOR-295)
    {
      field: 'costCode',
      label: t('review.line.costCode', { defaultValue: 'Cost code' }),
      width: 'w-28',
      onCard: true,
    },
    {
      field: 'glAccount',
      label: t('review.line.glAccount', { defaultValue: 'GL account' }),
      width: 'w-28',
    },
  ];
  const lineFields: (LineItemField<ReviewLineForm> & { width?: string })[] = lineFieldDefs.map(
    (d) => ({
      key: d.field,
      label: d.label,
      width: d.width,
      input: (line) => lineInput(line, d.field, d.label, d.decimal),
      value: d.onCard ? (line) => line[d.field] || '-' : undefined,
    }),
  );

  return (
    <div className="space-y-5 p-6" data-testid="invoice-review-panel">
      {banner}

      {/* ── Header fields ────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className={fieldLabel}>
            {t('review.relatedPo', { defaultValue: 'Related PO' })}
            <span className="text-destructive" aria-hidden="true">
              {' *'}
            </span>
          </label>
          <div className="mt-1" data-testid="invoice-review-po">
            <CustomDropdown
              options={poOptions}
              value={form.relatedPoId || undefined}
              onChange={(value) => update({ relatedPoId: value })}
              placeholder={t('review.selectPo', { defaultValue: 'Select purchase order' })}
              searchable
              onSearchChange={setPoSearch}
            />
          </div>
          {!form.relatedPoId &&
            extractedHint(
              matchResult && matchResult.poReferences.length > 0
                ? matchResult.poReferences.join(', ')
                : null,
            )}
          {!form.relatedPoId && (
            <p className="mt-1 text-xs text-destructive" data-testid="invoice-review-po-required">
              {t('review.poRequired', {
                defaultValue:
                  'Required. Every invoice must bill against a purchase order before it can be saved.',
              })}
            </p>
          )}
        </div>

        <div>
          <label className={fieldLabel} htmlFor="invoice-review-vendor">
            {t('review.vendor', { defaultValue: 'Vendor' })}
          </label>
          <div className="mt-1">
            <Input
              id="invoice-review-vendor"
              data-testid="invoice-review-vendor"
              value={poVendorName ?? ''}
              placeholder={fromPoPlaceholder}
              readOnly
              disabled
            />
          </div>
          {extractedHint(extracted?.vendorName ?? invoice.senderEmail)}
        </div>

        <div>
          <label className={fieldLabel} htmlFor="invoice-review-project">
            {t('review.project', { defaultValue: 'Project' })}
          </label>
          <div className="mt-1">
            <Input
              id="invoice-review-project"
              data-testid="invoice-review-project"
              value={poProjectName ?? ''}
              placeholder={fromPoPlaceholder}
              readOnly
              disabled
            />
          </div>
        </div>

        <div>
          <label className={fieldLabel} htmlFor="invoice-review-number">
            {t('review.invoiceNumber', { defaultValue: 'Invoice #' })}
          </label>
          <div className="mt-1">
            <Input
              id="invoice-review-number"
              value={form.invoiceNumber}
              onChange={(e) => update({ invoiceNumber: e.target.value })}
              placeholder={t('review.invoiceNumberPlaceholder', { defaultValue: 'e.g. INV-1024' })}
              data-testid="invoice-review-number"
            />
          </div>
        </div>

        <div>
          <label className={fieldLabel}>
            {t('review.issuedDate', { defaultValue: 'Invoice date' })}
          </label>
          <div className="mt-1">
            <DatePicker value={form.issuedDate} onChange={(date) => update({ issuedDate: date })} />
          </div>
          {!form.issuedDate && extractedHint(extracted?.issuedDate)}
        </div>

        <div>
          <label className={fieldLabel}>{t('review.dueDate', { defaultValue: 'Due date' })}</label>
          <div className="mt-1">
            <DatePicker value={form.dueDate} onChange={(date) => update({ dueDate: date })} />
          </div>
          {!form.dueDate && extractedHint(extracted?.dueDate ?? extracted?.paymentTerms)}
        </div>

        <div>
          <label className={fieldLabel} htmlFor="invoice-review-total">
            {t('review.totalAmount', { defaultValue: 'Total amount' })}
          </label>
          <div className="mt-1">
            <Input
              id="invoice-review-total"
              inputMode="decimal"
              value={form.totalAmount}
              onChange={(e) => update({ totalAmount: e.target.value })}
              placeholder="0.00"
              data-testid="invoice-review-total"
            />
          </div>
        </div>
      </div>

      {/* ── PO match (FOR-293) ───────────────────────────────────────────── */}
      {matchBanner}

      {/* The matched/selected PO itself: status, delivery progress and every one
          of its lines beside what the invoice bills for them. */}
      {matchResult?.po && <InvoicePoComparison match={matchResult} />}

      {/* ── Line items ───────────────────────────────────────────────────── */}
      <div>
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">
            {t('review.lineItems', { defaultValue: 'Line items' })}
          </h3>
          <Button
            variant="outline"
            size="sm"
            leftIcon={<PlusIcon className="size-4" />}
            onClick={addLine}
            data-testid="invoice-review-add-line"
          >
            {t('review.addLine', { defaultValue: 'Add line' })}
          </Button>
        </div>

        {isPhone ? (
          <LineItemEditor
            className="mt-3"
            lines={form.lines}
            fields={lineFields}
            getKey={(line) => line.key}
            getTitle={(line, i) =>
              line.description ||
              t('review.line.untitled', { defaultValue: 'Line {{n}}', n: i + 1 })
            }
            getSubtitle={showLineFlags ? (line) => lineFlagBadges(line) : undefined}
            onRemove={(i) => {
              const line = form.lines[i];
              if (line) removeLine(line.key);
            }}
            removeLabel={t('review.removeLine', { defaultValue: 'Remove line' })}
            emptyState={
              <p className="text-sm text-muted-foreground" data-testid="invoice-review-no-lines">
                {t('review.noLines', {
                  defaultValue: 'No line items yet. Add the billed lines from the document.',
                })}
              </p>
            }
          />
        ) : form.lines.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground" data-testid="invoice-review-no-lines">
            {t('review.noLines', {
              defaultValue: 'No line items yet. Add the billed lines from the document.',
            })}
          </p>
        ) : (
          <ScrollTable wrapperClassName="mt-3">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  {lineFields.map((f) => (
                    <th key={f.key} className={`${f.width ?? ''} pb-2 pr-2 font-medium`}>
                      {f.label}
                    </th>
                  ))}
                  {showLineFlags && (
                    <th className="w-32 pb-2 pr-2 font-medium">
                      {t('review.line.poMatch', { defaultValue: 'PO match' })}
                    </th>
                  )}
                  <th className="w-10 pb-2" />
                </tr>
              </thead>
              <tbody data-testid="invoice-review-lines">
                {form.lines.map((line) => (
                  <tr key={line.key} className="border-b border-border last:border-b-0">
                    {lineFields.map((f, i) => (
                      <td key={f.key} className="py-1.5 pr-2 align-top">
                        {f.input(line, i)}
                      </td>
                    ))}
                    {showLineFlags && (
                      <td
                        className="py-1.5 pr-2 align-top pt-2.5"
                        data-testid={`invoice-review-line-match-${line.key}`}
                      >
                        {lineFlagBadges(line)}
                      </td>
                    )}
                    <td className="py-1.5 align-top">
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        aria-label={t('review.removeLine', { defaultValue: 'Remove line' })}
                        onClick={() => removeLine(line.key)}
                      >
                        <DeleteIcon className="size-4" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        )}
      </div>

      {/* ── Save ─────────────────────────────────────────────────────────── */}
      <div className="flex justify-end border-t border-border pt-4">
        <Button
          // Explicit handler, never a bare `onClick={onSave}`: the click event
          // would arrive as the `nomineeIds` argument.
          onClick={() => (routesForApproval ? setShowNominate(true) : onSave())}
          disabled={reviewMutation.isPending || !form.relatedPoId}
          isLoading={reviewMutation.isPending && !showNominate}
          data-testid="invoice-review-save"
        >
          {t('review.save', { defaultValue: 'Save details' })}
        </Button>
      </div>

      {/* Review completion is the invoice's "submit for approval" moment, so it
          gets the same confirm step the PO does (FOR-309). The Pool is previewed
          against the total being saved, not the one currently stored. */}
      {showNominate && (
        <NominateApproversModal
          entityType="INVOICE"
          entityId={invoice.id}
          mode="submit"
          previewAmount={reviewedTotal}
          isSubmitting={reviewMutation.isPending}
          onClose={() => setShowNominate(false)}
          onConfirm={(nomineeIds) => onSave(nomineeIds)}
        />
      )}
    </div>
  );
}
