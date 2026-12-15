-- CreateEnum
CREATE TYPE "ProductStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ProductCondition" AS ENUM ('NEW', 'REFURBISHED');

-- CreateEnum
CREATE TYPE "ProductAvailability" AS ENUM ('IN_STOCK', 'LIMITED_STOCK', 'OUT_OF_STOCK', 'BACKORDER', 'ON_REQUEST');

-- CreateEnum
CREATE TYPE "ProductUnit" AS ENUM ('PIECE', 'BOX', 'METER', 'SET', 'PACK');

-- CreateEnum
CREATE TYPE "ProductDocumentType" AS ENUM ('DATASHEET', 'USER_MANUAL', 'INSTALLATION_GUIDE', 'WIRING_DIAGRAM', 'BROCHURE', 'TECHNICAL_DRAWING', 'OTHER');

-- CreateEnum
CREATE TYPE "SpecificationType" AS ENUM ('TEXT', 'NUMBER', 'BOOLEAN', 'OPTION');

-- CreateTable
CREATE TABLE "Product" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "mpn" TEXT,
    "mpnKey" TEXT,
    "model" TEXT,
    "series" TEXT,
    "country" TEXT,
    "condition" "ProductCondition" NOT NULL DEFAULT 'NEW',
    "shortDescription" TEXT,
    "description" TEXT,
    "brandId" UUID,
    "subcategoryId" UUID,
    "mrp" DECIMAL(14,2),
    "sellingPrice" DECIMAL(14,2),
    "offerEnabled" BOOLEAN NOT NULL DEFAULT false,
    "offerPrice" DECIMAL(14,2),
    "offerStart" TIMESTAMP(3),
    "offerEnd" TIMESTAMP(3),
    "gstRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "hsn" TEXT,
    "priceIncludesGst" BOOLEAN NOT NULL DEFAULT true,
    "rfqOnly" BOOLEAN NOT NULL DEFAULT false,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "lowStock" INTEGER NOT NULL DEFAULT 5,
    "minOrder" INTEGER NOT NULL DEFAULT 1,
    "maxOrder" INTEGER,
    "increment" INTEGER NOT NULL DEFAULT 1,
    "unit" "ProductUnit" NOT NULL DEFAULT 'PIECE',
    "trackStock" BOOLEAN NOT NULL DEFAULT true,
    "allowBackorder" BOOLEAN NOT NULL DEFAULT false,
    "dispatch" TEXT,
    "availability" "ProductAvailability" NOT NULL DEFAULT 'ON_REQUEST',
    "weight" DECIMAL(12,3),
    "packageWeight" DECIMAL(12,3),
    "weightUnit" TEXT,
    "length" DECIMAL(12,3),
    "width" DECIMAL(12,3),
    "height" DECIMAL(12,3),
    "dimensionUnit" TEXT,
    "warrantyDuration" TEXT,
    "warrantyType" TEXT,
    "warrantyDescription" TEXT,
    "packageContents" TEXT,
    "returnEligible" BOOLEAN NOT NULL DEFAULT false,
    "returnPolicy" TEXT,
    "status" "ProductStatus" NOT NULL DEFAULT 'DRAFT',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "newArrival" BOOLEAN NOT NULL DEFAULT false,
    "bestSeller" BOOLEAN NOT NULL DEFAULT false,
    "metaTitle" TEXT,
    "metaDescription" TEXT,
    "keywords" TEXT,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdById" UUID NOT NULL,
    "updatedById" UUID NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductImage" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "path" TEXT NOT NULL,
    "alt" TEXT NOT NULL DEFAULT '',
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,
    "primary" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ProductImage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductDocument" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "path" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" "ProductDocumentType" NOT NULL DEFAULT 'OTHER',
    "size" INTEGER NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "ProductDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductSpecification" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "group" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "type" "SpecificationType" NOT NULL,
    "value" TEXT NOT NULL,
    "valueKey" TEXT NOT NULL,
    "unit" TEXT,
    "filterable" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ProductSpecification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpecificationTemplate" (
    "id" UUID NOT NULL,
    "subcategoryId" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SpecificationTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SpecificationTemplateField" (
    "id" UUID NOT NULL,
    "templateId" UUID NOT NULL,
    "group" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "type" "SpecificationType" NOT NULL,
    "unit" TEXT,
    "options" TEXT[],
    "filterable" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SpecificationTemplateField_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Product_slug_key" ON "Product"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Product_sku_key" ON "Product"("sku");

-- CreateIndex
CREATE INDEX "Product_status_active_displayOrder_idx" ON "Product"("status", "active", "displayOrder");

