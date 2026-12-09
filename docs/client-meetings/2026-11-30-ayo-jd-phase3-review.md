# Client call: Ayo × JD, 30 Nov 2026: Phase 3 deliverables review

Checked against the code on `dev` on 2026-12-01. About half of the 49-minute call was sales talk
(cold email and lead lists); that part is at the bottom. The product content is below.

## Main points

1. **Smart Material Catalogue is the top deliverable.** Ayo sees duplicate catalogue items. JD:
   Hiram is fixing it. Deduplication should be automatic, not a human task: combine image-name
   matching, item-name normalisation and a cheap AI model. It must be **a reusable pipeline**, so
   adding mechanical after electrical does not mean rebuilding it.
2. **Price book CSV import** (supplier price lists), linked to the supplier directory. Reuse the
   existing CSV import. Prices can be edited on the platform or replaced by re-uploading. Open
   questions: where it lives in the UI (Settings?), and whether suppliers upload it themselves or
   send it to the contractor. **JD agreed to a short design/mockup phase** before building.
3. **Invoice upload gating (action item, top priority).** Ayo uploaded a random non-invoice
   document. It was accepted, then sat in the list and could not be selected, archived or acted on.
   Wanted: reject anything that isn't an invoice, require a PO, auto-extract and validate the PO
   number and invoice number, fix the list checkbox, and allow a junk upload to be removed.
4. **"POs awaiting invoice" view.** Every sent or approved PO should appear in the invoices area,
   filterable as _POs with invoice_ / _POs without invoice_, showing PO number and invoice number
   side by side.
5. **Printed PO with QR for delivery.** Ayo wants the PO PDF to look better: contractor logo,
   delivery contact name, **shipping cost**, **requested by (site contact)**, **required-by date**,
   **ordered by**. Ayo also remembers a PO PDF that is no longer showing up (it may not have been
   standardised across views).
6. **Delivery pad: mobile-first and installable on a phone**, used by site staff with the QR.
7. **Supplier management / rating** (needed for equipment rental too): rate suppliers on delivery
   time, equipment breakdowns and quality over time. "We have supplier records, but we don't rate
   suppliers."
8. **Equipment rental:** novel, has its own contract management. Moved **down** the priority list.
9. **Mobile:** looks different on Ayo's iPhone. JD: most pages have been reworked, not 100%.
10. **PO visibility confusion:** Ayo couldn't see a PO on a project he wasn't a member of.
11. **Scope and pricing.** JD: building is cheap with AI; _testing_ is the heavy part, so scope by
    testing effort. Ayo sends deliverables in priority order. JD prices the optional items (see
    below). Start this week, target before Christmas.

### Deliverable numbering

> The 13 Nov Phase 3 brief ([phase-3-scope-grounded.md](phase-3-scope-grounded.md)) has **5** items:
> 1 catalog, 2 price book, 3 vendor branches, 4 printed PO + QR, 5 fixes. On this call Ayo worked
> from a **7-item** list, probably a revised version that adds the 19 Nov items. "1 and 3 very
> important ... branch and supplier directory imports" matches catalog + branches/imports. The guess
> below is unconfirmed.

Pieced together from the call, so **confirm against the real list**: **1** Smart Material Catalogue
· **2** Equipment rental · **3** Supplier directory / price book import plus supplier management ·
**4** Printed PO with QR and the mobile delivery pad · **5** Approval workflow · **6** "make it
proper" (unclear; possibly PO PDF polish) · **7** Mobile platform (optional; "use what we have for
now"). **Optional pricing requested for 1, 2, 5 and 7** (later "2, 5, 7"). Firm priority: 1, 3, 4.

## Already done

