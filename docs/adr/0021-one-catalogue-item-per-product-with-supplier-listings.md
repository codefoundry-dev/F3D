# ADR-0021: One Catalogue Item per manufacturer product, with a Supplier Listing per supplier

**Status:** Accepted **Date:** 2026-12-09

Relates to: Phase 3 scope (smart material catalog, price book import),
[phase-3-decisions.md](../client-meetings/phase-3-decisions.md) decisions 1, 2, 4, 5, 8, 9, 20

## Context

The Master Catalogue holds duplicates because the same product arrives from several suppliers under
different names, codes and units. `Material.sku` is filled with whichever supplier's code came in
first, and it is unique across the whole platform. So a material can carry one supplier's code only,
there is no code of our own to print on a PO, and one company's code can block another company from
using the same one.

Phase 3 has to remove the duplicates, give each product a short ID of our own, and let a supplier's
price list (keyed by that supplier's codes) find our items.

## Decision

**A product is one Catalogue Item. Each supplier's record of it is a Supplier Listing attached to
that item.**

- A **Catalogue Item** is one manufacturer's product, identified by manufacturer plus manufacturer
  part number. It lives in the Master Catalogue, which the platform owns and the super admin
  curates. A similar product from another manufacturer is a different item, never a duplicate.
- A **Supplier Listing** holds one supplier's product code, the name they use, the unit they sell in
  and the **Pack Quantity** (how many of the item's **Base Unit** one selling unit holds). An item
  has at most one listing per supplier. Matching attaches a listing to its item and keeps the
  supplier's data.
- Each Catalogue Item has an **Internal ID**: `FT-` plus a number. It is opaque (no trade, category
  or supplier in it) and never reused. When two items are merged, the surviving item keeps one ID
  and the retired ID still resolves to it. Documents already issued keep the ID they printed.
- A supplier price list is read **through the listings**: its supplier code finds the listing, and
  the listing gives the item. A row whose code has no listing is held as an Unmatched Price Row. It
  never creates a Catalogue Item on its own.
- A private Company Catalogue material is not a Catalogue Item and gets no `FT-` ID. It has a
  **Company Code**, unique within its company, generated when the user does not type one. `FT-`
  always means a normalised item.

## Consequences

- `Material.sku` stops being the supplier's code and stops being unique platform-wide. Supplier
  codes move to listings. Uniqueness becomes per company for Company Codes and platform-wide for
  Internal IDs. Existing rows need a backfill.
- Every imported price list will have unmatched rows until its supplier's listings exist. The first
  file from a supplier is the worst case.
- Pack Quantity is often buried in a product name ("100M DRUM"). Where it cannot be established, the
  listing's price cannot fill a line written in another unit, and the line must say why.
- A merge must repoint listings, price book rows and open document lines to the surviving item, and
  keep the retired ID resolvable for as long as paper carrying it exists.
- A company's private material and a Catalogue Item for the same product are not linked. Linking
  them is later work.

## Alternatives considered

- **Keep both rows and flag them as a group.** Rejected: the catalogue still shows duplicates, and
  there is no single item for an Internal ID or a price comparison to belong to.
- **Merge into one row and discard the supplier's data.** Rejected: every price import would have to
  be matched again by name, and the supplier's own code would be lost.
- **Put the trade in the ID (`FT-EL-000123`).** Rejected: the ID would become wrong when an item is
  recategorised or used by a second trade, and it is printed on paper that cannot be corrected.
- **Give private materials an `FT-` ID too.** Rejected: it would say a private, unnormalised
  material can be mapped to any supplier's price list, which is false.
- **Create a Catalogue Item for each unmatched price row.** Rejected: it would put back the
  duplicates this work removes.
