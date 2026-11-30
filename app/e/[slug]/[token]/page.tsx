import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import { cache } from "react";
import { ArrowLeft, ArrowRight, CalendarX2 } from "lucide-react";
import { notFound, permanentRedirect } from "next/navigation";
import EventDetailLoader from "@/components/events/EventDetailLoader";
import { isPast } from "@/lib/jalali";
import { eventImageUrl } from "@/lib/event-images";
import { eventHref } from "@/lib/event-url";
import { isValidEventToken } from "@/lib/event-token";
import { prisma } from "@/lib/prisma";
import { absoluteUrl, createSeoMetadata, jsonLd } from "@/lib/seo";

type EventPageProps = { params: Promise<{ slug: string; token: string }> };

/* Public pages render on every request: no static shell, no prerendered HTML. */
export const instant = false;

/* One Prisma lookup per request, shared by generateMetadata and the page. */
const getEventRow = cache((token: string) => prisma.event.findUnique({ where: { token } }));

/** Next may hand us either the encoded or decoded form of a Persian slug. */
function decodeParam(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Drafts and rejected events never get a public URL, even with a valid token. */
function isPublicStatus(status: string): boolean {
  return status === "PUBLISHED" || status === "CANCELLED";
}

/**
 * Decision: ended and cancelled events render a friendly 200 page with
 * `noindex`, not a 410 Gone. Old shared links keep leading somewhere useful
 * instead of becoming a hard error; search engines stop indexing the stale
 * page through the robots directive.
 */
function isUnavailable(status: string, startsAt: Date): boolean {
  return status === "CANCELLED" || isPast(startsAt);
}

/**
 * Resolve the canonical address from the token, not from the supplied slug.
 * A title edit changes the slug; the token is the permanent identity. An old
 * slug therefore gets a permanent redirect to the current human-readable URL.
 */
async function resolveEvent(slug: string, token: string) {
  if (!isValidEventToken(token)) notFound();

  const event = await getEventRow(token);
  if (!event || !isPublicStatus(event.status)) notFound();

  const path = eventHref(event.slug, token);
  if (decodeParam(slug) !== event.slug) permanentRedirect(path);

  return { event, path };
}

export async function generateMetadata({ params }: EventPageProps): Promise<Metadata> {
  const { slug, token } = await params;
  const { event, path } = await resolveEvent(slug, token);

  const unavailable = isUnavailable(event.status, event.startsAt);
  const location = event.mode === "ONLINE" ? "آنلاین" : `${event.venue}، ${event.city}`;

  return createSeoMetadata({
    title: event.title,
    description: unavailable ? `${event.summary} (این رویداد برگزار نشد.)` : event.summary,
    path,
    keywords: [event.category, event.city, event.organizerName, "Kooja"],
    image: event.images[0] ? eventImageUrl(event.images[0]) : undefined,
    type: "article",
    publishedTime: event.startsAt.toISOString(),
    noIndex: unavailable,
    additionalMeta: {
      "event:start_time": event.startsAt.toISOString(),
      "event:location": location,
      "event:organizer": event.organizerName,
    },
  });
}

export default async function EventPage({ params }: EventPageProps) {
  await connection();

  const { slug, token } = await params;
  const { event, path } = await resolveEvent(slug, token);

  const unavailable = isUnavailable(event.status, event.startsAt);

  if (unavailable) {
    const cancelled = event.status === "CANCELLED";
    return (
      <div className="mx-auto max-w-2xl px-4 pb-20 pt-24 sm:px-6 sm:pt-28">
        <Link
          href="/events"
          className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 transition-colors hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
        >
          <ArrowRight className="h-4 w-4" />
          بازگشت به فهرست رویدادها
        </Link>
        <div className="mt-6 rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-12">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300">
            <CalendarX2 className="h-7 w-7" />
          </div>
          <h1 className="mt-5 text-2xl font-extrabold text-slate-900 dark:text-white">
            {cancelled ? "این رویداد لغو شده است" : "این رویداد به پایان رسیده است"}
          </h1>
          <p className="mt-3 text-sm leading-7 text-slate-500 dark:text-slate-400">
            {cancelled
              ? `برگزاری «${event.title}» لغو شد. از همراهی شما متشکریم.`
              : `«${event.title}» برگزار شد. رویدادهای تازه را در فهرست رویدادها پیدا کنید.`}
          </p>
          <Link
            href="/events"
            className="mt-7 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white transition-all duration-200 hover:bg-blue-700 active:scale-[0.98]"
          >
            دیدن رویدادهای دیگر
            <ArrowLeft className="h-4 w-4" />
          </Link>
        </div>
      </div>
    );
  }

  const canonical = absoluteUrl(path);
  const cover = event.images[0] ? eventImageUrl(event.images[0]) : "/assets/images/hero.webp";

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-24 sm:px-6 sm:pt-28 lg:px-8">
      <Link
        href="/events"
        className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 transition-colors hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
      >
        <ArrowRight className="h-4 w-4" />
        بازگشت به فهرست رویدادها
      </Link>

      {/* Crawler-readable copy. The interactive card below stays client-side. */}
      <div className="sr-only" aria-hidden="true">
        <p>{event.title}</p>
        <p>{event.summary}</p>
        <p>{event.mode === "ONLINE" ? "رویداد آنلاین" : `${event.venue}، ${event.city}`}</p>
        <p>برگزارکننده: {event.organizerName}</p>
      </div>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLd({
            "@context": "https://schema.org",
            "@type": "Event",
            name: event.title,
            description: event.summary,
            startDate: event.startsAt.toISOString(),
            eventStatus: "https://schema.org/EventScheduled",
            eventAttendanceMode:
              event.mode === "ONLINE"
                ? "https://schema.org/OnlineEventAttendanceMode"
                : "https://schema.org/OfflineEventAttendanceMode",
            location:
              event.mode === "ONLINE"
                ? { "@type": "VirtualLocation", url: canonical }
                : {
                    "@type": "Place",
                    name: event.venue,
                    address: {
                      "@type": "PostalAddress",
                      addressLocality: event.city,
                      addressCountry: "IR",
                    },
                  },
            image: [absoluteUrl(cover)],
            organizer: {
              "@type": "Organization",
              name: event.organizerName,
              url: absoluteUrl("/"),
            },
            mainEntityOfPage: canonical,
            url: canonical,
          }),
        }}
      />

      <EventDetailLoader token={token} />
    </div>
  );
}
