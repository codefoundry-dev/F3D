import { PickUpTimeExpectation, PO_TERMS_MAX_LENGTH } from '@forethread/shared-types/client';
import { z } from 'zod';

// ── PO creation mode types ───────────────────────────────────────────────────

export type PoCreationMode = 'manual' | 'from-rfq' | 'from-bulk-order';

export type LockedField = 'projectId' | 'vendorId' | 'deliveryLocationId' | 'plannedDeliveryDate';

// ── Schemas ──────────────────────────────────────────────────────────────────

export const lineItemSchema = z.object({
  materialName: z.string().min(1, 'Required'),
  // Catalogue material id when the row was picked from (or sourced with) the
  // catalogue; links the PO line to the material so the backend snapshots the
  // material's codes and the detail view can show the live material name.
  materialId: z.string().optional(),
  // FOR-402: the linked material's catalogue image. Display-only — it is never
  // sent to the API (every payload builder picks its fields explicitly).
  imageUrl: z.string().nullable().optional(),
  materialCode: z.string().optional(),
  costCode: z.string().optional(),
  // Snapshots defaulted from the linked catalogue material (UPC / MPN / tax code).
  upc: z.string().optional(),
  manufacturerPartNumber: z.string().optional(),
  taxCode: z.string().optional(),
  unitOfMeasure: z.string().min(1, 'Required'),
  unitPrice: z.coerce.number().min(0, 'Must be >= 0'),
  quantityOrdered: z.coerce.number().int().min(1, 'Must be >= 1'),
  expectedDeliveryDate: z.string().optional(),
  // Wanted delivery time of day, 24-hour "HH:MM" — prefilled from the source MR
  // / RFQ line and editable here.
  deliveryTime: z.string().optional(),
  deliveryLocationId: z.string().optional(),
  description: z.string().optional(),
  notes: z.string().optional(),
  // US 5.09 drawdown only: the bulk-order line this PO line draws from, and that
  // line's remaining quantity. Both optional so non-drawdown modes are unaffected.
  bulkOrderLineItemId: z.string().optional(),
  availableQty: z.coerce.number().optional(),
  // FLOW 3 change mode only: the existing PO line item id this row maps to, so
  // the diff can match edited rows against the original PO line. Optional so the
  // create/from-rfq/drawdown modes are unaffected.
  lineItemId: z.string().optional(),
  // FOR-391: the approved quote line this row is bought from. Set on every
  // from-RFQ path; the price then renders read-only and the server pins it.
  quoteLineItemId: z.string().optional(),
  // FOR-422, display-only like imageUrl: the price the company's Price Book put
  // in, so a price the buyer typed over it is told apart and kept.
  priceBookPrice: z.number().optional(),
  // FOR-422: set when the buyer confirmed ordering in the supplier's packs; the
  // quantity and unit they first asked for, put back if the vendor changes.
  baseQuantity: z.number().optional(),
  baseUnit: z.string().optional(),
});

// FOR-210: a single header-level delivery row. Both fields are optional, but a
// non-empty row must carry at least a location or a date (mirrors the backend
// 400 rule). Fully-empty trailing rows are stripped via preprocess below.
export const deliveryRowSchema = z
  .object({
    deliveryLocationId: z.string().optional(),
    deliveryDate: z.string().optional(),
    notes: z.string().optional(),
  })
  .refine((row) => Boolean(row.deliveryLocationId) || Boolean(row.deliveryDate), {
    message: 'Add a location or a date',
    path: ['deliveryLocationId'],
  });

/** A delivery row is "empty" when it has neither a location nor a date. */
export function isEmptyDeliveryRow(row: {
  deliveryLocationId?: string;
  deliveryDate?: string;
  notes?: string;
}): boolean {
  return !row?.deliveryLocationId && !row?.deliveryDate;
}

