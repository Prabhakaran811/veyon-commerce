CREATE TYPE "ShoppingList" AS ENUM ('CART', 'SAVED', 'WISHLIST');

CREATE TABLE "ShoppingItem" (
  "customerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "productId" UUID NOT NULL REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "list" "ShoppingList" NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1 CHECK ("quantity" BETWEEN 1 AND 1000000),
  "selected" BOOLEAN NOT NULL DEFAULT true,
  "lastPrice" DECIMAL(16,2),
  "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("customerId", "productId", "list")
);
CREATE INDEX "ShoppingItem_list_productId_idx" ON "ShoppingItem"("list", "productId");
CREATE TABLE "ShoppingMerge" (
  "customerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "token" UUID NOT NULL,
  "notices" TEXT[] NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("customerId", "token")
);
ALTER TABLE "ShoppingItem" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ShoppingMerge" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "ShoppingItem", "ShoppingMerge" FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE "ShoppingItem", "ShoppingMerge" FROM %I', api_role);
    END IF;
  END LOOP;
END;
$$;
