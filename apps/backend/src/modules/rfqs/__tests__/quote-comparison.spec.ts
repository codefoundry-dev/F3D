import { QuoteLineItemAvailability } from '@prisma/client';

import {
  buildQuoteComparison,
  deliveryVarianceDays,
  type ComparisonQuoteInput,
  type ComparisonQuoteLineItemInput,
  type ComparisonRfqInput,
} from '../quote-comparison';

const rfq: ComparisonRfqInput = {
  id: 'rfq-1',
  currency: 'AUD',
  projectId: 'p-1',
  projectName: 'Primary Project',
  needByDate: new Date('2026-07-20T00:00:00Z'),
  lineItems: [
    {
      id: 'li-1',
      materialName: 'Cement',
      quantity: 10,
      unit: 'bags',
      projectId: null,
      projectName: null,
      expectedDeliveryDate: new Date('2026-07-10T00:00:00Z'),
    },
    {
      id: 'li-2',
      materialName: 'Steel',
      quantity: 5,
      unit: 'tons',
      projectId: 'p-2',
      projectName: 'Second Project',
      // No line date: falls back to the RFQ need-by date.
      expectedDeliveryDate: null,
    },
  ],
};

let lineSeq = 0;

function line(
  overrides: Partial<ComparisonQuoteLineItemInput> & { rfqLineItemId: string },
): ComparisonQuoteLineItemInput {
  lineSeq += 1;
  return {
    id: `ql-${lineSeq}`,
    unitPrice: 0,
    quotedQuantity: 0,
    availability: QuoteLineItemAvailability.AVAILABLE,
    deliveryDate: null,
    discount: null,
    discountType: null,
    lineTotal: 0,
    status: 'PENDING',
    approvedQuantity: null,
    notes: null,
    substituteItemId: null,
    substituteItemName: null,
    ...overrides,
  };
}

function quote(overrides: Partial<ComparisonQuoteInput> = {}): ComparisonQuoteInput {
  return {
    id: 'q-1',
    vendorId: 'v-1',
    vendorName: 'Vendor One',
    status: 'SUBMITTED',
    submittedAt: new Date('2026-06-01T00:00:00Z'),
    paymentTerms: 'Net 30',
    bulkDeliveryTime: null,
    totalCost: 0,
    discountPercent: null,
    discountAmount: null,
    bulkShipment: null,
    attachmentCount: 0,
    lineItems: [],
    ...overrides,
  };
}

