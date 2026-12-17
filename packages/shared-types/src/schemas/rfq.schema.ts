import { z } from 'zod';

import { DELIVERY_TIME_REGEX } from '../validation';

export const rfqListQuerySchema = z.object({
  page: z.coerce.number().min(1).optional().default(1),
  limit: z.coerce.number().min(1).max(100).optional().default(25),
  search: z.string().optional(),
  status: z
    .enum(['Draft', 'Open', 'AwaitingResponse', 'Quoted', 'Awarded', 'Closed', 'Cancelled'])
    .optional(),
  quickFilter: z
    .enum([
      'myRfqs',
      'openRfqs',
      'awaitingResponses',
      'noQuotes',
      'awardedRfqs',
      'closedRfqs',
      'incoming',
      'approvedForMe',
    ])
    .optional(),
  projectId: z.string().uuid().optional(),
  sortBy: z.string().optional().default('createdDate'),
  sortDir: z.enum(['asc', 'desc']).optional().default('desc'),
  groupBy: z.string().optional(),
});

export type RfqListQueryValues = z.infer<typeof rfqListQuerySchema>;

/**
 * A single RFQ line item, normalized across its two sources (FOR-204):
 *  - catalog: `materialId` references an approved Material.
 *  - BOM: `materialName` carries the parsed name, no catalog material yet.
 * Either a `materialId` or a non-empty `materialName` must be present.
 */
export const createRfqLineItemSchema = z
  .object({
    source: z.enum(['CATALOG', 'BOM']).optional(),
    materialId: z.string().uuid().optional(),
    materialName: z.string().trim().min(1).max(255).optional(),
    quantity: z.number().min(0.01),
    uom: z.string().min(1),
    costCode: z.string().optional(),
    // Snapshots defaulted from the linked catalogue material (US: materials carry
    // UPC / MPN / tax code; cost code pre-fills from the material).
    upc: z.string().optional(),
    manufacturerPartNumber: z.string().optional(),
    taxCode: z.string().optional(),
    description: z.string().optional(),
    notes: z.string().optional(),
    pickUp: z.boolean().optional(),
    // Per-line project/delivery fields (US 5.05 multi-project RFQs)
    projectId: z.string().uuid().optional(),
    deliveryLocationId: z.string().uuid().optional(),
    expectedDeliveryDate: z.string().datetime().optional(),
    deliveryTime: z.string().regex(DELIVERY_TIME_REGEX).optional(),
  })
  .refine((li) => Boolean(li.materialId) || Boolean(li.materialName), {
    message: 'A line item needs a catalog material or a material name',
    path: ['materialId'],
  });

export const createRfqSchema = z.object({
  projectId: z.string().uuid(),
  /** Buyer-facing document name (US 5.05 "Document name"). */
  name: z.string().max(255).optional(),
  /** All projects the RFQ spans (US 5.05); first entry = primary project. */
  projectIds: z.array(z.string().uuid()).min(1).optional(),
  isPickUp: z.boolean().optional(),
  pickUpLocation: z.string().optional(),
  deadlineEnd: z.string().datetime(),
  deliveryLocationId: z.string().uuid(),
  needByDate: z.string().datetime().optional(),
  holdForRelease: z.boolean().optional(),
  earliestDeliveryDate: z.string().datetime().optional(),
  currency: z.string().optional(),
  lineItems: z.array(createRfqLineItemSchema).min(1),
  vendorIds: z.array(z.string().uuid()).min(1),
  /** Selected vendor sales-rep user ids (US 5.05); the RFQ email targets these reps. */
  salesRepIds: z.array(z.string().uuid()).optional(),
  /** The Vendor Branch each invited vendor is addressed at (FOR-418). */
  vendorBranches: z
    .array(z.object({ vendorId: z.string().uuid(), branchId: z.string().uuid() }))
    .optional(),
  message: z.string().optional(),
  attachmentIds: z.array(z.string()).optional(),
});

export type CreateRfqValues = z.infer<typeof createRfqSchema>;

export const updateRfqSchema = createRfqSchema.partial().extend({
  /** `null` clears a previously chosen location — see the draft schema below. */
  deliveryLocationId: z.string().uuid().nullable().optional(),
  /** `null` clears the pick-up spot when a draft is switched to delivery. */
  pickUpLocation: z.string().nullable().optional(),
});

