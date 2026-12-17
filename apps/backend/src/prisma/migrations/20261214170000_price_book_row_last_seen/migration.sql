-- FOR-421: which import's file last mentioned a Price Book row.
--
-- last_import_id is the import that last WROTE the row. A row the file repeats
-- unchanged is not written, so it could not tell "in the latest file" from
-- "missing from it". last_seen_import_id is set on every row a file names,
-- changed or not.
--
-- Additive only. Existing rows start from the import that last wrote them: the
-- closest record there is. The next import of the file puts it right.

ALTER TABLE "price_book_rows" ADD COLUMN "last_seen_import_id" TEXT;

UPDATE "price_book_rows" SET "last_seen_import_id" = "last_import_id";

CREATE INDEX "idx_price_book_rows_last_seen_import" ON "price_book_rows"("last_seen_import_id");

ALTER TABLE "price_book_rows"
  ADD CONSTRAINT "price_book_rows_last_seen_import_id_fkey"
  FOREIGN KEY ("last_seen_import_id") REFERENCES "price_book_imports"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
