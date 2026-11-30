import "server-only";

import { cacheLife, cacheTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import {
  dateToJalali,
  eventTimeStatus,
  formatJalaliDate,
  formatJalaliDateTime,
  formatJalaliTime,
  isPast,
} from "@/lib/jalali";
import type { EventAgendaItem, EventDetails } from "@/lib/data";
import { getCategoryIcons } from "@/lib/categories";
import { FALLBACK_ICON } from "@/lib/category-icons";
import type {
  ConsoleEventDetail,
  ConsoleEventRow,
  EnrolledEvent,
  EventCard,
  EventLifecycle,
  EventMode,
  HostedEvent,
  RegistrationState,
} from "@/lib/event-types";

/**
 * Data Access Layer for events.
 *
 * Every read of the event tables goes through this module, so the rules
 * (which events are public and how a row becomes a card) live in one place.
 * The public *grids* are cached with `use cache` and invalidated by `updateTag`
 * on a write (see `app/actions/events.ts`). The event *detail* read is
 * deliberately uncached: its slug page must always show what the database
 * holds right now, including a direct edit that no action could tag. The
 * per-person reads (bookmarks, hosted/enrolled lists) hit the database for
 * the same reason.
 */

/** The subset of an event row the cards need. */
type EventRow = {
  id: string;
  slug: string;
  token: string;
  title: string;
  summary: string;
  category: string;
  city: string;
  venue: string;
  mode: "INPERSON" | "ONLINE";
  latitude: number | null;
  longitude: number | null;
  startsAt: Date;
  capacity: number | null;
  price: number | null;
  promoted: boolean;
  coverGradient: string;
  images: string[];
  status: string;
  organizerName: string;
};

type TicketCounts = { confirmed: number; waitlist: number };

/** How many tickets each event holds, split by ticket state. */
async function countTickets(eventIds: string[]): Promise<Map<string, TicketCounts>> {
  const counts = new Map<string, TicketCounts>();
  if (eventIds.length === 0) return counts;

  const rows = await prisma.registration.groupBy({
    by: ["eventId", "status"],
    where: { eventId: { in: eventIds }, status: { in: ["CONFIRMED", "WAITLIST"] } },
    _count: { _all: true },
  });

  for (const row of rows) {
    const entry = counts.get(row.eventId) ?? { confirmed: 0, waitlist: 0 };
    if (row.status === "CONFIRMED") entry.confirmed += row._count._all;
    else entry.waitlist += row._count._all;
    counts.set(row.eventId, entry);
  }

  return counts;
}

function toCard(
  event: EventRow,
  confirmed: number,
  categoryIcons: Record<string, string>,
): EventCard {
  const status = eventTimeStatus(event.startsAt);
  const parts = dateToJalali(event.startsAt);

  return {
    id: event.id,
    slug: event.slug,
    token: event.token,
    title: event.title,
    summary: event.summary,
    category: event.category,
    categoryIcon: categoryIcons[event.category] ?? FALLBACK_ICON,
    city: event.city,
    venue: event.venue,
    mode: event.mode as EventMode,
    latitude: event.latitude,
    longitude: event.longitude,
    date: formatJalaliDate(event.startsAt),
    time: formatJalaliTime(event.startsAt),
    dateTime: formatJalaliDateTime(event.startsAt),
    status,
    price: event.price,
    promoted: event.promoted,
    /* An event that is over no longer has seats to hand out; one with no
       fixed capacity has no seat count at all. */
    seatsLeft:
      status === "ended" || event.capacity === null
        ? null
        : Math.max(0, event.capacity - confirmed),
    registered: confirmed,
    capacity: event.capacity,
    organizer: event.organizerName,
    gradient: event.coverGradient,
    images: event.images,
    jy: parts.jy,
    jm: parts.jm,
    jd: parts.jd,
  };
}

/**
 * Every published event — the list of `/events`.
 *
 * Only `PUBLISHED` rows are visible: an event waiting for moderation or sent
 * back for changes must never reach the public pages. Promoted events lead
 * the list; the rest follow newest first.
 */
export async function getPublishedEvents(): Promise<EventCard[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("events");
  /* Cards now wear the category's glyph, so an icon change invalidates too. */
  cacheTag("categories");

  const [events, categoryIcons] = await Promise.all([
    prisma.event.findMany({
      where: { status: "PUBLISHED" },
      orderBy: [{ promoted: "desc" }, { createdAt: "desc" }],
    }),
    getCategoryIcons(),
  ]);

  const counts = await countTickets(events.map((event) => event.id));
  return events.map((event) =>
    toCard(event, counts.get(event.id)?.confirmed ?? 0, categoryIcons),
  );
}

/**
 * The landing section's «رویدادهای داغ و برگزیده این هفته».
 *
 * Published events that have not started yet, soonest first. A card on the
 * landing page offers a seat, so an event whose start time has passed must
 * never appear here — the grid shows what is actually open for sign-up, and
 * the six nearest fill it. A promoted event is pinned ahead of the rest.
 * Same cache contract as `getPublishedEvents`, so every publish/edit lands
 * on the next render.
 */
export async function getHotEvents(): Promise<EventCard[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("events");
  cacheTag("categories");

  const events = await prisma.event.findMany({
    where: { status: "PUBLISHED", startsAt: { gte: new Date() } },
    orderBy: [{ promoted: "desc" }, { startsAt: "asc" }],
    take: 6,
  });

  const [counts, categoryIcons] = await Promise.all([
    countTickets(events.map((event) => event.id)),
    getCategoryIcons(),
  ]);

  return events.map((event) =>
    toCard(event, counts.get(event.id)?.confirmed ?? 0, categoryIcons),
  );
}

/**
 * The `agenda` JSON column as the page's rows. Anything that is not a
 * `{ time, title }` pair is dropped, so a hand-edited row can never crash
 * the detail page.
 */
function parseAgenda(value: unknown): EventAgendaItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (!row || typeof row !== "object") return [];
    const record = row as { time?: unknown; title?: unknown };
    const time = typeof record.time === "string" ? record.time.trim() : "";
    const title = typeof record.title === "string" ? record.title.trim() : "";
    return time && title ? [{ time, title }] : [];
  });
}

