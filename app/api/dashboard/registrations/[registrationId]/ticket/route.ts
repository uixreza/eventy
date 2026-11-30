import { NextResponse } from "next/server";
import { formatJalaliDateTime } from "@/lib/jalali";
import { prisma } from "@/lib/prisma";
import { getSiteUrl } from "@/lib/seo";
import { getSession } from "@/lib/session";
import { signTicketQr } from "@/lib/ticket-qr";
import type { EventLifecycle, RegistrationState, TicketPdfData } from "@/lib/event-types";

type RouteContext = { params: Promise<{ registrationId: string }> };

/**
 * `GET /api/dashboard/registrations/[id]/ticket`
 *
 * The PDF button fetches the ticket here instead of trusting the dashboard
 * envelope. This read is owner-only and uncached: the code, the event title
 * and the signed QR URL all come from the same current database row.
 */
export async function GET(request: Request, context: RouteContext) {
  const session = await getSession();
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { registrationId } = await context.params;
  const registration = await prisma.registration.findFirst({
    where: { id: registrationId, userId },
    include: { event: true },
  });

  if (!registration || !registration.ticketCode) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const event = registration.event;
  const token = signTicketQr({
    r: registration.id,
    e: event.id,
    c: registration.ticketCode,
  });

  /* Production QR codes point at the public domain. Local development uses
     the actual request host so a scan on the same machine resolves. */
  const origin =
    process.env.NODE_ENV === "production"
      ? getSiteUrl()
      : new URL(request.url).origin;

  const data: TicketPdfData = {
    registrationId: registration.id,
    title: event.title,
    ticketCode: registration.ticketCode,
    dateTime: formatJalaliDateTime(event.startsAt),
    venue: event.mode === "ONLINE" ? "آنلاین" : `${event.venue}${event.city ? `، ${event.city}` : ""}`,
    status: registration.status as RegistrationState,
    eventStatus: event.status as EventLifecycle,
    verifyUrl: `${origin}/verify/${token}`,
  };

  return NextResponse.json(data);
}
