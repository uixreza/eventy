/**
 * Give every existing event an 8-character public token.
 *
 *   npm run db:backfill:tokens
 *
 * Run after `prisma/migrations/20261129000000_add_event_token` has added the
 * nullable column, and before the migration that makes it NOT NULL. Rows are
 * updated with raw SQL on purpose: at this point the database column is
 * nullable while schema.prisma already describes it as required, so Prisma's
 * typed API cannot express `WHERE token IS NULL`.
 */
import { PrismaClient } from "@prisma/client";
import { withUniqueTokenRetry } from "../lib/event-token.ts";

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Event" WHERE "token" IS NULL ORDER BY "createdAt" ASC
  `;

  let filled = 0;
  for (const row of rows) {
    await withUniqueTokenRetry(async (token) => {
      const updated = await prisma.$executeRaw`
        UPDATE "Event" SET "token" = ${token} WHERE "id" = ${row.id} AND "token" IS NULL
      `;
      if (updated !== 1) {
        /* A concurrent backfill already claimed this row — nothing to do. */
        return updated;
      }
      filled += 1;
      return updated;
    });
  }

  console.log(`Backfilled ${filled} of ${rows.length} event(s).`);
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
