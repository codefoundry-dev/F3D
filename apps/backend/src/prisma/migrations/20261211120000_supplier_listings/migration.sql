-- FOR-410: Supplier Listings (ADR-0021).
--
-- One supplier's own record of a Catalogue Item: the supplier's product code,
-- the name they use for the product and the unit they sell it in.
--
--   * A Catalogue Item has many listings, at most one per supplier.
--   * A supplier's code belongs to one listing, so a price list keyed by the
--     supplier's codes finds our item through (supplier_id, supplier_code).
--   * Only a Master Catalogue item (materials.company_id NULL) has listings.
--     The service enforces that; a private material never gets one.
--
-- `materials.sku` is left as it is. Nothing on an existing Master Catalogue
-- item records which supplier its code came from, so no listing is created
-- here: the super admin turns a code into a listing from the item page.

CREATE TABLE "supplier_listings" (
  "id" TEXT NOT NULL,
  "material_id" TEXT NOT NULL,
  "supplier_id" TEXT NOT NULL,
  "supplier_code" VARCHAR(100) NOT NULL,
  "product_name" VARCHAR(255),
  "selling_unit" VARCHAR(50),
  "created_by_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "supplier_listings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "idx_supplier_listings_material_supplier"
  ON "supplier_listings" ("material_id", "supplier_id");

CREATE UNIQUE INDEX "idx_supplier_listings_supplier_code"
  ON "supplier_listings" ("supplier_id", "supplier_code");

ALTER TABLE "supplier_listings"
  ADD CONSTRAINT "supplier_listings_material_id_fkey"
  FOREIGN KEY ("material_id") REFERENCES "materials" ("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "supplier_listings"
  ADD CONSTRAINT "supplier_listings_supplier_id_fkey"
  FOREIGN KEY ("supplier_id") REFERENCES "companies" ("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "supplier_listings"
  ADD CONSTRAINT "supplier_listings_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
