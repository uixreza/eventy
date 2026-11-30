import type { Metadata } from "next";
import GoogleOnboardingForm from "@/components/auth/GoogleOnboardingForm";

/* This page reads `next` from the URL to choose the post-signup destination,
   so it opts into a blocking shell instead of a streamed instant one. */
export const instant = false;

export const metadata: Metadata = {
  title: "تکمیل ثبت نام | Kooja",
  description: "برای تکمیل ورود با Google، شماره موبایل و اطلاعات حساب خود را وارد کنید.",
  robots: { index: false, follow: false },
};

/**
 * The stop between a fresh Google OAuth session and a local account. The form
 * itself checks the short-lived handoff row on the server before showing
 * anything, so opening this URL directly cannot start an onboarding.
 */
export default async function GooglePhonePage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  return (
    <main className="flex min-h-[70vh] items-center justify-center px-4 py-12">
      <GoogleOnboardingForm next={next} />
    </main>
  );
}
