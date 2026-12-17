-- FOR-409: Company Code for every private material, unique per company (ADR-0021).
--
-- A private material (company_id set) carries its Company Code in `sku`. A
-- Master Catalogue item (company_id NULL) keeps a supplier's code there until
-- Supplier Listings take it over (FOR-410).
--
--   * `sku` was unique across the whole platform, so one company's code blocked
--     every other company from using it. It is now unique per company for
--     private materials, and unique among Master Catalogue items.
--   * A private material always has a code. When none is typed the database
--     generates one (MAT-000123, numbered per company), so every way a
--     material is written is covered. Existing private materials without a
--     code are backfilled, oldest first.
--   * A Company Code never starts with FT-: that prefix always means a
--     normalised Catalogue Item (the Internal ID, FOR-408).
--
-- NOTE: hand-written migration. Do not `prisma migrate dev`.

-- Last number handed out per company. Only the functions below touch it.
CREATE TABLE "company_material_code_counters" (
  "company_id" TEXT PRIMARY KEY REFERENCES "companies" ("id") ON DELETE CASCADE,
  "last_value" BIGINT NOT NULL DEFAULT 0
);

-- Next free generated code for a company. The counter row is locked until the
-- transaction ends, so two inserts for one company cannot get the same number.
-- A number whose code a user already typed by hand is skipped.
CREATE FUNCTION next_company_material_code(p_company_id TEXT) RETURNS VARCHAR AS $$
DECLARE
  n BIGINT;
  code VARCHAR;
BEGIN
  LOOP
    INSERT INTO "company_material_code_counters" ("company_id", "last_value")
    VALUES (p_company_id, 1)
    ON CONFLICT ("company_id")
    DO UPDATE SET "last_value" = "company_material_code_counters"."last_value" + 1
    RETURNING "last_value" INTO n;

    code := 'MAT-' || lpad(n::TEXT, GREATEST(6, length(n::TEXT)), '0');
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM "materials" WHERE "company_id" = p_company_id AND "sku" = code
    );
  END LOOP;
  RETURN code;
END;
$$ LANGUAGE plpgsql;

-- The platform-wide unique index goes first: the backfill below hands
-- MAT-000001 to every company.
DROP INDEX "idx_material_sku";

-- Backfill private materials that have no code, oldest first.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT id, company_id
    FROM "materials"
    WHERE company_id IS NOT NULL AND (sku IS NULL OR btrim(sku) = '')
    ORDER BY created_at, id
  LOOP
    UPDATE "materials" SET sku = next_company_material_code(r.company_id) WHERE id = r.id;
  END LOOP;
END;
$$;

-- Uniqueness: per company for Company Codes, platform-wide for Master Catalogue
-- codes. Partial indexes, which the Prisma schema cannot express.
CREATE UNIQUE INDEX "idx_materials_master_sku" ON "materials" ("sku") WHERE "company_id" IS NULL;

CREATE UNIQUE INDEX "idx_materials_company_code"
  ON "materials" ("company_id", "sku")
  WHERE "company_id" IS NOT NULL;

CREATE FUNCTION materials_set_company_code() RETURNS TRIGGER AS $$
BEGIN
  IF NEW.company_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.sku IS NULL OR btrim(NEW.sku) = '' THEN
    NEW.sku := next_company_material_code(NEW.company_id);
  ELSIF upper(left(btrim(NEW.sku), 3)) = 'FT-'
    AND (TG_OP = 'INSERT' OR NEW.sku IS DISTINCT FROM OLD.sku) THEN
    -- The service refuses this first with a readable message; this is the
    -- backstop for any other write path. A code that predates the rule is left
    -- alone until someone changes it.
    RAISE EXCEPTION 'A Company Code cannot start with FT-'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "materials_company_code_before_write"
BEFORE INSERT OR UPDATE ON "materials"
FOR EACH ROW
EXECUTE FUNCTION materials_set_company_code();

-- Checked after the trigger above has filled an empty code in.
ALTER TABLE "materials"
  ADD CONSTRAINT "materials_company_code_present"
  CHECK ("company_id" IS NULL OR ("sku" IS NOT NULL AND btrim("sku") <> ''));
