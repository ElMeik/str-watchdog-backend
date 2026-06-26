-- AlterTable
ALTER TABLE "CheckRun" ADD COLUMN "orgoVmId" TEXT;

-- CreateIndex
CREATE INDEX "CheckRun_status_orgoVmId_idx" ON "CheckRun"("status", "orgoVmId");
