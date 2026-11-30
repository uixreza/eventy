import Link from "next/link";
import { Clock, Crown, MapPin, User } from "lucide-react";
import EventListCover from "@/components/events/EventListCover";
import { categoryIcon } from "@/lib/category-icons";
import { eventHref } from "@/lib/event-url";
import { faPrice, toFa } from "@/lib/utils";
import type { EventCard as EventCardData } from "@/lib/event-types";

const modeLabel = { INPERSON: "حضوری", ONLINE: "آنلاین" } as const;

/** Compact card used by the landing page's hot-events grid. */
export default function EventCard({ event }: { event: EventCardData }) {
  const CategoryIcon = categoryIcon(event.categoryIcon).icon;

  return (
    <article
      className={`group flex h-full flex-col overflow-hidden rounded-xl border transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
        event.promoted
          ? "border-amber-400/80 bg-gradient-to-br from-amber-50 via-white to-amber-100/70 shadow-[0_0_0_1px_rgba(251,191,36,0.35),0_8px_22px_-12px_rgba(180,83,9,0.45)] ring-1 ring-amber-300/70 hover:border-amber-500 dark:from-slate-900 dark:via-slate-900 dark:to-amber-950/40 dark:shadow-[0_0_0_1px_rgba(251,191,36,0.18),0_8px_22px_-12px_rgba(251,191,36,0.25)] dark:ring-amber-800/70"
          : "border-slate-100 bg-white shadow-sm hover:border-blue-100 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-900"
      }`}
    >
      {/* Badge row */}
      <div className="flex flex-wrap items-center gap-1.5 px-3 pt-3">
        {event.promoted && (
          <span className="inline-flex items-center gap-1 rounded-md bg-gradient-to-l from-amber-300 via-yellow-200 to-amber-400 px-2 py-0.5 text-[10px] font-extrabold text-amber-950 shadow-sm ring-1 ring-amber-500/40">
            <Crown className="h-2.5 w-2.5 fill-current" />
            رویداد ویژه
          </span>
        )}
        <span
          className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
            event.promoted
              ? "bg-amber-100 text-amber-900 ring-1 ring-amber-300/70 dark:bg-amber-500/15 dark:text-amber-200 dark:ring-amber-700/60"
              : "bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300"
          }`}
        >
          {event.category}
        </span>
        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
          {modeLabel[event.mode]}
        </span>
      </div>

      {/* Photo banner — real event photos when present, category gradient otherwise */}
      <div
        className={`relative mx-3 mt-2 aspect-video overflow-hidden rounded-lg ${
          event.promoted ? "ring-2 ring-amber-300/80 dark:ring-amber-700/70" : ""
        }`}
      >
        <EventListCover
          images={event.images}
          title={event.title}
          gradient={event.gradient}
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, (max-width: 1280px) 33vw, 25vw"
        />

        {/* The glyph is only needed when there is no photograph to show. */}
        {event.images.length === 0 && (
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/20 text-white ring-1 ring-white/30 backdrop-blur-sm">
              <CategoryIcon className="h-5 w-5" strokeWidth={1.75} />
            </span>
          </span>
        )}

        <span className="absolute bottom-1.5 end-1.5 z-10 flex items-center gap-1 rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-bold text-slate-700 backdrop-blur dark:bg-slate-900/95 dark:text-slate-300">
          <MapPin className="h-2.5 w-2.5 text-blue-600 dark:text-blue-400" />
          <span className="max-w-[110px] truncate">
            {event.mode === "ONLINE" ? event.city : event.venue}
          </span>
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3">
        {/* Date */}
        <p className="flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <Clock className="h-3 w-3 shrink-0 text-blue-500 dark:text-blue-400" />
          {event.dateTime}
        </p>

        {/* Title */}
        <h3
          className={`line-clamp-2 text-sm font-bold leading-5 transition-colors duration-200 ${
            event.promoted
              ? "text-amber-900 group-hover:text-amber-700 dark:text-amber-100 dark:group-hover:text-amber-300"
              : "text-slate-800 group-hover:text-blue-700 dark:text-slate-100 dark:group-hover:text-blue-300"
          }`}
        >
          {event.title}
        </h3>

        {/* Organizer */}
        <div className="flex items-center gap-2">
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white ${
              event.promoted
                ? "bg-gradient-to-br from-amber-500 to-yellow-600 text-amber-950"
                : "bg-gradient-to-br from-blue-500 to-indigo-600"
            }`}
          >
            {event.organizer.replace(/^(مهندس|دکتر)\s*/, "").charAt(0)}
          </span>
          <p className="min-w-0 text-[11px]">
            <span className="block truncate font-bold text-slate-700 dark:text-slate-300">
              {event.organizer}
            </span>
            <span className="block truncate text-[10px] text-slate-400 dark:text-slate-500">
              برگزارکننده
            </span>
          </p>
        </div>

        {/* Urgency */}
        {event.seatsLeft !== null && (
          <span className="w-fit rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-500 dark:bg-red-950 dark:text-red-400">
            {toFa(event.seatsLeft)} صندلی مانده
          </span>
        )}
      </div>

      {/* Pricing + CTA — the card opens the event's own page, where the
          sign-up button lives. */}
      <div
        className={`mt-auto space-y-2 border-t px-3 py-2.5 ${
          event.promoted
            ? "border-amber-200/80 dark:border-amber-800/60"
            : "border-slate-100 dark:border-slate-800"
        }`}
      >
        <p className="flex items-center gap-1 text-[11px] font-bold text-slate-700 dark:text-slate-300">
          <User className="h-3 w-3 text-slate-400 dark:text-slate-500" />
          {event.price === null ? (
            <span className="text-emerald-600 dark:text-emerald-400">ورود رایگان</span>
          ) : (
            <>شهریه ثبت نام: {faPrice(event.price)}</>
          )}
        </p>
        <Link
          href={eventHref(event.slug, event.token)}
          className={`block w-full rounded-lg py-2 text-center text-xs font-bold shadow-sm transition-all duration-200 active:scale-[0.98] ${
            event.promoted
              ? "bg-gradient-to-l from-amber-400 to-yellow-300 text-amber-950 hover:from-amber-300 hover:to-yellow-200"
              : "bg-blue-600 text-white hover:bg-blue-700"
          }`}
        >
          {event.price === null ? "رزرو سریع صندلی" : "ثبت نام مستقیم"}
        </Link>
      </div>
    </article>
  );
}
