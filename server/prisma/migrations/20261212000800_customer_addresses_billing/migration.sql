-- CreateEnum
CREATE TYPE "AddressType" AS ENUM ('HOME', 'OFFICE', 'FACTORY', 'WAREHOUSE', 'OTHER');

-- CreateEnum
CREATE TYPE "GstRegistration" AS ENUM ('REGISTERED', 'UNREGISTERED');

-- CreateEnum
CREATE TYPE "PurchaseType" AS ENUM ('INDIVIDUAL', 'BUSINESS');

-- CreateTable
CREATE TABLE "CustomerAddress" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "fullName" TEXT NOT NULL,
    "mobile" TEXT NOT NULL,
    "alternateMobile" TEXT,
    "company" TEXT,
    "label" TEXT,
    "type" "AddressType" NOT NULL,
    "line1" TEXT NOT NULL,
    "line2" TEXT NOT NULL,
    "locality" TEXT NOT NULL,
    "landmark" TEXT,
    "city" TEXT NOT NULL,
    "district" TEXT,
    "stateCode" TEXT NOT NULL,
    "pinCode" TEXT NOT NULL,
    "countryCode" TEXT NOT NULL DEFAULT 'IN',
    "instructions" TEXT,
    "defaultDelivery" BOOLEAN NOT NULL DEFAULT false,
    "defaultBilling" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerAddress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessBillingProfile" (
    "id" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "profileName" TEXT NOT NULL,
    "companyName" TEXT NOT NULL,
    "tradeName" TEXT,
    "gstRegistration" "GstRegistration" NOT NULL,
    "gstin" TEXT,
    "gstStateCode" TEXT,
    "website" TEXT,
    "contactName" TEXT NOT NULL,
    "designation" TEXT,
    "billingEmail" TEXT NOT NULL,
    "accountsEmail" TEXT,
    "mobile" TEXT NOT NULL,
    "alternateMobile" TEXT,
    "registeredAddress" JSONB NOT NULL,
    "billingStateCode" TEXT NOT NULL,
    "savedAddressId" UUID,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessBillingProfile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerAddress_customerId_createdAt_idx" ON "CustomerAddress"("customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerAddress_customerId_id_key" ON "CustomerAddress"("customerId", "id");

-- CreateIndex
CREATE INDEX "BusinessBillingProfile_customerId_createdAt_idx" ON "BusinessBillingProfile"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "BusinessBillingProfile_customerId_savedAddressId_idx" ON "BusinessBillingProfile"("customerId", "savedAddressId");

-- AddForeignKey
ALTER TABLE "CustomerAddress" ADD CONSTRAINT "CustomerAddress_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessBillingProfile" ADD CONSTRAINT "BusinessBillingProfile_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessBillingProfile" ADD CONSTRAINT "BusinessBillingProfile_customerId_savedAddressId_fkey" FOREIGN KEY ("customerId", "savedAddressId") REFERENCES "CustomerAddress"("customerId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

CREATE UNIQUE INDEX "CustomerAddress_one_default_delivery" ON "CustomerAddress"("customerId") WHERE "defaultDelivery";
CREATE UNIQUE INDEX "CustomerAddress_one_default_billing" ON "CustomerAddress"("customerId") WHERE "defaultBilling";
CREATE UNIQUE INDEX "BusinessBillingProfile_one_default" ON "BusinessBillingProfile"("customerId") WHERE "isDefault";
ALTER TABLE "CustomerAddress" ADD CONSTRAINT "CustomerAddress_indian_contact"
  CHECK ("countryCode" = 'IN' AND "pinCode" ~ '^[1-9][0-9]{5}$' AND "mobile" ~ '^\+91[6-9][0-9]{9}$');
ALTER TABLE "BusinessBillingProfile" ADD CONSTRAINT "BusinessBillingProfile_address_scope"
  CHECK (COALESCE("registeredAddress"->>'countryCode' = 'IN' AND "registeredAddress"->>'stateCode' = "billingStateCode", false));
ALTER TABLE "BusinessBillingProfile" ADD CONSTRAINT "BusinessBillingProfile_gst_scope"
  CHECK (("gstRegistration" = 'UNREGISTERED' AND "gstin" IS NULL AND "gstStateCode" IS NULL)
    OR ("gstRegistration" = 'REGISTERED' AND "gstin" IS NOT NULL AND "gstStateCode" IS NOT NULL
      AND length("gstin") = 15 AND left("gstin", 2) = "gstStateCode" AND "gstStateCode" = "billingStateCode"));

ALTER TABLE "CustomerAddress" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "BusinessBillingProfile" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "CustomerAddress", "BusinessBillingProfile" FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE "CustomerAddress", "BusinessBillingProfile" FROM %I', api_role);
    END IF;
  END LOOP;
END;
$$;
