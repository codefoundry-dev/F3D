-- FOR-413: load supplier product data into Supplier Listings.
--
--   * A listing can now exist without a Catalogue Item. It is "unmatched":
--     loaded from a supplier's file or website and waiting for matching.
--     The unique index on (material_id, supplier_id) still holds one listing
--     per supplier on an item; Postgres lets any number of NULLs through.
--   * A listing keeps what the supplier says about the product: manufacturer,
--     manufacturer part number, barcode and picture. Matching reads these.
--   * Each load run is recorded with its counts and its skipped rows.

ALTER TABLE "supplier_listings"
  ALTER COLUMN "material_id" DROP NOT NULL,
  ALTER COLUMN "product_name" TYPE VARCHAR(500),
  ADD COLUMN "manufacturer" VARCHAR(255),
  ADD COLUMN "manufacturer_part_number" VARCHAR(100),
  ADD COLUMN "barcode" VARCHAR(50),
  ADD COLUMN "image_url" VARCHAR(1000);

CREATE TABLE "supplier_listing_loads" (
  "id" TEXT NOT NULL,
  "supplier_id" TEXT NOT NULL,
  "source" VARCHAR(20) NOT NULL,
  "file_name" VARCHAR(255),
  "row_count" INTEGER NOT NULL,
  "created_count" INTEGER NOT NULL,
  "updated_count" INTEGER NOT NULL,
  "unchanged_count" INTEGER NOT NULL,
  "skipped_count" INTEGER NOT NULL,
  "unit_not_recognised_count" INTEGER NOT NULL,
  "skipped_rows" JSONB NOT NULL,
  "created_by_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "supplier_listing_loads_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "idx_supplier_listing_loads_created_at"
  ON "supplier_listing_loads" ("created_at");

ALTER TABLE "supplier_listing_loads"
  ADD CONSTRAINT "supplier_listing_loads_supplier_id_fkey"
  FOREIGN KEY ("supplier_id") REFERENCES "companies" ("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "supplier_listing_loads"
  ADD CONSTRAINT "supplier_listing_loads_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
