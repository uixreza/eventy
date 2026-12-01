import type { Metadata } from "next";
import { Suspense } from "react";
import NewEventLoader from "@/components/dashboard/NewEventLoader";
import { WizardSkeleton } from "@/components/dashboard/Skeletons";
import { getCategoryIcons } from "@/lib/categories";
import { getPublicPricing } from "@/lib/pricing";

export const metadata: Metadata = {
  title: "ثبت رویداد جدید",
  description:
    "رویداد تازه خود را در Kooja ثبت کنید؛ عنوان، زمان و مکان، ظرفیت، بلیت و کاور رویداد",
};

export default function NewEventPage({
  searchParams,
}: {
  searchParams: Promise<{ fresh?: string | string[] }>;
}) {
  return (
    <Suspense fallback={<WizardSkeleton />}>
      <NewEventContent searchParams={searchParams} />
    </Suspense>
  );
}

async function NewEventContent({
  searchParams,
}: {
  searchParams: Promise<{ fresh?: string | string[] }>;
}) {
  const params = await searchParams;
  const [categoryIcons, pricing] = await Promise.all([
    getCategoryIcons(),
    getPublicPricing(),
  ]);

  return (
    <NewEventLoader
      categoryIcons={categoryIcons}
      promotionPrice={pricing.promotionPrice}
      fresh={params.fresh === "1"}
    />
  );
}
