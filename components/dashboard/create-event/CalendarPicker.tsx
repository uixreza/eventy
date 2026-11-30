"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { jalaaliMonthLength, toGregorian, toJalaali } from "jalaali-js";
import { shamsiMonths, toFa } from "@/lib/utils";
import { Chip } from "./ui";

export type WizardDate = { jy: number; jm: number; jd: number };

type YearMonth = Pick<WizardDate, "jy" | "jm">;

const WEEKDAYS = ["ش", "ی", "د", "س", "چ", "پ", "ج"];

/** Jalali date arithmetic shared by the calendar grid and mobile quick chips. */
export function shiftedJalaliDate(from: WizardDate, days: number): WizardDate {
  const gregorian = toGregorian(from.jy, from.jm, from.jd);
  const shifted = new Date(
    Date.UTC(gregorian.gy, gregorian.gm - 1, gregorian.gd + days),
  );
  const jalali = toJalaali(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate(),
  );
  return { jy: jalali.jy, jm: jalali.jm, jd: jalali.jd };
}

/** The coming Thursday (today counts when today is already Thursday). */
export function jalaliThursday(from: WizardDate): WizardDate {
  const gregorian = toGregorian(from.jy, from.jm, from.jd);
  const weekday = new Date(
    Date.UTC(gregorian.gy, gregorian.gm - 1, gregorian.gd),
  ).getUTCDay();
  return shiftedJalaliDate(from, (4 - weekday + 7) % 7);
}

/**
 * Desktop-only Jalali month grid. Only the visible month is local state — the
 * selected day lives in the wizard, so the preview and payload never drift.
 */
export default function CalendarPicker({
  date,
  today,
  onChange,
}: {
  date: WizardDate;
  today: WizardDate;
  onChange: (next: WizardDate) => void;
}) {
  const [viewMonth, setViewMonth] = useState<YearMonth>({
    jy: date.jy,
    jm: date.jm,
  });

  const monthLength = jalaaliMonthLength(viewMonth.jy, viewMonth.jm);
  const firstGregorian = toGregorian(viewMonth.jy, viewMonth.jm, 1);
  const leadingBlanks =
    (new Date(
      Date.UTC(firstGregorian.gy, firstGregorian.gm - 1, firstGregorian.gd),
    ).getUTCDay() +
      1) %
    7;

  const isPast = (jy: number, jm: number, jd: number) =>
    jy < today.jy ||
    (jy === today.jy && (jm < today.jm || (jm === today.jm && jd < today.jd)));

  function select(next: WizardDate) {
    setViewMonth({ jy: next.jy, jm: next.jm });
    onChange(next);
  }

  function moveMonth(delta: number) {
    setViewMonth((current) => {
      let jy = current.jy;
      let jm = current.jm + delta;
      if (jm < 1) {
        jm = 12;
        jy -= 1;
      } else if (jm > 12) {
        jm = 1;
        jy += 1;
      }
      return { jy, jm };
    });
  }

  const atStart = viewMonth.jy === today.jy && viewMonth.jm === today.jm;
  const atEnd = viewMonth.jy >= today.jy + 1 && viewMonth.jm === 12;

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-widest text-slate-500">
            انتخاب تاریخ
          </p>
          <p className="mt-1 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {shamsiMonths[viewMonth.jm - 1].label} {toFa(viewMonth.jy)}
          </p>
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => moveMonth(-1)}
            disabled={atStart}
            aria-label="ماه قبل"
            className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:border-blue-600 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-30 dark:border-slate-700 dark:text-slate-400 dark:hover:border-blue-500 dark:hover:text-blue-300"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => moveMonth(1)}
            disabled={atEnd}
            aria-label="ماه بعد"
            className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:border-blue-600 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-30 dark:border-slate-700 dark:text-slate-400 dark:hover:border-blue-500 dark:hover:text-blue-300"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-7 gap-1">
        {WEEKDAYS.map((day) => (
          <span
            key={day}
            className="py-1 text-center font-mono text-[10px] uppercase tracking-wide text-slate-500"
          >
            {day}
          </span>
        ))}
        {Array.from({ length: leadingBlanks }, (_, index) => (
          <span key={`blank-${index}`} aria-hidden="true" />
        ))}
        {Array.from({ length: monthLength }, (_, index) => {
          const day = index + 1;
          const selected =
            date.jy === viewMonth.jy &&
            date.jm === viewMonth.jm &&
            date.jd === day;
          const disabled = isPast(viewMonth.jy, viewMonth.jm, day);
          const isToday =
            today.jy === viewMonth.jy &&
            today.jm === viewMonth.jm &&
            today.jd === day;
          return (
            <button
              key={day}
              type="button"
              disabled={disabled}
              onClick={() =>
                select({ jy: viewMonth.jy, jm: viewMonth.jm, jd: day })
              }
              aria-pressed={selected}
              className={`grid h-9 place-items-center rounded-lg text-xs tabular-nums transition-all duration-200 disabled:cursor-not-allowed disabled:text-slate-300 dark:disabled:text-slate-700 ${
                selected
                  ? "bg-blue-600 font-bold text-white shadow-md shadow-blue-600/30"
                  : isToday
                    ? "border border-blue-500 text-blue-700 dark:text-blue-300"
                    : "text-slate-700 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-white/5"
              }`}
            >
              {toFa(day)}
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
        <Chip onClick={() => select(shiftedJalaliDate(today, 1))}>فردا</Chip>
        <Chip onClick={() => select(jalaliThursday(today))}>پنجشنبه آینده</Chip>
      </div>
    </div>
  );
}
