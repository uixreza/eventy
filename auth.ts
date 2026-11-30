import { randomUUID } from "node:crypto";
import NextAuth, { type DefaultSession } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import type { Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  isValidBirthDate,
  isValidNationalId,
  normalizeDigits,
  normalizeName,
  isValidName,
} from "@/lib/auth-flow";

/**
 * NextAuth (Auth.js v5) config.
 *
 * Phone sign-in is a one-time code: `verifyOtp` stamps the code, `authorize`
 * requires that stamp and consumes it, and the OTP can never be replayed.
 *
 * Google sign-in is a second door to the same `User` table. A brand-new Google
 * account has no local row yet, so its OAuth profile is parked in a
 * short-lived `GoogleOnboarding` row and the session carries only that token.
 * The user completes the phone/profile step, then a single-use credentials
 * sign-in swaps the pending session for one tied to the real local user. The
 * phone is stored as entered but is **not** treated as proven — `phoneVerified`
 * stays false until an OTP is typed in settings.
 */

type Profile = { name: string; nationalId: string; birthDate: Date };

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Server-side re-validation of everything step three collected. */
function readProfile(credentials: Record<string, unknown> | undefined): Profile | null {
  const name = normalizeName(asString(credentials?.name));
  const nationalId = normalizeDigits(asString(credentials?.nationalId));
  const birthDate = asString(credentials?.birthDate);

  if (!isValidName(name) || !isValidNationalId(nationalId) || !isValidBirthDate(birthDate)) {
    return null;
  }

  return { name, nationalId, birthDate: new Date(`${birthDate}T00:00:00.000Z`) };
}

/** How long a fresh Google handoff may sit unfinished. */
const GOOGLE_ONBOARDING_TTL_MS = 10 * 60 * 1000;

