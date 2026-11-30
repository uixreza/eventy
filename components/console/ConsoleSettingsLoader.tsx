"use client";

import DataFetchError from "@/components/dashboard/DataFetchError";
import { useServerData } from "@/components/dashboard/useServerData";
import ConsoleSettings from "./ConsoleSettings";
import { fetchConsoleSettings } from "./console-api";
import { ConsoleSettingsSkeleton } from "./ConsoleSkeletons";

/**
 * Loads the live prices and the contact/limit row on every visit to
 * `/console/settings`. The page ships only its shell; `GET /api/console/settings`
 * answers from the database, so values saved a moment ago are already in the
 * form. After a save the editor calls `onChanged`, which reloads and remounts
 * the form with the new values.
 */
export default function ConsoleSettingsLoader() {
  const { data, loaded, failed, reload } = useServerData(fetchConsoleSettings);

  if (failed) return <DataFetchError onRetry={reload} />;
  if (!loaded || !data) return <ConsoleSettingsSkeleton />;

  return (
    <ConsoleSettings
      key={`${data.pricing.promotionPrice}-${data.config.supportPhone}-${data.config.maxJoinNumber}`}
      pricing={data.pricing}
      config={data.config}
      onChanged={reload}
    />
  );
}