type EventDetailResult = {
  event: EventCard;
  details: EventDetails;
  isOwner: boolean;
};

/**
 * One published event with the copy its page renders, found by slug or by the
 * short token. This read is intentionally **not** cached: an edit, an admin
 * approval, or a direct database change must show up on the very next visit.
 * `viewerId` is used only to answer whether that person owns the event.
 */
async function findEventDetail(
  where: { slug: string } | { token: string },
  viewerId?: string,
): Promise<EventDetailResult | null> {
  const event = await prisma.event.findFirst({
    where: { ...where, status: "PUBLISHED" },
  });
  if (!event) return null;

  const [counts, categoryIcons] = await Promise.all([
    countTickets([event.id]),
    getCategoryIcons(),
  ]);
  const card = toCard(event, counts.get(event.id)?.confirmed ?? 0, categoryIcons);

  /* A seed description holds several paragraphs separated by blank lines;
     a form-created event holds one. Splitting here keeps both shaped alike. */
  const paragraphs = event.description
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const details: EventDetails = {
    startsAt: event.startsAt.toISOString(),
    about: [
      `«${event.title}» توسط ${event.organizerName} در ${event.venue} شهر ${event.city} برگزار می‌شود.`,
      ...(paragraphs.length > 0 ? paragraphs : event.summary ? [event.summary] : []),
    ],
    /* Both lists come straight from the row; an empty one hides its section. */
    highlights: event.highlights,
    agenda: parseAgenda(event.agenda),
  };

  return {
    event: card,
    details,
    isOwner: Boolean(viewerId && event.organizerId === viewerId),
  };
}

/** Legacy detail read, kept for `/events/[slug]` redirect resolution and APIs. */
export function getEventBySlug(slug: string, viewerId?: string): Promise<EventDetailResult | null> {
  return findEventDetail({ slug }, viewerId);
}

