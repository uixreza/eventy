-- Step 1 of 2: make room for short-URL tokens on existing rows.
-- The column stays nullable here so the backfill script can fill every row.
-- Run `npm run db:backfill:tokens` before applying the next migration.
ALTER TABLE "Event" ADD COLUMN "token" TEXT;

CREATE UNIQUE INDEX "Event_token_key" ON "Event"("token");
