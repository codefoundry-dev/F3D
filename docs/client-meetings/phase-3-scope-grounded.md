# Phase 3 scope, checked against the code

Source: the Phase 3 draft brief (from the 13 Nov 2026 project sync, four weeks, electrical first).
Checked against `dev` on 2026-12-01. Related: [19 Nov call](2026-11-19-ayo-jd-prelaunch-scope.md),
[30 Nov call](2026-11-30-ayo-jd-phase3-review.md).

> **The numbering differs.** This brief has **5** items. On the 30 Nov call Ayo worked from a list
> of **7** ("1, 3, 4 very important"; optional pricing for "2, 5, 7"), which also included equipment
> rental, approvals and supplier rating. It is probably a revised version that folds in the 19 Nov
> pre-launch items. "1 and 3" match _catalog_ and _branch ("brand") and supplier directory imports_,
> and 4 matches _printed PO with QR_ in both. Get the revised list before quoting numbers.

## 1. Smart material catalog

| Sub-item                                                                                                     | Status                   | Evidence / gap                                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------ | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fields to match on: manufacturer, part number, barcode                                                       | ✅ Already in the schema | `Material` has `manufacturer`, `manufacturerPartNumber`, `manufacturerSeriesModel`, `brand`, `upc`, `uom`.                                                                                                                                                                                                                                 |
| Short internal ID shown in the catalog and on the PO                                                         | 🆕 New                   | `sku` is unique and used as the human code today, but imports fill it with the **supplier's** SKU. That's the wrong field for our own ID. Needs a new generated code (e.g. `FT-EL-000123`) with a migration and a backfill, then shown in the catalog, RFQ/PO lines and the PO PDF.                                                        |
| Cross-supplier matching (manufacturer + name + MPN + UPC, cheap AI for hard cases, confidence + review step) | 🟡 Basis exists          | Import dedup is **exact only**: SKU upsert, then exact name (`materials.service.ts`). A Gemini BOM→catalogue matcher exists behind `BOM_AI_MATCH_ENABLED` (off; `d057ee3`), and its pattern can be reused. Missing: a weighted multi-field matcher, confidence scores, and a human review queue. Hiram is already on dedup, so coordinate. |
| Group duplicates                                                                                             | 🆕 New                   | No product-group concept. One canonical item linked to its supplier variants needs a model.                                                                                                                                                                                                                                                |
| Standardise units of measure                                                                                 | 🟡                       | `uom` is free text (`VarChar(50)`). Needs a UoM dictionary plus conversion (e.g. 100 m roll vs per metre).                                                                                                                                                                                                                                 |
| Different manufacturer = alternative / substitute on an RFQ                                                  | 🟡                       | Vendors can already propose a substitute on a quote (`substituteItemId` in `quote-response.dto.ts`). The catalog does not _suggest_ alternatives yet.                                                                                                                                                                                      |
| Collect product data from AU electrical supplier sites                                                       | 🆕 New                   | No scraper or ingestion pipeline. The catalogue import (`POST /materials/catalogue-import`) is where the output can land. Risk: sites blocking collection (find out in Week 1).                                                                                                                                                            |
| Categories unchanged                                                                                         | ✅                       | Nothing to do.                                                                                                                                                                                                                                                                                                                             |

## 2. Price book import

| Sub-item                                                                                    | Status        | Evidence / gap                                                                                                                                                           |
| ------------------------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CSV upload with column mapping                                                              | 🟡 Reuse      | The catalogue upload wizard (parse, map, duplicate detection) is the base to build from.                                                                                 |
| New settings section for company admin and procurement officer                              | 🆕 New        | Needs a permission key and a Settings page.                                                                                                                              |
| A price per supplier **and branch**, per item                                               | 🆕 New        | `Material.pricePerUnit` holds **one** price with no supplier, branch, validity or history. Needs a price book model (vendor/branch × material × price × effective date). |
| Price fills in on RFQ/PO lines when a supplier is picked                                    | 🆕 New        | Only bulk-order agreed prices fill in today (`po-validation.service.ts` → `boMatch.pricePerUnit`). The bulk-order pattern is the one to copy.                            |
| Vendor accepts or edits the price, and an edit goes through change management with a notice | 🟡 Reuse      | The PO change-request flow exists (vendor CR path, FOR-352, guest CR tab). It needs to accept a price-only change. Open question: approval or notice only.               |
| CSV only, no EDI                                                                            | ✅ Scope note |                                                                                                                                                                          |

