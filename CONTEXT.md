# Procurement Platform — Domain Context

The shared language of the procurement platform. This file captures terms whose meaning is
load-bearing and easy to blur. It is grown lazily as decisions are sharpened; it is not an
exhaustive glossary.

## Language

### Vendor access

**Vendor**: An organization that supplies materials, addressed on a document by `vendorId`. Has two
states (see [ADR-0001](docs/adr/0001-vendors-are-email-first.md)):

- **Unactivated** — no one at the vendor can log in; the vendor acts entirely through tokenised
  links.
- **Activated** — at least one of its people has a real account (dashboard/login). Activation is
  always optional; every vendor action must work without it. Canonical test: a vendor is Activated
  iff ≥ 1 of its users has status `ACTIVE`. The mere existence of a `User` row does **not** activate
  a vendor — Sales Reps are persisted as `INVITED` users with no credentials.

**Sales Rep** (vendor representative): A person at a Vendor, stored as a vendor-role `User`.
Activation applies per-person, independent of the company:

- **Activated rep** — status `ACTIVE`; has credentials, uses the app.
- **Unactivated rep** — status `INVITED`; acts only through tokenised links. Splits into two
  sub-states, keyed off `invitationToken` presence:
  - **Contact-only** — no token; a contact record that may never have been emailed anything.
  - **Invite pending** — token minted, activation email sent, not yet accepted.
- **Deactivated rep** — status `INACTIVE`; receives **no** vendor-bound emails at all. A dead
  authenticated link would be noise, and a tokenised link would hand a deactivated person login-free
  authority over the document. A vendor company can hold a mix of all three at once.

**Rep Invitation**: The act of sending a Sales Rep their credentials-activation email (token →
`/activate` → login). Authority is relational, not vendor-internal: the vendor itself **or any
assigned contractor** (a buyer with a `CompanyVendorAssignment` to that vendor) may invite — the
same trust that lets a buyer trigger the very first vendor activation. Two invariants regardless of
who clicks:

- A **Deactivated rep** (`INACTIVE`) is never invited; reactivation is a separate, deliberate act.
- Inviting an **Activated rep** (`ACTIVE`) is a no-op — they have credentials.

**Cancel Invitation**: Revokes a pending Rep Invitation (clears the token). The rep **reverts to
contact-only** — still `INVITED`, still selectable on RFQs, still reachable via tokenised links.
Never destroys the rep record. _Avoid_: delete, remove — that is **Remove Representative**, a
different verb.

**Remove Representative**: Deliberately deletes the rep record itself. Must refuse — or downgrade to
deactivation (`INACTIVE`) — when the rep is referenced by RFQ contact selections, because document
history and live recipient resolution hang off those references.

**Tokenised Vendor Link**: A reusable, revocable link (backed by an `AccessToken`) that lets an
**Unactivated Vendor** view and act on a single document without logging in. It must produce the
_same result_ as the authenticated path (ADR-0001), and — for Release 1 — the token alone authorises
every action with no OTP ([ADR-0002](docs/adr/0002-action-token-policy.md)). Authority is scoped to
_(vendor, document)_, never to a person: all unactivated recipients at a vendor share the **same**
token/link, so revocation is per-document, not per-rep. Lifetime is per-document: RFQ/quote tokens
follow ADR-0002's "lifetime of the document"; **PO links are capped at a fixed 30 days from issue**
(deliberate deviation — see ADR-0002 Release-1 amendment). A vendor-bound PO email sent after the
window (e.g. a change-request notification) re-issues a fresh token rather than shipping a dead link
(blessed by the same amendment).

### Vendor branches

See [ADR-0022](docs/adr/0022-vendor-branch-is-a-per-contractor-relationship-fact.md).

