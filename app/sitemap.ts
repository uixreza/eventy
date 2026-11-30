import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { eventImageUrl } from "@/lib/event-images";
import { eventHref } from "@/lib/event-url";
import { prisma } from "@/lib/prisma";
import { absoluteUrl } from "@/lib/seo";

/**
 * Request-time sitemap. Reading the database without `use cache` and calling
 * `connection()` keeps it dynamic, so an event enters the sitemap as soon as
 * it is published — no rebuild or manual regeneration needed.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();

  const events = await prisma.event.findMany({
    where: { status: "PUBLISHED" },
    select: {
      slug: true,
      token: true,
      updatedAt: true,
      promoted: true,
      images: true,
    },
    orderBy: [{ promoted: "desc" }, { createdAt: "desc" }],
  });

  const staticPages: MetadataRoute.Sitemap = [
    {
      url: absoluteUrl("/"),
      lastModified: new Date(),
      changeFrequency: "daily",
      priority: 1,
    },
    {
      url: absoluteUrl("/events"),
      lastModified: new Date(),
      changeFrequency: "daily",
      priority: 0.9,
    },
    {
      url: absoluteUrl("/about"),
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: absoluteUrl("/rules"),
      lastModified: new Date(),
      changeFrequency: "yearly",
      priority: 0.4,
    },
    {
      url: absoluteUrl("/support"),
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.5,
    },
  ];

  const eventPages: MetadataRoute.Sitemap = events
    /* A row without a token predates the backfill; it must not enter the new
       URL scheme until it has one. */
    .filter((event) => Boolean(event.token))
    .map((event) => ({
      url: absoluteUrl(eventHref(event.slug, event.token)),
      lastModified: event.updatedAt,
      changeFrequency: "weekly",
      priority: event.promoted ? 0.9 : 0.7,
      images: event.images[0] ? [absoluteUrl(eventImageUrl(event.images[0]))] : undefined,
    }));

  return [...staticPages, ...eventPages];
}
