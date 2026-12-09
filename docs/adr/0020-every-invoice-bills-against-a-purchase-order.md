# ADR-0020: Every invoice bills against a purchase order, which supplies its vendor and project

**Status:** Accepted **Date:** 2026-11-30

Relates to: ADR-0004 (three-way match), ADR-0017 (invoice email intake), FOR-290, FOR-291, FOR-293

## Context

An invoice could be reviewed and approved with no purchase order behind it. The reviewer picked
vendor, project and related PO independently, and approval only checked vendor, project and total.
An invoice with no PO skipped reconciliation entirely, which contradicts ADR-0004: three-way match
assumes every invoice line is tracked Ordered → Delivered → Invoiced. The client raised it as
invoices that "dangle" in the system.

The client's wording was "upload without first linking it to a PO". Picking the PO before upload
cannot hold for email intake (ADR-0017), where the vendor sends the document and nobody is there to
pick anything.

## Decision

**Every invoice must have a Related PO before it can be approved. There is no non-PO invoice.**

- Intake is unchanged: an invoice still arrives unlinked, from upload or email.
- Saving a review requires a Related PO. Review save is the invoice's Submit for Approval moment, so
  refusing there means approvers are never notified about an invoice they cannot approve.
- Approval, single and bulk, also refuses an invoice with no Related PO. This covers invoices
  reviewed before the rule.
- **The Related PO determines the invoice's vendor and project.** The server sets both from the PO
  and ignores what the client sends. They are not form fields.
- **Only a Billable PO can be the Related PO:** one that has been sent to the vendor and is not
  declined or cancelled. Draft, Pending approval and Approved POs never reached the vendor. The
  Split parent of a multi-vendor award has no vendor and is never issued. Invoiced and Closed POs
  stay billable.
- **Not retroactive.** Invoices approved or paid before the rule keep whatever they had, including
  no PO.

## Consequences

- An invoice that genuinely has no PO (a utility bill, a phone-agreed charge, work ordered outside
  the platform) is rejected back to the vendor. To pay it, someone raises and sends a PO first.
- A cancellation or restocking fee billed on a cancelled PO is rejected for the same reason.
- The entity that issued the invoice is not modelled. An invoice from a parent company or a
  factoring firm is recorded against the PO's vendor; the name on the document is only a hint.
- A vendor or project mismatch between invoice and PO is impossible rather than a warning, so the
  mismatch banner was removed from the review form.
- Nothing stops a second invoice being linked to a fully invoiced PO. It shows as over-billing in
  the line-level match but is not blocked.
- `Invoice.relatedPoId`, `vendorId` and `projectId` stay nullable in the database: intake needs them
  empty, and old approved invoices may have no PO. The rule lives in the service, not in a
  constraint. Reports that join Invoice to PO must tolerate an approved invoice with none.
- A review can still be saved without a total. That save is a draft and approval refuses it.

## Alternatives considered

- **Non-PO invoices as a flagged exception with a mandatory reason.** Rejected: it is a second path
  through approval that needs its own rules, and it reopens the gap the client reported.
- **Require the PO at upload.** Rejected: impossible for email intake, and it would stop extraction
  from suggesting the PO off the document.
- **Refuse only at approval.** Rejected: the review save would still route the invoice to the
  Approver Pool and notify people about something that bounces when they click Approve.
- **Keep vendor and project editable, with a hard mismatch error.** Rejected: the same guarantee
  with more clicks and more ways to fail. It would be the right choice if the billing entity ever
  needs recording separately from the PO's vendor.
- **Backfill or reopen old approved invoices.** Rejected: it rewrites or reopens settled money
  decisions for a reporting gap.

## Amendment, 2026-12-09: uploads are checked on arrival

"Intake is unchanged: an invoice still arrives unlinked" no longer holds for uploads. The client
reported that any document could be uploaded as an invoice and then sat with nothing to match.

- An upload now passes an **Intake Check** before it is kept: the document must be an invoice and
  must name a Billable PO of the company.
- A document that is not an invoice is refused and not stored.
- A PO number that is missing, unknown or not billable is refused with the reason and the number
  that was read. The uploader may then pick a Billable PO by hand and continue. This is the way out
  for a misread scan, and it is the client's original request (link the PO before upload).
- A PO number that matches sets the Related PO automatically.
- Email intake (ADR-0017) still creates Unlinked Invoices, because nobody is there to pick a PO. The
  same check will run there and route failures to a review list when that work is taken up.
- "Require the PO at upload" was rejected above because it would stop extraction suggesting the PO.
  That objection is met: extraction still reads the PO number, and the manual pick is only the
  fallback.
