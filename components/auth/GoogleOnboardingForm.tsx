"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import { ArrowLeft, Loader2, ShieldCheck } from "lucide-react";
import { sileo } from "sileo";
import { completeGoogleSignup } from "@/app/actions/auth";
import {
  isValidBirthDate,
  isValidName,
  isValidNationalId,
  normalizeDigits,
  normalizeName,
  safeDestination,
} from "@/lib/auth-flow";
import { BrandMark } from "@/components/layout/BrandMark";
import ShamsiWheelDatePicker from "@/components/ui/ShamsiWheelDatePicker";

type Onboarding = {
  needsPhone: boolean;
  token?: string;
  name?: string;
  email?: string;
};

const fieldClass =
  "mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none transition-all duration-200 placeholder:text-slate-300 focus:border-blue-400 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-600";

/**
 * After a brand-new Google sign-in the OAuth profile is parked in a row on
 * the server. This screen collects the missing local profile — phone included
 * — and saves it **without** an OTP. `phoneVerified` stays false until the
 * owner later proves the number from settings.
 */
export default function GoogleOnboardingForm({ next }: { next?: string }) {
  const destination = safeDestination(next);
  const [onboarding, setOnboarding] = useState<Onboarding | null>(null);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [nationalId, setNationalId] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/google/onboarding", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: Onboarding | null) => {
        if (!active) return;
        setOnboarding(data ?? { needsPhone: false });
        if (data?.name && !name) setName(data.name);
      })
      .catch(() => {
        if (active) setOnboarding({ needsPhone: false });
      });
    return () => {
      active = false;
    };
  }, [name]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (pending || !onboarding?.token) return;

    const normalizedPhone = normalizeDigits(phone);
    const cleanName = normalizeName(name);
    const cleanNationalId = normalizeDigits(nationalId);

    if (!/^09\d{9}$/.test(normalizedPhone)) {
      sileo.error({
        title: "شماره موبایل معتبر نیست",
        description: "شماره را به صورت ۰۹۱۲۳۴۵۶۷۸۹ وارد کنید.",
      });
      return;
    }
    if (!isValidName(cleanName)) {
      sileo.error({
        title: "نام واردشده معتبر نیست",
        description: "نام و نام خانوادگی را کامل و حداقل ۳ حرفی وارد کنید.",
      });
      return;
    }
    if (!isValidNationalId(cleanNationalId)) {
      sileo.error({
        title: "کد ملی معتبر نیست",
        description: "کد ملی ۱۰ رقمی را بدون خط تیره وارد کنید.",
      });
      return;
    }
    if (!isValidBirthDate(birthDate)) {
      sileo.error({
        title: "تاریخ تولد معتبر نیست",
        description: "تاریخ تولد را بهدرستی انتخاب کنید.",
      });
      return;
    }

    setPending(true);
    try {
      const saved = await completeGoogleSignup({
        onboardingToken: onboarding.token,
        phone: normalizedPhone,
        name: cleanName,
        nationalId: cleanNationalId,
        birthDate,
      });
      if (!saved.ok) {
        sileo.error({ title: "تکمیل ثبت نام ممکن نشد", description: saved.error });
        return;
      }

      const result = await signIn("credentials", {
        phone: normalizedPhone,
        mode: "google-complete",
        onboardingToken: onboarding.token,
        redirect: false,
      });
      if (!result || result.error) {
        sileo.error({
          title: "ورود ناموفق بود",
          description: "دوباره تلاش کنید یا با شماره موبایل وارد شوید.",
        });
        return;
      }

      sileo.success({
        title: "ثبت نام تکمیل شد",
        description: "برای ثبت رویداد، شماره موبایلتان را از تنظیمات حساب تأیید کنید.",
      });
      /* A hard navigation guarantees the just-set session cookie is present
         when the proxy checks the protected destination. */
      window.location.assign(destination);
    } catch {
      sileo.error({
        title: "خطا در برقراری ارتباط",
        description: "ارتباط با سرور برقرار نشد؛ چند لحظه دیگر دوباره تلاش کنید.",
      });
    } finally {
      setPending(false);
    }
  }

  if (onboarding === null) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-sm text-slate-500">
        <Loader2 className="me-2 h-4 w-4 animate-spin" />
        در حال بررسی نشست…
      </div>
    );
  }

  if (!onboarding.needsPhone) {
    return (
      <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <BrandMark className="mx-auto text-2xl" />
        <h1 className="mt-5 text-xl font-extrabold text-slate-900 dark:text-slate-50">
          ثبت نام از قبل تکمیل شده است
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
        از حساب Googleای وارد شدهاید که ثبت نامش کامل است، یا زمان تکمیل ثبت نام تمام شده است.
        </p>
        <Link
          href={destination}
          className="mt-6 inline-block rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
        >
          رفتن به داشبورد
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-xl rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
      <BrandMark className="text-2xl" />
      <h1 className="mt-5 text-xl font-extrabold text-slate-900 dark:text-slate-50 sm:text-2xl">
        تکمیل ثبت نام
      </h1>
      <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-slate-400">
        حساب Googleای تأیید شد. شماره موبایل و اطلاعاتی که Kooja برای ساخت حساب لازم دارد را وارد
        کن. در این مرحله کدی پیامک نمیشود؛ تأیید شماره بعداً از تنظیمات حساب انجام میشود.
      </p>

      {onboarding.email && (
        <p dir="ltr" className="mt-4 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
          {onboarding.email}
        </p>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-5">
        <div>
          <label htmlFor="google-phone" className="block text-sm font-bold text-slate-700 dark:text-slate-300">
            شماره موبایل
          </label>
          <input
            id="google-phone"
            type="tel"
            inputMode="numeric"
            dir="ltr"
            autoComplete="tel"
            autoFocus
            placeholder="09123456789"
            value={phone}
            onChange={(event) => setPhone(normalizeDigits(event.target.value).slice(0, 11))}
            className={fieldClass}
          />
        </div>

        <div>
          <label htmlFor="google-name" className="block text-sm font-bold text-slate-700 dark:text-slate-300">
            نام و نام خانوادگی
          </label>
          <input
            id="google-name"
            type="text"
            autoComplete="name"
            placeholder="مثال: سارا رضایی"
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={fieldClass}
          />
        </div>

        <div>
          <label htmlFor="google-national-id" className="block text-sm font-bold text-slate-700 dark:text-slate-300">
            کد ملی
          </label>
          <input
            id="google-national-id"
            type="text"
            inputMode="numeric"
            dir="ltr"
            maxLength={10}
            placeholder="0012345678"
            value={nationalId}
            onChange={(event) => setNationalId(normalizeDigits(event.target.value).slice(0, 10))}
            className={`${fieldClass} tracking-[0.3em]`}
          />
        </div>

        <div>
          <span className="block text-sm font-bold text-slate-700 dark:text-slate-300">
            تاریخ تولد (شمسی)
          </span>
          <ShamsiWheelDatePicker value={birthDate} onChange={setBirthDate} />
        </div>

        <button
          type="submit"
          disabled={pending}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-bold text-white shadow-sm transition-all hover:bg-blue-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ShieldCheck className="h-4 w-4" />
          )}
          {pending ? "در حال ذخیره…" : "ذخیره و ورود"}
          {!pending && <ArrowLeft className="h-4 w-4" />}
        </button>
      </form>
    </div>
  );
}
