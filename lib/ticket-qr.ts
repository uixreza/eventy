import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Signed claims carried by a ticket's QR code.
 *
 * The QR contains only a URL to `/verify/<token>`. The token is an HMAC of the
 * three facts that identify a ticket, so a scanner can prove the ticket was
 * issued by Kooja without the URL exposing the participant's name, phone or
 * account id. The page still re-reads the registration to catch a later
 * cancellation — the signature proves *issuance*, the database proves *now*.
 */
export type TicketQrClaims = {
  /** Registration row id — short names keep the QR compact. */
  r: string;
  /** Event row id. */
  e: string;
  /** Printed ticket code, e.g. `RD-2481`. */
  c: string;
};

const VERSION = "v1";

function signingSecret(): string {
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!secret) {
    throw new Error("AUTH_SECRET is required to sign ticket QR codes.");
  }
  return secret;
}

function signPayload(payload: string): string {
  return createHmac("sha256", signingSecret()).update(payload).digest("base64url");
}

/** Build the opaque, URL-safe token placed in a ticket's QR code. */
export function signTicketQr(claims: TicketQrClaims): string {
  const payload = Buffer.from(
    JSON.stringify({ v: VERSION, r: claims.r, e: claims.e, c: claims.c }),
    "utf8",
  ).toString("base64url");

  return `${payload}.${signPayload(payload)}`;
}

/**
 * Verify a token without trusting anything the URL says. A bad signature, a
 * wrong shape or a different version all read as "not a Kooja ticket".
 */
export function verifyTicketQr(token: string): TicketQrClaims | null {
  if (typeof token !== "string") return null;

  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payload, signature] = parts;
  if (!payload || !signature) return null;

  /* Compare the encoded signatures as bytes with a constant-time function so
     a scanner cannot probe the HMAC one character at a time. */
  const expected = Buffer.from(signPayload(payload), "utf8");
  const provided = Buffer.from(signature, "utf8");
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    return null;
  }

  try {
    const decoded: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!decoded || typeof decoded !== "object") return null;

    const value = decoded as Record<string, unknown>;
    if (
      value.v !== VERSION ||
      typeof value.r !== "string" ||
      typeof value.e !== "string" ||
      typeof value.c !== "string" ||
      !value.r ||
      !value.e ||
      !value.c
    ) {
      return null;
    }

    return { r: value.r, e: value.e, c: value.c };
  } catch {
    return null;
  }
}
