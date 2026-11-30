import { connection } from "next/server";
import { notFound, permanentRedirect } from "next/navigation";
import { eventHref } from "@/lib/event-url";
import { prisma } from "@/lib/prisma";

type LegacyEventPageProps = { params: Promise<{ slug: string }> };

/* The legacy route only resolves a slug to the current canonical URL. */
export const instant = false;

/** Percent-encoded Persian slugs arrive encoded in `params` on some requests. */
function decodeSlug(value: string): string {
  if (!value.includes("%")) return value;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Runtime fallback for `/events/[slug]`. `next.config.ts` serves permanent
 * 308 rules for slugs known at build time; this lookup covers events published
 * afterwards and any slug form the config pattern missed. Either way the old
 * URL never serves a second copy of the event page.
 */
export default async function LegacyEventPage({ params }: LegacyEventPageProps) {
  await connection();

  const { slug } = await params;
  const event = await prisma.event.findFirst({
    where: { slug: decodeSlug(slug) },
    select: { slug: true, token: true },
  });

  if (!event?.token) notFound();
  permanentRedirect(eventHref(event.slug, event.token));
}
