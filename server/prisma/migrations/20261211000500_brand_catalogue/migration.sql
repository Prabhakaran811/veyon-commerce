CREATE TABLE "Brand" (
  "id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "nameKey" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "logoPath" TEXT,
  "bannerPath" TEXT,
  "shortDescription" TEXT,
  "description" TEXT,
  "websiteUrl" TEXT,
  "country" TEXT,
  "displayOrder" INTEGER NOT NULL DEFAULT 0,
  "featured" BOOLEAN NOT NULL DEFAULT false,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "metaTitle" TEXT,
  "metaDescription" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Brand_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Brand_nameKey_key" ON "Brand"("nameKey");
CREATE UNIQUE INDEX "Brand_slug_key" ON "Brand"("slug");
CREATE INDEX "Brand_active_displayOrder_nameKey_idx" ON "Brand"("active", "displayOrder", "nameKey");
CREATE INDEX "Brand_active_featured_displayOrder_nameKey_idx" ON "Brand"("active", "featured", "displayOrder", "nameKey");
ALTER TABLE "Brand" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "Brand" FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE "Brand" FROM %I', api_role);
    END IF;
  END LOOP;
END;
$$;