**Vendor Branch**: A trading location of one **Vendor**, with its own branch code, address, contacts
and payment details. The branch is who a buyer orders from and who gets paid; the Vendor is the
organisation it belongs to. A Vendor has zero or more branches and there are only two levels: no
regions, no branch of a branch. A Vendor with no branches is addressed as before. Sales Reps may be
assigned to a branch. **Vendor Category**, documents and activation stay on the Vendor, not the
branch. A Vendor Branch **belongs to one contractor's relationship with the Vendor**, like **Vendor
Category**: each company keeps its own branches, branch codes, contacts and payment details for a
Vendor, and no other company sees or can change them. The same real branch may therefore be recorded
once per contractor. _Avoid_: treating a branch as its own Vendor; "store", "outlet", "location" (a
warehouse location on a quote is a different thing).

**Supplier directory import**: Loading a company's existing supplier list from a file. Each row
names a Vendor and may name one **Vendor Branch** and one contact. It creates Vendors, the company's
own branches and **contact-only** Sales Reps, after the user has checked the column mapping and a
review of what will be created; nothing is saved before that. It **sends no emails and no
invitations**. A Vendor is recognised the way "add vendor" recognises one, by its company email, and
failing that by name among the company's own vendors. What already exists is never changed: an
existing Vendor only gains the branches and contacts it lacks. A row with an error is left out and
reported with its row number; the other rows are still imported. Payment details are not read from
the file. _Avoid_: vendor upload, bulk invite (nobody is invited).

### Price books

**Price Book**: One company's prices from one **Vendor** (and **Vendor Branch**, where the vendor
has them), imported from the supplier's price list. It is private to the importing company: two
companies buying from the same branch each have their own Price Book and never see the other's. Each
row prices one **Catalogue Item** and is found through the supplier's code on the **Supplier
Listing**, never by an Internal ID in the file. _Avoid_: price list (that is the supplier's file,
the input), catalogue price.

- **A Price Book changes only by import, and an import only applies differences.** A row whose price
  changed is updated, a new row is added, and a row missing from the file is kept: the file is read
  as a set of changes, never as the complete list. A price a vendor proposes on a quote or a PO does
  not change the Price Book.
- **An import is previewed before it is applied.** The user sees how many prices would change, how
  many rows are new, unchanged and unmatched, and nothing is saved until they confirm. The first
  import of a Price Book goes through the same preview.
- **A row leaves a Price Book only when a user deletes it by hand.** Rows the latest file did not
  mention can be listed, so stale prices can be found and removed. Each row carries the date its
  price last changed; an import that repeats the same price does not move it. There is no price
  history: a new price replaces the old one.

**Unmatched Price Row**: A row of an imported price list whose supplier code has no **Supplier
Listing**. It is held with its import for someone to resolve. It is never dropped silently and never
creates a **Catalogue Item** on its own.

### Vendor categorisation

**Vendor Category**: What a Vendor supplies, expressed as one or more values of the `VendorCategory`
enum (`ELECTRICAL`, `PLUMBING`, …). It is a **relationship fact, not a vendor fact**: the category
is declared by the **contractor** on their `CompanyVendorAssignment`, so two contractors may
categorise the same vendor differently and each sees only their own
([ADR-0018](docs/adr/0018-vendor-category-is-a-per-contractor-relationship-fact.md)). Chosen over
vendor self-declaration because vendors are email-first (ADR-0001) — an Unactivated Vendor never
logs in, so any vendor-owned tag would be permanently empty for exactly the vendors reached by
tokenised link. _Avoid_: **group** — that word already means "the Sales Reps at one company,
collapsed into one row" (`useGroupedVendors`); **specialisation** — the retired vendor-declared
free-text field; **trade** — unused, adds a fourth synonym.

**Vendor Specialisation** (retired as authority): The vendor's own free-text claim about what it
supplies, on `Company.specialisations`. It is **descriptive only** — no filter, no RFQ recipient
selection, and no grouping may read it. It survives on the vendor profile and the company PDF
export, and may _prefill_ a contractor's Vendor Categories when a vendor is attached, but never
overrides them. Anything that needs to know what a vendor supplies reads the **Vendor Category**.

**Category filter → Add All**: The way a buyer sends one RFQ to every vendor in a category. There is
no stored "group" to send to — the recipient set is a _query_ over Vendor Categories, resolved at
selection time in the RFQ wizard and then frozen as ordinary `RfqVendor` rows. A vendor
recategorised afterwards does not join or leave an RFQ already sent.

