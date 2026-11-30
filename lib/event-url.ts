/**
 * Public event URLs.
 *
 * The canonical address carries the title slug for humans and search engines;
 * the short token address is the permanent redirect source and the link the
 * share button copies. Tokens are alphanumeric, so encoding is a no-op today,
 * but every URL is built here so that never becomes an assumption.
 */

/** Canonical, human-readable URL: `/e/<slug>/<token>`. */
export function eventHref(slug: string, token: string): string {
  return `/e/${encodeURIComponent(slug)}/${encodeURIComponent(token)}`;
}

/** Short share URL: `/e/<token>`. It redirects to the canonical address. */
export function eventShareHref(token: string): string {
  return `/e/${encodeURIComponent(token)}`;
}
