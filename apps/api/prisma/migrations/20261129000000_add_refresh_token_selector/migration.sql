-- Invalidate all existing refresh tokens — format changes from raw hash to selector.verifier
TRUNCATE TABLE "RefreshToken";

-- Add selector column for O(1) token lookup (idempotent)
ALTER TABLE "RefreshToken" ADD COLUMN IF NOT EXISTS "selector" TEXT NOT NULL DEFAULT '';
ALTER TABLE "RefreshToken" ALTER COLUMN "selector" DROP DEFAULT;

-- Drop old unique index on tokenHash (selector is now the unique lookup key)
DROP INDEX IF EXISTS "RefreshToken_tokenHash_key";

-- Add unique index on selector
CREATE UNIQUE INDEX IF NOT EXISTS "RefreshToken_selector_key" ON "RefreshToken"("selector");
