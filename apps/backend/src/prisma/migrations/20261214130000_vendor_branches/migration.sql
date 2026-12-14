-- FOR-417: Vendor Branches (ADR-0022).
--
-- A branch is a trading location of a vendor, with its own code, address,
-- contacts and payment details. It hangs off company_vendor_assignments, the
-- contractor's relationship with the vendor, so each contractor keeps its own
-- branches and no other company can read them.
--
-- Additive only. A vendor with no branches is unchanged.

ALTER TYPE "AuditAction" ADD VALUE 'VENDOR_BRANCH_CREATED';
ALTER TYPE "AuditAction" ADD VALUE 'VENDOR_BRANCH_UPDATED';
ALTER TYPE "AuditAction" ADD VALUE 'VENDOR_BRANCH_DELETED';

CREATE TABLE "vendor_branches" (
    "id" TEXT NOT NULL,
    "assignment_id" TEXT NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "address" TEXT NOT NULL,
    "region" VARCHAR(100),
    "bank_account_name" VARCHAR(255),
    "bank_bsb" VARCHAR(20),
    "bank_account_number" VARCHAR(50),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "vendor_branches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "vendor_branch_contacts" (
    "branch_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendor_branch_contacts_pkey" PRIMARY KEY ("branch_id", "user_id")
);

CREATE UNIQUE INDEX "idx_vendor_branches_assignment_code" ON "vendor_branches"("assignment_id", "code");
CREATE INDEX "idx_vendor_branches_assignment" ON "vendor_branches"("assignment_id");
CREATE INDEX "idx_vendor_branch_contacts_user" ON "vendor_branch_contacts"("user_id");

ALTER TABLE "vendor_branches"
  ADD CONSTRAINT "vendor_branches_assignment_id_fkey"
  FOREIGN KEY ("assignment_id") REFERENCES "company_vendor_assignments"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "vendor_branch_contacts"
  ADD CONSTRAINT "vendor_branch_contacts_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "vendor_branches"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "vendor_branch_contacts"
  ADD CONSTRAINT "vendor_branch_contacts_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
