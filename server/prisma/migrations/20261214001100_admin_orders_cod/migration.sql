-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "OrderStatus" ADD VALUE 'CONFIRMED';
ALTER TYPE "OrderStatus" ADD VALUE 'PROCESSING';
ALTER TYPE "OrderStatus" ADD VALUE 'COMPLETED';
ALTER TYPE "OrderStatus" ADD VALUE 'REJECTED';

-- AlterEnum
ALTER TYPE "OrderPaymentStatus" ADD VALUE 'PARTIALLY_PAID';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "OrderFulfillment" ADD VALUE 'PACKING';
ALTER TYPE "OrderFulfillment" ADD VALUE 'PACKED';
ALTER TYPE "OrderFulfillment" ADD VALUE 'SHIPPED';
ALTER TYPE "OrderFulfillment" ADD VALUE 'OUT_FOR_DELIVERY';
ALTER TYPE "OrderFulfillment" ADD VALUE 'DELIVERED';
ALTER TYPE "OrderFulfillment" ADD VALUE 'DELIVERY_FAILED';
ALTER TYPE "OrderFulfillment" ADD VALUE 'RETURN_TO_ORIGIN';
ALTER TYPE "OrderFulfillment" ADD VALUE 'RETURNED';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "operations" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "OrderEvent" ADD COLUMN     "customerVisible" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "OrderAdminAction" (
    "orderId" UUID NOT NULL,
    "key" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "actor" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderAdminAction_pkey" PRIMARY KEY ("orderId","key")
);

-- CreateTable
CREATE TABLE "CodCollection" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "amount" DECIMAL(22,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RECORDED',
    "details" JSONB NOT NULL,
    "recordedBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedBy" UUID,
    "resolvedAt" TIMESTAMP(3),
    "resolution" TEXT,

    CONSTRAINT "CodCollection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CodSettlement" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "gross" DECIMAL(22,2) NOT NULL,
    "deductions" DECIMAL(22,2) NOT NULL,
    "net" DECIMAL(22,2) NOT NULL,
    "details" JSONB NOT NULL,
    "recordedBy" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "verifiedBy" UUID,
    "verifiedAt" TIMESTAMP(3),

    CONSTRAINT "CodSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CodSettlementItem" (
    "settlementId" UUID NOT NULL,
    "collectionId" UUID NOT NULL,
    "gross" DECIMAL(22,2) NOT NULL,
    "deductions" DECIMAL(22,2) NOT NULL,

    CONSTRAINT "CodSettlementItem_pkey" PRIMARY KEY ("settlementId","collectionId")
);

-- CreateIndex
CREATE INDEX "OrderAdminAction_orderId_createdAt_idx" ON "OrderAdminAction"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "CodCollection_orderId_status_idx" ON "CodCollection"("orderId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CodCollection_provider_reference_key" ON "CodCollection"("provider", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "CodSettlement_provider_reference_key" ON "CodSettlement"("provider", "reference");

-- CreateIndex
CREATE INDEX "CodSettlementItem_collectionId_idx" ON "CodSettlementItem"("collectionId");

-- AddForeignKey
ALTER TABLE "OrderAdminAction" ADD CONSTRAINT "OrderAdminAction_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodCollection" ADD CONSTRAINT "CodCollection_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodSettlementItem" ADD CONSTRAINT "CodSettlementItem_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "CodSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CodSettlementItem" ADD CONSTRAINT "CodSettlementItem_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "CodCollection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CodCollection" ADD CHECK (amount > 0);
ALTER TABLE "CodSettlement" ADD CHECK (gross > 0 AND deductions >= 0 AND net >= 0 AND net = gross - deductions);
ALTER TABLE "CodSettlementItem" ADD CHECK (gross > 0 AND deductions >= 0 AND deductions <= gross);
DO $$
DECLARE t text;
DECLARE role_name text;
BEGIN
 FOREACH t IN ARRAY ARRAY['OrderAdminAction','CodCollection','CodSettlement','CodSettlementItem'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',t);
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
    EXECUTE format('REVOKE ALL ON %I FROM %I',t,role_name);
   END IF;
  END LOOP;
 END LOOP;
END $$;
