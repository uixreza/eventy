import { connection } from "next/server";
import EventsBrowserLoader from "@/components/events/EventsBrowserLoader";
import { getPublicCategories } from "@/lib/categories";
import { createSeoMetadata } from "@/lib/seo";

export const metadata = createSeoMetadata({
  title: "کشف رویدادها",
  description:
    "فهرست کامل رویدادهای Kooja با فیلتر جستجو، دسته بندی، شهر، وضعیت و هزینه ثبت نام.",
  path: "/events",
  keywords: ["رویدادها", "کشف رویداد", "دسته بندی", "شهر", "Kooja"],
});

/* Public pages render on every request: no static shell, no prerendered HTML. */
export const instant = false;

/**
 * The list is client-fetched: the page ships its shell and the rows come
 * from `GET /api/events` (see `EventsBrowserLoader`), so every visit sees
 * the current database state — including events published a moment ago.
 * Category chips are the visible `Category` rows from the same tagged cache
 * the console invalidates on every category change.
 */
export default async function EventsPage() {
  await connection();

  const categories = await getPublicCategories();
  return <EventsBrowserLoader categories={categories} />;
}
