/**
 * Writes the platform's starting events into the database.
 *
 *   npm run seed:events
 *
 * The script is idempotent: every event is matched on its slug, so it can be
 * run again at any time — a re-run refreshes the seeded rows and leaves the
 * events people created alone.
 */
import { PrismaClient } from "@prisma/client";
import { toGregorian } from "jalaali-js";
import { browseEventDetails } from "../lib/event-copy.ts";
import { eventMapCenter } from "../lib/map.ts";
import { seedEvents } from "../lib/seed-events.ts";
import { withUniqueTokenRetry } from "../lib/event-token.ts";

const prisma = new PrismaClient();

/**
 * The Iranian wall clock is kept in the UTC fields of the stored timestamp
 * (see `lib/jalali.ts`) — the same rule the app itself uses.
 */
function startsAt(event: {
  jy: number;
  jm: number;
  jd: number;
  hh: number;
  mm: number;
}): Date {
  const { gy, gm, gd } = toGregorian(event.jy, event.jm, event.jd);
  return new Date(Date.UTC(gy, gm - 1, gd, event.hh, event.mm));
}

let created = 0;
let updated = 0;

try {
  for (const event of seedEvents) {
    /* The seeded page copy is written into the row too, so the slug page
       renders from the database alone — no runtime fallback to static data. */
    const copy = browseEventDetails[event.slug];
    const data = {
      title: event.title,
      summary: event.summary.slice(0, 140),
      description: (copy?.about ?? [event.summary]).join("\n\n"),
      category: event.category,
      city: event.city,
      venue: event.venue,
      /* Seeded in-person events get their city centre as the initial pin. */
      latitude: event.mode === "ONLINE" ? null : eventMapCenter(event.city).lat,
      longitude: event.mode === "ONLINE" ? null : eventMapCenter(event.city).lng,
      mode: event.mode,
      startsAt: startsAt(event),
      capacity: event.capacity,
      price: event.price,
      highlights: copy?.highlights ?? [],
      agenda: copy?.agenda ?? [],
      coverGradient: event.gradient,
      organizerName: event.organizer,
      status: "PUBLISHED" as const,
    };

    const existing = await prisma.event.findUnique({
      where: { slug: event.slug },
      select: { id: true },
    });

    if (existing) {
      await prisma.event.update({ where: { id: existing.id }, data });
      updated += 1;
    } else {
      await withUniqueTokenRetry((token) =>
        prisma.event.create({ data: { ...data, slug: event.slug, token } }),
      );
      created += 1;
    }
  }

  console.log(`events ready → ${created} created, ${updated} refreshed (${seedEvents.length} total)`);
} catch (error) {
  console.error("seed failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