describe('buildQuoteComparison', () => {
  it('returns one row per RFQ line item with a cell per vendor', () => {
    const result = buildQuoteComparison(rfq, [
      quote({ id: 'q-1', vendorId: 'v-1' }),
      quote({ id: 'q-2', vendorId: 'v-2', vendorName: 'Vendor Two' }),
    ]);

    expect(result.rfqId).toBe('rfq-1');
    expect(result.currency).toBe('AUD');
    expect(result.rows).toHaveLength(2);
    expect(result.vendors).toHaveLength(2);
    expect(result.rows[0].cells).toHaveLength(2);
    expect(result.rows[0].cells.map((c) => c.vendorId)).toEqual(['v-1', 'v-2']);
  });

  it('falls back to the RFQ primary project for rows without a line-level project', () => {
    const result = buildQuoteComparison(rfq, []);
    expect(result.rows[0].projectId).toBe('p-1');
    expect(result.rows[0].projectName).toBe('Primary Project');
    expect(result.rows[1].projectId).toBe('p-2');
    expect(result.rows[1].projectName).toBe('Second Project');
  });

  it('computes extended cost as quantity × unit price', () => {
    const result = buildQuoteComparison(rfq, [
      quote({
        lineItems: [
          line({
            rfqLineItemId: 'li-1',
            unitPrice: 12.5,
            quotedQuantity: 10,
            deliveryDate: new Date('2026-07-01T00:00:00Z'),
            lineTotal: 137.5,
          }),
        ],
      }),
    ]);

    const cell = result.rows[0].cells[0];
    expect(cell.unitPrice).toBe(12.5);
    expect(cell.quotedQuantity).toBe(10);
    expect(cell.extendedCost).toBe(125);
    expect(cell.lineTotal).toBe(137.5);
    expect(cell.hasQuote).toBe(true);
  });

  it('flags the lowest line total per row and sets lowestVendorId', () => {
    const result = buildQuoteComparison(rfq, [
      quote({
        id: 'q-1',
        vendorId: 'v-1',
        lineItems: [
          line({ rfqLineItemId: 'li-1', unitPrice: 20, quotedQuantity: 10, lineTotal: 200 }),
        ],
      }),
      quote({
        id: 'q-2',
        vendorId: 'v-2',
        lineItems: [
          line({ rfqLineItemId: 'li-1', unitPrice: 15, quotedQuantity: 10, lineTotal: 150 }),
        ],
      }),
    ]);

    const row = result.rows[0];
    expect(row.lowestVendorId).toBe('v-2');
    expect(row.cells.find((c) => c.vendorId === 'v-2')?.isLowest).toBe(true);
    expect(row.cells.find((c) => c.vendorId === 'v-1')?.isLowest).toBe(false);
  });

  it('highlights every cell on a tie for the lowest cost', () => {
    const tied = [
      quote({
        id: 'q-1',
        vendorId: 'v-1',
        lineItems: [
          line({ rfqLineItemId: 'li-1', unitPrice: 10, quotedQuantity: 10, lineTotal: 100 }),
        ],
      }),
      quote({
        id: 'q-2',
        vendorId: 'v-2',
        lineItems: [
          line({ rfqLineItemId: 'li-1', unitPrice: 10, quotedQuantity: 10, lineTotal: 100 }),
        ],
      }),
    ];
    const result = buildQuoteComparison(rfq, tied);
    const row = result.rows[0];
    expect(row.cells.every((c) => c.isLowest)).toBe(true);
    // First matching vendor wins the canonical lowestVendorId.
    expect(row.lowestVendorId).toBe('v-1');
  });

  it('excludes NO_QUOTE and zero-price lines from cells, totals and highlight', () => {
    const result = buildQuoteComparison(rfq, [
      quote({
        id: 'q-1',
        vendorId: 'v-1',
        lineItems: [
          line({
            rfqLineItemId: 'li-1',
            unitPrice: 0,
            quotedQuantity: 10,
            availability: QuoteLineItemAvailability.NO_QUOTE,
          }),
          line({ rfqLineItemId: 'li-2', unitPrice: 30, quotedQuantity: 5, lineTotal: 150 }),
        ],
      }),
    ]);

    const li1Cell = result.rows[0].cells[0];
    expect(li1Cell.hasQuote).toBe(false);
    expect(li1Cell.extendedCost).toBeNull();
    expect(li1Cell.lineTotal).toBeNull();
    expect(li1Cell.isLowest).toBe(false);
    expect(result.rows[0].lowestVendorId).toBeNull();

    // Vendor total only counts the line it actually quoted.
    expect(result.vendors[0].total).toBe(150);
    expect(result.vendors[0].itemsCovered).toBe(1);
    expect(result.vendors[0].totalItems).toBe(2);
  });

  it('leaves a missing quote line as an empty, no-quote cell', () => {
    const result = buildQuoteComparison(rfq, [
      quote({
        lineItems: [
          line({ rfqLineItemId: 'li-1', unitPrice: 10, quotedQuantity: 10, lineTotal: 100 }),
        ],
      }),
    ]);

    // li-2 was never quoted by this vendor.
    const li2Cell = result.rows[1].cells[0];
    expect(li2Cell.hasQuote).toBe(false);
    expect(li2Cell.extendedCost).toBeNull();
    expect(li2Cell.unitPrice).toBeNull();
    expect(li2Cell.quoteLineItemId).toBeNull();
    expect(li2Cell.status).toBeNull();
  });

  it('sums vendor totals across all quoted rows', () => {
    const result = buildQuoteComparison(rfq, [
      quote({
        lineItems: [
          line({ rfqLineItemId: 'li-1', unitPrice: 10, quotedQuantity: 10, lineTotal: 100 }),
          line({ rfqLineItemId: 'li-2', unitPrice: 40, quotedQuantity: 5, lineTotal: 200 }),
        ],
      }),
    ]);

    expect(result.vendors[0].total).toBe(300);
    expect(result.vendors[0].itemsCovered).toBe(2);
  });

  it('derives lead time from the latest line delivery date', () => {
    const result = buildQuoteComparison(rfq, [
      quote({
        bulkDeliveryTime: null,
        lineItems: [
          line({
            rfqLineItemId: 'li-1',
            unitPrice: 10,
            quotedQuantity: 10,
            deliveryDate: new Date('2026-07-01T00:00:00Z'),
          }),
          line({
            rfqLineItemId: 'li-2',
            unitPrice: 10,
            quotedQuantity: 5,
            deliveryDate: new Date('2026-09-15T00:00:00Z'),
          }),
        ],
      }),
    ]);

    expect(result.vendors[0].leadTimeDate).toBe('2026-09-15T00:00:00.000Z');
  });

  it('prefers the bulk delivery time for lead time when present', () => {
    const result = buildQuoteComparison(rfq, [
      quote({
        bulkDeliveryTime: new Date('2026-08-01T00:00:00Z'),
        lineItems: [
          line({
            rfqLineItemId: 'li-1',
            unitPrice: 10,
            quotedQuantity: 10,
            deliveryDate: new Date('2026-12-01T00:00:00Z'),
          }),
        ],
      }),
    ]);

    expect(result.vendors[0].leadTimeDate).toBe('2026-08-01T00:00:00.000Z');
  });

  it('surfaces payment terms and submission time on the vendor column', () => {
    const result = buildQuoteComparison(rfq, [
      quote({ paymentTerms: 'Net 45', submittedAt: new Date('2026-06-02T08:00:00Z') }),
    ]);

    expect(result.vendors[0].paymentTerms).toBe('Net 45');
    expect(result.vendors[0].submittedAt).toBe('2026-06-02T08:00:00.000Z');
  });

  it('carries the vendor footer fields (total with taxes, discount, shipment, attachments)', () => {
    const result = buildQuoteComparison(rfq, [
      quote({
        totalCost: 57585,
        discountPercent: 8,
        discountAmount: 10000,
        bulkShipment: 850,
        attachmentCount: 2,
      }),
    ]);

    const vendor = result.vendors[0];
    expect(vendor.totalWithTaxes).toBe(57585);
    expect(vendor.discountPercent).toBe(8);
    expect(vendor.discountAmount).toBe(10000);
    expect(vendor.shipmentAndHandling).toBe(850);
    expect(vendor.attachmentCount).toBe(2);
  });

  it('exposes per-line review status, notes and substitute info on cells', () => {
    const result = buildQuoteComparison(rfq, [
      quote({
        lineItems: [
          line({
            id: 'ql-status',
            rfqLineItemId: 'li-1',
            unitPrice: 10,
            quotedQuantity: 10,
            lineTotal: 100,
            status: 'DECLINED',
            notes: 'Cheaper alternative attached',
            substituteItemId: 'mat-9',
            substituteItemName: 'Oak Planks (1" thick)',
          }),
        ],
      }),
    ]);

    const cell = result.rows[0].cells[0];
    expect(cell.quoteLineItemId).toBe('ql-status');
    expect(cell.status).toBe('DECLINED');
    expect(cell.notes).toBe('Cheaper alternative attached');
    expect(cell.substituteItemId).toBe('mat-9');
    expect(cell.substituteItemName).toBe('Oak Planks (1" thick)');
    expect(result.vendors[0].hasNotes).toBe(true);
  });

  describe('delivery date vs expected (FOR-392)', () => {
    it('carries the expected date per row, falling back to the RFQ need-by date', () => {
      const result = buildQuoteComparison(rfq, []);
      expect(result.rows[0].expectedDeliveryDate).toBe('2026-07-10T00:00:00.000Z');
      expect(result.rows[1].expectedDeliveryDate).toBe('2026-07-20T00:00:00.000Z');
    });

    it('flags a quoted date after the expected date as late with the variance in days', () => {
      const result = buildQuoteComparison(rfq, [
        quote({
          lineItems: [
            line({
              rfqLineItemId: 'li-1',
              unitPrice: 5,
              quotedQuantity: 10,
              deliveryDate: new Date('2026-07-14T09:30:00Z'),
            }),
            line({
              rfqLineItemId: 'li-2',
              unitPrice: 5,
              quotedQuantity: 5,
              deliveryDate: new Date('2026-07-18T00:00:00Z'),
            }),
          ],
        }),
      ]);
      const late = result.rows[0].cells[0];
      expect(late.deliveryVarianceDays).toBe(4);
      expect(late.isLate).toBe(true);
      const early = result.rows[1].cells[0];
      expect(early.deliveryVarianceDays).toBe(-2);
      expect(early.isLate).toBe(false);
    });

    it('treats a delivery on the expected day as on time', () => {
      const result = buildQuoteComparison(rfq, [
        quote({
          lineItems: [
            line({
              rfqLineItemId: 'li-1',
              unitPrice: 5,
              quotedQuantity: 10,
              deliveryDate: new Date('2026-07-10T23:00:00Z'),
            }),
          ],
        }),
      ]);
      expect(result.rows[0].cells[0].deliveryVarianceDays).toBe(0);
      expect(result.rows[0].cells[0].isLate).toBe(false);
    });

    it('leaves no variance on unquoted lines or when no date is expected', () => {
      const result = buildQuoteComparison({ ...rfq, needByDate: null }, [
        quote({
          lineItems: [
            line({
              rfqLineItemId: 'li-1',
              availability: QuoteLineItemAvailability.NO_QUOTE,
              deliveryDate: new Date('2026-08-01T00:00:00Z'),
            }),
            line({
              rfqLineItemId: 'li-2',
              unitPrice: 5,
              quotedQuantity: 5,
              deliveryDate: new Date('2026-08-01T00:00:00Z'),
            }),
          ],
        }),
      ]);
      expect(result.rows[0].cells[0].deliveryVarianceDays).toBeNull();
      expect(result.rows[1].expectedDeliveryDate).toBeNull();
      expect(result.rows[1].cells[0].deliveryVarianceDays).toBeNull();
      expect(result.rows[1].cells[0].isLate).toBe(false);
    });

    it('deliveryVarianceDays counts calendar days and needs both dates', () => {
      expect(deliveryVarianceDays('2026-03-02T00:00:00Z', '2026-02-27T00:00:00Z')).toBe(3);
      expect(deliveryVarianceDays(null, '2026-02-27T00:00:00Z')).toBeNull();
      expect(deliveryVarianceDays('2026-02-27T00:00:00Z', null)).toBeNull();
    });
  });

  it('handles an RFQ with no received quotes', () => {
    const result = buildQuoteComparison(rfq, []);
    expect(result.vendors).toHaveLength(0);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0].cells).toHaveLength(0);
    expect(result.rows[0].lowestVendorId).toBeNull();
  });
});

