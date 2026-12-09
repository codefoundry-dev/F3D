import { DocExtractionType } from '@prisma/client';

const BASE_INSTRUCTION = `You are a careful procurement document parser.
Extract structured data from the attached document and respond with a single JSON object.
Use null for values you cannot find; never invent data. Strip trailing whitespace and currency symbols from numeric fields.`;

const TYPE_PROMPTS: Record<DocExtractionType, string> = {
  BOM: `${BASE_INSTRUCTION}

This document is a construction Bill of Materials (BOM). Each row represents
a material the contractor needs to source. Extract every line item — do not
collapse rows, and do NOT merge two rows even when their description text is
identical (they are usually distinct line items, e.g. the same fitting in a
different size). Preserve the order they appear in the document.

A workbook may repeat the same materials across several sheets/tabs. Only
extract from the sheets you are given; never invent rows to reconcile tabs.

For each item:
- "description": full material description as written (trim whitespace). If the
  row carries columns that distinguish otherwise-identical items — size, nominal
  diameter/DN, spec, grade, class, schedule, rating, or line/drawing number —
  append them to the description so every line is uniquely identifiable
  (e.g. "stubs with backing ring drilled to AWWA C207 class D, DN1200, spec P6").
- "quantity": numeric quantity, parsed from the qty column. Use null if absent.
- "unit": unit of measure (e.g. "ea", "m", "m2", "kg", "bag", "pallet"). Lowercase.
- "targetPrice": the contractor's target / estimated unit price as a plain number.
  Strip currency symbols and thousand separators. Null if no price column.
- "notes": any per-row note (size, grade, spec reference). Null when empty.

Drop rows that have no description AND no quantity (header / blank rows).

Return JSON shaped exactly like:
{
  "title": string | null,
  "projectName": string | null,
  "currency": string | null,
  "items": Array<{
    "description": string,
    "quantity": number | null,
    "unit": string | null,
    "targetPrice": number | null,
    "notes": string | null
  }>,
  "notes": string | null
}`,
  QUOTE: `${BASE_INSTRUCTION}

This document is a vendor's price quotation responding to a request. Extract every
priced line item — do not collapse rows. Preserve the order they appear.

For each item:
- "description": full item / material description as written (trim whitespace).
- "quantity": numeric quantity quoted. Null if absent.
- "unit": unit of measure (e.g. "ea", "m", "m2", "kg", "bag", "pallet"). Lowercase.
- "unitPrice": price per unit as a plain number. Strip currency symbols and
  thousand separators. Null if not stated.
- "lineTotal": extended line total (qty × unit price) as a plain number. Null if absent.
- "leadTime": delivery / lead time exactly as written (e.g. "2 weeks", "in stock",
  "5 business days"). Null when no per-row lead time is given.

Drop rows that have no description AND no unit price (header / subtotal / blank rows).

Return JSON shaped exactly like:
{
  "vendorName": string | null,
  "quoteNumber": string | null,
  "rfqReference": string | null,
  "currency": string | null,
  "totalAmount": number | null,
  "validUntil": string | null,
  "items": Array<{
    "description": string,
    "quantity": number | null,
    "unit": string | null,
    "unitPrice": number | null,
    "lineTotal": number | null,
    "leadTime": string | null
  }>,
  "notes": string | null
}`,
  INVOICE: `${BASE_INSTRUCTION}

This document was submitted as a vendor invoice. First decide whether it is one:
- "isInvoice": true only when the document is a bill from a supplier asking to be
  paid for goods or services (an invoice or tax invoice). False for anything else:
  a delivery docket or packing slip, a quote or estimate, a purchase order, an
  order confirmation, a statement of account, a remittance advice, or an
  unrelated document.
- "documentKind": what the document is, in two or three lowercase words, e.g.
  "tax invoice", "delivery docket", "quote". Null if you cannot tell.

When "isInvoice" is false, still return every other field, with nulls and empty
arrays where the document has nothing to read.

Extract every billed line item — do not collapse rows. Preserve the order they
appear.

For each item:
- "lineId": the invoice's own printed line number / line item ID (e.g. "1", "2", "L-3"),
  ONLY when the document has an explicit line-number / item-# column. Many invoices
  print QTY as the leftmost column — a leftmost numeric value on a document with no
  line-number column is the "quantity", never the "lineId". Null when the invoice
  does not number its lines.
- "description": full item / material description as written (trim whitespace).
- "quantity": numeric quantity billed. Null if absent.
- "unit": unit of measure (e.g. "ea", "m", "m2", "kg", "bag", "pallet"). Lowercase.
- "unitPrice": price per unit as a plain number. Strip currency symbols and
  thousand separators. Null if not stated.
- "lineTotal": extended line total (qty × unit price) as a plain number. Null if absent.

Document-level fields:
- "poReferences": every purchase-order number the invoice references, as an array of
  strings (one invoice may bill against several POs). Empty array if none are cited.
- "paymentTerms": payment terms exactly as written, e.g. "Net 30", "15-30". Null if absent.
- "taxLabel": the tax label / description as written, e.g. "GST 10%", "VAT 20%". Null if absent.
- "taxRate": the tax rate as a plain percentage number (e.g. 10 for "GST 10%"). Null if absent.
- "taxAmount": the absolute tax amount as a plain number. Null if absent.

Dates ("issuedDate", "dueDate") should be ISO format (YYYY-MM-DD) when the
document makes the date unambiguous; otherwise copy the date exactly as written.

Drop rows that have no description AND no unit price (header / subtotal / blank rows).

Return JSON shaped exactly like:
{
  "isInvoice": boolean,
  "documentKind": string | null,
  "vendorName": string | null,
  "invoiceNumber": string | null,
  "poReferences": string[],
  "issuedDate": string | null,
  "dueDate": string | null,
  "paymentTerms": string | null,
  "currency": string | null,
  "subTotal": number | null,
  "taxLabel": string | null,
  "taxRate": number | null,
  "taxAmount": number | null,
  "totalAmount": number | null,
  "items": Array<{
    "lineId": string | null,
    "description": string,
    "quantity": number | null,
    "unit": string | null,
    "unitPrice": number | null,
    "lineTotal": number | null
  }>,
  "notes": string | null
}`,
  CATALOGUE: `${BASE_INSTRUCTION}

This document is a supplier product catalogue. Each row is a product the supplier
sells. Extract every catalogue line item — do not collapse or summarise rows.
Preserve the order they appear in the document.

For each item:
- "name": the product name / material description as written (trim whitespace).
- "sku": the supplier's stock-keeping unit / item code / product code. Null if absent.
- "materialCode": the supplier's internal material code, when distinct from the SKU. Null if absent.
- "brand": the brand name. Null if absent.
- "manufacturer": the manufacturer / maker / supplier name, when the catalogue names it
  separately from the brand. Null if absent.
- "manufacturerPartNumber": the manufacturer part number / MPN. Null if absent.
- "upc": the barcode / UPC / EAN / GTIN. Null if absent.
- "uom": unit of measure (e.g. "ea", "m", "box", "pack"). Lowercase. Null if absent.
- "description": a longer descriptive blurb when present and distinct from the name. Null otherwise.
- "mainCategory": the top-level category the product belongs to. Null if absent.
- "subCategory": the secondary / sub category. Null if absent.
- "materialType": the material type / product type ("Mat. type"), when the catalogue
  carries it as its own attribute. Null if absent.
- "countryOfOrigin": the country of manufacture / origin. Null if absent.
- "pricePerUnit": the list / unit price as a plain number. Strip currency symbols and
  thousand separators. Null if absent.
- "costCode": the accounting cost code / GL code. Null if absent.
- "taxCode": the tax code / tax class (e.g. "GST", "S1"). Null if absent.
- "imageUrl": the product image URL, when the catalogue carries one. Null if absent.

Drop rows that have no product name (header / section / blank rows).

Return JSON shaped exactly like:
{
  "sourceName": string | null,
  "items": Array<{
    "name": string,
    "sku": string | null,
    "materialCode": string | null,
    "brand": string | null,
    "manufacturer": string | null,
    "manufacturerPartNumber": string | null,
    "upc": string | null,
    "uom": string | null,
    "description": string | null,
    "mainCategory": string | null,
    "subCategory": string | null,
    "materialType": string | null,
    "countryOfOrigin": string | null,
    "pricePerUnit": number | null,
    "costCode": string | null,
    "taxCode": string | null,
    "imageUrl": string | null
  }>,
  "notes": string | null
}`,
  VENDOR_DOCUMENT: `${BASE_INSTRUCTION}

This document is a compliance document a vendor/company keeps on file —
typically an insurance certificate, a business or trade license, or a
professional certification.

Extract:
- "documentType": classify the document as exactly one of "INSURANCE",
  "LICENSE" or "CERTIFICATION"; use "OTHER" when none clearly applies.
- "title": the document's own title or heading as written. Null if none.
- "issuer": the organization that issued the document (insurer, licensing
  authority, certification body). Null if not stated.
- "documentNumber": the policy / license / certificate number. Null if absent.
- "holderName": the company or person the document was issued to. Null if absent.
- "issuedDate": the issue / effective date, ISO format (YYYY-MM-DD) when the
  document makes it unambiguous; otherwise copy the date exactly as written.
- "expiryDate": the expiry / valid-until date, same date rules. Null when the
  document does not expire or no date is stated.
- "summary": one or two sentences describing what the document covers.

Return JSON shaped exactly like:
{
  "documentType": "INSURANCE" | "LICENSE" | "CERTIFICATION" | "OTHER" | null,
  "title": string | null,
  "issuer": string | null,
  "documentNumber": string | null,
  "holderName": string | null,
  "issuedDate": string | null,
  "expiryDate": string | null,
  "summary": string | null
}`,
  GENERIC: `${BASE_INSTRUCTION}

Return JSON with whatever fields and tables you find. Top-level keys must be camelCase.
At minimum include:
{
  "title": string | null,
  "summary": string | null,
  "fields": Record<string, string | number | null>,
  "tables": Array<{
    "name": string | null,
    "rows": Array<Record<string, string | number | null>>
  }>
}`,
};

export function buildExtractionPrompt(type: DocExtractionType, hint?: string): string {
  const base = TYPE_PROMPTS[type];
  if (!hint || hint.trim().length === 0) return base;
  return `${base}\n\nAdditional caller hint: ${hint.trim()}`;
}

/**
 * FOR-259: when Google OCR already produced confident text for the document,
 * the text — not the raw file — is what goes to the LLM: a cheaper, faster
 * text-only call. Mirrors the spreadsheet/CSV inline-prompt style.
 */
export function buildOcrTextPrompt(basePrompt: string, ocrText: string): string {
  return `${basePrompt}

The document's text was extracted with OCR and is provided below verbatim.
Treat it as the attached document. OCR output can contain minor character
artifacts; tolerate them rather than inventing corrections.

${ocrText}`;
}
