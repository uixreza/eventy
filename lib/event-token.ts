import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";

/** Pattern accepted by `/e/[token]` for both metadata and page rendering. */
export const EVENT_TOKEN_PATTERN = /^[A-Za-z0-9]{6,12}$/;

/** 8-character base62 tokens — short, case-sensitive, no numeric ids. */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const TOKEN_LENGTH = 8;
/** Drop the last few byte values so every alphabet character is equally likely. */
const BYTE_LIMIT = 256 - (256 % ALPHABET.length);

export function isValidEventToken(token: string): boolean {
  return EVENT_TOKEN_PATTERN.test(token);
}

/** Generate one random 8-character alphanumeric token. */
export function generateEventToken(): string {
  let token = "";
  while (token.length < TOKEN_LENGTH) {
    for (const byte of randomBytes(TOKEN_LENGTH - token.length)) {
      if (byte >= BYTE_LIMIT) continue;
      token += ALPHABET[byte % ALPHABET.length];
      if (token.length === TOKEN_LENGTH) break;
    }
  }
  return token;
}

/**
 * Prisma reports a duplicate token with P2002. Raw SQL in the backfill script
 * reports P2010 instead, so both shapes are recognized here.
 */
export function isTokenConflict(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;

  if (error.code === "P2002") {
    const target = error.meta?.target;
    return Array.isArray(target)
      ? target.includes("token")
      : String(target ?? "").includes("token");
  }

  if (error.code === "P2010") {
    const message = String(error.meta?.message ?? "");
    return /token/i.test(message) && /unique|duplicate/i.test(message);
  }

  return false;
}

/**
 * Retry a create/update with a fresh token until the unique constraint stops
 * complaining. Collisions are rare, but a permanent URL must never be reused.
 */
export async function withUniqueTokenRetry<T>(
  attempt: (token: string) => Promise<T>,
): Promise<T> {
  for (let remaining = 8; remaining > 0; remaining -= 1) {
    try {
      return await attempt(generateEventToken());
    } catch (error) {
      if (!isTokenConflict(error) || remaining === 1) throw error;
    }
  }
  /* The loop always returns or throws; this keeps TypeScript happy. */
  throw new Error("Token generation failed");
}