### Vendor PO response

A vendor's response to a Purchase Order is a sequence of **distinct** transitions, not a single
"respond" action. Do not collapse these words.

**Acknowledge**: The vendor confirms _receipt_ of the PO. Transition `SENT → ACKNOWLEDGED`. Means "I
have seen this", not "I commit to it". _Avoid_: confirm (overloaded — the API method is `confirm`
but the domain verb is acknowledge), accept.

**Accept**: The vendor _commits to fulfil_ the PO. Transition `ACKNOWLEDGED → ACCEPTED`. May also
set commercial fields (payment terms, warehouse). This is the commercial commitment, distinct from
Acknowledge. _Avoid_: acknowledge, approve (approve is the buyer-internal action).

**Decline** (vendor): The vendor rejects the PO. Transition
`SENT | ACKNOWLEDGED → CANCELLED_BY_VENDOR`, with an optional reason. _Avoid_: cancel (the
buyer-side reject is "decline" → `CANCELLED`; the vendor-side is "vendor-decline" →
`CANCELLED_BY_VENDOR` — different actors, different states).

### Approvals

**Approver Pool**: The set of `ACTIVE` users in the document's own company whose **effective** grant
of that document's approval permission (`po.approve` / `invoice.approve` /
`materialRequest.approve`) covers its total — "effective" meaning custom-role-first (an assigned
custom role's cap replaces the built-in role's; `SUPER_ADMIN` always resolves through the built-in
role). Like **Category filter → Add All**, it is a **query, not a stored entity**: it is recomputed
per document from the live grants, so it can never name someone who cannot actually approve. A null
cap means unlimited and is always in the pool. A **Material Request** is the non-monetary member
(FOR-347): it has no total and its permission is not threshold-aware, so its Pool is simply everyone
holding the grant. _Avoid_: **group** (already means "the Sales Reps at one company, collapsed into
one row"), **team**, **entitled approvers**, **eligible approvers** (the method name
`findEligibleApproverEmails` is retained for back-compat; the domain term is Approver Pool).

**Submit for Approval**: The moment a document's total is first tested against its author's cap and,
if uncovered, routed to the **Approver Pool**. On a **Purchase Order** this is _issue_
(`DRAFT → PENDING_APPROVAL`); on an **Invoice** it is _review completion_ (`PATCH /:id/review`) — an
invoice arrives from a vendor rather than being raised by a spender, so the **reviewer** is the
structural analogue of the PO's creator. Approval state lives in `approvalStatus` / `approvedById`,
**separate from** the document's own `status` (ADR-0006 §Consequences), on both entities. On a
**Material Request** it is _submission_ itself (`DRAFT → SUBMITTED`, or the wizard's one-shot
create-with-submit): there is no cap to test, so **every** submitted MR routes to the Pool, and —
uniquely — approval state is **derived from** `MaterialRequestStatus` rather than stored, because an
MR's lifecycle _is_ its approval axis (ADR-0006, FOR-347 amendment).

**Nominated Approver**: A member of the **Approver Pool** whom the document's creator singles out at
submit time. Nomination is a **routing hint, not a grant** — it changes only who is _notified_;
every Pool member retains authority to approve. The creator may therefore only ever **narrow, never
widen**: nominating cannot reach anyone outside the Pool, and nominating nobody notifies the whole
Pool (the default). The creator (or a company admin) may **change the nominee** at any time while
the document awaits approval: the new nominee is notified, the previous one is told they need not
act, and the change is recorded in the document's history. Changing the nominee is still only a
change of who is asked. _Avoid_: assign, delegate (delegate is the Out-of-Office re-route in
ADR-0006), approver (unqualified — that is a Pool member).

**Approval Workflow**: A named, versioned definition of how one object type reaches approval — entry
condition, ordered steps, reapproval triggers, owner. Published versions are **immutable**; a
request pins the version it was submitted against, so changing a workflow never reroutes work
already in flight. The approvable set is a **closed list of 15** (ADR-0006, 2026-08-07 enterprise
amendment): adding one is a code change, not configuration. _Avoid_: process, rule, policy (a
**Policy Variable** is the separate, tenant-configured number a workflow reads).

