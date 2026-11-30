"use server";

import { updateTag } from "next/cache";
import { requireAdminActor } from "@/app/actions/user";
import { prisma } from "@/lib/prisma";
import { SITE_CONFIG_TAG } from "@/lib/site-config";
import {
  MAX_JOIN_NUMBER,
  MIN_JOIN_NUMBER,
  SITE_CONFIG_ID,
  isValidSupportPhone,
} from "@/lib/site-config-types";
import { normalizeDigits } from "@/lib/utils";

export type SiteConfigResult = { ok: true } | { ok: false; error: string };

/**
 * Saves the support number and the platform-wide event join cap — admin only.
 *
 * The singleton may not exist yet, so the first save creates it. Persian digits
 * are accepted in the numeric field, while the phone number is stored as typed
 * to preserve the admin's formatting. `updateTag` refreshes the cached footer
 * phone on the next render.
 */
export async function saveSiteConfig(input: {
  supportPhone: string;
  maxJoinNumber: string | number;
}): Promise<SiteConfigResult> {
  const gate = await requireAdminActor();
  if (!gate.ok) return gate;

  const supportPhone = input.supportPhone.trim();
  if (!isValidSupportPhone(supportPhone)) {
    return {
      ok: false,
      error: "شماره تلفن پشتیبانی معتبر نیست؛ شماره‌ای با حداقل ۷ رقم وارد کنید.",
    };
  }

  const digits = normalizeDigits(String(input.maxJoinNumber));
  const maxJoinNumber = Number(digits);
  if (
    !digits ||
    !Number.isSafeInteger(maxJoinNumber) ||
    maxJoinNumber < MIN_JOIN_NUMBER ||
    maxJoinNumber > MAX_JOIN_NUMBER
  ) {
    return {
      ok: false,
      error: `حداکثر تعداد شرکت کنندگان باید عددی بین ${MIN_JOIN_NUMBER} و ${MAX_JOIN_NUMBER} باشد.`,
    };
  }

  try {
    await prisma.siteConfig.upsert({
      where: { id: SITE_CONFIG_ID },
      update: { supportPhone, maxJoinNumber },
      create: { id: SITE_CONFIG_ID, supportPhone, maxJoinNumber },
    });
  } catch {
    return { ok: false, error: "ذخیره تنظیمات ممکن نشد؛ دوباره تلاش کنید." };
  }

  updateTag(SITE_CONFIG_TAG);
  return { ok: true };
}
