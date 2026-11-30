import type { Metadata } from "next";

const DEFAULT_SITE_URL = "https://kooja.ir";
const DEFAULT_IMAGE = "/assets/images/hero.webp";

/**
 * Public, absolute base URL used for canonical links, Open Graph images and
 * sitemap entries. Deployments can override it without a code change.
 */
export function getSiteUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_SITE_URL ?? process.env.SITE_URL ?? DEFAULT_SITE_URL;
  return configured.replace(/\/+$/, "");
}

/** Turn an app-relative path into a fully qualified URL for metadata. */
export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${getSiteUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

type SeoMetadataOptions = {
  title: string;
  description: string;
  /** App-relative path, used for both canonical and social URLs. */
  path: string;
  keywords?: string[];
  /** App-relative or absolute social preview image. */
  image?: string | null;
  noIndex?: boolean;
  type?: "website" | "article";
  /** ISO date used for `article:published_time` on event pages. */
  publishedTime?: string;
  /** Extra `<meta>` tags, e.g. Open Graph event dates and location. */
  additionalMeta?: Record<string, string>;
};

/**
 * Shared metadata builder so every public route gets the same complete set of
 * tags — title, description, canonical, Open Graph, Twitter/X and robots.
 */
export function createSeoMetadata({
  title,
  description,
  path,
  keywords,
  image = DEFAULT_IMAGE,
  noIndex = false,
  type = "website",
  publishedTime,
  additionalMeta,
}: SeoMetadataOptions): Metadata {
  const url = absoluteUrl(path);
  const images = [absoluteUrl(image ?? DEFAULT_IMAGE)];

  return {
    title,
    description,
    keywords,
    alternates: { canonical: url },
    openGraph: {
      type,
      siteName: "Kooja",
      locale: "fa_IR",
      url,
      title,
      description,
      images,
      ...(publishedTime ? { publishedTime } : {}),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images,
    },
    ...(additionalMeta ? { other: additionalMeta } : {}),
    robots: noIndex
      ? { index: false, follow: false }
      : {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            "max-image-preview": "large",
            "max-snippet": -1,
            "max-video-preview": -1,
          },
        },
  };
}

/** Escape `<` so a JSON-LD script can never be closed by dynamic event text. */
export function jsonLd(value: object): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