/** Public short-URL detail read for `/e/[token]` and its API. */
export function getEventByToken(token: string, viewerId?: string): Promise<EventDetailResult | null> {
  return findEventDetail({ token }, viewerId);
}

/**
 * Other published events of the same category — the «دیگه کوجا ؟» list.
 * Like the detail read, this is uncached so the slug page's sidebar changes
 * with the table on the very next request.
 */
export async function getSimilarEvents(eventId: string, category: string): Promise<EventCard[]> {
  const events = await prisma.event.findMany({
    where: { status: "PUBLISHED", category },
    orderBy: { startsAt: "asc" },
    take: 4,
  });
  const [counts, categoryIcons] = await Promise.all([
    countTickets(events.map((event) => event.id)),
    getCategoryIcons(),
  ]);

  return events
    .filter((event) => event.id !== eventId)
    .slice(0, 3)
    .map((event) => toCard(event, counts.get(event.id)?.confirmed ?? 0, categoryIcons));
}

/**
 * The events this user created — the «رویدادهای من» tab and the dashboard
 * overview.
 *
 * Deliberately **not** cached, unlike the public event reads: the dashboard
 * must show the tables as they are right now. A registration someone else
 * makes changes this user's `registered` count, and no cache tag of theirs
 * would be invalidated for it; an admin's approval, a seed run or a direct
 * database edit has the same problem. Reading on every load is the only way
 * the page can promise it matches the database.
 */
export async function getHostedEvents(userId: string): Promise<HostedEvent[]> {
  const events = await prisma.event.findMany({
    where: { organizerId: userId },
    orderBy: { startsAt: "asc" },
  });

  const counts = await countTickets(events.map((event) => event.id));

  return events.map((event) => {
    const parts = dateToJalali(event.startsAt);
    const count = counts.get(event.id) ?? { confirmed: 0, waitlist: 0 };

    return {
      id: event.id,
      slug: event.slug,
      title: event.title,
      summary: event.summary,
      category: event.category,
      city: event.city,
      venue: event.venue,
      mode: event.mode as EventMode,
      dateTime: formatJalaliDateTime(event.startsAt),
      date: formatJalaliDate(event.startsAt),
      time: formatJalaliTime(event.startsAt),
      status: event.status as EventLifecycle,
      moderationApproved: event.moderationApproved,
      moderationFlagged: event.moderationFlagged,
      moderationCategories: event.moderationCategories,
      moderationCheckedAt: event.moderationCheckedAt?.toISOString() ?? null,
      moderationNote: event.moderationNote,
      capacity: event.capacity,
      registered: count.confirmed,
      waitlist: count.waitlist,
      price: event.price,
      gradient: event.coverGradient,
      images: event.images,
      jy: parts.jy,
      jm: parts.jm,
      jd: parts.jd,
      createdAt: event.createdAt.toISOString(),
      isPast: isPast(event.startsAt),
    };
  });
}

/**
 * The events this user enrolled in — the «ثبت‌نام‌های من» tab and the
 * dashboard overview.
 *
 * Uncached for the same reason as `getHostedEvents`: the ticket state shown
 * on the dashboard has to be the row that exists now, including changes an
 * admin or another process made outside this app's own actions.
 */
export async function getEnrolledEvents(userId: string): Promise<EnrolledEvent[]> {
  const registrations = await prisma.registration.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    include: { event: true },
  });

  return registrations.map((registration) => {
    const event = registration.event;
    const parts = dateToJalali(event.startsAt);

    return {
      registrationId: registration.id,
      eventId: event.id,
      slug: event.slug,
      title: event.title,
      summary: event.summary,
      category: event.category,
      city: event.city,
      venue: event.venue,
      mode: event.mode as EventMode,
      dateTime: formatJalaliDateTime(event.startsAt),
      date: formatJalaliDate(event.startsAt),
      time: formatJalaliTime(event.startsAt),
      status: registration.status as RegistrationState,
      eventStatus: event.status as EventLifecycle,
      price: event.price,
      gradient: event.coverGradient,
      images: event.images,
      jy: parts.jy,
      jm: parts.jm,
      jd: parts.jd,
      /* A waiting person has no seat yet, so there is no ticket to show. */
      ticket: registration.status === "WAITLIST" ? null : registration.ticketCode,
      reminder: registration.reminder,
      isPast: isPast(event.startsAt),
    };
  });
}

