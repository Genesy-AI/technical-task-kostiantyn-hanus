-- AlterTable
ALTER TABLE "lead" ADD COLUMN "companyWebsite" TEXT;
ALTER TABLE "lead" ADD COLUMN "phoneEnrichmentStatus" TEXT;
ALTER TABLE "lead" ADD COLUMN "phoneEnrichmentSteps" JSONB;