export const formSchema = z.object({
  // Step 1
  documentName: z.string().min(1, 'Required'),
  projectId: z.string().min(1, 'Required'),
  vendorId: z.string().optional(),
  /** The Vendor Branch the PO is addressed to (FOR-418); '' = the vendor as a whole. */
  vendorBranchId: z.string().optional(),
  paymentTermsDays: z.preprocess(
    (val) => (val === '' || val === undefined || val === null ? undefined : val),
    z.coerce.number().int().min(0, 'Must be >= 0').max(365, 'Must be <= 365').optional(),
  ),
  // FOR-424: shipping cost, added to the PO total and printed on the PO.
  shippingAmount: z.preprocess(
    (val) => (val === '' || val === undefined || val === null ? undefined : val),
    z.coerce
      .number()
      .min(0, 'Must be >= 0')
      .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, 'At most 2 decimal places')
      .optional(),
  ),
  deliveryLocationId: z.string().min(1, 'Required'),
  plannedDeliveryDate: z.string().min(1, 'Required'),
  pickUp: z.boolean().optional(),
  // US 5.15 — captured only when pickUp is enabled (collected from vendor, not delivered)
  pickUpTimeExpectation: z.nativeEnum(PickUpTimeExpectation).optional(),
  holdForRelease: z.boolean().optional(),
  // Step 2 — preprocess to strip empty trailing rows before validation
  lineItems: z.preprocess(
    (val) => {
      if (!Array.isArray(val)) return val;
      return val.filter(
        (item: Record<string, unknown>) => item && typeof item === 'object' && item.materialName,
      );
    },
    z.array(lineItemSchema).min(1, 'At least one line item required'),
  ),
  // Step 1 — multi-delivery (FOR-210). Preprocess strips empty trailing rows
  // before validation, mirroring the lineItems pattern.
  deliveries: z
    .preprocess((val) => {
      if (!Array.isArray(val)) return val;
      return val.filter(
        (row: Record<string, unknown>) =>
          row && typeof row === 'object' && (row.deliveryLocationId || row.deliveryDate),
      );
    }, z.array(deliveryRowSchema))
    .optional(),
  // Step 3
  message: z.string().optional(),
  // FOR-398: prefilled from the company default; left undefined until that
  // loads, so the backend falls back to the default rather than "no terms".
  termsAndConditions: z.string().max(PO_TERMS_MAX_LENGTH).optional(),
});

/** Field names validated on each step — used by trigger() */
export const STEP1_FIELDS = [
  'documentName',
  'projectId',
  'deliveryLocationId',
  'plannedDeliveryDate',
] as const;

export const STEP2_FIELDS = ['lineItems'] as const;

export type FormValues = z.infer<typeof formSchema>;

export const EMPTY_LINE_ITEM = {
  materialName: '',
  materialId: '',
  imageUrl: undefined as string | null | undefined,
  materialCode: '',
  costCode: '',
  upc: '',
  manufacturerPartNumber: '',
  taxCode: '',
  unitOfMeasure: '',
  unitPrice: 0,
  quantityOrdered: 0,
  expectedDeliveryDate: '',
  deliveryTime: '',
  deliveryLocationId: '',
  description: '',
  notes: '',
  bulkOrderLineItemId: undefined as string | undefined,
  availableQty: undefined as number | undefined,
  lineItemId: undefined as string | undefined,
  quoteLineItemId: undefined as string | undefined,
  priceBookPrice: undefined as number | undefined,
  baseQuantity: undefined as number | undefined,
  baseUnit: undefined as string | undefined,
};

export const EMPTY_DELIVERY_ROW = {
  deliveryLocationId: '',
  deliveryDate: '',
  notes: '',
};

/**
 * FOR-210: map form delivery rows to the API `PoDeliveryInput[]` shape, dropping
 * fully-empty rows and converting dates to ISO-8601. Extracted as a pure helper
 * so it can be unit-tested independently of the form.
 */
export function mapDeliveriesToPayload(
  rows: { deliveryLocationId?: string; deliveryDate?: string; notes?: string }[] | undefined,
): { deliveryLocationId?: string; deliveryDate?: string; notes?: string }[] | undefined {
  if (!rows) return undefined;
  const mapped = rows
    .filter((row) => !isEmptyDeliveryRow(row))
    .map((row) => ({
      deliveryLocationId: row.deliveryLocationId || undefined,
      deliveryDate: row.deliveryDate ? new Date(row.deliveryDate).toISOString() : undefined,
      notes: row.notes || undefined,
    }));
  return mapped.length > 0 ? mapped : undefined;
}