**Approval Step**: One stage within a workflow — an authority pool, an entry condition, a quorum, a
ceiling variable, an SLA and an escalation target. Sequential steps gate the next; parallel steps
run concurrently. The **Approver Pool** is a step's authority resolution, not a workflow-level
concept. _Avoid_: stage (reserved for the sheet-14 roadmap stages), level, tier.

**Policy Variable**: A tenant-configured, scoped, effective-dated number a workflow reads at routing
time (`PO_L1_MAX`, `INV_TOL_PCT`, `APPROVAL_SLA_HOURS`). Versioned and pinned per request alongside
the workflow. Distinct from a permission's `thresholdAmount`, which is per-role and unversioned.
_Avoid_: threshold (ambiguous — say which), setting, config value.

**Approval Request**: The unit of approval state — object, pinned workflow version, pinned variable
version, protected-object hash, current state, current step. Carries the state machine; the
document's `approvalStatus` is a projection of it. **Superseded** means a protected field changed
after approval, so the prior approval no longer authorises the action. **Disputed** means a
`POST_HOC` request was rejected after the real-world effect already occurred. _Avoid_: approval
(unqualified), ticket, task.

### Invoices

**Related PO**: The one **Purchase Order** an **Invoice** bills against. Every Invoice must have one
— there is no such thing as a non-PO invoice on this platform. An Invoice that cannot be tied to a
PO is rejected back to the vendor, not approved by exception. _Avoid_: linked PO, matched PO
(matching is the line-level comparison that happens _after_ the Related PO is known).

**Unlinked Invoice**: An **Invoice** that has arrived by email intake but has no **Related PO** yet.
A legitimate _transient_ state while someone resolves it; never a state an Invoice may be approved
in. An uploaded invoice is never unlinked: see **Intake Check**. _Avoid_: dangling invoice, orphan
invoice.

**Intake Check**: The test a document must pass when it arrives as an invoice: it is an invoice, and
it names a **Billable PO** of the receiving company. On upload, a document that is not an invoice is
refused and nothing is kept. One whose PO number is missing, unknown or not billable is refused with
the reason, and the uploader may pick a Billable PO by hand to continue. A matching PO number sets
the **Related PO** without anyone choosing it.

**Billable PO**: A **Purchase Order** an **Invoice** may name as its **Related PO**: one that has
been sent to the vendor and is not dead. A PO the vendor never received (Draft, Pending approval,
Approved) is not billable, nor is one with no order left to bill (Declined, Cancelled, Cancelled by
vendor), nor the vendorless Split parent of a multi-vendor award. Invoiced and Closed POs _stay_
billable, so a second or corrected invoice can land on the same PO. Consequence: a cancellation or
restocking fee billed on a cancelled PO is rejected back to the vendor. _Avoid_: open PO, active PO
(both wrongly exclude Closed).

- **The Related PO determines the Invoice's vendor and project.** Neither is chosen on the invoice:
  both are read off the PO, so an Invoice can never name a different vendor or project than the PO
  it bills against. The vendor name printed on the document is only a hint for picking the right PO.
  Consequence: an invoice issued by another entity on the vendor's behalf (a parent company, a
  factoring firm) is recorded against the PO's vendor — the billing entity is not modelled.

- **The Related PO rule is not retroactive.** Invoices approved or paid before it existed may have
  no Related PO and are left as they are: the record is frozen at approval, and reopening a money
  decision to add a link is worse than the gap. Reports that join Invoice to PO must therefore
  tolerate an approved Invoice with none. A Pending one from before the rule cannot be approved
  until a Related PO is set.

### Catalogue

See [ADR-0021](docs/adr/0021-one-catalogue-item-per-product-with-supplier-listings.md).

**Master Catalogue**: The one platform-owned catalogue of materials, curated by the super admin and
shared by every company. It is where collected supplier product data lands and where normalisation
(matching, duplicate grouping, units of measure) happens. The Phase 3 "smart catalog" is this
catalogue, electrical first. _Avoid_: public catalogue (older name for the same thing), global
catalogue.

