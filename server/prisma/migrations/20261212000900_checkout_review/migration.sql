-- CreateEnum
CREATE TYPE "CheckoutSource" AS ENUM ('CART', 'BUY_NOW');

-- CreateEnum
CREATE TYPE "CheckoutStatus" AS ENUM ('ACTIVE', 'READY_FOR_ORDER', 'EXPIRED', 'CANCELLED');

-- CreateTable
CREATE TABLE "CheckoutSession" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "token" UUID NOT NULL,
    "source" "CheckoutSource" NOT NULL,
    "status" "CheckoutStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "details" JSONB NOT NULL,
    "pricing" JSONB,
    "reviewed" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CheckoutSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckoutItem" (
    "sessionId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "CheckoutItem_pkey" PRIMARY KEY ("sessionId","productId")
);

-- CreateTable
CREATE TABLE "CommerceSettings" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "settings" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "actorId" UUID NOT NULL,

    CONSTRAINT "CommerceSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CheckoutSession_customerId_status_expiresAt_idx" ON "CheckoutSession"("customerId", "status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "CheckoutSession_customerId_token_key" ON "CheckoutSession"("customerId", "token");

-- CreateIndex
CREATE INDEX "CheckoutItem_productId_idx" ON "CheckoutItem"("productId");

-- AddForeignKey
ALTER TABLE "CheckoutSession" ADD CONSTRAINT "CheckoutSession_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutItem" ADD CONSTRAINT "CheckoutItem_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "CheckoutSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckoutItem" ADD CONSTRAINT "CheckoutItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommerceSettings" ADD CONSTRAINT "CommerceSettings_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CheckoutItem" ADD CONSTRAINT "CheckoutItem_quantity_valid" CHECK ("quantity" BETWEEN 1 AND 1000000);
ALTER TABLE "CheckoutSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CheckoutItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CommerceSettings" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "CheckoutSession", "CheckoutItem", "CommerceSettings" FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON "CheckoutSession", "CheckoutItem", "CommerceSettings" FROM %I', api_role);
    END IF;
  END LOOP;
END;
$$;
