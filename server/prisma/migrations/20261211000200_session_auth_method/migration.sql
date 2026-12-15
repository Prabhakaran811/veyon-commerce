CREATE TYPE "SessionAuthMethod" AS ENUM ('PASSWORD', 'GOOGLE');

-- Treat unclassified sessions as Google sessions so staff need a fresh password sign-in.
ALTER TABLE "RefreshSession" ADD COLUMN "authMethod" "SessionAuthMethod" NOT NULL DEFAULT 'GOOGLE';
ALTER TABLE "RefreshSession" ALTER COLUMN "authMethod" DROP DEFAULT;
