import { connection } from "next/server";
import { notFound, permanentRedirect } from "next/navigation";
import { eventHref } from "@/lib/event-url";
import { isValidEventToken } from "@/lib/event-token";
import { prisma } from "@/lib/prisma";

type ShortEventPageProps = { params: Promise<{ slug: string }> };

/* The short address only resolves to the canonical one; no static shell. */
export const instant = false;

/** Drafts and rejected events never get a public URL, even with a valid token. */
function isPublicStatus(status: string): boolean {
  return status === "PUBLISHED" || status === "CANCELLED";
}

/**
 * `/e/<token>` is the short link the share button copies. Proxy normally
 * resolves it to a real 308 before rendering; this page is the fallback for
 * cases where that pre-stream check could not reach the database.
 *
 * This route shares the `[slug]` folder name with its child route because the
 * Next custom server requires one parameter name per path depth. Here that
 * single segment is a token, not a slug; the token is the permanent identity.
 */
export default async function ShortEventPage({ params }: ShortEventPageProps) {
  await connection();

  const { slug: token } = await params;
  if (!isValidEventToken(token)) notFound();

  const event = await prisma.event.findUnique({
    where: { token },
    select: { slug: true, status: true },
  });
  if (!event || !isPublicStatus(event.status)) notFound();

  permanentRedirect(eventHref(event.slug, token));
}