**Catalogue Item**: One manufacturer's product in the **Master Catalogue**, identified by
manufacturer plus manufacturer part number. The same product sold by several suppliers is still one
Catalogue Item. A similar product from a different manufacturer is a different Catalogue Item (a
possible substitute, never a duplicate).

**Supplier Listing**: One supplier's own record of a **Catalogue Item**: the supplier's product
code, the name they use and the unit they sell it in. A Catalogue Item has many Supplier Listings,
at most one per supplier. Matching attaches a listing to its item; it never discards the supplier's
data. A supplier price list is read through these listings. _Avoid_: duplicate, variant.

**Base Unit**: The one unit a **Catalogue Item** is counted in (metre, each, litre), taken from a
fixed list of units. Requests, comparisons and price-per-unit figures are in the Base Unit.

**Pack Quantity**: How many Base Units one of a supplier's selling units holds, recorded on the
**Supplier Listing** (one drum = 100 metres). It is what lets prices from different suppliers be
compared. An order to a supplier is written in the supplier's selling unit; turning a needed
quantity into whole selling units is shown to the buyer and confirmed by them, never rounded up
silently. A listing with no known Pack Quantity cannot price a line in another unit.

**Internal ID**: The short platform code of a **Catalogue Item**, written `FT-` plus a number. It is
opaque: it carries no trade, category or supplier. It is never reused. When two items are merged,
the surviving item keeps one ID and the retired ID still resolves to it. Documents already issued
keep the ID they were issued with. _Avoid_: SKU (that is a supplier's code, see **Supplier
Listing**), part number (the manufacturer's).

**Suggested Alternative**: A **Catalogue Item** from a different manufacturer that the platform
offers a buyer in place of the one they chose, because the matching found the two very similar.
Where both state an attribute that must match for their material type, such as a rating or a size,
the values agree. Nobody has checked the pair, and it is always shown as a similar item, never as
interchangeable: the buyer decides, and may swap it in. Both items must share a **Base Unit** and
both must be in the **Master Catalogue**. _Avoid_: substitute (that is the item a _vendor_ proposes
on a quote), equivalent (claims more than is known).

**Checked Value**: An attribute value of a **Catalogue Item** that the super admin confirmed or
corrected. It is used in place of the value read from the item's name and description, on the
material page and in matching. "Not known" is also a Checked Value: the reading was wrong and the
right value is not known. _Avoid_: verified, approved.

**Company Catalogue**: A single company's own private materials, visible to that company only. Phase
3 does not normalise it.

**Company Code**: The code of a **Company Catalogue** material, unique within its company. Typed by
the user or generated when the material is created, so every material has one. It is written in a
different series from the **Internal ID** and never starts with `FT-`: an `FT-` code always means a
normalised **Catalogue Item**. A document line shows the Internal ID for a Catalogue Item and the
Company Code for a private material, so the code is never empty.

## Relationships

- **Rep authority follows activation: the buyer manages contacts; the vendor manages accounts.**
  Until a rep activates, any assigned contractor may add, invite, cancel-invite, and remove them —
  they are contact records at a vendor that may have no one able to log in. The moment a rep is
  `ACTIVE`, account authority transfers to the vendor (and super-admin): buyers can no longer remove
  or deactivate them, and `INACTIVE` reps are the vendor's to reactivate or bury. (Buyers always
  control their _own_ RFQ recipient selections — that is document editing, not account management.)
- **A Sales Rep is viewed inside the vendor context, never under user management.** "Users" means
  _my own company's people_ (invite, deactivate, roles). A counterparty's people — a vendor's Sales
  Reps seen by a buyer — are part of the **Vendor** (vendor list, vendor profile, rep detail) and
  are reached through it. The two areas answer different questions: "who works for me" vs. "who do I
  deal with at this supplier".