export type UpdateRfqValues = z.infer<typeof updateRfqSchema>;

// ── Draft save-as-you-go (FOR-202) ──────────────────────────────────────────
// Mirrors SaveRfqDraftDto: projectId required, everything else optional so a
// partial draft can be persisted between steps.
export const saveRfqDraftSchema = z.object({
  projectId: z.string().uuid(),
  /** Buyer-facing document name (US 5.05 "Document name"). */
  name: z.string().max(255).optional(),
  /** All projects the RFQ spans (US 5.05); first entry = primary project. */
  projectIds: z.array(z.string().uuid()).min(1).optional(),
  isPickUp: z.boolean().optional(),
  /** `null` clears the pick-up spot when the draft is switched to delivery. */
  pickUpLocation: z.string().nullable().optional(),
  deadlineEnd: z.string().datetime().optional(),
  /** `null` clears a previously chosen location — e.g. the draft was switched
   * to a pick-up order, which is collected rather than delivered. */
  deliveryLocationId: z.string().uuid().nullable().optional(),
  needByDate: z.string().datetime().optional(),
  holdForRelease: z.boolean().optional(),
  earliestDeliveryDate: z.string().datetime().optional(),
  currency: z.string().optional(),
  lineItems: z.array(createRfqLineItemSchema).optional(),
  vendorIds: z.array(z.string().uuid()).optional(),
  /** Selected vendor sales-rep user ids (US 5.05); the RFQ email targets these reps. */
  salesRepIds: z.array(z.string().uuid()).optional(),
  /** The Vendor Branch each invited vendor is addressed at (FOR-418). */
  vendorBranches: z
    .array(z.object({ vendorId: z.string().uuid(), branchId: z.string().uuid() }))
    .optional(),
  message: z.string().optional(),
  attachmentIds: z.array(z.string()).optional(),
});

export type SaveRfqDraftValues = z.infer<typeof saveRfqDraftSchema>;

// ── Send RFQ (FOR-203) ──────────────────────────────────────────────────────
// Optional CC recipients copied on the outbound vendor emails when the RFQ is
// sent. Attachments travel from the RFQ's uploaded documents, so they are not
// part of this payload.
export const sendRfqSchema = z.object({
  cc: z.array(z.string().email()).optional(),
});

export type SendRfqValues = z.infer<typeof sendRfqSchema>;

// ── Per-step schemas (multi-step create form, FOR-202) ──────────────────────
// Each step validates only its own slice before the user may advance.

/** Step 1 — Project */
export const rfqStepProjectSchema = z.object({
  projectId: z.string().uuid({ message: 'Select a project' }),
});

/** Step 2 — Materials */
export const rfqStepMaterialsSchema = z.object({
  lineItems: z.array(createRfqLineItemSchema).min(1, { message: 'Add at least one material' }),
});

/** Step 3 — Vendors */
export const rfqStepVendorsSchema = z.object({
  vendorIds: z.array(z.string().uuid()).min(1, { message: 'Invite at least one vendor' }),
});

/** Step 4 — Delivery & specs */
export const rfqStepDeliverySchema = z
  .object({
    deadlineEnd: z.string().datetime({ message: 'Set a response deadline' }),
    deliveryLocationId: z.string().uuid({ message: 'Select a delivery location' }),
    needByDate: z.string().datetime().optional(),
    holdForRelease: z.boolean().optional(),
    earliestDeliveryDate: z.string().datetime().optional(),
    currency: z.string().optional(),
    message: z.string().optional(),
  })
  .refine((v) => !v.holdForRelease || !!v.earliestDeliveryDate, {
    message: 'Hold-for-release requires an earliest delivery date',
    path: ['earliestDeliveryDate'],
  });

export type RfqStepProjectValues = z.infer<typeof rfqStepProjectSchema>;
export type RfqStepMaterialsValues = z.infer<typeof rfqStepMaterialsSchema>;
export type RfqStepVendorsValues = z.infer<typeof rfqStepVendorsSchema>;
export type RfqStepDeliveryValues = z.infer<typeof rfqStepDeliverySchema>;
