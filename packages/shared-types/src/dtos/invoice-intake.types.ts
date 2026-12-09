/**
 * Intake Check (FOR-407, ADR-0020 amendment): why an uploaded document was
 * refused as an invoice. Sent as the `details` of the 422 from
 * POST /invoices/upload. Nothing is stored when an upload is refused.
 */
export const INVOICE_INTAKE_REFUSAL_CODES = [
  /** The document is not an invoice (a delivery docket, a quote, ...). */
  'NOT_AN_INVOICE',
  /** It is an invoice but cites no purchase order number. */
  'NO_PO_NUMBER',
  /** The number read matches none of the company's purchase orders. */
  'PO_NOT_FOUND',
  /** The number read matches a purchase order that is not a Billable PO. */
  'PO_NOT_BILLABLE',
  /** The numbers read match more than one Billable PO. */
  'SEVERAL_POS',
  /** The document could not be read, so no number is known. */
  'UNREADABLE',
] as const;

export type InvoiceIntakeRefusalCode = (typeof INVOICE_INTAKE_REFUSAL_CODES)[number];

export interface InvoiceIntakeRefusal {
  code: InvoiceIntakeRefusalCode;
  /**
   * Whether the uploader may pick a Billable PO by hand and upload again.
   * False only when the document is not an invoice.
   */
  canPickPo: boolean;
  /** The PO numbers read off the document, as written. Empty when none. */
  poNumbersRead: string[];
  /** What the document appears to be, when it is not an invoice. */
  documentKind: string | null;
}

export function isInvoiceIntakeRefusal(value: unknown): value is InvoiceIntakeRefusal {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.code === 'string' &&
    (INVOICE_INTAKE_REFUSAL_CODES as readonly string[]).includes(v.code) &&
    typeof v.canPickPo === 'boolean' &&
    Array.isArray(v.poNumbersRead)
  );
}
