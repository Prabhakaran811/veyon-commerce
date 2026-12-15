CREATE TABLE "CartAddition" (
  "productId" UUID NOT NULL PRIMARY KEY REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "count" INTEGER NOT NULL DEFAULT 0 CHECK ("count" >= 0)
);
CREATE INDEX "CartAddition_count_idx" ON "CartAddition"("count");
ALTER TABLE "CartAddition" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "CartAddition" FROM PUBLIC;
DO $$
DECLARE api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE "CartAddition" FROM %I', api_role);
    END IF;
  END LOOP;
END;
$$;
