-- FOR-408: Internal ID (FT-000123) for every Master Catalogue item (ADR-0021).
--
-- A Master Catalogue item is a material with no owning company (company_id IS
-- NULL). A company's private material gets no FT- ID.
--
-- The database assigns the ID, so every way a material is written (single
-- create, bulk import upsert, approval of a contributed row) is covered:
--   * AFTER INSERT, not BEFORE: the bulk import uses INSERT ... ON CONFLICT DO
--     UPDATE, and a BEFORE INSERT trigger runs (and would burn a number) even
--     for rows that end up as updates.
--   * BEFORE UPDATE: gives an ID to a row that becomes a Master Catalogue item
--     later (company_id cleared on approval), and keeps an assigned ID fixed.
-- Numbers come from a sequence, so an ID is never handed out twice, even after
-- the item that held it is deleted.
--
-- NOTE: hand-written migration. Do not `prisma migrate dev`.

CREATE SEQUENCE "material_internal_id_seq" AS BIGINT START WITH 1 INCREMENT BY 1;

ALTER TABLE "materials" ADD COLUMN "internal_id" VARCHAR(20);

CREATE FUNCTION next_material_internal_id() RETURNS VARCHAR AS $$
DECLARE
  n TEXT := nextval('material_internal_id_seq')::TEXT;
BEGIN
  RETURN 'FT-' || lpad(n, GREATEST(6, length(n)), '0');
END;
$$ LANGUAGE plpgsql;

-- Backfill existing Master Catalogue items, oldest first.
UPDATE "materials" AS m
SET "internal_id" = ids.internal_id
FROM (
  SELECT ordered.id, next_material_internal_id() AS internal_id
  FROM (
    SELECT id FROM "materials" WHERE company_id IS NULL ORDER BY created_at, id
  ) AS ordered
) AS ids
WHERE m.id = ids.id;

CREATE UNIQUE INDEX "idx_materials_internal_id" ON "materials" ("internal_id");

CREATE FUNCTION materials_assign_internal_id_on_insert() RETURNS TRIGGER AS $$
BEGIN
  UPDATE "materials"
  SET "internal_id" = next_material_internal_id()
  WHERE id = NEW.id AND company_id IS NULL AND internal_id IS NULL;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION materials_keep_internal_id_on_update() RETURNS TRIGGER AS $$
BEGIN
  IF OLD.internal_id IS NOT NULL THEN
    NEW.internal_id := OLD.internal_id;
  ELSIF NEW.company_id IS NULL AND NEW.internal_id IS NULL THEN
    NEW.internal_id := next_material_internal_id();
  ELSIF NEW.company_id IS NOT NULL THEN
    NEW.internal_id := NULL;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "materials_internal_id_after_insert"
AFTER INSERT ON "materials"
FOR EACH ROW
WHEN (NEW.company_id IS NULL AND NEW.internal_id IS NULL)
EXECUTE FUNCTION materials_assign_internal_id_on_insert();

CREATE TRIGGER "materials_internal_id_before_update"
BEFORE UPDATE ON "materials"
FOR EACH ROW
EXECUTE FUNCTION materials_keep_internal_id_on_update();
