import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import { ArrowRight, BadgeCheck, CalendarDays, MapPin, ShieldX, Ticket } from "lucide-react";
import { formatJalaliDateTime } from "@/lib/jalali";
import { prisma } from "@/lib/prisma";
import { createSeoMetadata } from "@/lib/seo";
import { verifyTicketQr } from "@/lib/ticket-qr";

type VerifyPageProps = { params: Promise<{ token: string }> };

/* The signature is checked and the registration is re-read on every scan. */
export const instant = false;

export const metadata: Metadata = createSeoMetadata({
  title: "بررسی اعتبار بلیت",
  description: "نتیجهٔ بررسی اعتبار بلیت رویدادهای Kooja",
  path: "/verify",
  noIndex: true,
});

type TicketResult = {
  valid: boolean;
  title?: string;
  ticketCode?: string;
  dateTime?: string;
  venue?: string;
};

/**
 * The QR only carries a signed id triple. A valid signature proves Kooja
 * issued the ticket; the row proves it was not cancelled afterwards. Nothing
 * about the participant is read or shown here.
 */
async function checkTicket(token: string): Promise<TicketResult> {
  const claims = verifyTicketQr(token);
  if (!claims) return { valid: false };

  const registration = await prisma.registration.findFirst({
    where: { id: claims.r, eventId: claims.e, ticketCode: claims.c },
    include: { event: true },
  });
  if (!registration) return { valid: false };

  const event = registration.event;
  const details: TicketResult = {
    valid: registration.status === "CONFIRMED" && event.status !== "CANCELLED",
    title: event.title,
    ticketCode: registration.ticketCode,
    dateTime: formatJalaliDateTime(event.startsAt),
    venue: event.mode === "ONLINE" ? "آنلاین" : `${event.venue}${event.city ? `، ${event.city}` : ""}`,
  };
  return details;
}

export default async function VerifyPage({ params }: VerifyPageProps) {
  await connection();

  const { token } = await params;
  const result = await checkTicket(token);

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12 font-dana">
      <div className="w-full max-w-lg">
        <Link
          href="/events"
          className="mb-5 inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 transition-colors hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
        >
          <ArrowRight className="h-4 w-4" />
          فهرست رویدادها
        </Link>

        <section
          className={`overflow-hidden rounded-3xl border bg-white shadow-lg dark:bg-slate-900 ${
            result.valid
              ? "border-emerald-200 dark:border-emerald-900"
              : "border-red-200 dark:border-red-900"
          }`}
        >
          {/* Status band */}
          <div
            className={`flex flex-col items-center px-6 py-9 text-center ${
              result.valid
                ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                : "bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200"
            }`}
          >
            <span className="grid h-16 w-16 place-items-center rounded-2xl bg-white shadow-sm dark:bg-slate-900">
              {result.valid ? (
                <BadgeCheck className="h-9 w-9 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <ShieldX className="h-9 w-9 text-red-600 dark:text-red-400" />
              )}
            </span>
            <h1 className="mt-4 text-xl font-extrabold sm:text-2xl">
              {result.valid ? "بلیت معتبر است" : "بلیت معتبر نیست"}
            </h1>
            <p className="mt-2 max-w-sm text-xs leading-6 opacity-80 sm:text-sm">
              {result.valid
                ? "این بلیت توسط Kooja صادر شده و ثبتنام آن هنوز تأیید است."
                : "این کد توسط Kooja صادر نشده یا ثبتنام آن لغو شده است."}
            </p>
          </div>

          {/* Ticket facts — event information only, no personal data. */}
          {result.title && (
            <div className="space-y-4 px-6 py-7">
              <div className="flex items-start gap-3">
                <Ticket className="mt-0.5 h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500">
                    نام رویداد
                  </p>
                  <p className="mt-0.5 text-sm font-extrabold leading-6 text-slate-800 dark:text-slate-100">
                    {result.title}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-950/60">
                <p className="text-[11px] font-bold text-slate-400 dark:text-slate-500">
                  کد بلیت
                </p>
                <p
                  dir="ltr"
                  className="mt-1 font-mono text-lg font-extrabold tracking-wider text-slate-800 dark:text-slate-100"
                >
                  {result.ticketCode}
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <p className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
                  <span>{result.dateTime}</span>
                </p>
                <p className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
                  <span className="min-w-0">{result.venue}</span>
                </p>
              </div>
            </div>
          )}

          <p className="border-t border-slate-100 px-6 py-4 text-center text-[11px] leading-5 text-slate-400 dark:border-slate-800 dark:text-slate-500">
            این صفحه فقط اعتبار بلیت را نشان میدهد و هیچ اطلاعات شخصی را افشا نمیکند.
          </p>
        </section>
      </div>
    </main>
  );
}