## 3. Vendor branches

| Sub-item                                                             | Status | Evidence / gap                                                                                                                                                                                                                   |
| -------------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parent vendor with branches (branch code, contacts, payment details) | 🆕 New | No branch concept. `WarehouseLocation` (name, city, postcode, address; used on quote responses) is the closest thing, but it's a location, not an account. Choose between growing it into `VendorBranch` and adding a new model. |
| Price books per branch                                               | 🆕 New | Depends on item 2's model.                                                                                                                                                                                                       |
| RFQs and POs go to a branch                                          | 🆕 New | RFQ vendors are `RfqVendor` + sales reps (`RfqVendorContact`), and POs have a `vendorId`. Both need an optional `branchId`, which carries through to emails, the PO PDF and invoices (pay the branch account).                   |

## 4. Printed PO with a QR code

| Sub-item                                                                                    | Status                      | Evidence / gap                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| QR on the printed PO; scanning records the delivery against that PO without opening the app | ✅ Done                     | `po-export.service.ts` → `buildDeliveryQr`. The public page is `/delivery/:token` (`deliveries-portal.controller.ts`, `features/deliveries/public`). The "Generate delivery QR" button is in PO details.                                                                                                                                            |
| Delivery page sign-in vs secure link (open question)                                        | ✅ Already answered in code | It uses a **secure tokenised link**, like the vendor portal. No sign-in.                                                                                                                                                                                                                                                                            |
| Print layout: company logo                                                                  | ✅                          | Branding/logo (FOR-267).                                                                                                                                                                                                                                                                                                                            |
| Print layout: requesting rep, internal ID, manufacturer code, cost code, price              | 🟡                          | Price is on the PDF, and cost code exists on lines (FOR-295 / material `costCode`). Check whether the PDF table prints it. Missing: **requested by**, **internal ID** (depends on item 1), **manufacturer code**. The 30 Nov call also asked for **shipping cost**, **required-by date** and **ordered by**. Waiting on Ayo's structure screenshot. |
| Delivery page mobile-first and **installable** (PWA)                                        | 🟡 / 🆕                     | Mobile-first layouts are done (FOR-367). It is **not installable**: there is no web manifest or service worker in `apps/web`.                                                                                                                                                                                                                       |
| QR per project for material requests (if time)                                              | 🆕 New                      | Stretch goal.                                                                                                                                                                                                                                                                                                                                       |

## 5. Fixes from the call

| Fix                                | Status  | Evidence                                                                                                                                                                             |
| ---------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| RFQ pictures                       | ✅ Done | `43c4dfc` (FOR-361) and `f434f2c` (FOR-402, 16 Nov) show catalogue images wherever items are listed. Photos on manual MR lines: `25eeea6` (FOR-404). Ask Ayo to re-check on staging. |
| MR lines: always a blank row ready | ✅ Done | `6411adf` (FOR-403, 16 Nov), a permanent blank row that adds itself.                                                                                                                 |
| Sign-in code only on a new device  | ✅ Done | `a8d0201` (23 Nov), trusted device via "Remember me for 30 days" (`trusted-device.service.ts`).                                                                                      |

## Not in this phase (confirmed)

Prefab assemblies, direct supplier APIs (EDI), white labelling, QuickBooks posting.

## Summary

- **Done:** all three fixes; the QR delivery flow; the basic PO PDF with logo; the catalog fields to
  match on.
- **Needs work:** dedup/matching (exact only today), UoM standardisation, PO print layout fields,
  making the delivery page installable, price change via change requests.
- **New:** internal short ID, product grouping, supplier data collection, the price book model and
  settings page, price fill-in on RFQ/PO, **vendor branches** across RFQ, PO and payments.

The biggest schema changes are the **price book** and **vendor branches** (Week 2), followed by the
internal ID and product groups (Week 1). The Week 1 fixes can be shown to Ayo as already shipped.
