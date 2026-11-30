/**
 * Reads of the singleton contact/limit row.
 *
 * The console uses a direct read, so the admin form always sees what is stored
 * right now. Public pages use a cached, tagged read so the row stays in the
 * static shell and an admin save refreshes it with `updateTag(SITE_CONFIG_TAG)`.
 * A row that has never been saved falls back to the documented defaults.
 */

import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_SITE_CONFIG,
  SITE_CONFIG_ID,
  type SiteConfigData,
} from "@/lib/site-config-types";

export const SITE_CONFIG_TAG = "site-config";

/** Direct read for the console form — no cache between admin and database. */
export async function readSiteConfig(): Promise<SiteConfigData> {
  const row = await prisma.siteConfig.findUnique({
    where: { id: SITE_CONFIG_ID },
    select: { supportPhone: true, maxJoinNumber: true },
  });

  return {
    supportPhone: row?.supportPhone ?? DEFAULT_SITE_CONFIG.supportPhone,
    maxJoinNumber: row?.maxJoinNumber ?? DEFAULT_SITE_CONFIG.maxJoinNumber,
  };
}

/** Cached public read used by the site footer. */
export async function getPublicSupportPhone(): Promise<string> {
  "use cache";
  cacheLife("hours");
  cacheTag(SITE_CONFIG_TAG);

  return (await readSiteConfig()).supportPhone;
}
