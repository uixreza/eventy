"use client";

import Image from "next/image";
import { CalendarDays, Clock, Crown, MapPin, Monitor, Ticket, Users } from "lucide-react";
import { categoryIcon, FALLBACK_ICON } from "@/lib/category-icons";
import { eventImageUrl, isLocalEventPreview } from "@/lib/event-images";
import { faNumber, toFa } from "@/lib/utils";

/**
 * Live card preview. Every value is handed in by the wizard's current state;
 * the category glyph comes from the database-backed icon map and the organizer
 * name from the server-loaded profile.
 */
export default function EventPreview({
  title,
  category,
  categoryIcons,
  description,
  images,
  gradient,
  mode,
  venue,
  city,
  dateLabel,
  duration,
  organizerName,
  priceType,
  price,
  capacity,
  capacityUnlimited,
  highlights,
  agenda,
  promoted,
  compact = false,
}: {
  title: string;
  category: string;
  categoryIcons: Record<string, string>;
  description: string;
  images: string[];
  gradient: string;
  mode: "inperson" | "online";
  venue: string;
  city: string;
  dateLabel: string;
  duration: number;
  organizerName: string;
  priceType: "free" | "paid";
  price: number;
  capacity: string;
  capacityUnlimited: boolean;
  highlights: string[];
  agenda: { time: string; title: string }[];
  promoted: boolean;
  compact?: boolean;
}) {
  const CategoryIcon = category
    ? categoryIcon(categoryIcons[category] ?? FALLBACK_ICON).icon
    : null;
  const cover = images[0];

  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg shadow-slate-200/60 dark:border-slate-700 dark:bg-slate-900 dark:shadow-black/30">
      <div className={`relative aspect-video bg-gradient-to-br ${gradient}`}>
        {cover && (
          <Image
            src={isLocalEventPreview(cover) ? cover : eventImageUrl(cover)}
            alt=""
            fill
            unoptimized
            sizes="(max-width: 1024px) 100vw, 420px"
            className="object-cover"
          />
        )}
        <div className="absolute inset-0 bg-slate-950/10" />

        {!cover && CategoryIcon && (
          <span className="absolute inset-0 grid place-items-center">
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white/15 text-white ring-1 ring-white/25 backdrop-blur-sm">
              <CategoryIcon className="h-7 w-7" strokeWidth={1.75} />
            </span>
          </span>
        )}

        <div className="absolute start-3 top-3 flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-slate-950/80 px-2.5 py-1 text-[10px] font-bold text-slate-100 backdrop-blur">
            {category || "بدون دسته"}
          </span>
          {promoted && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold text-amber-700 ring-1 ring-amber-400/50 backdrop-blur dark:bg-amber-500/20 dark:text-amber-300 dark:ring-amber-500/40">
              <Crown className="h-3 w-3" />
              ویژه
            </span>
          )}
        </div>

        <div className="absolute bottom-3 start-3 end-3 flex items-end justify-between gap-2">
          <span className="inline-flex max-w-[70%] items-center gap-1 rounded-full bg-slate-950/80 px-2.5 py-1 text-[10px] font-bold text-slate-100 backdrop-blur">
            {mode === "online" ? (
              <Monitor className="h-3 w-3 shrink-0 text-blue-300" />
            ) : (
              <MapPin className="h-3 w-3 shrink-0 text-blue-300" />
            )}
            <span className="truncate" dir="auto">
              {mode === "online" ? "آنلاین" : venue || city || "مکان اعلام شود"}
            </span>
          </span>
          <span className="rounded-full bg-slate-950/80 px-2.5 py-1 font-mono text-[10px] tabular-nums text-slate-100 backdrop-blur">
            +{toFa(duration)} ساعت
          </span>
        </div>
      </div>

      <div className="space-y-3 p-4">
        <p className="flex items-center gap-1.5 text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
          <CalendarDays className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
          {dateLabel}
        </p>
        <h3
          className={`line-clamp-2 text-base font-bold leading-7 ${
            title.trim() ? "text-slate-900 dark:text-slate-100" : "text-slate-400 dark:text-slate-600"
          }`}
          dir="auto"
        >
          {title.trim() || "عنوان رویداد شما اینجا نمایش داده می‌شود"}
        </h3>
        {!compact && description.trim() && (
          <p className="line-clamp-2 text-xs leading-5 text-slate-500 dark:text-slate-400" dir="auto">
            {description.trim()}
          </p>
        )}

        <div className="flex items-center gap-2.5 border-t border-slate-200 pt-3 dark:border-slate-700">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 text-xs font-bold text-white">
            {(organizerName || "ک").trim().charAt(0)}
          </span>
          <span className="min-w-0 text-xs">
            <span className="block truncate font-bold text-slate-800 dark:text-slate-200" dir="auto">
              {organizerName || "برگزارکننده"}
            </span>
            <span className="block font-mono text-[10px] text-slate-500 dark:text-slate-400">
              برگزارکننده
            </span>
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
          <p className="flex items-center gap-1.5 text-[11px] font-bold">
            <Ticket className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            {priceType === "free" ? (
              <span className="text-emerald-600 dark:text-emerald-400">ورود رایگان</span>
            ) : price > 0 ? (
              <span className="tabular-nums text-slate-700 dark:text-slate-200">
                {faNumber(price)} تومان
              </span>
            ) : (
              <span className="text-slate-500">قیمت مشخص نشده</span>
            )}
          </p>
          <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
            <Users className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate tabular-nums">
              {capacityUnlimited || !capacity
                ? "نامحدود"
                : `${faNumber(Number(capacity))} نفر`}
            </span>
          </p>
        </div>

        {!compact && highlights.length > 0 && (
          <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
            <p className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
              چه چیزی در انتظارتان است؟
            </p>
            <ul className="mt-2 space-y-1.5">
              {highlights.map((item, index) => (
                <li
                  key={`${item}-${index}`}
                  className="flex items-start gap-1.5 text-[11px] leading-5 text-slate-500 dark:text-slate-400"
                  dir="auto"
                >
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        )}

        {!compact && agenda.length > 0 && (
          <div className="border-t border-slate-200 pt-3 dark:border-slate-700">
            <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300">
              <Clock className="h-3 w-3 text-blue-600 dark:text-blue-400" />
              برنامه زمانی
            </p>
            <ol className="mt-2 space-y-2">
              {agenda.map((row, index) => (
                <li key={`${row.time}-${index}`} className="flex gap-2 text-[11px] leading-5">
                  <span
                    className="w-12 shrink-0 font-mono tabular-nums text-blue-700 dark:text-blue-400"
                    dir="ltr"
                  >
                    {toFa(row.time)}
                  </span>
                  <span className="text-slate-700 dark:text-slate-300" dir="auto">
                    {row.title}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </article>
  );
}
