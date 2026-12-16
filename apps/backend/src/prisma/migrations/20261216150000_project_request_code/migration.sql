-- FOR-426: a QR code per project that opens a material request for it.
--
-- Additive only. Existing projects start without a code (NULL).

ALTER TABLE "projects" ADD COLUMN "request_code" VARCHAR(32),
ADD COLUMN "request_code_issued_at" TIMESTAMP(3);

CREATE UNIQUE INDEX "uq_projects_request_code" ON "projects"("request_code");
