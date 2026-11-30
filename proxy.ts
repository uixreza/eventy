import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { decode } from "next-auth/jwt";
import { eventHref } from "./lib/event-url";
import { isValidEventToken } from "./lib/event-token";
import { prisma } from "./lib/prisma";

/**
 * Route gate for protected areas and the two public event URL shapes.
 *
 * The dashboard check only reads the signed session cookie. Event checks are
 * single indexed lookups: with Cache Components a request-time `redirect()` or
 * `notFound()` inside the page arrives after the prerendered shell has fixed
 * the response at 200, so real statuses have to be decided here. The pages
 * repeat the same checks as defense in depth.
 */

const COOKIE_NAMES = ["authjs.session-token", "__Secure-authjs.session-token"] as const;

type PublicEvent = { slug: string; status: string };

async function readSession(request: NextRequest) {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) return null;

  for (const name of COOKIE_NAMES) {
    const token = request.cookies.get(name)?.value;
    if (!token) continue;

    try {
      /* Auth.js derives the JWT key from the cookie name — the salt has to be
         the same one the session was signed with. */
      return await decode({ token, secret, salt: name });
    } catch {
      /* Wrong key for this cookie variant — fall through to the next one. */
    }
  }

  return null;
}

/** Next may hand us either the encoded or the decoded form of a Persian slug. */
function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Bare `/e` and `/events` are not detail routes, so the router handles them. */
function eventSegments(pathname: string): string[] | null {
  const parts = pathname.split("/").filter(Boolean);
  return parts[0] === "e" ? parts.slice(1).map(decodeSegment) : null;
}

/**
 * `undefined` means the lookup itself failed: let the page handle that case
 * instead of turning a public link into a proxy error during a DB outage.
 */
async function findPublicEvent(token: string): Promise<PublicEvent | null | undefined> {
  try {
    return await prisma.event.findFirst({
      where: { token, status: { in: ["PUBLISHED", "CANCELLED"] } },
      select: { slug: true, status: true },
    });
  } catch {
    return undefined;
  }
}

function notFoundResponse(request: NextRequest) {
  /* Rewrite to the built-in not-found route so visitors still see the app's
     404 page while the response keeps its 404 status. */
  return NextResponse.rewrite(new URL("/_not-found", request.url), { status: 404 });
}

function permanentRedirectResponse(request: NextRequest, path: string) {
  return NextResponse.redirect(new URL(path, request.url), 308);
}

export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const segments = eventSegments(pathname);
  if (segments) {
    if (segments.length === 1 || segments.length === 2) {
      const token = segments[segments.length - 1];
      if (!isValidEventToken(token)) return notFoundResponse(request);

      const event = await findPublicEvent(token);
      if (event === undefined) return NextResponse.next();
      if (!event) return notFoundResponse(request);

      const canonical = eventHref(event.slug, token);

      /* `/e/<token>` is the share link; `/e/<slug>/<token>` is canonical. An
         edited title makes the old slug stale, so it redirects to the current
         human-readable address rather than serving a duplicate page. */
      if (segments.length === 1 || segments[0] !== event.slug) {
        return permanentRedirectResponse(request, canonical);
      }
      return NextResponse.next();
    }
    return NextResponse.next();
  }

  const legacySlug = pathname.startsWith("/events/")
    ? decodeSegment(pathname.slice("/events/".length))
    : null;
  if (legacySlug !== null && !legacySlug.includes("/")) {
    try {
      const event = await prisma.event.findFirst({
        where: { slug: legacySlug },
        select: { slug: true, token: true },
      });
      if (event?.token) {
        return permanentRedirectResponse(request, eventHref(event.slug, event.token));
      }
      return notFoundResponse(request);
    } catch {
      /* Config-time redirects and the page cover rows known at build time. */
    }
  }

  const isDashboard = pathname === "/dashboard" || pathname.startsWith("/dashboard/");
  const isConsole = pathname === "/console" || pathname.startsWith("/console/");
  if (!isDashboard && !isConsole) return NextResponse.next();

  const session = await readSession(request);

  /* No (valid) session → the auth page. It opens the same phone/OTP modal as
     the marketing CTAs, then returns to the route the visitor asked for. */
  if (!session?.id) {
    const authUrl = new URL("/auth", request.nextUrl);
    authUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(authUrl);
  }

  /* /console is admin-only; everyone else belongs in their own dashboard. */
  if (isConsole && session.role !== "ADMIN") {
    return NextResponse.redirect(new URL("/dashboard", request.nextUrl));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/console/:path*", "/e/:token", "/e/:slug/:token", "/events/:slug"],
};
