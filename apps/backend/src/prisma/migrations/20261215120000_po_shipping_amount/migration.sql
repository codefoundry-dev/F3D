-- FOR-424: a PO's shipping cost, printed on the PO and counted in its total.
--
-- Additive only. Existing POs have no shipping (NULL), so their totals stay
-- as they are.

ALTER TABLE "purchase_orders" ADD COLUMN "shipping_amount" DECIMAL(18,4);
