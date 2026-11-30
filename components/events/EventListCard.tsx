import Link from "next/link";
import {
  ArrowLeft,
  Bookmark,
  CalendarDays,
  Clock,
  Crown,
  MapPin,
  Ticket,
  User,
  Video,
} from "lucide-react";
import { categoryIcon } from "@/lib/category-icons";
import { eventStatusMeta } from "@/lib/data";
import { eventHref, eventShareHref } from "@/lib/event-url";
import type { EventCard } from "@/lib/event-types";
import { faNumber, toFa } from "@/lib/utils";
import EventListCover from "./EventListCover";
import ShareEventButton from "./ShareEventButton";

type EventListCardProps = {
  event: EventCard;
  saved: boolean;
  onToggleSave: (event: EventCard) => void;
};

/**
 * The short public token doubles as the printed ticket code; a deterministic
 * bar pattern derived from it makes every card look like a real admission slip
 * without inventing data or shipping a barcode library.
 */
function barcodeBars(token: string) {
  const source = token || "KOOJA";
  return Array.from({ length: 22 }, (_, index) => {
    const value = source.charCodeAt(index % source.length) + index;
    return value % 5 === 0 ? "w-[3px]" : value % 3 === 0 ? "w-[2px]" : "w-px";
  });
}

/**
 * Ticket-style row used on /events.
 *
 * - sm and up: the artwork and copy form the main ticket on the right (first
 *   flex child in RTL), with a tear-off stub on the left holding price, date,
 *   serial number and the detail link.
 * - below sm: the same ticket stacks, with a horizontal perforation between
 *   the copy and the stub so it still reads as two torn pieces.
 */
