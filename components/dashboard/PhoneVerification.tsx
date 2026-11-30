"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, ShieldAlert, ShieldCheck } from "lucide-react";
import { sileo } from "sileo";
import { requestOtp, verifyOtp } from "@/app/actions/auth";
import { OTP_LENGTH, RESEND_SECONDS } from "@/lib/auth-flow";
import { normalizeDigits, toFa } from "@/lib/utils";

/**
 * The unverified-phone warning on the settings page. A Google sign-up stores
 * the number without a code; this is where the owner proves it. Completing the
 * code updates the user row through `verifyOtp`, so the event-creation guard
 * opens on the next request without another sign-in.
 */
export default function PhoneVerification({
  phone,
  verified,
  onVerified,
}: {
  phone: string;
  verified: boolean;
  onVerified: () => void;
}) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [digits, setDigits] = useState<string[]>(Array(OTP_LENGTH).fill(""));
  const [secondsLeft, setSecondsLeft] = useState(RESEND_SECONDS);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (!codeSent || secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [codeSent, secondsLeft]);

  useEffect(() => {
    if (codeSent) otpRefs.current[0]?.focus();
  }, [codeSent]);

  function showCodeToast(result: Awaited<ReturnType<typeof requestOtp>>, resent = false) {
    if (!result.ok) {
      sileo.error({
        title: resent ? "ارسال کد جدید ممکن نشد" : "ارسال کد تایید ممکن نشد",
        description: result.error,
      });
      return;
    }

    sileo.info({
      title: result.devCode ? "کد تایید (حالت تست)" : "کد تایید ارسال شد",
      description: result.devCode ? (
        <span className="flex flex-col gap-1">
          <span>کد {toFa(OTP_LENGTH)} رقمی به شمارهٔ {toFa(phone)} ارسال شد.</span>
          <span
            dir="ltr"
            className="text-base font-extrabold tracking-widest text-blue-600 dark:text-blue-400"
          >
            {result.devCode}
          </span>
        </span>
      ) : (
        `کد ${toFa(OTP_LENGTH)} رقمی به شمارهٔ ${toFa(phone)} پیامک شد.`
      ),
      duration: result.devCode ? 30_000 : undefined,
    });
    setCodeSent(true);
    setDigits(Array(OTP_LENGTH).fill(""));
    setSecondsLeft(RESEND_SECONDS);
  }

  async function requestCode(resent = false) {
    if (sending || checking) return;
    setSending(true);
    const result = await requestOtp(phone);
    setSending(false);
    showCodeToast(result, resent);
  }

  function changeDigit(index: number, raw: string) {
    const chars = normalizeDigits(raw);
    const next = [...digits];

    if (chars.length > 1) {
      const fill = chars.slice(0, OTP_LENGTH - index).split("");
      fill.forEach((char, offset) => {
        next[index + offset] = char;
      });
      setDigits(next);
      otpRefs.current[Math.min(index + fill.length, OTP_LENGTH - 1)]?.focus();
      return;
    }

    next[index] = chars;
    setDigits(next);
    if (chars && index < OTP_LENGTH - 1) otpRefs.current[index + 1]?.focus();
  }

  function pasteCode(event: React.ClipboardEvent<HTMLInputElement>) {
    const pasted = normalizeDigits(event.clipboardData.getData("text"));
    if (!pasted) return;
    event.preventDefault();
    const next = Array(OTP_LENGTH).fill("");
    pasted.slice(0, OTP_LENGTH).split("").forEach((char, index) => {
      next[index] = char;
    });
    setDigits(next);
    otpRefs.current[Math.min(pasted.length, OTP_LENGTH - 1)]?.focus();
  }

  function keyDown(index: number, event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Backspace" || digits[index] || index === 0) return;
    event.preventDefault();
    const next = [...digits];
    next[index - 1] = "";
    setDigits(next);
    otpRefs.current[index - 1]?.focus();
  }

  async function submitCode(event: React.FormEvent) {
    event.preventDefault();
    if (checking || sending) return;

    const code = digits.join("");
    if (code.length !== OTP_LENGTH) {
      sileo.warning({
        title: "کد کامل نیست",
        description: `هر ${toFa(OTP_LENGTH)} رقم کد تایید را وارد کنید.`,
      });
      return;
    }

    setChecking(true);
    const result = await verifyOtp(phone, code);
    setChecking(false);

    if (!result.ok) {
      sileo.error({ title: "کد تایید نادرست است", description: result.error });
      setDigits(Array(OTP_LENGTH).fill(""));
      otpRefs.current[0]?.focus();
      return;
    }

    sileo.success({
      title: "شماره موبایل تأیید شد",
      description: "حالا می‌توانید رویداد ثبت کنید.",
    });
    onVerified();
    setCodeSent(false);
    router.refresh();
  }

  if (verified) {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
        شماره موبایل تأیید شده است.
      </p>
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-900/70 dark:bg-red-950/40">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-red-100 text-red-600 dark:bg-red-900/70 dark:text-red-300">
          <ShieldAlert className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-extrabold text-red-700 dark:text-red-300">
            شماره موبایل تأیید نشده است
          </p>
          <p className="mt-1 text-[11px] leading-5 text-red-600/90 dark:text-red-300/80">
            این شماره هنگام ورود با Google ذخیره شده، اما هویت آن تأیید نشده است. تا زمانی که کد
            تایید را وارد نکنید، امکان ثبت رویداد وجود ندارد.
          </p>
        </div>
      </div>

      {!codeSent ? (
        <button
          type="button"
          onClick={() => requestCode()}
          disabled={sending}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-[11px] font-bold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
          {sending ? "در حال ارسال کد…" : "دریافت کد تایید شماره"}
        </button>
      ) : (
        <form onSubmit={submitCode} className="mt-3">
          <p className="text-[11px] font-bold text-red-700 dark:text-red-300">
            کد {toFa(OTP_LENGTH)} رقمی ارسال شد.
          </p>
          <div dir="ltr" className="mt-2 flex gap-1.5">
            {digits.map((digit, index) => (
              <input
                key={index}
                ref={(element) => {
                  otpRefs.current[index] = element;
                }}
                value={digit}
                type="text"
                inputMode="numeric"
                maxLength={2}
                aria-label={`رقم ${toFa(index + 1)} کد تایید`}
                onChange={(event) => changeDigit(index, event.target.value)}
                onKeyDown={(event) => keyDown(index, event)}
                onPaste={pasteCode}
                className="h-10 w-full min-w-0 rounded-lg border border-red-200 bg-white text-center text-sm font-extrabold text-slate-900 outline-none focus:border-red-500 dark:border-red-900 dark:bg-slate-900 dark:text-slate-100"
              />
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px]">
            <span className="text-red-600/80 dark:text-red-300/70">
              {secondsLeft > 0 ? `ارسال مجدد تا ${toFa(secondsLeft)} ثانیه` : "کدی دریافت نکردی؟"}
            </span>
            <button
              type="button"
              onClick={() => requestCode(true)}
              disabled={secondsLeft > 0 || sending || checking}
              className="font-bold text-red-700 hover:text-red-800 disabled:cursor-not-allowed disabled:text-red-300 dark:text-red-300 dark:disabled:text-red-800"
            >
              ارسال مجدد کد
            </button>
          </div>
          <button
            type="submit"
            disabled={checking || sending}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-red-600 py-2 text-[11px] font-bold text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowLeft className="h-3.5 w-3.5" />}
            {checking ? "در حال بررسی…" : "تایید شماره موبایل"}
          </button>
        </form>
      )}
    </div>
  );
}
