import type { Metadata } from "next";
import ConsoleSettingsLoader from "@/components/console/ConsoleSettingsLoader";

export const metadata: Metadata = {
  title: "تنظیمات کنسول",
  description:
    "تنظیمات سراسری کنسول مدیریت Kooja؛ قیمت\u200cها، اطلاعات تماس و ظرفیت، رویدادها، اعلان\u200cها و امنیت",
};

/**
 * The shell is static; prices and the contact/limit row come from
 * `GET /api/console/settings` on every client load, so the admin always edits
 * the values the database holds. The remaining switches are display-only.
 */
export default function ConsoleSettingsPage() {
  return <ConsoleSettingsLoader />;
}
