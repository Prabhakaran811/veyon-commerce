-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('PENDING_PAYMENT', 'PLACED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "OrderPaymentStatus" AS ENUM ('PENDING', 'PENDING_COLLECTION', 'PAID');

-- CreateEnum
CREATE TYPE "OrderFulfillment" AS ENUM ('UNFULFILLED', 'ALLOCATED', 'CANCELLED');

-- AlterEnum
ALTER TYPE "CheckoutStatus" ADD VALUE 'CONSUMED';

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "allocated" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "backordered" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "reserved" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "Order" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "customerId" UUID NOT NULL,
    "checkoutId" UUID NOT NULL,
    "status" "OrderStatus" NOT NULL,
    "paymentStatus" "OrderPaymentStatus" NOT NULL,
    "fulfillment" "OrderFulfillment" NOT NULL,
    "paymentMethod" TEXT NOT NULL,
    "source" "CheckoutSource" NOT NULL,
    "purchaseType" "PurchaseType" NOT NULL,
    "payable" DECIMAL(22,2) NOT NULL,
    "paid" DECIMAL(22,2) NOT NULL DEFAULT 0,
    "snapshot" JSONB NOT NULL,
    "paymentDue" TIMESTAMP(3),
    "placedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "held" INTEGER NOT NULL,
    "backordered" INTEGER NOT NULL,
    "holdStatus" TEXT,
    "expiresAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),
    "convertedAt" TIMESTAMP(3),
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderRequest" (
    "customerId" UUID NOT NULL,
    "key" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "orderId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderRequest_pkey" PRIMARY KEY ("customerId","key")
);

-- CreateTable
CREATE TABLE "OrderEvent" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "previous" "OrderStatus",
    "status" "OrderStatus" NOT NULL,
    "reason" TEXT NOT NULL,
    "actor" UUID,
    "actorType" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderSequence" (
    "year" INTEGER NOT NULL,
    "value" INTEGER NOT NULL,

    CONSTRAINT "OrderSequence_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "InventoryMovement" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "orderId" UUID,
    "type" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "reference" TEXT,
    "remarks" TEXT,
    "actor" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Order_number_key" ON "Order"("number");

-- CreateIndex
CREATE UNIQUE INDEX "Order_checkoutId_key" ON "Order"("checkoutId");

-- CreateIndex
CREATE INDEX "Order_customerId_placedAt_idx" ON "Order"("customerId", "placedAt");

-- CreateIndex
CREATE INDEX "Order_status_paymentStatus_paymentDue_idx" ON "Order"("status", "paymentStatus", "paymentDue");

-- CreateIndex
CREATE INDEX "OrderItem_holdStatus_expiresAt_idx" ON "OrderItem"("holdStatus", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "OrderItem_orderId_productId_key" ON "OrderItem"("orderId", "productId");

-- CreateIndex
CREATE INDEX "OrderEvent_orderId_createdAt_idx" ON "OrderEvent"("orderId", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryMovement_productId_createdAt_idx" ON "InventoryMovement"("productId", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryMovement_type_createdAt_idx" ON "InventoryMovement"("type", "createdAt");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_checkoutId_fkey" FOREIGN KEY ("checkoutId") REFERENCES "CheckoutSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderRequest" ADD CONSTRAINT "OrderRequest_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderEvent" ADD CONSTRAINT "OrderEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Product" ADD CONSTRAINT "Product_inventory_balances" CHECK (
  reserved >= 0 AND allocated >= 0 AND backordered >= 0 AND quantity >= 0
  AND ("trackStock" OR (reserved = 0 AND allocated = 0 AND backordered = 0))
);
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_inventory_bounds" CHECK (
  quantity > 0 AND held >= 0 AND backordered >= 0 AND held + backordered <= quantity
  AND ("holdStatus" IS NULL OR "holdStatus" IN ('ACTIVE','CONVERTED','RELEASED','EXPIRED'))
);
ALTER TABLE "Order" ADD CONSTRAINT "Order_nonnegative_amounts" CHECK (payable >= 0 AND paid >= 0 AND paid <= payable);

CREATE FUNCTION veyon_inventory_snapshot(p "Product") RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_build_object('available', p.quantity, 'reserved', p.reserved, 'allocated', p.allocated,
    'backordered', p.backordered, 'onHand', p.quantity::bigint + p.reserved + p.allocated,
    'lowStock', p."lowStock", 'trackStock', p."trackStock", 'allowBackorder', p."allowBackorder")
$$;
INSERT INTO "InventoryMovement" (id, "productId", type, quantity, before, after, reason, actor)
SELECT gen_random_uuid(), p.id, 'OPENING_STOCK', p.quantity,
  veyon_inventory_snapshot(p) || '{"onHand":0,"available":0}'::jsonb,
  veyon_inventory_snapshot(p), 'Existing stock at migration', p."updatedById"
FROM "Product" p WHERE p."trackStock" AND p.quantity > 0;

CREATE FUNCTION veyon_inventory_audit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  metadata jsonb := coalesce(nullif(current_setting('veyon.stock_event',true),''),'{}')::jsonb;
  prior jsonb;
  delta integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT NEW."trackStock" OR NEW.quantity = 0 THEN RETURN NEW; END IF;
    prior := veyon_inventory_snapshot(NEW) || '{"onHand":0,"available":0}'::jsonb;
    delta := NEW.quantity;
  ELSE
    prior := veyon_inventory_snapshot(OLD);
    IF prior = veyon_inventory_snapshot(NEW) THEN RETURN NEW; END IF;
    delta := abs(NEW.quantity - OLD.quantity);
  END IF;
  INSERT INTO "InventoryMovement" (id, "productId", "orderId", type, quantity, before, after, reason, reference, remarks, actor)
    VALUES (gen_random_uuid(), NEW.id, (metadata->>'orderId')::uuid,
      coalesce(metadata->>'type', CASE WHEN TG_OP='INSERT' THEN 'OPENING_STOCK' ELSE 'STOCK_ADJUSTMENT' END),
      coalesce((metadata->>'quantity')::integer,delta), prior, veyon_inventory_snapshot(NEW),
      coalesce(metadata->>'reason','Product inventory configuration updated'), metadata->>'reference', metadata->>'remarks',
      CASE WHEN metadata ? 'actor' THEN (metadata->>'actor')::uuid ELSE NEW."updatedById" END);
  RETURN NEW;
END $$;
CREATE TRIGGER veyon_product_inventory_audit AFTER INSERT OR UPDATE ON "Product"
FOR EACH ROW EXECUTE FUNCTION veyon_inventory_audit();

DO $$
DECLARE tab text;
DECLARE api_role text;
BEGIN
  FOREACH tab IN ARRAY ARRAY['Order','OrderItem','OrderEvent','OrderRequest','OrderSequence','InventoryMovement'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',tab);
    EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',tab);
    FOREACH api_role IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
        EXECUTE format('REVOKE ALL ON %I FROM %I',tab,api_role);
      END IF;
    END LOOP;
  END LOOP;
END $$;