- **Pool membership always means "this person has authority over this document" — no exceptions.**
  For POs and Invoices that reads "their cap covers the total"; for Material Requests it reads "they
  hold the approve grant" (there is no amount). Nothing may put someone in the **Approver Pool**
  without that authority, because the Pool is what the UI names and what authorisation enforces; one
  exception makes both untrustworthy. So when the Pool is empty (for monetary documents: an admin
  has _deliberately_ capped `COMPANY_ADMIN` below the amount — `thresholdAmount` is unseeded and
  `null` = unlimited, so admins are otherwise in every Pool; for MRs: nobody holds the grant),
  Company Admins are notified as a **fallback recipient**, not added to the Pool. They resolve it by
  raising a limit or reducing the document — or, for an MR, granting the permission — never by
  approving past their own authority.
- **The Approver Pool is live; a Nomination is frozen.** Unlike **Category filter → Add All**, whose
  query is resolved once and frozen into `RfqVendor` rows, the Pool is recomputed on every read —
  because `RfqVendor` rows are document _content_ (who was invited to quote), whereas the Pool is a
  derived view of _current authority_, and authorisation is evaluated live at approve time. Freezing
  it would let the panel name an approver who then hits a 403. A **Nominated Approver** is the
  opposite: it is the creator's recorded intent, so it persists, and a nominee who later falls out
  of the Pool is shown as no longer eligible rather than silently dropped.
- **Nominating narrows notification, never authority.** A **Nominated Approver** is notified; every
  other **Approver Pool** member still sees and can approve the document. This is deliberate: a
  nominee who goes absent must never block a document, and Out-of-Office (ADR-0006) is not built.

- A **Tokenised Vendor Link** grants an **Unactivated Vendor** access to exactly one document (here,
  one **Purchase Order**) and authorises **Acknowledge**, **Accept**, and **Decline** on it.
- Every vendor-bound PO email (issue, change-request proposed, and future lifecycle notifications)
  chooses its "View" link **per recipient**, not per vendor: an **Activated rep** (`ACTIVE` user)
  gets the authenticated app link (routed through login to their dashboard); an **Unactivated rep**
  (`INVITED` user) or company contact email gets the **Tokenised Vendor Link**. Recipients at the
  same vendor may therefore receive different link types in the same send. The public page still
  tolerates a logged-in visitor (e.g. a forwarded link).
- The RFQ invitation is the deliberate exception: **every** recipient — activated or not — gets the
  tokenised guest link, because the invitation endpoint serves both audiences (FOR-201). Do not
  "fix" either path to match the other.
- The awarded PO resolves its recipients **live at issue time** from the source RFQ (`po.rfqId` →
  `RfqVendor` → `RfqVendorContact`); the selection is single-sourced on the RFQ, so editing the
  RFQ's reps before the PO is issued changes who receives the PO. Nothing is snapshotted onto the
  PO.
- **Acknowledge → Accept** is an ordered two-step commitment; **Decline** is available from either
  `SENT` or `ACKNOWLEDGED`.
- **Sales-rep selection governs the whole RFQ→PO thread.** The reps a buyer selects when sending an
  RFQ are also the recipients of the issue email on any PO awarded from that RFQ (per vendor). A
  manual PO (no source RFQ), or a vendor with no selection, falls back to all vendor users, then the
  company contact email — the same fallback contract the RFQ send uses.

- **Vendor Category is a per-contractor opinion, not a property of the vendor.** The same vendor may
  be `ELECTRICAL` to one contractor and `GENERAL_RETAILER` to another; neither is wrong and neither
  is visible to the other. This is why it lives on `CompanyVendorAssignment` and not on `Company`.
- **Bulk selection may never reach a recipient a single selection could not.** "Filter → Add All" is
  a convenience over the same rules that govern picking one rep by hand — in particular a
  **Deactivated rep** is never selectable and never emailed, on the RFQ path exactly as on the PO
  path. Any widening of selection must preserve this.

## Flagged ambiguities

- "Cancel invitation" historically **deleted the User row** — defensible when a rep only existed
  because of an invite, wrong once reps can be added without one (FOR-272). Resolved: cancel =
  revoke token (revert to contact-only); destruction is the separate **Remove Representative** verb.

