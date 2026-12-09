# ADR-0022: A Vendor Branch is a sub-unit of a Vendor, owned by the contractor's relationship with it

**Status:** Accepted **Date:** 2026-12-09

Relates to: ADR-0001 (vendors are email-first), ADR-0018 (Vendor Category is a per-contractor
relationship fact), ADR-0020 (every invoice bills against a purchase order), Phase 3 scope (vendor
branches, price book import), [phase-3-decisions.md](../client-meetings/phase-3-decisions.md)
decisions 6, 7, 22, 23

## Context

In electrical supply a buyer deals with a branch, not with head office: the branch has its own
counter staff, its own price list and its own bank account. The platform has no branch. A Vendor is
one `Company` row shared by every contractor, documents address it by `vendorId`, and ADR-0020 notes
that the entity that gets paid is not modelled.

Two questions had to be answered together: what a branch is in relation to a Vendor, and who owns
it, given that the Vendor row is shared across tenants and a branch carries payment details.

## Decision

**A Vendor Branch is a sub-unit of one Vendor, and it belongs to one contractor's relationship with
that Vendor.**

- A branch has a branch code, an address, contacts and payment details. There are two levels only:
  Vendor, then branch. A region is at most a text field on the branch.
- A branch is optional. A Vendor with no branches is addressed exactly as before, so existing
  vendors, RFQs, POs and invoices need no migration.
- RFQs, POs and Price Books may name a branch as well as the Vendor. An invoice takes its branch
  from its Related PO, the same way it takes its vendor (ADR-0020).
- **Each contractor keeps its own branches for a Vendor.** Branch codes, contacts and payment
  details are visible to and editable by that company only. This follows ADR-0018: like Vendor
  Category, a branch is a fact about the relationship, not about the Vendor.
- Vendor Category, compliance documents and activation stay on the Vendor.
- A Price Book is likewise private: one company's prices from one Vendor and branch.
- A supplier directory import writes vendors, branches and contacts into the importing company's own
  data and sends no emails. Contacts arrive as contact-only reps.

## Consequences

- The same real branch is entered once per contractor. Two companies buying from CNW Brisbane hold
  two branch records and cannot see each other's.
- A vendor-side user sees their own company as one Vendor. The branch structure a contractor has
  recorded is the contractor's view; a vendor cannot manage "its" branches, because there is no
  single shared set.
- `branchId` has to be carried through RFQ vendors, POs, emails, the PO PDF, invoices and price
  books. It is nullable everywhere.
- A report across contractors cannot group by branch, only by Vendor.
- Moving later to a branch shared across contractors means matching each company's records to one
  another, with a review step. That is possible. Going the other way, from shared to private, would
  mean splitting data other tenants already depend on.

## Alternatives considered

- **Each branch is its own Vendor under a parent.** Rejected: a 60-branch chain becomes 60 vendors
  to invite, categorise and keep compliant, and "send to every electrical vendor" would email
  all 60.
- **Branches shared by all contractors, payment details included.** Rejected: one company's mistake
  or one compromised account would change where every other company pays that branch. Altered bank
  details are the standard method of invoice fraud.
- **Branch identity shared, with payment details and contacts per contractor.** The better long-term
  shape, and not rejected for good. Deferred because recognising that two companies' records are the
  same branch is a matching problem with its own review step, in a phase that already has one.
- **Regions between Vendor and branch.** Rejected: nothing in the scope needs a third level, and a
  text field answers "filter by region".
