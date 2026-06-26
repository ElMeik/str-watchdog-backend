-- DropForeignKey
ALTER TABLE "Property" DROP CONSTRAINT "Property_customerId_fkey";
ALTER TABLE "PlatformListing" DROP CONSTRAINT "PlatformListing_propertyId_fkey";
ALTER TABLE "CheckRun" DROP CONSTRAINT "CheckRun_customerId_fkey";
ALTER TABLE "CheckResult" DROP CONSTRAINT "CheckResult_runId_fkey";
ALTER TABLE "CheckResult" DROP CONSTRAINT "CheckResult_propertyId_fkey";
ALTER TABLE "CheckResult" DROP CONSTRAINT "CheckResult_platformListingId_fkey";
ALTER TABLE "Notification" DROP CONSTRAINT "Notification_customerId_fkey";
ALTER TABLE "Notification" DROP CONSTRAINT "Notification_runId_fkey";

-- AddForeignKey (with ON DELETE CASCADE so Customer hard-delete cascades through the full tree)
ALTER TABLE "Property" ADD CONSTRAINT "Property_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PlatformListing" ADD CONSTRAINT "PlatformListing_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CheckRun" ADD CONSTRAINT "CheckRun_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CheckResult" ADD CONSTRAINT "CheckResult_runId_fkey" FOREIGN KEY ("runId") REFERENCES "CheckRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CheckResult" ADD CONSTRAINT "CheckResult_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CheckResult" ADD CONSTRAINT "CheckResult_platformListingId_fkey" FOREIGN KEY ("platformListingId") REFERENCES "PlatformListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_runId_fkey" FOREIGN KEY ("runId") REFERENCES "CheckRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
