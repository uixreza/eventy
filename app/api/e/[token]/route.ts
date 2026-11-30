import { NextResponse } from "next/server";
import { getEventByToken, getRegistration, getSimilarEvents } from "@/lib/events";
import { isValidEventToken } from "@/lib/event-token";
import { getSession } from "@/lib/session";

type RouteContext = { params: Promise<{ token: string }> };

/**
 * `GET /api/e/[token]` — the same detail payload the old slug API returns,
 * but keyed by the short public token. The session and event reads happen at
 * request time, so the booking card always shows the visitor's own ticket.
 */
export async function GET(_request: Request, context: RouteContext) {
  const { token } = await context.params;
  if (!isValidEventToken(token)) return NextResponse.json(null);

  const session = await getSession();
  const userId = session?.user?.id;

  const found = await getEventByToken(token, userId);
  if (!found) return NextResponse.json(null);

  const { event, details, isOwner } = found;
  const [similar, registration] = await Promise.all([
    getSimilarEvents(event.id, event.category),
    userId ? getRegistration(event.id, userId) : Promise.resolve(null),
  ]);

  return NextResponse.json({
    event,
    details,
    similar,
    enrollment: { signedIn: Boolean(userId), isOwner, registration },
  });
}
