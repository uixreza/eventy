import { existsSync } from "node:fs";
import { defineConfig, env } from "prisma/config";

/* Prisma evaluates this file before it loads `.env`, so load it here first. */
if (existsSync(".env")) process.loadEnvFile(".env");

/**
 * Runtime (Prisma Client) reads `DATABASE_URL`, which points at Neon's pooled
 * host. Migration commands must use the direct host instead: a pooler cannot
 * run schema changes. Set `DIRECT_URL` in `.env` with the direct Neon string.
 * As a convenience for local setups, a `-pooler` host in `DATABASE_URL` is
 * rewritten to its direct form when `DIRECT_URL` is not set.
 */
const pooledUrl = env("DATABASE_URL");
const directUrl =
  process.env.DIRECT_URL ??
  (pooledUrl.includes("-pooler.") ? pooledUrl.replace("-pooler.", ".") : pooledUrl);

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: { url: directUrl },
  migrations: { path: "prisma/migrations" },
});