/**
 * The ids of the events a person saved — what fills the heart on the cards.
 * Read fresh on every call: bookmarks change on each click, and a cached
 * entry could be re-populated by a concurrent read that started before
 * the write, serving an empty list until the entry expired.
 */
export async function getBookmarkedIds(userId: string): Promise<string[]> {
  const bookmarks = await prisma.bookmark.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { eventId: true },
  });
  return bookmarks.map((bookmark) => bookmark.eventId);
}

/**
 * The saved events themselves — the `/dashboard/saved` list. Only published
 * events come back: one that comes down from the site disappears from the
 * list along with it.
 *
 * Deliberately uncached (see `getBookmarkedIds`): the page must show the
 * current bookmarks the moment it loads, never a cached snapshot.
 */
export async function getBookmarkedEvents(userId: string): Promise<EventCard[]> {
  const bookmarks = await prisma.bookmark.findMany({
    where: { userId, event: { status: "PUBLISHED" } },
    orderBy: { createdAt: "desc" },
    include: { event: true },
  });

  const [counts, categoryIcons] = await Promise.all([
    countTickets(bookmarks.map((bookmark) => bookmark.eventId)),
    getCategoryIcons(),
  ]);
  return bookmarks.map((bookmark) =>
    toCard(bookmark.event, counts.get(bookmark.eventId)?.confirmed ?? 0, categoryIcons),
  );
}

/**
 * The event an organizer is editing. Only their own event comes back —
 * the caller's id is part of the query, never a parameter.
 */
export async function getHostedEvent(
  eventId: string,
  userId: string,
): Promise<{
  id: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  category: string;
  city: string;
  venue: string;
  mode: EventMode;
  latitude: number | null;
  longitude: number | null;
  onlineUrl: string | null;
  capacity: number | null;
  highlights: string[];
  agenda: EventAgendaItem[];
  price: number | null;
  gradient: string;
  images: string[];
  needsPhotographyTeam: boolean;
  promoted: boolean;
  status: EventLifecycle;
  dateTime: string;
  jy: number;
  jm: number;
  jd: number;
  hour: number;
  minute: number;
} | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`user-events:${userId}`);

  const event = await prisma.event.findFirst({
    where: { id: eventId, organizerId: userId },
  });
  if (!event) return null;

  const parts = dateToJalali(event.startsAt);

  return {
    id: event.id,
    slug: event.slug,
    title: event.title,
    summary: event.summary,
    description: event.description,
    category: event.category,
    city: event.city,
    venue: event.venue,
    mode: event.mode as EventMode,
    latitude: event.latitude,
    longitude: event.longitude,
    onlineUrl: event.onlineUrl,
    capacity: event.capacity,
    highlights: event.highlights,
    agenda: parseAgenda(event.agenda),
    price: event.price,
    gradient: event.coverGradient,
    images: event.images,
    needsPhotographyTeam: event.needsPhotographyTeam,
    promoted: event.promoted,
    status: event.status as EventLifecycle,
    dateTime: formatJalaliDateTime(event.startsAt),
    jy: parts.jy,
    jm: parts.jm,
    jd: parts.jd,
    hour: parts.hh,
    minute: parts.mm,
  };
}

/** The ticket a person holds for an event — `null` when they have none. */
export async function getRegistration(
  eventId: string,
  userId: string,
): Promise<{ id: string; status: RegistrationState; ticketCode: string } | null> {
  "use cache";
  cacheLife("minutes");
  cacheTag(`user-registrations:${userId}`);
  cacheTag(`event:${eventId}`);

  const registration = await prisma.registration.findFirst({
    where: { eventId, userId },
  });
  if (!registration) return null;

  return {
    id: registration.id,
    status: registration.status as RegistrationState,
    ticketCode: registration.ticketCode,
  };
}

