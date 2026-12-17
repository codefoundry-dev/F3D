-- FOR-416: Suggested Alternatives. A pair of Master Catalogue items from two
-- manufacturers that matching found very similar, stored both ways round.

CREATE TABLE "catalogue_item_alternatives" (
  "id" TEXT NOT NULL,
  "material_id" TEXT NOT NULL,
  "alternative_id" TEXT NOT NULL,
  "similarity" DECIMAL(4,3) NOT NULL,
  "source" VARCHAR(20) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "catalogue_item_alternatives_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "idx_catalogue_item_alternatives_pair"
  ON "catalogue_item_alternatives" ("material_id", "alternative_id");

CREATE INDEX "idx_catalogue_item_alternatives_alternative"
  ON "catalogue_item_alternatives" ("alternative_id");

ALTER TABLE "catalogue_item_alternatives"
  ADD CONSTRAINT "catalogue_item_alternatives_material_id_fkey"
  FOREIGN KEY ("material_id") REFERENCES "materials" ("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "catalogue_item_alternatives"
  ADD CONSTRAINT "catalogue_item_alternatives_alternative_id_fkey"
  FOREIGN KEY ("alternative_id") REFERENCES "materials" ("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "supplier_listing_match_runs"
  ADD COLUMN "alternative_pair_count" INTEGER NOT NULL DEFAULT 0;