export default function EventListCard({ event, saved, onToggleSave }: EventListCardProps) {
  const status = eventStatusMeta[event.status];
  const CategoryIcon = categoryIcon(event.categoryIcon).icon;
  const isOnline = event.city === "آنلاین";
  const bars = barcodeBars(event.token);

  return (
    <article
      className={`group relative flex flex-col overflow-hidden rounded-2xl border shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md sm:flex-row ${
        event.promoted
          ? "border-amber-300 bg-amber-50/70 ring-1 ring-amber-200 hover:border-amber-400 dark:border-amber-800 dark:bg-amber-950/20 dark:ring-amber-900 dark:hover:border-amber-700"
          : "border-slate-200 bg-white hover:border-blue-200 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-blue-800"
      }`}
    >
      {/* ── Main ticket: artwork + event copy ─────────────────────────── */}
      <div className="flex min-w-0 flex-1 flex-col sm:flex-row">
        {/* Artwork: banner on mobile, narrow poster column from sm up */}
        <div className="relative h-40 w-full shrink-0 overflow-hidden sm:h-auto sm:w-28 lg:w-32">
          <EventListCover
            images={event.images}
            title={event.title}
            gradient={event.gradient}
            sizes="(max-width: 640px) 100vw, 128px"
          />

          {/* Category glyph, centred on the cover */}
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 text-white ring-1 ring-white/30 backdrop-blur-sm">
              <CategoryIcon className="h-6 w-6" strokeWidth={1.75} />
            </span>
          </span>

          {/* Status badge over the artwork */}
          <span
            className={`absolute start-2 top-2 inline-flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-full px-2 py-1 text-[10px] font-bold shadow-sm ${status.tint}`}
          >
            {event.status === "live" && (
              <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-white" />
            )}
            <span className="truncate">{status.label}</span>
          </span>

          {event.promoted && (
            <span className="absolute end-2 top-2 inline-flex items-center gap-1 rounded-full bg-gradient-to-l from-amber-300 via-yellow-200 to-amber-400 px-2 py-1 text-[10px] font-extrabold text-amber-950 shadow-md ring-1 ring-amber-500/40">
              <Crown className="h-3 w-3 fill-current" />
              ویژه
            </span>
          )}

          {event.status !== "ended" && event.seatsLeft !== null && (
            <span className="absolute bottom-2 end-2 rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-bold text-red-600 backdrop-blur dark:bg-slate-900/95 dark:text-red-400">
              {toFa(event.seatsLeft)} صندلی مانده
            </span>
          )}
        </div>

        {/* Copy */}
        <div className="flex min-w-0 flex-1 flex-col gap-2 p-3.5 sm:p-4">
          <div className="flex items-start gap-2">
            <h3
              className={`line-clamp-2 flex-1 text-sm font-bold leading-6 transition-colors duration-200 sm:text-base sm:leading-7 ${
                event.promoted
                  ? "text-amber-900 group-hover:text-amber-700 dark:text-amber-100 dark:group-hover:text-amber-300"
                  : "text-slate-800 group-hover:text-blue-700 dark:text-slate-100 dark:group-hover:text-blue-300"
              }`}
            >
              {/* Stretched link: the whole ticket opens the event. */}
              <Link
                href={eventHref(event.slug, event.token)}
                className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
              >
                {event.title}
              </Link>
            </h3>

            {/* Save / share pin to the ticket's inline-end, above the link. */}
            <div className="relative z-10 ms-auto flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => onToggleSave(event)}
                aria-pressed={saved}
                aria-label={saved ? "حذف از ذخیره‌شده‌ها" : "ذخیره رویداد"}
                title={saved ? "حذف از ذخیره‌شده‌ها" : "ذخیره رویداد"}
                className={`rounded-full p-1.5 transition-all duration-200 ${
                  event.promoted
                    ? "text-amber-700 hover:bg-amber-100 dark:text-amber-300 dark:hover:bg-amber-500/20"
                    : "text-slate-400 hover:bg-blue-50 hover:text-blue-600 dark:text-slate-500 dark:hover:bg-blue-950 dark:hover:text-blue-400"
                }`}
              >
                <Bookmark
                  className={`h-4 w-4 ${saved ? "fill-current text-blue-600 dark:text-blue-400" : ""}`}
                />
              </button>
              <ShareEventButton
                title={event.title}
                href={eventShareHref(event.token)}
                compact
                gold={event.promoted}
              />
            </div>
          </div>

          <p className="line-clamp-2 text-xs leading-5 text-slate-500 dark:text-slate-400 sm:text-[13px] sm:leading-6">
            {event.summary}
          </p>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span
              className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                event.promoted
                  ? "bg-amber-100 text-amber-900 ring-1 ring-amber-300/70 dark:bg-amber-500/15 dark:text-amber-200 dark:ring-amber-700/60"
                  : "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300"
              }`}
            >
              {event.category}
            </span>
            {isOnline && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                <Video className="h-3.5 w-3.5 shrink-0" />
                آنلاین
              </span>
            )}
            <span className="flex items-center gap-1">
              <Clock className="h-3.5 w-3.5 shrink-0 text-blue-500 dark:text-blue-400" />
              {event.date} - {event.time}
            </span>
            <span className="flex min-w-0 max-w-full items-center gap-1">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-500 dark:text-blue-400" />
              <span className="truncate">
                {event.city} - {event.venue}
              </span>
            </span>
            <span className="flex min-w-0 max-w-full items-center gap-1">
              <User className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
              <span className="truncate">{event.organizer}</span>
            </span>
          </div>

          <div
            className={`mt-auto flex items-center gap-1.5 border-t pt-2.5 text-[11px] font-medium ${
              event.promoted
                ? "border-amber-200/80 text-amber-800 dark:border-amber-800/60 dark:text-amber-200"
                : "border-slate-100 text-slate-500 dark:border-slate-800 dark:text-slate-400"
            }`}
          >
            <Ticket className="h-3.5 w-3.5 shrink-0" />
            {event.status === "ended"
              ? "این رویداد برگزار شده است"
              : `${toFa(event.registered)} ثبتنام قطعی`}
          </div>
        </div>
      </div>

      {/* ── Tear-off stub: price, time, serial + detail link ───────────── */}
      <div
        className={`relative shrink-0 border-t border-dashed p-4 sm:w-36 sm:border-s sm:border-t-0 lg:w-40 ${
          event.promoted
            ? "border-amber-300/70 bg-amber-100/50 dark:border-amber-800 dark:bg-amber-950/30"
            : "border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950/60"
        }`}
      >
        {/* Mobile perforation notches (left/right ends of the dashed line) */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 start-3 h-4 w-4 rounded-full bg-canvas sm:hidden"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 end-3 h-4 w-4 rounded-full bg-canvas sm:hidden"
        />
        {/* Desktop perforation notches (top/bottom of the vertical line) */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-2 -top-2 hidden h-4 w-4 rounded-full bg-canvas sm:block"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-2 -right-2 hidden h-4 w-4 rounded-full bg-canvas sm:block"
        />

        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-slate-500 dark:text-slate-400">
            <Ticket className="h-3.5 w-3.5" />
            بلیت رویداد
          </span>
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              event.status === "live"
                ? "animate-pulse bg-red-500"
                : event.status === "ended"
                  ? "bg-slate-400"
                  : "bg-emerald-500"
            }`}
          />
        </div>

        <p className="mt-3 text-[10px] font-medium text-slate-500 dark:text-slate-400">
          هزینه بلیت
        </p>
        <p
          className={`mt-0.5 text-xl font-extrabold leading-tight tabular-nums ${
            event.price === null
              ? "text-emerald-600 dark:text-emerald-400"
              : event.promoted
                ? "text-amber-900 dark:text-amber-200"
                : "text-slate-800 dark:text-slate-100"
          }`}
        >
          {event.price === null ? "رایگان" : faNumber(event.price)}
        </p>
        {event.price !== null && (
          <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400">تومان</p>
        )}

        <div className="mt-3 rounded-xl border border-slate-200 bg-white px-2.5 py-2 dark:border-slate-700 dark:bg-slate-900">
          <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
            <CalendarDays className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
            <span className="truncate" dir="auto">
              {event.date}
            </span>
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
            <Clock className="h-3 w-3 shrink-0" />
            <span dir="auto">{event.time}</span>
          </p>
        </div>

        <div className="mt-3 flex items-end justify-between gap-2 text-slate-300 dark:text-slate-600">
          <p className="font-mono text-[9px] tracking-wider" dir="ltr">
            KOOJA-{event.token.toUpperCase()}
          </p>
          <span className="flex h-5 items-stretch gap-[2px]" aria-hidden="true">
            {bars.map((width, index) => (
              <span key={index} className={`${width} bg-current`} />
            ))}
          </span>
        </div>

        <Link
          href={eventHref(event.slug, event.token)}
          className={`relative z-10 mt-3 flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-bold shadow-sm transition-all duration-200 active:scale-[0.98] ${
            event.promoted
              ? "bg-gradient-to-l from-amber-400 to-yellow-300 text-amber-950 hover:from-amber-300 hover:to-yellow-200"
              : "bg-blue-600 text-white hover:bg-blue-700"
          }`}
        >
          جزئیات رویداد
          <ArrowLeft className="h-3.5 w-3.5 rotate-180" />
        </Link>
      </div>
    </article>
  );
}
