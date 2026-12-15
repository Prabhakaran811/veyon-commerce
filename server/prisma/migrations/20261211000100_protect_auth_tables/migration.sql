-- Auth tables are accessed only through the backend database role.
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuthAccount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RefreshSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UsedRefreshToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VerificationToken" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "User", "AuthAccount", "RefreshSession", "UsedRefreshToken", "VerificationToken" FROM PUBLIC;

-- Supabase can grant access to these roles through default privileges.
DO $$
DECLARE
  api_role text;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format(
        'REVOKE ALL ON TABLE "User", "AuthAccount", "RefreshSession", "UsedRefreshToken", "VerificationToken" FROM %I',
        api_role
      );
    END IF;
  END LOOP;
END;
$$;