-- CreateIndex
CREATE INDEX "Product_brandId_status_active_idx" ON "Product"("brandId", "status", "active");

-- CreateIndex
CREATE INDEX "Product_subcategoryId_status_active_idx" ON "Product"("subcategoryId", "status", "active");

-- CreateIndex
CREATE INDEX "Product_offerEnabled_offerEnd_idx" ON "Product"("offerEnabled", "offerEnd");

-- CreateIndex
CREATE UNIQUE INDEX "Product_brandId_mpnKey_key" ON "Product"("brandId", "mpnKey");

-- CreateIndex
CREATE UNIQUE INDEX "ProductImage_path_key" ON "ProductImage"("path");

-- CreateIndex
CREATE INDEX "ProductImage_productId_position_idx" ON "ProductImage"("productId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "ProductDocument_path_key" ON "ProductDocument"("path");

-- CreateIndex
CREATE INDEX "ProductDocument_productId_position_idx" ON "ProductDocument"("productId", "position");

-- CreateIndex
CREATE INDEX "ProductSpecification_key_valueKey_productId_idx" ON "ProductSpecification"("key", "valueKey", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "ProductSpecification_productId_key_key" ON "ProductSpecification"("productId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "SpecificationTemplate_subcategoryId_key" ON "SpecificationTemplate"("subcategoryId");

-- CreateIndex
CREATE UNIQUE INDEX "SpecificationTemplateField_templateId_key_key" ON "SpecificationTemplateField"("templateId", "key");

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_subcategoryId_fkey" FOREIGN KEY ("subcategoryId") REFERENCES "Subcategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductImage" ADD CONSTRAINT "ProductImage_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductDocument" ADD CONSTRAINT "ProductDocument_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductSpecification" ADD CONSTRAINT "ProductSpecification_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecificationTemplate" ADD CONSTRAINT "SpecificationTemplate_subcategoryId_fkey" FOREIGN KEY ("subcategoryId") REFERENCES "Subcategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpecificationTemplateField" ADD CONSTRAINT "SpecificationTemplateField_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "SpecificationTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Product" ADD CONSTRAINT "Product_valid_amounts" CHECK (
  ("mrp" IS NULL OR "mrp" >= 0)
  AND ("sellingPrice" IS NULL OR "sellingPrice" >= 0)
  AND ("offerPrice" IS NULL OR "offerPrice" >= 0)
  AND ("sellingPrice" IS NULL OR "mrp" IS NULL OR "sellingPrice" <= "mrp")
  AND ("offerPrice" IS NULL OR "sellingPrice" IS NULL OR "offerPrice" < "sellingPrice")
  AND ("offerStart" IS NULL OR "offerEnd" IS NULL OR "offerEnd" > "offerStart")
  AND "gstRate" BETWEEN 0 AND 100
);
ALTER TABLE "Product" ADD CONSTRAINT "Product_valid_quantities" CHECK (
  "quantity" >= 0 AND "lowStock" >= 0 AND "minOrder" >= 1 AND "increment" >= 1
  AND ("maxOrder" IS NULL OR "maxOrder" >= "minOrder")
);
ALTER TABLE "Product" ADD CONSTRAINT "Product_publish_requirements" CHECK (
  "status" <> 'PUBLISHED' OR (
    "brandId" IS NOT NULL AND "subcategoryId" IS NOT NULL AND "mpnKey" IS NOT NULL
    AND ("rfqOnly" OR ("mrp" IS NOT NULL AND "sellingPrice" IS NOT NULL
      AND (NOT "offerEnabled" OR ("offerPrice" IS NOT NULL AND "offerStart" IS NOT NULL AND "offerEnd" IS NOT NULL)))))
);
CREATE UNIQUE INDEX "ProductImage_one_primary" ON "ProductImage"("productId") WHERE "primary";
CREATE INDEX "Product_search_words" ON "Product" USING GIN
  (to_tsvector('simple'::regconfig, "name" || ' ' || "sku" || ' ' || coalesce("mpn", '') || ' ' || coalesce("model", '') || ' ' || coalesce("keywords", '')));

ALTER TABLE "Product" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductImage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductDocument" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProductSpecification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SpecificationTemplate" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SpecificationTemplateField" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "Product", "ProductImage", "ProductDocument", "ProductSpecification", "SpecificationTemplate", "SpecificationTemplateField" FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE "Product", "ProductImage", "ProductDocument", "ProductSpecification", "SpecificationTemplate", "SpecificationTemplateField" FROM %I', api_role);
    END IF;
  END LOOP;
END;
$$;