- "What does this vendor supply" had **two live fields and no precedence**:
  `Company.specialisations` (vendor-owned, free text, forced to a single value by the create modal)
  and `CompanyVendorAssignment.categories` (contractor-owned, typed, multi — and written by nothing
  but the seed, so the RFQ wizard's category filter was permanently empty).
  `useGroupedVendors.ts:23` was quietly papering over it by falling back from one to the other.
  Resolved by [ADR-0018](docs/adr/0018-vendor-category-is-a-per-contractor-relationship-fact.md):
  `categories` is authoritative, `specialisations` is a descriptive claim, the fallback goes.

- "Deactivated reps receive no vendor-bound emails" held on the PO path (`sendableRecipients` drops
  `INACTIVE`) but **not** on the RFQ path — `resolveSelectedRecipients` never filtered on status,
  and the send query did not even select it. The vendor picker compounded it by rendering every non-
  `ACTIVE` rep as `INVITED`, hiding deactivated people from the buyer choosing recipients. Resolved:
  the RFQ path filters `INACTIVE` like the PO path, and the picker shows deactivation as its own
  state.

- "The approval workflow displays an individual user as the creator/approver" was **true only of the
  RFQ's dead field**. A `PENDING_APPROVAL` **Purchase Order** displays no approver information at
  all — `PurchaseOrderDetailPage` passes `po.createdBy.id` solely to the Messages tab for thread
  ownership, and `po.approvedById` is rendered nowhere. So the work is not relabelling a person as a
  group; it is building the **Approver Pool** panel that was never built. (The Action Log's
  person-level "Submitted for approval" / "Purchase order approved" entries are the audit trail and
  stay person-level.)

- A configured **approval cap can be enforced nowhere**. `invoice.approve` is threshold-aware and is
  editable in the Approval configuration tab, but `InvoicesService.approveInvoice` checks only
  company scope, `PENDING` status and reviewed-ness — it never calls
  `ApprovalAuthorizationService.evaluate`, so any holder of `invoice.approve` could approve any
  amount while the UI claimed a limit applied. Being _configurable_ is not being _enforced_: every
  threshold-aware key in `THRESHOLD_AWARE_PERMISSIONS` must have an `evaluate` call on its action
  path, or it must not be threshold-aware.

- "An RFQ needs approval when the creator hits their threshold" is **undefined** — an RFQ carries no
  money anywhere in the model (`Rfq` has only `totalRequestedQty`, a unit count; `RfqLineItem` has
  quantity/unit/costCode and no price; the source Material Request has none either).
  `Rfq. approvalStatus` and `Rfq.approvedById` exist in the schema and `RfqDetailsTab` renders an
  "Approved By" field, but **nothing in the backend ever writes them** and there is no `rfq.approve`
  permission key — the columns are vestigial and the field is permanently "-". Resolved: the RFQ→PO
  thread meets its money gate where money first exists — at award (`rfq.approveQuote`) and again at
  PO issue against the **Approver Pool**. No creation-time gate on RFQs; the vestigial fields and
  the dead display come out. Deriving an estimate from `Material.pricePerUnit` was rejected:
  `RfqLineItem.materialId` is nullable by design (FOR-204), so BOM/free-text lines contribute zero
  and the estimate under-counts on exactly the largest RFQs.

- "Acknowledge" was used loosely to mean the whole vendor response. Resolved: the tokenised link
  exposes the full set — **Acknowledge**, **Accept**, **Decline** — preserving the two-step
  Acknowledge→Accept lifecycle (not a single combined click).
- The API verb `confirm` (`POST :id/confirm`) implements the domain verb **Acknowledge**. Naming
  kept for back-compat; the domain term is "acknowledge".
- "Activated" had two competing implementations: the vendor list used "≥ 1 `ACTIVE` user" while the
  PO-issue email used "≥ 1 user row of any status", so adding Sales Reps (persisted as `INVITED`
  users) silently flipped a vendor to Activated and suppressed the tokenised PO link. Resolved:
  activation requires an `ACTIVE` user, and the PO email picks its link per recipient, not per
  vendor.
