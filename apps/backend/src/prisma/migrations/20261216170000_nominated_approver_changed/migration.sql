-- ── Change the Nominated Approver (FOR-427) ─────────────────────────────────
-- The creator of a document (or a company admin) can change who is asked to
-- approve it while it awaits approval.
--
--   AuditAction.NOMINATED_APPROVER_CHANGED       — the change, in the document's
--                                                  history (from, to, by, when).
--   NotificationType.APPROVAL_NO_LONGER_NEEDED   — tells the previous nominee
--                                                  they need not act.

-- AlterEnum: ADD VALUE cannot be repeated, hence the IF NOT EXISTS guard.
ALTER TYPE "AuditAction" ADD VALUE IF NOT EXISTS 'NOMINATED_APPROVER_CHANGED';
ALTER TYPE "NotificationType" ADD VALUE IF NOT EXISTS 'APPROVAL_NO_LONGER_NEEDED';
