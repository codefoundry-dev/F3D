-- FOR-429: attribute values the super admin checked on a Master Catalogue item.
-- A NULL value means "checked, and not known".

CREATE TABLE "material_attribute_values" (
  "id" TEXT NOT NULL,
  "material_id" TEXT NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "value" VARCHAR(255),
  "checked_by_id" TEXT,
  "checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "material_attribute_values_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "idx_material_attribute_values_name"
  ON "material_attribute_values" ("material_id", "name");

ALTER TABLE "material_attribute_values"
  ADD CONSTRAINT "material_attribute_values_material_id_fkey"
  FOREIGN KEY ("material_id") REFERENCES "materials" ("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "material_attribute_values"
  ADD CONSTRAINT "material_attribute_values_checked_by_id_fkey"
  FOREIGN KEY ("checked_by_id") REFERENCES "users" ("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