/**
 * Every event, for the moderation table in `/console/events`.
 *
 * Deliberately uncached: an admin has to see the database exactly as it is
 * right now — an event created a moment ago is already here, and a review
 * result or an edit lands without waiting for a cache to expire.
 */
export async function getConsoleEvents(): Promise<ConsoleEventRow[]> {
  const events = await prisma.event.findMany({ orderBy: { createdAt: "desc" } });
  const counts = await countTickets(events.map((event) => event.id));

  return events.map((event) => ({
    id: event.id,
    slug: event.slug,
    title: event.title,
    category: event.category,
    city: event.city,
    venue: event.venue,
    dateTime: formatJalaliDateTime(event.startsAt),
    status: event.status as EventLifecycle,
    capacity: event.capacity,
    registered: counts.get(event.id)?.confirmed ?? 0,
    price: event.price,
    organizer: event.organizerName,
    gradient: event.coverGradient,
    moderationApproved: event.moderationApproved,
    moderationFlagged: event.moderationFlagged,
    moderationCategories: event.moderationCategories,
    moderationCheckedAt: event.moderationCheckedAt?.toISOString() ?? null,
    moderationNote: event.moderationNote,
    createdAt: event.createdAt.toISOString(),
  }));
}

/**
 * One event in full — every field the review modal and the console edit
 * form need, including the long description the table never shows, the
 * organizer's account, and the live ticket counts. Also uncached, for the
 * same reason as the list above. `null` when there is no such event.
 */
export async function getConsoleEvent(eventId: string): Promise<ConsoleEventDetail | null> {
  const event = await prisma.event.findFirst({
    where: { id: eventId },
    include: { organizer: { select: { id: true, name: true, phone: true } } },
  });
  if (!event) return null;

  const counts = await countTickets([event.id]);
  const confirmed = counts.get(event.id)?.confirmed ?? 0;
  const waitlist = counts.get(event.id)?.waitlist ?? 0;
  const saved = await prisma.bookmark.count({ where: { eventId: event.id } });
  const parts = dateToJalali(event.startsAt);

  return {
    id: event.id,
    slug: event.slug,
    title: event.title,
    summary: event.summary,
    description: event.description,
    category: event.category,
    city: event.city,
    venue: event.venue,
    mode: event.mode as EventMode,
    latitude: event.latitude,
    longitude: event.longitude,
    onlineUrl: event.onlineUrl,
    status: event.status as EventLifecycle,
    dateTime: formatJalaliDateTime(event.startsAt),
    jy: parts.jy,
    jm: parts.jm,
    jd: parts.jd,
    hour: parts.hh,
    minute: parts.mm,
    capacity: event.capacity,
    highlights: event.highlights,
    agenda: parseAgenda(event.agenda),
    price: event.price,
    gradient: event.coverGradient,
    images: event.images,
    needsPhotographyTeam: event.needsPhotographyTeam,
    promoted: event.promoted,
    organizerName: event.organizerName,
    organizer: event.organizer
      ? { id: event.organizer.id, name: event.organizer.name, phone: event.organizer.phone }
      : null,
    confirmed,
    waitlist,
    /* Raw numbers on purpose — an admin wants the truth, not the card's
       «sold out» shorthand for an event that is already over. */
    seatsLeft:
      event.capacity === null
        ? null
        : Math.max(0, event.capacity - confirmed),
    saved,
    moderationApproved: event.moderationApproved,
    moderationFlagged: event.moderationFlagged,
    moderationCategories: event.moderationCategories,
    moderationCheckedAt: event.moderationCheckedAt?.toISOString() ?? null,
    moderationNote: event.moderationNote,
    startsAt: event.startsAt.toISOString(),
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
  };
}
