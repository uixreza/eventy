import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

/**
 * The pending half of a Google sign-in. Only the session's short-lived
 * handoff token can ask for the profile Google just supplied; a client cannot
 * invent one. Once the row is consumed or expired there is nothing to show.
 */
export async function GET() {
  const session = await auth();
  const token = session?.user?.googleOnboarding;
  if (!token) {
    return NextResponse.json(
      { needsPhone: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  const onboarding = await prisma.googleOnboarding.findUnique({
    where: { token },
    select: {
      token: true,
      name: true,
      email: true,
      consumedAt: true,
      expiresAt: true,
    },
  });

  if (!onboarding || onboarding.consumedAt || onboarding.expiresAt.getTime() <= Date.now()) {
    return NextResponse.json(
      { needsPhone: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  return NextResponse.json(
    {
      needsPhone: true,
      token: onboarding.token,
      name: onboarding.name ?? "",
      email: onboarding.email ?? "",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
