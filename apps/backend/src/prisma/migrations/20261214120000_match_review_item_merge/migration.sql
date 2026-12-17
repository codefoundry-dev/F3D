-- FOR-415: match review queue and Catalogue Item merge (ADR-0021).
-- Hand-written; do not `migrate dev`.

-- The queue lists held listings by their best candidate, highest first.
ALTER TABLE "supplier_listings"
  ADD COLUMN "match_top_confidence" DECIMAL(4, 3),
  -- Items a person said are not this listing's item. A later match run does
  -- not offer them again.
  ADD COLUMN "match_rejected_material_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

UPDATE "supplier_listings" AS l
SET "match_top_confidence" = (
  SELECT max((c ->> 'confidence')::numeric)
  FROM jsonb_array_elements(l."match_candidates") AS c
  WHERE c ->> 'relation' = 'SAME'
)
WHERE l."match_candidates" IS NOT NULL
  AND jsonb_typeof(l."match_candidates") = 'array';

CREATE INDEX "idx_supplier_listings_match_queue"
  ON "supplier_listings" ("match_status", "match_top_confidence" DESC NULLS LAST);

-- A merged item is kept, retired: its Internal ID still leads to the item
-- that survived, and documents already issued keep pointing at it.
ALTER TABLE "materials"
  ADD COLUMN "merged_into_id" TEXT,
  ADD COLUMN "merged_at" TIMESTAMP(3),
  ADD COLUMN "merged_by_id" TEXT;

ALTER TABLE "materials"
  ADD CONSTRAINT "materials_merged_into_id_fkey"
    FOREIGN KEY ("merged_into_id") REFERENCES "materials" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "materials_merged_by_id_fkey"
    FOREIGN KEY ("merged_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "idx_materials_merged_into" ON "materials" ("merged_into_id");

-- Each review decision is written to the audit log.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SUPPLIER_LISTING_MATCH_CONFIRMED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SUPPLIER_LISTING_MATCH_REJECTED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SUPPLIER_LISTING_ITEM_CREATED';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'SUPPLIER_LISTING_PACK_QUANTITY_SET';
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'CATALOGUE_ITEMS_MERGED';
