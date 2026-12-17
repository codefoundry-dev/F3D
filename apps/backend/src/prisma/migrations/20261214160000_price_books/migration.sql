-- FOR-420: Price Books.
--
-- A Price Book is one company's prices from one vendor, and from one branch
-- where the vendor has them. It is private to the importing company. Each row
-- is keyed by the supplier's code; its Catalogue Item is found at read time
-- through the vendor's Supplier Listing with that code.
--
-- Additive only.

CREATE TABLE "price_books" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "vendor_id" TEXT NOT NULL,
    "branch_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "price_books_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "price_book_imports" (
    "id" TEXT NOT NULL,
    "price_book_id" TEXT NOT NULL,
    "file_name" VARCHAR(255),
    "row_count" INTEGER NOT NULL,
    "matched_count" INTEGER NOT NULL,
    "unmatched_count" INTEGER NOT NULL,
    "created_count" INTEGER NOT NULL,
    "updated_count" INTEGER NOT NULL,
    "unchanged_count" INTEGER NOT NULL,
    "skipped_count" INTEGER NOT NULL,
    "unit_not_recognised_count" INTEGER NOT NULL,
    "skipped_rows" JSONB NOT NULL,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_book_imports_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "price_book_rows" (
    "id" TEXT NOT NULL,
    "price_book_id" TEXT NOT NULL,
    "supplier_code" VARCHAR(100) NOT NULL,
    "price" DECIMAL(18,4) NOT NULL,
    "unit" VARCHAR(50),
    "last_import_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "price_book_rows_pkey" PRIMARY KEY ("id")
);

-- One book per company × vendor × branch. NULLs are distinct in a plain unique
-- index, so the vendor-wide book (no branch) gets its own partial index.
CREATE UNIQUE INDEX "idx_price_books_company_vendor_branch"
  ON "price_books"("company_id", "vendor_id", "branch_id") WHERE "branch_id" IS NOT NULL;
CREATE UNIQUE INDEX "idx_price_books_company_vendor_no_branch"
  ON "price_books"("company_id", "vendor_id") WHERE "branch_id" IS NULL;
CREATE INDEX "idx_price_books_company" ON "price_books"("company_id");
CREATE INDEX "idx_price_books_branch" ON "price_books"("branch_id");

CREATE UNIQUE INDEX "idx_price_book_rows_book_code" ON "price_book_rows"("price_book_id", "supplier_code");
CREATE INDEX "idx_price_book_rows_last_import" ON "price_book_rows"("last_import_id");
CREATE INDEX "idx_price_book_imports_book_created" ON "price_book_imports"("price_book_id", "created_at");

ALTER TABLE "price_books"
  ADD CONSTRAINT "price_books_company_id_fkey"
  FOREIGN KEY ("company_id") REFERENCES "companies"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "price_books"
  ADD CONSTRAINT "price_books_vendor_id_fkey"
  FOREIGN KEY ("vendor_id") REFERENCES "companies"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "price_books"
  ADD CONSTRAINT "price_books_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "price_book_imports"
  ADD CONSTRAINT "price_book_imports_price_book_id_fkey"
  FOREIGN KEY ("price_book_id") REFERENCES "price_books"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "price_book_imports"
  ADD CONSTRAINT "price_book_imports_created_by_id_fkey"
  FOREIGN KEY ("created_by_id") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "price_book_rows"
  ADD CONSTRAINT "price_book_rows_price_book_id_fkey"
  FOREIGN KEY ("price_book_id") REFERENCES "price_books"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "price_book_rows"
  ADD CONSTRAINT "price_book_rows_last_import_id_fkey"
  FOREIGN KEY ("last_import_id") REFERENCES "price_book_imports"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