describe('buildQuoteComparison: Price Book prices (FOR-423)', () => {
  const cellFor = (overrides: Partial<ComparisonQuoteLineItemInput>) =>
    buildQuoteComparison(rfq, [
      quote({
        lineItems: [
          line({
            rfqLineItemId: 'li-1',
            unitPrice: 12,
            quotedQuantity: 10,
            lineTotal: 120,
            ...overrides,
          }),
        ],
      }),
    ]).rows[0].cells[0];

  it('marks a quoted price other than the Price Book price, with both prices', () => {
    const cell = cellFor({ priceBookPrice: 10 });
    expect(cell.differsFromPriceBook).toBe(true);
    expect(cell.priceBookPrice).toBe(10);
    expect(cell.unitPrice).toBe(12);
  });

  it('does not mark a price equal to the Price Book price, to 4 decimal places', () => {
    expect(cellFor({ priceBookPrice: 12.00004 }).differsFromPriceBook).toBe(false);
  });

  it('does not mark a line with no Price Book price', () => {
    const cell = cellFor({ priceBookPrice: null });
    expect(cell.differsFromPriceBook).toBe(false);
    expect(cell.priceBookPrice).toBeNull();
  });

  it('does not mark a substitute or a line the vendor did not quote', () => {
    expect(
      cellFor({ priceBookPrice: 10, substituteItemId: 'm-2', substituteItemName: 'Other' })
        .differsFromPriceBook,
    ).toBe(false);
    expect(
      cellFor({ priceBookPrice: 10, availability: QuoteLineItemAvailability.NO_QUOTE })
        .differsFromPriceBook,
    ).toBe(false);
  });
});