const googleId = process.env.AUTH_GOOGLE_ID ?? process.env.GOOGLE_CLIENT_ID;
const googleSecret = process.env.AUTH_GOOGLE_SECRET ?? process.env.GOOGLE_CLIENT_SECRET;
const googleProvider = googleId && googleSecret ? [Google({ clientId: googleId, clientSecret: googleSecret })] : [];

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: Role;
      /** False until an OTP proved the number; gates event creation. */
      phoneVerified: boolean;
      /** Present only while a Google sign-in still needs its phone step. */
      googleOnboarding?: string;
    } & DefaultSession["user"];
  }

  interface User {
    role: Role;
    phone: string;
    phoneVerified?: boolean;
    googleOnboarding?: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    role: Role;
    phoneVerified?: boolean;
    googleOnboarding?: string;
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt", maxAge: 60 * 60 * 24 * 30 },
  /* There is no dedicated login page — the flow lives in the modal on `/`. */
  pages: { signIn: "/" },
  providers: [
    Credentials({
      credentials: {
        phone: { label: "شماره موبایل", type: "tel" },
        mode: { label: "نحوه ورود", type: "text" },
        name: { label: "نام و نام خانوادگی", type: "text" },
        nationalId: { label: "کد ملی", type: "text" },
        birthDate: { label: "تاریخ تولد", type: "date" },
        onboardingToken: { label: "توکن تکمیل ثبت نام", type: "text" },
      },
      authorize: async (credentials) => {
        /* ── Google handoff: no OTP, but the token must be server-issued and
           it must match the phone/local row it is trying to sign into. ──── */
        if (credentials?.mode === "google-complete") {
          const phone = normalizeDigits(asString(credentials.phone));
          const token = asString(credentials.onboardingToken);
          if (!/^09\d{9}$/.test(phone) || !token) return null;

          const onboarding = await prisma.googleOnboarding.findUnique({
            where: { token },
          });
          if (
            !onboarding ||
            onboarding.consumedAt ||
            onboarding.expiresAt.getTime() <= Date.now()
          ) {
            return null;
          }

          const user = await prisma.user.findUnique({ where: { phone } });
          if (!user || user.googleId !== onboarding.sub || user.bannedAt) return null;

          await prisma.googleOnboarding.update({
            where: { id: onboarding.id },
            data: { consumedAt: new Date() },
          });

          return {
            id: user.id,
            name: user.name,
            phone: user.phone,
            role: user.role,
            phoneVerified: user.phoneVerified,
          };
        }

        /* ── Phone + OTP flow ───────────────────────────────────────────── */
        const phone = normalizeDigits(asString(credentials?.phone));
        if (!/^09\d{9}$/.test(phone)) return null;

        /* Only a code this phone number already proved it owns may open a
           session, and only until it expires. */
        const otp = await prisma.otpCode.findFirst({
          where: {
            phone,
            verifiedAt: { not: null },
            consumedAt: null,
            expiresAt: { gt: new Date() },
          },
          orderBy: { createdAt: "desc" },
        });
        if (!otp) return null;

        let user = await prisma.user.findUnique({ where: { phone } });

        if (credentials?.mode === "signup") {
          const profile = readProfile(credentials as Record<string, unknown>);
          if (!profile) return null;

          if (!user) {
            try {
              user = await prisma.user.create({
                data: { phone, ...profile, phoneVerified: true },
              });
            } catch {
              /* Two tabs finished signup at once — the winner's row is the
                 account, so fall back to reading it. */
              user = await prisma.user.findUnique({ where: { phone } });
            }
          }
        } else if (!user) {
          /* Login path: the account has to exist already. */
          return null;
        }
        if (!user) return null;

        /* An admin ban outranks a perfectly valid code: no session is ever
           minted for a blocked account. */
        if (user.bannedAt) return null;

        /* A typed OTP is proof of this number, even for an account that got
           here through Google without one. */
        await prisma.user.update({
          where: { id: user.id },
          data: { phoneVerified: true },
        });

        await prisma.otpCode.update({
          where: { id: otp.id },
          data: { consumedAt: new Date() },
        });

        return {
          id: user.id,
          name: user.name,
          phone: user.phone,
          role: user.role,
          phoneVerified: true,
        };
      },
    }),
    ...googleProvider,
  ],
  callbacks: {
    /* A banned Google account is refused before a pending session exists. */
    async signIn({ account }) {
      if (account?.provider !== "google") return true;
      const sub = account.providerAccountId;
      if (!sub) return false;
      const user = await prisma.user.findUnique({
        where: { googleId: sub },
        select: { bannedAt: true },
      });
      return !user?.bannedAt;
    },
    async jwt({ token, user, account, profile }) {
      /* First leg of Google sign-in: either an existing linked account or a
         short-lived handoff row. This runs once with `account` present; on
         later session reads the token is simply passed through. */
      if (account?.provider === "google") {
        const sub = account.providerAccountId || asString((profile as { sub?: string })?.sub);
        if (!sub) return token;

        const existing = await prisma.user.findUnique({
          where: { googleId: sub },
          select: { id: true, name: true, role: true, phoneVerified: true, bannedAt: true },
        });

        if (existing && !existing.bannedAt) {
          token.id = existing.id;
          token.role = existing.role;
          token.name = existing.name;
          token.phoneVerified = existing.phoneVerified;
          token.googleOnboarding = undefined;
          return token;
        }

        if (existing?.bannedAt) return token;

        const onboarding = await prisma.googleOnboarding.create({
          data: {
            token: randomUUID(),
            sub,
            email: typeof user?.email === "string" ? user.email : null,
            name: normalizeName(asString(user?.name)) || null,
            expiresAt: new Date(Date.now() + GOOGLE_ONBOARDING_TTL_MS),
          },
        });

        token.id = "";
        token.role = "USER";
        token.name = user?.name ?? null;
        token.phoneVerified = false;
        token.googleOnboarding = onboarding.token;
        return token;
      }

      /* Credentials sign-in — either the phone/OTP path or the Google
         completion path — always replaces any pending handoff. */
      if (user?.id) {
        token.id = user.id;
        token.role = user.role;
        token.name = user.name;
        token.phoneVerified = user.phoneVerified ?? false;
        token.googleOnboarding = undefined;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.id ?? "";
      session.user.role = token.role ?? "USER";
      session.user.phoneVerified = token.phoneVerified ?? false;
      session.user.googleOnboarding = token.googleOnboarding;
      session.user.name = token.name ?? null;
      return session;
    },
  },
});
