-- FOR-414: match Supplier Listings to Catalogue Items.
--
--   * A listing records how it was attached to its item (match_method), or,
--     while it is still unmatched, where the last run left it (match_status)
--     and the candidate items that run found (match_candidates).
--   * A pack quantity read from the product name is kept beside the listing as
--     a suggestion. The run never writes pack_quantity itself.
--   * Each match run is recorded with its counts.

ALTER TABLE "supplier_listings"
  ADD COLUMN "match_method" VARCHAR(30),
  ADD COLUMN "match_status" VARCHAR(20),
  ADD COLUMN "match_candidates" JSONB,
  ADD COLUMN "match_checked_at" TIMESTAMP(3),
  ADD COLUMN "suggested_pack_quantity" DECIMAL(18, 4),
  ADD COLUMN "suggested_selling_unit" VARCHAR(50),
  ADD COLUMN "suggested_base_unit" VARCHAR(50);

CREATE INDEX "idx_supplier_listings_match_status"
  ON "supplier_listings" ("match_status");

CREATE TABLE "supplier_listing_match_runs" (
  "id" TEXT NOT NULL,
  "status" VARCHAR(20) NOT NULL,
  "supplier_id" TEXT,
  "create_items" BOOLEAN NOT NULL,
  "use_ai" BOOLEAN NOT NULL,
  "considered_count" INTEGER NOT NULL DEFAULT 0,
  "attached_barcode_count" INTEGER NOT NULL DEFAULT 0,
  "attached_part_count" INTEGER NOT NULL DEFAULT 0,
  "new_item_count" INTEGER NOT NULL DEFAULT 0,
  "new_item_unit_assumed_count" INTEGER NOT NULL DEFAULT 0,
  "attached_new_item_count" INTEGER NOT NULL DEFAULT 0,
  "review_count" INTEGER NOT NULL DEFAULT 0,
  "no_match_count" INTEGER NOT NULL DEFAULT 0,
  "alternative_count" INTEGER NOT NULL DEFAULT 0,
  "pack_suggestion_count" INTEGER NOT NULL DEFAULT 0,
  "ai_judged_count" INTEGER NOT NULL DEFAULT 0,
  "ai_failed_count" INTEGER NOT NULL DEFAULT 0,
  "error" TEXT,
  "created_by_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finished_at" TIMESTAMP(3),

  CONSTRAINT "supplier_listing_match_runs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "idx_supplier_listing_match_runs_created_at"
  ON "supplier_listing_match_runs" ("created_at");

ALTER TABLE "supplier_listing_match_runs"
  ADD CONSTRAINT "supplier_listing_match_runs_supplier_id_fkey"
  FOREIGN KEY ("supplier_id") REFERENCES "companies" ("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "supplier_listing_match_runs"
  ADD CONSTRAINT "supplier_listing_match_runs_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users" ("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
