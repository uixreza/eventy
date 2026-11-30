import { PrismaClient } from "@prisma/client";
import { eventHref } from "./event-url";

export type LegacyRedirect = {
  source: string;
  destination: string;
  permanent: true;
};

/** A config-time read is best-effort: a DB outage must not break builds. */
async function load(): Promise<LegacyRedirect[]> {
  const prisma = new PrismaClient();
  try {
    const events = await prisma.event.findMany({ select: { slug: true, token: true } });
    const redirects: LegacyRedirect[] = [];

    for (const event of events) {
      if (!event.token) continue;
      /* Next may match either the encoded or the decoded form of a Persian
         slug, so publish both spellings of the same permanent redirect. */
      const sources = new Set([`/events/${event.slug}`, `/events/${encodeURIComponent(event.slug)}`]);
      for (const source of sources) {
        redirects.push({
          source,
          destination: eventHref(event.slug, event.token),
          permanent: true,
        });
      }
    }
    return redirects;
  } catch {
    /* The page at `/events/[slug]` resolves slugs at request time, so it
       covers events added after the build and any missed config rule. */
    return [];
  } finally {
    await prisma.$disconnect();
  }
}

let cached: Promise<LegacyRedirect[]> | undefined;

/** Permanent 308 rules for events that already had a short token at build time. */
export function getLegacyEventRedirects(): Promise<LegacyRedirect[]> {
  cached ??= load();
  return cached;
}
