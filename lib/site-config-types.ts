/**
 * The serializable contact/limit row shared by the console form and its server
 * action. Kept free of `server-only` imports so both sides validate with the
 * same rules and the client can render the stored value immediately.
 */

export type SiteConfigData = {
  /** Support phone number, kept exactly as the admin typed it. */
  supportPhone: string;
  /** Platform-wide cap on attendees for a single event. */
  maxJoinNumber: number;
};

/** Singleton id — the table holds at most one settings row. */
export const SITE_CONFIG_ID = "primary";

/** What the console shows when the singleton row has never been saved. */
export const DEFAULT_SITE_CONFIG: SiteConfigData = {
  supportPhone: "۰۲۱-۹۱۰۰۱۲۳۴",
  maxJoinNumber: 500,
};

export const MIN_JOIN_NUMBER = 1;
export const MAX_JOIN_NUMBER = 100_000;

/**
 * Persian and Latin digits are both accepted in the input; the value is saved
 * as typed, so only the presence of a plausible phone number is checked here.
 */
export function isValidSupportPhone(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 7 || trimmed.length > 24) return false;
  if (!/^[0-9۰-۹+\-\s()]+$/.test(trimmed)) return false;

  const digits = trimmed
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[^0-9]/g, "");
  return digits.length >= 7;
}
