CREATE TYPE "InvoiceDocumentType" AS ENUM ('B2B_TAX', 'B2C_TAX', 'BILL_OF_SUPPLY', 'COMMERCIAL');
CREATE TYPE "InvoicePdfStatus" AS ENUM ('PENDING', 'READY', 'FAILED');

CREATE TABLE "InvoiceSettings" (
    "id" TEXT PRIMARY KEY,
    "version" INTEGER NOT NULL DEFAULT 1,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "InvoiceSequence" (
    "financialYear" INTEGER PRIMARY KEY,
    "value" INTEGER NOT NULL CHECK ("value" BETWEEN 1 AND 999999)
);
CREATE TABLE "Invoice" (
    "id" UUID PRIMARY KEY,
    "orderId" UUID NOT NULL,
    "number" VARCHAR(16) NOT NULL,
    "financialYear" INTEGER NOT NULL,
    "sequence" INTEGER NOT NULL,
    "type" "InvoiceDocumentType" NOT NULL,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "issuedBy" UUID NOT NULL,
    "subtotal" DECIMAL(22,2) NOT NULL,
    "tax" DECIMAL(22,2) NOT NULL,
    "total" DECIMAL(22,2) NOT NULL,
    "placeOfSupply" TEXT NOT NULL,
    "buyerName" TEXT NOT NULL,
    "buyerGstin" TEXT,
    "snapshot" JSONB NOT NULL,
    "pdfStatus" "InvoicePdfStatus" NOT NULL DEFAULT 'PENDING',
    "pdfPath" TEXT,
    "pdfChecksum" TEXT,
    CONSTRAINT "Invoice_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "invoice_amounts_valid" CHECK ("subtotal" >= 0 AND "tax" >= 0 AND "subtotal" + "tax" = "total"),
    CONSTRAINT "invoice_number_valid" CHECK ("number" ~ '^[A-Z0-9]{1,3}/[0-9]{2}-[0-9]{2}/[0-9]{6}$'),
    CONSTRAINT "invoice_pdf_valid" CHECK (
      ("pdfStatus" = 'READY' AND "pdfPath" IS NOT NULL AND "pdfChecksum" IS NOT NULL AND "pdfChecksum" ~ '^[0-9a-f]{64}$')
      OR ("pdfStatus" <> 'READY' AND "pdfPath" IS NULL AND "pdfChecksum" IS NULL)
    )
);
CREATE TABLE "InvoiceActivity" (
    "id" UUID PRIMARY KEY,
    "invoiceId" UUID NOT NULL,
    "actor" UUID NOT NULL,
    "action" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvoiceActivity_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Invoice_orderId_key" ON "Invoice"("orderId");
CREATE UNIQUE INDEX "Invoice_number_key" ON "Invoice"("number");
CREATE UNIQUE INDEX "Invoice_financialYear_sequence_key" ON "Invoice"("financialYear", "sequence");
CREATE INDEX "Invoice_issuedAt_idx" ON "Invoice"("issuedAt");
CREATE INDEX "Invoice_type_issuedAt_idx" ON "Invoice"("type", "issuedAt");
CREATE INDEX "InvoiceActivity_invoiceId_createdAt_idx" ON "InvoiceActivity"("invoiceId", "createdAt");

CREATE FUNCTION protect_issued_invoice() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Issued invoices cannot be deleted';
    END IF;
    IF (to_jsonb(NEW) - ARRAY['pdfStatus','pdfPath','pdfChecksum'])
        IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['pdfStatus','pdfPath','pdfChecksum'])
        OR (OLD."pdfStatus" = 'READY' AND to_jsonb(NEW) IS DISTINCT FROM to_jsonb(OLD)) THEN
        RAISE EXCEPTION 'Issued invoice financial records and stored PDF references are immutable';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER "Invoice_protect" BEFORE UPDATE OR DELETE ON "Invoice" FOR EACH ROW EXECUTE FUNCTION protect_issued_invoice();

CREATE FUNCTION protect_invoice_activity() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Invoice activity is append-only';
END;
$$;
CREATE TRIGGER "InvoiceActivity_protect" BEFORE UPDATE OR DELETE ON "InvoiceActivity"
    FOR EACH ROW EXECUTE FUNCTION protect_invoice_activity();

ALTER TABLE "Invoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InvoiceActivity" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InvoiceSequence" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "InvoiceSettings" ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON "Invoice", "InvoiceActivity", "InvoiceSequence", "InvoiceSettings" FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON "Invoice", "InvoiceActivity", "InvoiceSequence", "InvoiceSettings" FROM authenticated;
    END IF;
END;
$$;
