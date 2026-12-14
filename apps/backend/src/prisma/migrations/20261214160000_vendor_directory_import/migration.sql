-- FOR-419: supplier directory import.
--
-- One audit entry is written per import, with the counts of what it created.
-- The import itself needs no new table: it writes vendors, the company's own
-- branches (FOR-417) and contact-only reps (FOR-272).
--
-- Additive only.

ALTER TYPE "AuditAction" ADD VALUE 'VENDOR_DIRECTORY_IMPORTED';
