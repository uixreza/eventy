"use server";

import { randomInt } from "node:crypto";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import {
  OTP_LENGTH,
  OTP_MAX_ATTEMPTS,
  OTP_TTL_SECONDS,
  RESEND_SECONDS,
  isValidBirthDate,
  isValidName,
  isValidNationalId,
  normalizeDigits,
  normalizeName,
  normalizePhone,
  type OtpRequestResult,
  type OtpVerifyResult,
} from "@/lib/auth-flow";

/** Best-effort removal of a dead code — the row is useless from here on. */
async function discard(id: string): Promise<void> {
  try {
    await prisma.otpCode.delete({ where: { id } });
  } catch {
    /* already gone */
  }
}

/** The one refusal a blocked account gets, at every door of the flow. */
const BANNED_ERROR =
  "حساب شما مسدود شده است. برای پیگیری و رفع مسدودی با پشتیبانی تماس بگیرید.";

/**
 * Step 1 — issue a code for a phone number.
 *
 * Returns `isNew` so the modal knows whether a login (existing account, no
 * profile step) or a signup (profile step three) is about to happen. That
 * flag only changes which screens the user sees; it never bypasses the code.
 */
export async function requestOtp(rawPhone: string): Promise<OtpRequestResult> {
  const phone = normalizePhone(rawPhone);
  if (!phone) {
    return { ok: false, error: "شماره موبایل معتبر نیست. شماره را به‌صورت ۰۹۱۲۳۴۵۶۷۸۹ وارد کنید." };
  }

  /* A blocked account never even gets a code — the screen says why here,
     instead of the login failing later at the door with a vague error. */
  const account = await prisma.user.findUnique({
    where: { phone },
    select: { bannedAt: true },
  });
  if (account?.bannedAt) {
    return { ok: false, error: BANNED_ERROR };
  }

  const latest = await prisma.otpCode.findFirst({
    where: { phone },
    orderBy: { createdAt: "desc" },
  });

  if (latest && Date.now() - latest.createdAt.getTime() < RESEND_SECONDS * 1000) {
    const wait = Math.ceil(
      (RESEND_SECONDS * 1000 - (Date.now() - latest.createdAt.getTime())) / 1000,
    );
    return {
      ok: false,
      error: `کد جدید تا ${wait} ثانیه دیگر قابل ارسال است. همان کد قبلی را وارد کنید.`,
    };
  }

  const code = String(randomInt(100000, 1000000)).padStart(OTP_LENGTH, "0");

  /* Asking for a new code kills the previous one, verified or not. */
  await prisma.otpCode.deleteMany({ where: { phone } });
  await prisma.otpCode.create({
    data: { phone, code, expiresAt: new Date(Date.now() + OTP_TTL_SECONDS * 1000) },
  });

  /* TODO: hand the code to an SMS gateway. For now it only lives here —
     in production this must never log the code. In development we also hand
     it back to the modal so another device can sign in without a terminal. */
  const development = process.env.NODE_ENV === "development";
  if (development) {
    console.log(`\n  [OTP] ${phone} → ${code}  (valid ${OTP_TTL_SECONDS / 60} min)\n`);
  }

  return {
    ok: true,
    isNew: account === null,
    ...(development ? { devCode: code } : {}),
  };
}

