import { Suspense } from "react";
import { connection } from "next/server";
import AuthHandoff from "@/components/auth/AuthHandoff";
import { createSeoMetadata } from "@/lib/seo";

export const metadata = createSeoMetadata({
  title: "ورود به Kooja",
  description: "ورود یا ثبت نام برای دسترسی به حساب کاربری Kooja.",
  path: "/auth",
  noIndex: true,
});

type AuthPageProps = {
  searchParams: Promise<{ next?: string | string[] }>;
};

/* Public pages render on every request: no static shell, no prerendered HTML. */
export const instant = false;

/* URL data stays below the Suspense boundary; the page itself is request-rendered. */
async function AuthContent({ searchParams }: AuthPageProps) {
  const params = await searchParams;
  const next = Array.isArray(params.next) ? params.next[0] : params.next;
  return <AuthHandoff next={next} />;
}

export default async function AuthPage({ searchParams }: AuthPageProps) {
  await connection();

  return (
    <Suspense fallback={<div className="min-h-[65vh]" />}>
      <AuthContent searchParams={searchParams} />
    </Suspense>
  );
}
