-- FOR-411: the fixed unit list, Base Unit and Pack Quantity (ADR-0021).
--
-- Units were free text. From here a Master Catalogue item's unit (its Base
-- Unit) and a Supplier Listing's selling unit come from one fixed list, held
-- in packages/shared-types/src/units.ts.
--
--   1. Map the units already stored onto the list: "Mtr", "metre" and "M"
--      all become "m"; "EA" and "each" become "ea". The spellings below repeat
--      UNIT_ALIASES from units.ts (a backend test keeps the two in step).
--   2. A value that is not a known spelling of any unit ("4ft", an empty
--      unit) is left exactly as it is. Nothing is lost: the catalogue lists
--      those items for the super admin to fix.
--   3. A Supplier Listing gains its Pack Quantity: how many Base Units one
--      selling unit holds (one drum = 100 metres). Empty means the conversion
--      is not known.
--
-- Only Master Catalogue items (company_id NULL) are touched. A company's
-- private materials are not normalised (ADR-0021) and keep their units as
-- typed. `updated_at` is left alone: a respelled unit is not an edit.

CREATE TEMPORARY TABLE "_unit_spellings" (
  "spelling" TEXT PRIMARY KEY,
  "code" TEXT NOT NULL
);

INSERT INTO "_unit_spellings" ("spelling", "code") VALUES
    ('ea', 'ea'), ('pair', 'pair'), ('set', 'set'), ('kit', 'kit'), ('m', 'm'),
    ('mm', 'mm'), ('cm', 'cm'), ('ft', 'ft'), ('m2', 'm2'), ('m3', 'm3'), ('l', 'l'),
    ('ml', 'ml'), ('gal', 'gal'), ('kg', 'kg'), ('g', 'g'), ('t', 't'),
    ('pack', 'pack'), ('box', 'box'), ('carton', 'carton'), ('bag', 'bag'),
    ('roll', 'roll'), ('reel', 'reel'), ('drum', 'drum'), ('coil', 'coil'),
    ('length', 'length'), ('sheet', 'sheet'), ('strip', 'strip'), ('card', 'card'),
    ('jar', 'jar'), ('can', 'can'), ('pail', 'pail'), ('tube', 'tube'),
    ('bottle', 'bottle'), ('bundle', 'bundle'), ('pallet', 'pallet'),
    ('block', 'block'), ('each', 'ea'), ('pc', 'ea'), ('pcs', 'ea'), ('piece', 'ea'),
    ('pieces', 'ea'), ('unit', 'ea'), ('units', 'ea'), ('no', 'ea'), ('nos', 'ea'),
    ('item', 'ea'), ('items', 'ea'), ('pairs', 'pair'), ('pr', 'pair'), ('prs', 'pair'),
    ('sets', 'set'), ('kits', 'kit'), ('mtr', 'm'), ('mtrs', 'm'), ('meter', 'm'),
    ('meters', 'm'), ('metre', 'm'), ('metres', 'm'), ('lm', 'm'), ('lin m', 'm'),
    ('lin.m', 'm'), ('millimetre', 'mm'), ('millimetres', 'mm'), ('millimeter', 'mm'),
    ('millimeters', 'mm'), ('centimetre', 'cm'), ('centimetres', 'cm'),
    ('centimeter', 'cm'), ('centimeters', 'cm'), ('foot', 'ft'), ('feet', 'ft'),
    ('sqm', 'm2'), ('sq.m', 'm2'), ('sq m', 'm2'), ('m²', 'm2'), ('cbm', 'm3'),
    ('cu.m', 'm3'), ('cu m', 'm3'), ('m³', 'm3'), ('lt', 'l'), ('ltr', 'l'),
    ('ltrs', 'l'), ('litre', 'l'), ('litres', 'l'), ('liter', 'l'), ('liters', 'l'),
    ('mls', 'ml'), ('millilitre', 'ml'), ('millilitres', 'ml'), ('milliliter', 'ml'),
    ('milliliters', 'ml'), ('gallon', 'gal'), ('gallons', 'gal'), ('kgs', 'kg'),
    ('kilo', 'kg'), ('kilos', 'kg'), ('kilogram', 'kg'), ('kilograms', 'kg'),
    ('gm', 'g'), ('gms', 'g'), ('gram', 'g'), ('grams', 'g'), ('ton', 't'),
    ('tons', 't'), ('tonne', 't'), ('tonnes', 't'), ('packs', 'pack'), ('pk', 'pack'),
    ('pkt', 'pack'), ('pkts', 'pack'), ('packet', 'pack'), ('packets', 'pack'),
    ('boxes', 'box'), ('bx', 'box'), ('cartons', 'carton'), ('ctn', 'carton'),
    ('ctns', 'carton'), ('bags', 'bag'), ('rolls', 'roll'), ('rl', 'roll'),
    ('reels', 'reel'), ('drums', 'drum'), ('coils', 'coil'), ('lengths', 'length'),
    ('len', 'length'), ('lgth', 'length'), ('sheets', 'sheet'), ('sht', 'sheet'),
    ('strips', 'strip'), ('cards', 'card'), ('jars', 'jar'), ('cans', 'can'),
    ('pails', 'pail'), ('tubes', 'tube'), ('bottles', 'bottle'), ('btl', 'bottle'),
    ('bundles', 'bundle'), ('bdl', 'bundle'), ('pallets', 'pallet'), ('plt', 'pallet'),
    ('blocks', 'block');

UPDATE "materials" m
SET "uom" = s."code"
FROM "_unit_spellings" s
WHERE m."company_id" IS NULL
  AND s."spelling" = regexp_replace(
        regexp_replace(lower(btrim(m."uom", E' \t\n\r')), '\s+', ' ', 'g'),
        '\.$', '')
  AND m."uom" IS DISTINCT FROM s."code";

UPDATE "supplier_listings" l
SET "selling_unit" = s."code"
FROM "_unit_spellings" s
WHERE l."selling_unit" IS NOT NULL
  AND s."spelling" = regexp_replace(
        regexp_replace(lower(btrim(l."selling_unit", E' \t\n\r')), '\s+', ' ', 'g'),
        '\.$', '')
  AND l."selling_unit" IS DISTINCT FROM s."code";

DROP TABLE "_unit_spellings";

ALTER TABLE "supplier_listings"
  ADD COLUMN "pack_quantity" DECIMAL(18, 4);

ALTER TABLE "supplier_listings"
  ADD CONSTRAINT "supplier_listings_pack_quantity_positive"
  CHECK ("pack_quantity" IS NULL OR "pack_quantity" > 0);
