-- Step 2 of 2: only apply after `npm run db:backfill:tokens` has filled every row.
-- `token` is required in schema.prisma; this migration enforces it in Postgres.
ALTER TABLE "Event" ALTER COLUMN "token" SET NOT NULL;
