-- FOR-418: an RFQ invitation and a purchase order may name a Vendor Branch
-- (ADR-0022). Both columns are nullable: a vendor with no branches, and every
-- existing RFQ and PO, is addressed to the vendor as a whole, as before.
--
-- ON DELETE SET NULL is the backstop for a contractor's whole relationship
-- with a vendor being removed. Removing one branch that a document names is
-- refused by the application.

ALTER TABLE "rfq_vendors" ADD COLUMN "branch_id" TEXT;
ALTER TABLE "purchase_orders" ADD COLUMN "vendor_branch_id" TEXT;

CREATE INDEX "idx_rfq_vendors_branch" ON "rfq_vendors"("branch_id");
CREATE INDEX "idx_pos_vendor_branch" ON "purchase_orders"("vendor_branch_id");

ALTER TABLE "rfq_vendors"
  ADD CONSTRAINT "rfq_vendors_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "purchase_orders"
  ADD CONSTRAINT "purchase_orders_vendor_branch_id_fkey"
  FOREIGN KEY ("vendor_branch_id") REFERENCES "vendor_branches"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