/** Step 2 — check the code the user typed and stamp it as proven. */
export async function verifyOtp(rawPhone: string, rawCode: string): Promise<OtpVerifyResult> {
  const phone = normalizePhone(rawPhone);
  const code = normalizeDigits(rawCode);

  if (!phone) return { ok: false, error: "شماره موبایل معتبر نیست." };
  if (code.length !== OTP_LENGTH) {
    return { ok: false, error: `هر ${OTP_LENGTH} رقم کد تایید را وارد کنید.` };
  }

  /* Same wall as step one: a blocked account can't prove anything, so no
     code is ever stamped for it. */
  const account = await prisma.user.findUnique({
    where: { phone },
    select: { id: true, bannedAt: true },
  });
  if (account?.bannedAt) {
    return { ok: false, error: BANNED_ERROR };
  }

  const otp = await prisma.otpCode.findFirst({
    where: { phone, consumedAt: null },
    orderBy: { createdAt: "desc" },
  });

  if (!otp || otp.expiresAt.getTime() <= Date.now()) {
    if (otp) await discard(otp.id);
    return { ok: false, error: "کد تایید منقضی شده است؛ کد جدیدی بگیرید." };
  }

  if (otp.attempts >= OTP_MAX_ATTEMPTS) {
    await discard(otp.id);
    return {
      ok: false,
      error: "تعداد تلاش‌های مجاز تمام شد. کد جدیدی بگیرید.",
    };
  }

  if (otp.code !== code) {
    const updated = await prisma.otpCode.update({
      where: { id: otp.id },
      data: { attempts: { increment: 1 } },
    });
    const left = OTP_MAX_ATTEMPTS - updated.attempts;
    return {
      ok: false,
      error:
        left > 0
          ? `کد تایید نادرست است. ${left} تلاش دیگر باقی مانده.`
          : "کد تایید نادرست است. کد جدیدی بگیرید.",
    };
  }

  await prisma.otpCode.update({ where: { id: otp.id }, data: { verifiedAt: new Date() } });

  /* Settings verifies a phone the user already has — no new session is minted
     there, so the proof has to land on the user row itself. `getSession()`
     re-reads this column, which is what gates event creation immediately. */
  if (account) {
    await prisma.user.update({
      where: { id: account.id },
      data: { phoneVerified: true },
    });
  }

  return { ok: true };
}

/** Everything the Google → phone/profile handoff needs from the browser. */
export type GoogleSignupInput = {
  onboardingToken: string;
  phone: string;
  name: string;
  nationalId: string;
  birthDate: string;
};

export type GoogleSignupResult = { ok: true } | { ok: false; error: string };

/**
 * Completes a fresh Google sign-in: store the phone and profile the user just
 * entered, but deliberately leave `phoneVerified` false. No code is issued
 * or checked here — the user proves the number later from settings.
 *
 * The token comes from the session's JWT and the row behind it is written by
 * the server during the OAuth callback, so a client cannot invent a profile.
 */
export async function completeGoogleSignup(
  input: GoogleSignupInput,
): Promise<GoogleSignupResult> {
  const session = await auth();
  if (!session?.user?.googleOnboarding || session.user.googleOnboarding !== input.onboardingToken) {
    return { ok: false, error: "نشست ثبت نام Google معتبر نیست؛ دوباره وارد شوید." };
  }

  const onboarding = await prisma.googleOnboarding.findUnique({
    where: { token: input.onboardingToken },
  });
  if (!onboarding || onboarding.consumedAt || onboarding.expiresAt.getTime() <= Date.now()) {
    return { ok: false, error: "زمان تکمیل ثبت نام تمام شد؛ دوباره با Google وارد شوید." };
  }

  const phone = normalizePhone(input.phone);
  if (!phone) {
    return { ok: false, error: "شماره موبایل معتبر نیست. شماره را به صورت ۰۹۱۲۳۴۵۶۷۸۹ وارد کنید." };
  }

  const name = normalizeName(input.name);
  const nationalId = normalizeDigits(input.nationalId);
  const birthDate = input.birthDate;

  if (!isValidName(name)) {
    return { ok: false, error: "نام و نام خانوادگی را کامل و حداقل ۳ حرفی وارد کنید." };
  }
  if (!isValidNationalId(nationalId)) {
    return { ok: false, error: "کد ملی ۱۰ رقمی را بدون خط تیره وارد کنید." };
  }
  if (!isValidBirthDate(birthDate)) {
    return { ok: false, error: "تاریخ تولد را بهدرستی انتخاب کنید." };
  }

  const existing = await prisma.user.findUnique({ where: { phone } });
  if (existing) {
    /* Retry after a failed sign-in is harmless when it is the same Google
       account; a number owned by someone else must never be taken over. */
    if (existing.googleId === onboarding.sub) return { ok: true };
    return {
      ok: false,
      error: "این شماره موبایل متعلق به حساب دیگری است؛ با ورود تلفنی وارد شوید.",
    };
  }

  try {
    await prisma.user.create({
      data: {
        phone,
        googleId: onboarding.sub,
        email: onboarding.email,
        name,
        nationalId,
        birthDate: new Date(`${birthDate}T00:00:00.000Z`),
        /* Intentionally not verified — settings must request an OTP. */
        phoneVerified: false,
      },
    });
  } catch {
    return { ok: false, error: "ثبت اطلاعات ممکن نشد؛ دوباره تلاش کنید." };
  }

  return { ok: true };
}