| Item                                       | Evidence                                                                                                                                                                                                                                                                                               |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Invoice **must have a PO before approval** | `66e5d9a`, ADR-0020, pushed to dev 30 Nov. Review save and approval both refuse an invoice with no Related PO. Only POs that have been sent (Billable) can be linked. The PO sets the invoice's vendor and project.                                                                                    |
| PO number extracted from the invoice       | Gemini extraction returns `poReferences` and suggests the matching PO (FOR-291/293).                                                                                                                                                                                                                   |
| PO PDF with a delivery QR                  | `po-export.service.ts` adds a "scan to confirm delivery" QR to the PO printout once the PO can be delivered (public `/delivery/:token`). It also has company branding/logo (FOR-267), deliver-to location, delivery schedule, delivery contact name/email, delivery notes, "Authorised by", and terms. |
| QR delivery confirmation page              | `features/deliveries/public` + `deliveries-portal.controller.ts`; the "Generate delivery QR" button is in PO details.                                                                                                                                                                                  |
| Catalogue CSV/XLSX import                  | `POST /materials/catalogue-import` + `detect-duplicates`; the upload wizard with duplicate detection (US 4.01). Company imports become a private material list.                                                                                                                                        |
| Mobile-first layouts                       | FOR-367, phases B1–B10, P2, P3 done (tables scroll horizontally on phones).                                                                                                                                                                                                                            |
| Project-based PO visibility                | Works as designed (FOR-351): non-admin buyers see POs from projects they belong to. This explains point 10, so it isn't a bug. Add Ayo to the project or use an admin account.                                                                                                                         |

## Needs more work

| Item                        | Gap                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Catalogue deduplication** | Import dedup is **exact only**: SKU upsert, then exact name match for rows without a SKU. No name normalisation (case, punctuation, units), no image-filename matching, no fuzzy or AI matching. Images uploaded under different filenames create duplicates. Hiram is on it, so coordinate to avoid two fixes. Build it as a shared matcher so other trades can reuse it.                                                                                                                                                               |
| **Invoice upload gating**   | ADR-0020 deliberately left intake open (email intake can't pick a PO), so a random file still gets in. Missing: (a) **checking the document is an invoice** at upload; doc-intelligence only classifies vendor documents today; (b) **validating** that the extracted invoice number and PO number exist, and refusing or flagging if not; (c) a way to **delete or archive a junk upload** (the backend allows reject on `PENDING`, but Ayo found no action in the UI, so check the UI gate); (d) the **list checkbox** bug Ayo showed. |
| **PO PDF content**          | Missing fields: **shipping cost**, **requested by / site contact**, **required-by date** (`needBy` is in the CSV export but not the PDF header), **ordered by** (only "Authorised by" today). Check that the logo and QR appear in every export path. Ayo's "missing PDF" may be one view not using the shared export.                                                                                                                                                                                                                   |
| **Price book import**       | Catalogue import exists, but `Material` has a **single `pricePerUnit`** with no per-supplier price, validity dates or price history. A real price book (supplier X's price for item Y, updated by re-upload) needs a supplier ↔ material price model and a supplier-side upload. Needs the design phase JD agreed to.                                                                                                                                                                                                                    |
| **Mobile on iPhone**        | The rework is done, but Ayo still sees differences on iOS Safari. Needs a pass on a real iPhone.                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## New, not started

| Item                                    | Notes                                                                                                                                                          |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **"POs awaiting invoice" list**         | Nothing exists: no uninvoiced or awaiting-invoice filter anywhere. Use the Billable PO rule from ADR-0020 plus whether the PO has an invoice.                  |
| **Supplier management / rating**        | No rating or scorecard model. Delivery data exists (delivery reports, Overdue flag from FOR-356) for on-time scoring. Breakdowns and quality need new capture. |
| **Installable delivery app (PWA)**      | No web manifest or service worker in `apps/web` (only favicons and the apple-touch icon). Needs a manifest, icons and offline-tolerant delivery pages.         |
| **Supplier directory import**           | Carried over from 19 Nov, still not started. Linked to the price book.                                                                                         |
| **Equipment rental + rental contracts** | Carried over, now lower priority. Depends on supplier rating.                                                                                                  |
| **Approval rule builder**               | Carried over (FOR-310..343). Optional pricing requested.                                                                                                       |

## Action items

- **Jesse / dev:** invoice upload gating fix. JD committed to fixing within the same day if the
  client complains, so this goes first.
- **Ayo:** send prioritised deliverables to JD.
- **JD:** optional pricing for 1, 2, 5, 7; add a design phase for the price book and supplier UX;
  plan the work to start this week, before Christmas.
- **JD:** send cold-email tool links to Ayo (WhatsApp).
- **Hiram:** catalogue deduplication (in progress).

## Non-product discussion (for reference)

Cold outreach: Instantly.ai (separate lookalike sending domains, mailbox warm-up, shared inbox,
about 300 emails a day, send in the recipient's working hours), Apify scrapers for leads,
MillionVerifier to clean lists before sending. Expect a 1–2% reply rate. Conferences work but are
costly. JD is in Ghana from Friday for about six weeks.
