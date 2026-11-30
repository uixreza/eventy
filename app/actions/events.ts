"use server";

import { randomInt } from "node:crypto";
import { updateTag } from "next/cache";
import { jalaaliMonthLength } from "jalaali-js";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { getBookmarkedIds } from "@/lib/events";
import { jalaliToDate, dateToJalali, realInstant } from "@/lib/jalali";
import {
  isEventImageInputType,
  isEventImageKey,
  MAX_EVENT_IMAGE_BYTES,
  MAX_EVENT_IMAGES,
} from "@/lib/event-images";
import { deleteEventImages, uploadEventImage } from "@/lib/event-storage";
import {
  moderateEventContent,
  type EventModerationInput,
  type EventModerationOutcome,
} from "@/lib/event-moderation";
import { withUniqueTokenRetry } from "@/lib/event-token";
import { isValidMapPoint } from "@/lib/map";
import {
  publishEventsChanged,
  publishNotificationsChanged,
} from "@/lib/live-events";

/**
 * Every write to the event tables.
 *
 * The rules are repeated here on purpose: the forms check the same things for
 * fast feedback, but a server action is reachable by a direct POST, so the
 * server is the one that decides. Each action reads the session itself and
 * only ever touches the rows the signed-in person owns.
 */

export type EventAgendaRow = { time: string; title: string };

export type EventInput = {
  title: string;
  category: string;
  description: string;
  /** Jalali start date and time, exactly as the wheel picked them. */
  jy: number;
  jm: number;
  jd: number;
  hour: number;
  minute: number;
  mode: "INPERSON" | "ONLINE";
  venue: string;
  city: string;
  /** Exact map pin — required for in-person events, cleared for online ones. */
  latitude: number | null;
  longitude: number | null;
  onlineUrl: string;
  /** `null` when the organizer left the capacity undefined. */
  capacity: number | null;
  /** «چه چیزی در انتظارتان است؟» bullets, in order. */
  highlights: string[];
  /** «برنامه زمانی» rows, in order. */
  agenda: EventAgendaRow[];
  /** `null` for a free event. */
  price: number | null;
  coverGradient: string;
  /**
   * Private-bucket object keys in display order — the first is the cover.
   * An empty slot means a new file is attached under the matching
   * `image-<index>` field of the action's FormData.
   */
  images: string[];
  /** Answer to the publish-time question — stored but never publicly shown. */
  needsPhotographyTeam?: boolean;
  /** Paid top-placement intent; only visible publicly once PUBLISHED. */
  promoted?: boolean;
};

export type EventActionResult =
  | { ok: true; id?: string; message?: string }
  | { ok: false; error: string };

/** Result of the admin's manual "AI check" on a pending event. */
export type EventModerationActionResult =
  | {
      ok: true;
      approved: boolean;
      flagged: boolean;
      categories: string[];
      note: string;
      message: string;
    }
  | { ok: false; error: string };

const MAX_TITLE = 80;
const MAX_DESCRIPTION = 500;
const MAX_CAPACITY = 100_000;
const MAX_PRICE = 100_000_000;
const MAX_HIGHLIGHTS = 10;
const MAX_HIGHLIGHT_LENGTH = 120;
const MAX_AGENDA_ROWS = 15;
const MAX_AGENDA_TIME = 24;
const MAX_AGENDA_TITLE = 120;

/** The gradients the cover picker offers. */
const COVER_GRADIENTS = [
  "from-blue-600 via-indigo-500 to-purple-600",
  "from-amber-500 via-orange-500 to-red-500",
  "from-emerald-500 via-teal-500 to-cyan-600",
  "from-sky-500 via-blue-500 to-indigo-600",
  "from-pink-500 via-rose-500 to-fuchsia-600",
  "from-violet-600 via-fuchsia-500 to-pink-500",
  "from-orange-500 via-rose-500 to-pink-600",
  "from-indigo-500 via-blue-500 to-sky-600",
];

/** A readable URL segment — Persian letters are kept, they are valid in a path. */
function slugify(title: string): string {
  const base = title
    .trim()
    .toLowerCase()
    .replace(/[\s\u200c]+/g, "-")
    .replace(/[^\p{L}\p{N}-]+/gu, "")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base || "event";
}

/** A slug that is not taken yet. */
async function uniqueSlug(title: string): Promise<string> {
  const base = slugify(title);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate =
      attempt === 0 ? base : `${base}-${randomInt(100, 999)}`;
    const taken = await prisma.event.findUnique({ where: { slug: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

/** A printed ticket code, e.g. `RD-2481`. */
async function uniqueTicketCode(): Promise<string> {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const candidate = `RD-${randomInt(1000, 9999)}`;
    const taken = await prisma.registration.findUnique({
      where: { ticketCode: candidate },
      select: { id: true },
    });
    if (!taken) return candidate;
  }
  return `RD-${Date.now().toString(36).toUpperCase()}`;
}

/**
 * The shared validation of the event form. Returns the cleaned input or the
 * Persian message that explains what is wrong.
 */
type ValidatedEvent = {
  title: string;
  category: string;
  description: string;
  jy: number;
  jm: number;
  jd: number;
  hour: number;
  minute: number;
  venue: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  mode: "INPERSON" | "ONLINE";
  capacity: number | null;
  highlights: string[];
  agenda: EventAgendaRow[];
  price: number | null;
  coverGradient: string;
  onlineUrl: string | null;
  images: string[];
  startsAt: Date;
  needsPhotographyTeam: boolean;
  promoted: boolean;
};

function validate(
  input: EventInput,
  options: { isNew: boolean },
): { ok: true; value: ValidatedEvent } | { ok: false; error: string } {
  const title = input.title.replace(/\s+/g, " ").trim();
  if (title.length < 5) {
    return { ok: false, error: "عنوان رویداد باید حداقل ۵ حرف باشد." };
  }
  if (title.length > MAX_TITLE) {
    return { ok: false, error: "عنوان رویداد حداکثر ۸۰ نویسه است." };
  }

  const category = input.category.trim();
  if (!category) {
    return { ok: false, error: "دسته‌بندی را انتخاب کنید." };
  }

  const description = input.description.trim();
  if (description.length < 10) {
    return { ok: false, error: "توضیحات رویداد را کامل‌تر بنویسید." };
  }
  if (description.length > MAX_DESCRIPTION) {
    return { ok: false, error: "توضیحات رویداد حداکثر ۵۰۰ نویسه است." };
  }

  /* Date — the wheels only ever produce a real day, but the action is
     reachable directly, so the day is checked against the month's length. */
  const { jy, jm, jd, hour, minute } = input;
  if (!Number.isInteger(jy) || jy < 1400 || jy > 1500) {
    return { ok: false, error: "سال برگزاری معتبر نیست." };
  }
  if (!Number.isInteger(jm) || jm < 1 || jm > 12) {
    return { ok: false, error: "ماه برگزاری معتبر نیست." };
  }
  if (!Number.isInteger(jd) || jd < 1 || jd > jalaaliMonthLength(jy, jm)) {
    return { ok: false, error: "روز برگزاری برای این ماه وجود ندارد." };
  }
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    return { ok: false, error: "ساعت برگزاری معتبر نیست." };
  }
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) {
    return { ok: false, error: "دقیقه برگزاری معتبر نیست." };
  }

  const startsAt = jalaliToDate(jy, jm, jd, hour, minute);
  if (options.isNew && realInstant(startsAt).getTime() <= Date.now()) {
    return { ok: false, error: "زمان برگزاری باید در آینده باشد." };
  }

  const mode = input.mode === "ONLINE" ? "ONLINE" : "INPERSON";
  const venue = input.venue.replace(/\s+/g, " ").trim();
  const city = input.city.replace(/\s+/g, " ").trim();
  const onlineUrl = input.onlineUrl.trim();

  if (mode === "INPERSON" && !venue) {
    return { ok: false, error: "آدرس محل برگزاری لازم است." };
  }
  if (mode === "ONLINE") {
    if (!onlineUrl) {
      return { ok: false, error: "لینک پخش آنلاین لازم است." };
    }
    if (!/^https?:\/\/.+\..+/.test(onlineUrl)) {
      return { ok: false, error: "لینک پخش باید یک نشانی معتبر باشد." };
    }
  }

  /* The pin belongs to in-person events only. Online rows get `null` even if
     a stale payload arrives from the browser. */
  const latitude =
    mode === "INPERSON" && input.latitude !== null ? Number(input.latitude) : Number.NaN;
  const longitude =
    mode === "INPERSON" && input.longitude !== null ? Number(input.longitude) : Number.NaN;
  if (
    mode === "INPERSON" &&
    !isValidMapPoint(
      Number.isFinite(latitude) && Number.isFinite(longitude)
        ? { lat: latitude, lng: longitude }
        : null,
    )
  ) {
    return { ok: false, error: "روی نقشه، محل برگزاری رویداد را انتخاب کنید." };
  }

  /* `null` is the «نامشخص» option — no fixed limit, so no waitlist. */
  const capacity =
    input.capacity === null ? null : Number(input.capacity);
  if (
    capacity !== null &&
    (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_CAPACITY)
  ) {
    return { ok: false, error: "ظرفیت رویداد باید بین ۱ و ۱۰۰٬۰۰۰ نفر باشد." };
  }

  /* Both lists are optional, but an item that is only half filled (an
     agenda row with a time and no title) is a mistake worth reporting. */
  const highlights = Array.isArray(input.highlights)
    ? input.highlights
        .map((item) => String(item).replace(/\s+/g, " ").trim())
        .filter(Boolean)
    : [];
  if (highlights.length > MAX_HIGHLIGHTS) {
    return { ok: false, error: `حداکثر ${MAX_HIGHLIGHTS} مورد برای «چه چیزی در انتظارتان است؟» مجاز است.` };
  }
  if (highlights.some((item) => item.length > MAX_HIGHLIGHT_LENGTH)) {
    return { ok: false, error: "هر مورد «چه چیزی در انتظارتان است؟» حداکثر ۱۲۰ نویسه است." };
  }

  const agenda = Array.isArray(input.agenda)
    ? input.agenda.map((row) => ({
        time: String(row?.time ?? "").replace(/\s+/g, " ").trim(),
        title: String(row?.title ?? "").replace(/\s+/g, " ").trim(),
      }))
    : [];
  const filledAgenda = agenda.filter((row) => row.time || row.title);
  if (filledAgenda.some((row) => !row.time || !row.title)) {
    return { ok: false, error: "هر ردیف برنامه زمانی به ساعت و عنوان نیاز دارد." };
  }
  if (filledAgenda.length > MAX_AGENDA_ROWS) {
    return { ok: false, error: `حداکثر ${MAX_AGENDA_ROWS} ردیف برای برنامه زمانی مجاز است.` };
  }
  if (
    filledAgenda.some(
      (row) => row.time.length > MAX_AGENDA_TIME || row.title.length > MAX_AGENDA_TITLE,
    )
  ) {
    return { ok: false, error: "ساعت یا عنوان یکی از ردیف‌های برنامه زمانی خیلی بلند است." };
  }

  const price = input.price === null ? null : Number(input.price);
  if (price !== null && (!Number.isInteger(price) || price < 0 || price > MAX_PRICE)) {
    return { ok: false, error: "قیمت بلیت معتبر نیست." };
  }

  const coverGradient = COVER_GRADIENTS.includes(input.coverGradient)
    ? input.coverGradient
    : COVER_GRADIENTS[0];

  /* Photos are either keys already in the private bucket or empty slots
     waiting for the files sent alongside this payload. Empty slots are kept
     in place so each file stays matched to its chosen position. */
  const images = Array.isArray(input.images)
    ? input.images.map((item) => String(item ?? "").trim())
    : [];
  if (images.length > MAX_EVENT_IMAGES) {
    return { ok: false, error: `حداکثر ${MAX_EVENT_IMAGES} تصویر برای هر رویداد مجاز است.` };
  }

  const seenKeys = new Set<string>();
  for (const key of images) {
    if (key === "") continue;
    if (!isEventImageKey(key)) {
      return { ok: false, error: "نشانی یکی از تصاویر رویداد معتبر نیست." };
    }
    if (seenKeys.has(key)) {
      return { ok: false, error: "یک تصویر نمی‌تواند دوبار در رویداد تکرار شود." };
    }
    seenKeys.add(key);
  }

  return {
    ok: true,
    value: {
      title,
      category,
      description,
      jy,
      jm,
      jd,
      hour,
      minute,
      venue,
      city,
      latitude,
      longitude,
      mode,
      capacity,
      highlights,
      agenda: filledAgenda,
      price,
      coverGradient,
      onlineUrl: mode === "ONLINE" ? onlineUrl : null,
      images,
      startsAt,
      needsPhotographyTeam: input.needsPhotographyTeam === true,
      promoted: input.promoted === true,
    },
  };
}

type ParsedEventForm = {
  ok: true;
  value: EventInput;
  files: (File | null)[];
};

/**
 * The form sends one JSON `payload` plus the new files as `image-<index>`.
 * Parsing happens before any bucket write so a malformed direct POST cannot
 * leave orphaned objects behind.
 */
function parseEventForm(form: FormData): ParsedEventForm | { ok: false; error: string } {
  const raw = form.get("payload");
  if (typeof raw !== "string") {
    return { ok: false, error: "داده‌های ارسالی رویداد معتبر نیست." };
  }

  let input: EventInput;
  try {
    input = JSON.parse(raw) as EventInput;
  } catch {
    return { ok: false, error: "داده‌های ارسالی رویداد معتبر نیست." };
  }
  if (!input || typeof input !== "object") {
    return { ok: false, error: "داده‌های ارسالی رویداد معتبر نیست." };
  }

  const images = Array.isArray(input.images)
    ? input.images.map((item) => String(item ?? "").trim())
    : [];
  const files = images.map((key, index) => {
    if (key !== "") return null;
    const file = form.get(`image-${index}`);
    return file instanceof File ? file : null;
  });

  /* Check the attached files here as well as in the browser — a direct POST
     is not bound by the form's accept attribute or size hints. */
  for (const file of files) {
    if (!file) continue;
    if (!isEventImageInputType(file.type)) {
      return { ok: false, error: "قالب یکی از تصاویر رویداد پشتیبانی نمی‌شود." };
    }
    if (file.size === 0 || file.size > MAX_EVENT_IMAGE_BYTES) {
      return { ok: false, error: "حجم هر تصویر رویداد باید حداکثر ۱۰ مگابایت باشد." };
    }
  }

  return { ok: true, value: { ...input, images }, files };
}

/**
 * Uploads only the new slots, in their chosen order. Keys already in the
 * bucket are passed through untouched. `uploadedKeys` collects this call's
 * writes so a later database failure can roll them back.
 */
async function uploadNewImages(
  slots: string[],
  files: (File | null)[],
  uploadedKeys: string[],
): Promise<string[]> {
  const resolved = [...slots];
  for (let index = 0; index < resolved.length; index += 1) {
    if (resolved[index] !== "") continue;
    const file = files[index];
    if (!file) throw new Error("Missing event image.");
    const key = await uploadEventImage(file);
    uploadedKeys.push(key);
    resolved[index] = key;
  }
  return resolved;
}

/** Uploads are rolled back best-effort; a failed cleanup must not hide the save error. */
async function rollbackUploads(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await deleteEventImages(keys).catch(() => {});
}

/** The signed-in user, or `null`. */
async function currentUser() {
  const session = await getSession();
  return session?.user?.id
    ? {
        id: session.user.id,
        name: session.user.name ?? "",
        phoneVerified: session.user.phoneVerified,
      }
    : null;
}

/** Agenda titles for the moderation payload; the stored column is JSON. */
function agendaTitles(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row) => {
    if (typeof row !== "object" || row === null) return [];
    const title = (row as Record<string, unknown>).title;
    return typeof title === "string" ? [title] : [];
  });
}

function moderationInput(
  value: Pick<
    ValidatedEvent,
    | "title"
    | "description"
    | "category"
    | "city"
    | "venue"
    | "onlineUrl"
    | "highlights"
    | "agenda"
    | "images"
  >,
  organizerName: string,
): EventModerationInput {
  return {
    title: value.title,
    summary: value.description.slice(0, 140),
    description: value.description,
    category: value.category,
    city: value.city,
    venue: value.venue,
    onlineUrl: value.onlineUrl ?? "",
    organizerName,
    highlights: value.highlights,
    agendaTitles: value.agenda.map((row) => row.title),
    images: value.images,
  };
}

/**
 * Runs OpenAI moderation and writes the result onto the row.
 *
 * A clean pass only tags the event as AI-approved; it still waits for an
 * admin. Issues reject the event with a reason the organizer can read. A
 * moderation failure never fails the surrounding save — the event stays
 * pending without an AI approval tag.
 */
async function applyModeration(
  eventId: string,
  organizerId: string | null,
  input: EventModerationInput,
): Promise<EventModerationOutcome> {
  let outcome: EventModerationOutcome;
  try {
    outcome = await moderateEventContent(input);
  } catch {
    outcome = {
      status: "error",
      flagged: false,
      categories: [],
      note: "بررسی هوشمند با خطای غیرمنتظره ای مواجه شد.",
    };
  }

  try {
    await prisma.event.update({
      where: { id: eventId },
      data: {
        moderationApproved: outcome.status === "safe",
        moderationFlagged: outcome.flagged,
        moderationCategories: outcome.categories,
        moderationCheckedAt: new Date(),
        moderationNote: outcome.note,
        /* AI rejects unsafe content, but it never publishes a safe event. */
        ...(outcome.status === "flagged" ? { status: "REJECTED" as const } : {}),
      },
    });
  } catch {
    outcome = {
      status: "error",
      flagged: false,
      categories: [],
      note: "نتیجه بررسی هوشمند ذخیره نشد.",
    };
  }

  updateTag("events");
  updateTag(`event:${eventId}`);
  if (organizerId) updateTag(`user-events:${organizerId}`);
  return outcome;
}

/**
 * Creates an event. AI moderation can reject it with a reason or mark it as
 * AI-approved; either way the event waits for an admin in `/console/events`.
 */
export async function createEvent(form: FormData): Promise<EventActionResult> {
  const user = await currentUser();
  if (!user) {
    return { ok: false, error: "نشست شما به پایان رسیده است؛ دوباره وارد شوید." };
  }
  /* Authoritative gate: a phone saved during Google sign-up is not proof of
     ownership. Until an OTP is typed in settings, no event request is stored
     — a disabled button in the wizard is only the friendly side of this. */
  if (!user.phoneVerified) {
    return {
      ok: false,
      error: "برای ثبت رویداد، ابتدا شماره موبایل خود را در تنظیمات حساب تأیید کنید.",
    };
  }

  const parsed = parseEventForm(form);
  if (!parsed.ok) return { ok: false, error: parsed.error };

  const checked = validate(parsed.value, { isNew: true });
  if (!checked.ok) return { ok: false, error: checked.error };
  const value = checked.value;

  const uploadedKeys: string[] = [];
  try {
    const images = await uploadNewImages(value.images, parsed.files, uploadedKeys);
    const slug = await uniqueSlug(value.title);
    const event = await withUniqueTokenRetry((token) =>
      prisma.event.create({
        data: {
          token,
          slug,
          title: value.title,
          summary: value.description.slice(0, 140),
          description: value.description,
          category: value.category,
          city: value.city,
          venue: value.venue,
          latitude: value.latitude,
          longitude: value.longitude,
          mode: value.mode,
          onlineUrl: value.onlineUrl,
          startsAt: value.startsAt,
          capacity: value.capacity,
          highlights: value.highlights,
          agenda: value.agenda,
          price: value.price,
          coverGradient: value.coverGradient,
          images,
          needsPhotographyTeam: value.needsPhotographyTeam,
          promoted: value.promoted,
          status: "PENDING",
          organizerId: user.id,
          organizerName: user.name,
        },
      }),
    );

    updateTag("events");
    updateTag(`event:${event.id}`);
    updateTag(`user-events:${user.id}`);

    const moderation = await applyModeration(
      event.id,
      user.id,
      moderationInput(value, user.name),
    );

    publishEventsChanged({ userId: user.id });

    return {
      ok: true,
      id: event.id,
      message:
        moderation.status === "safe"
          ? "رویداد ثبت شد و توسط هوش مصنوعی ایمن تشخیص داده شد؛ هنوز منتظر تأیید مدیر است."
          : moderation.status === "flagged"
            ? `رویداد توسط هوش مصنوعی رد شد. دلیل: ${moderation.note}`
            : "رویداد ثبت شد؛ بررسی هوشمند ممکن نشد و در صف تأیید ماند.",
    };
  } catch {
    await rollbackUploads(uploadedKeys);
    return { ok: false, error: "ثبت رویداد ممکن نشد؛ اتصال اینترنت را بررسی کنید." };
  }
}

/**
 * Updates one of the caller's own events. Every save re-runs AI moderation on
 * the new content — including admin edits and edits of already published or
 * rejected rows — so a changed listing is never shown on an old AI verdict.
 */
export async function updateEvent(
  eventId: string,
  form: FormData,
): Promise<EventActionResult> {
  const session = await getSession();
  const userId = session?.user?.id;
  if (!userId) {
    return { ok: false, error: "نشست شما به پایان رسیده است؛ دوباره وارد شوید." };
  }
  /* An admin may correct any event from `/console`; everyone else only
     the ones they host. */
  const isAdmin = session.user.role === "ADMIN";

  const event = await prisma.event.findFirst({
    where: isAdmin ? { id: eventId } : { id: eventId, organizerId: userId },
    select: {
      id: true,
      startsAt: true,
      status: true,
      organizerId: true,
      organizerName: true,
      images: true,
    },
  });
  if (!event) {
    return { ok: false, error: "این رویداد پیدا نشد یا متعلق به شما نیست." };
  }

  const parsed = parseEventForm(form);
  if (!parsed.ok) return { ok: false, error: parsed.error };

  /* An unchanged date may sit in the past — only a new one has to be ahead. */
  const stored = dateToJalali(event.startsAt);
  const sameMoment =
    parsed.value.jy === stored.jy &&
    parsed.value.jm === stored.jm &&
    parsed.value.jd === stored.jd &&
    parsed.value.hour === stored.hh &&
    parsed.value.minute === stored.mm;

  const checked = validate(parsed.value, { isNew: !sameMoment });
  if (!checked.ok) return { ok: false, error: checked.error };
  const value = checked.value;

  /* Every submitted edit returns to the review queue — including an admin's
     edit of a published or rejected row. Moderation below can still send unsafe
     content straight to REJECTED; a clean pass waits here for the admin. Only
     a cancelled event keeps its status. */
  const nextStatus = event.status === "CANCELLED" ? "CANCELLED" : "PENDING";

  const uploadedKeys: string[] = [];
  let savedImages: string[] = [];
  try {
    savedImages = await uploadNewImages(value.images, parsed.files, uploadedKeys);
    await prisma.event.update({
      where: { id: event.id },
      data: {
        title: value.title,
        summary: value.description.slice(0, 140),
        description: value.description,
        category: value.category,
        city: value.city,
        venue: value.venue,
        latitude: value.latitude,
        longitude: value.longitude,
        mode: value.mode,
        onlineUrl: value.onlineUrl,
        startsAt: value.startsAt,
        capacity: value.capacity,
        highlights: value.highlights,
        agenda: value.agenda,
        price: value.price,
        coverGradient: value.coverGradient,
        images: savedImages,
        needsPhotographyTeam: value.needsPhotographyTeam,
        promoted: value.promoted,
        /* Submitted edits wait for a fresh review; moderation below turns
           unsafe content into REJECTED. */
        status: nextStatus,
      },
    });

    updateTag("events");
    updateTag(`event:${event.id}`);
    updateTag(`user-events:${userId}`);
    /* The host's own list too, when an admin edited someone else's event. */
    if (event.organizerId && event.organizerId !== userId) {
      updateTag(`user-events:${event.organizerId}`);
    }
  } catch {
    await rollbackUploads(uploadedKeys);
    return { ok: false, error: "ذخیره تغییرات ممکن نشد؛ اتصال اینترنت را بررسی کنید." };
  }

  /* Only after the row is safely saved do we drop objects the editor removed.
     A cleanup failure leaves an orphan rather than breaking a valid event. */
  /* Re-check on every submit, whatever the editor's role or the row's status.
     The previous AI verdict belongs to the old content, so it must not carry
     over. `applyModeration` only rejects unsafe content; a clean pass keeps
     the current status and waits for the same human approval as before. */
  const saved = { ...value, images: savedImages };
  const moderation = await applyModeration(
    event.id,
    event.organizerId ?? userId,
    moderationInput(saved, event.organizerName ?? ""),
  );

  const removed = event.images.filter((key) => !savedImages.includes(key));
  if (removed.length > 0) {
    await deleteEventImages(removed).catch(() => {});
  }

  publishEventsChanged({ userId: event.organizerId ?? userId });

  return {
    ok: true,
    message:
      moderation?.status === "safe"
        ? "تغییرات ذخیره شد؛ هوش مصنوعی رویداد را ایمن تشخیص داد و همچنان منتظر تأیید مدیر است."
        : moderation?.status === "flagged"
          ? `تغییرات ذخیره شد؛ رویداد توسط هوش مصنوعی رد شد. دلیل: ${moderation.note}`
          : moderation
            ? "تغییرات ذخیره شد؛ بررسی هوشمند ممکن نشد و رویداد در صف تأیید ماند."
            : "تغییرات رویداد ذخیره شد.",
  };
}

/** Deletes one of the caller's own events — its tickets go with it. */
export async function deleteEvent(eventId: string): Promise<EventActionResult> {
  const user = await currentUser();
  if (!user) {
    return { ok: false, error: "نشست شما به پایان رسیده است؛ دوباره وارد شوید." };
  }

  const event = await prisma.event.findFirst({
    where: { id: eventId, organizerId: user.id },
    select: { id: true, images: true },
  });
  if (!event) {
    return { ok: false, error: "این رویداد پیدا نشد یا متعلق به شما نیست." };
  }

  try {
    /* Remove the bucket objects first: if that fails the event stays so the
       owner can retry instead of leaving unreachable photos behind. */
    await deleteEventImages(event.images);
    await prisma.event.delete({ where: { id: event.id } });
  } catch {
    return { ok: false, error: "حذف رویداد ممکن نشد؛ اتصال اینترنت را بررسی کنید." };
  }

  updateTag("events");
  updateTag(`event:${event.id}`);
  updateTag(`user-events:${user.id}`);
  publishEventsChanged({ userId: user.id });

  return { ok: true, message: "رویداد حذف شد." };
}

/**
 * Enrolls the signed-in user in an event.
 *
 * A free seat is confirmed right away; a full event puts the person on the
 * waiting list, where the next free seat is theirs.
 */
export async function enrollInEvent(eventId: string): Promise<EventActionResult> {
  const user = await currentUser();
  if (!user) {
    return { ok: false, error: "برای ثبت‌نام باید وارد حساب خود شوید." };
  }

  const event = await prisma.event.findFirst({
    where: { id: eventId, status: "PUBLISHED" },
    select: {
      id: true,
      title: true,
      capacity: true,
      startsAt: true,
      slug: true,
      organizerId: true,
    },
  });
  if (!event) {
    return { ok: false, error: "این رویداد در دسترس نیست." };
  }
  /* The page disables the button for an owner, but the action is a public
     POST endpoint: ownership is checked again here before any ticket is made. */
  if (event.organizerId === user.id) {
    return {
      ok: false,
      error: "برگزارکنندگان نمی‌توانند در رویداد خود ثبت نام کنند.",
    };
  }
  if (realInstant(event.startsAt).getTime() <= Date.now()) {
    return { ok: false, error: "ثبت‌نام این رویداد بسته شده است." };
  }

  const existing = await prisma.registration.findUnique({
    where: { eventId_userId: { eventId: event.id, userId: user.id } },
  });
  if (existing && existing.status !== "CANCELLED") {
    return {
      ok: false,
      error:
        existing.status === "WAITLIST"
          ? "شما در لیست انتظار این رویداد هستید."
          : "شما قبلاً در این رویداد ثبت‌نام کرده‌اید.",
    };
  }

  const confirmed = await prisma.registration.count({
    where: { eventId: event.id, status: "CONFIRMED" },
  });
  /* An event with no fixed capacity never fills up. */
  const status =
    event.capacity === null || confirmed < event.capacity
      ? "CONFIRMED"
      : "WAITLIST";

  try {
    if (existing) {
      await prisma.registration.update({
        where: { id: existing.id },
        data: { status, ticketCode: await uniqueTicketCode(), reminder: false },
      });
    } else {
      await prisma.registration.create({
        data: {
          eventId: event.id,
          userId: user.id,
          status,
          ticketCode: await uniqueTicketCode(),
        },
      });
    }
  } catch {
    return { ok: false, error: "ثبت‌نام ممکن نشد؛ اتصال اینترنت را بررسی کنید." };
  }

  updateTag("events");
  updateTag(`event:${event.id}`);
  updateTag(`user-registrations:${user.id}`);
  publishEventsChanged({ userId: user.id });

  return {
    ok: true,
    message:
      status === "CONFIRMED"
        ? "ثبت‌نام شما قطعی شد."
        : "ظرفیت رویداد تکمیل است؛ شما در لیست انتظار قرار گرفتید.",
  };
}

/** Gives a seat back — the next person on the waiting list takes it. */
export async function cancelRegistration(registrationId: string): Promise<EventActionResult> {
  const user = await currentUser();
  if (!user) {
    return { ok: false, error: "نشست شما به پایان رسیده است؛ دوباره وارد شوید." };
  }

  const registration = await prisma.registration.findFirst({
    where: { id: registrationId, userId: user.id },
    select: { id: true, eventId: true, status: true, event: { select: { capacity: true } } },
  });
  if (!registration) {
    return { ok: false, error: "این ثبت‌نام پیدا نشد یا متعلق به شما نیست." };
  }
  if (registration.status === "CANCELLED") {
    return { ok: false, error: "این ثبت‌نام قبلاً لغو شده است." };
  }

  try {
    await prisma.registration.update({
      where: { id: registration.id },
      data: { status: "CANCELLED", reminder: false },
    });

    /* A freed seat goes to the first person on the waiting list. */
    if (registration.status === "CONFIRMED") {
      const confirmed = await prisma.registration.count({
        where: { eventId: registration.eventId, status: "CONFIRMED" },
      });
      if (
        registration.event.capacity === null ||
        confirmed < registration.event.capacity
      ) {
        const next = await prisma.registration.findFirst({
          where: { eventId: registration.eventId, status: "WAITLIST" },
          orderBy: { createdAt: "asc" },
          select: { id: true },
        });
        if (next) {
          await prisma.registration.update({
            where: { id: next.id },
            data: { status: "CONFIRMED" },
          });
        }
      }
    }
  } catch {
    return { ok: false, error: "لغو ثبت‌نام ممکن نشد؛ اتصال اینترنت را بررسی کنید." };
  }

  updateTag("events");
  updateTag(`event:${registration.eventId}`);
  updateTag(`user-registrations:${user.id}`);
  publishEventsChanged({ userId: user.id });

  return { ok: true, message: "ثبت‌نام لغو شد." };
}

/** Turns the reminder of a ticket on or off. */
export async function toggleReminder(registrationId: string): Promise<EventActionResult> {
  const user = await currentUser();
  if (!user) {
    return { ok: false, error: "نشست شما به پایان رسیده است؛ دوباره وارد شوید." };
  }

  const registration = await prisma.registration.findFirst({
    where: { id: registrationId, userId: user.id },
    select: { id: true, reminder: true, eventId: true },
  });
  if (!registration) {
    return { ok: false, error: "این ثبت‌نام پیدا نشد یا متعلق به شما نیست." };
  }

  try {
    await prisma.registration.update({
      where: { id: registration.id },
      data: { reminder: !registration.reminder },
    });
  } catch {
    return { ok: false, error: "تغییر یادآور ممکن نشد؛ اتصال اینترنت را بررسی کنید." };
  }

  updateTag(`user-registrations:${user.id}`);
  updateTag(`event:${registration.eventId}`);
  publishEventsChanged({ userId: user.id });

  return {
    ok: true,
    message: registration.reminder ? "یادآوری غیرفعال شد." : "یادآوری فعال شد.",
  };
}

export type BookmarkActionResult =
  | { ok: true; saved: boolean }
  | { ok: false; error: string };

/**
 * Saves or unsaves an event — the heart on the cards. A signed-out visitor
 * never reaches here: the card opens the sign-in modal first and the save
 * runs the moment they are in.
 */
export async function toggleBookmark(eventId: string): Promise<BookmarkActionResult> {
  const user = await currentUser();
  if (!user) {
    return { ok: false, error: "برای ذخیره رویداد باید وارد حساب خود شوید." };
  }

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true },
  });
  if (!event) {
    return { ok: false, error: "این رویداد در دسترس نیست." };
  }

  const existing = await prisma.bookmark.findUnique({
    where: { eventId_userId: { eventId, userId: user.id } },
  });

  try {
    if (existing) {
      await prisma.bookmark.delete({ where: { id: existing.id } });
    } else {
      await prisma.bookmark.create({ data: { eventId, userId: user.id } });
    }
  } catch {
    return { ok: false, error: "ذخیره انجام نشد؛ اتصال اینترنت را بررسی کنید." };
  }

  /* Clears the client router cache so the next navigation to
     `/dashboard/saved` (or anywhere) refetches instead of showing a
     pre-bookmark flight from the browser cache. */
  updateTag(`user-bookmarks:${user.id}`);
  publishNotificationsChanged({ userId: user.id });

  return { ok: true, saved: !existing };
}

/**
 * The ids the hearts start filled with, read by the cards right after the
 * session resolves — `/events` itself stays static, and a visitor who is not
 * signed in costs no request at all.
 */
export async function fetchBookmarkedIds(): Promise<string[]> {
  const user = await currentUser();
  if (!user) return [];
  return getBookmarkedIds(user.id);
}

/**
 * Moderation: an admin publishes an event or sends it back for changes.
 * Only admins get here — the role is checked again in the action.
 */
export async function reviewEvent(
  eventId: string,
  approve: boolean,
): Promise<EventActionResult> {
  const session = await getSession();
  if (!session?.user?.id) {
    return { ok: false, error: "نشست شما به پایان رسیده است؛ دوباره وارد شوید." };
  }
  if (session.user.role !== "ADMIN") {
    return { ok: false, error: "این عملیات فقط برای مدیر انجام می‌شود." };
  }

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, title: true, organizerId: true },
  });
  if (!event) {
    return { ok: false, error: "این رویداد پیدا نشد." };
  }

  try {
    await prisma.event.update({
      where: { id: event.id },
      data: { status: approve ? "PUBLISHED" : "REJECTED" },
    });
  } catch {
    return { ok: false, error: "تغییر وضعیت ممکن نشد؛ اتصال اینترنت را بررسی کنید." };
  }

  updateTag("events");
  updateTag(`event:${event.id}`);
  if (event.organizerId) updateTag(`user-events:${event.organizerId}`);
  publishEventsChanged(event.organizerId ? { userId: event.organizerId } : {});

  return {
    ok: true,
    message: approve
      ? "رویداد تأیید و منتشر شد."
      : "رویداد برای اصلاح به برگزارکننده بازگردانده شد.",
  };
}

/**
 * Admin-triggered AI check from `/console/events`. Only pending rows are
 * eligible: this action never unpublishes an event that is already live.
 */
export async function checkEventModeration(
  eventId: string,
): Promise<EventModerationActionResult> {
  const session = await getSession();
  if (!session?.user?.id) {
    return { ok: false, error: "نشست شما به پایان رسیده است؛ دوباره وارد شوید." };
  }
  if (session.user.role !== "ADMIN") {
    return { ok: false, error: "این عملیات فقط برای مدیر انجام می‌شود." };
  }

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: {
      id: true,
      status: true,
      organizerId: true,
      organizerName: true,
      title: true,
      summary: true,
      description: true,
      category: true,
      city: true,
      venue: true,
      onlineUrl: true,
      highlights: true,
      agenda: true,
      images: true,
    },
  });
  if (!event) return { ok: false, error: "این رویداد پیدا نشد." };
  if (event.status !== "PENDING") {
    return { ok: false, error: "فقط رویدادهای در انتظار تأیید قابل بررسی هوشمند هستند." };
  }

  const outcome = await applyModeration(
    event.id,
    event.organizerId,
    {
      title: event.title,
      summary: event.summary,
      description: event.description,
      category: event.category,
      city: event.city,
      venue: event.venue,
      onlineUrl: event.onlineUrl ?? "",
      organizerName: event.organizerName,
      highlights: event.highlights,
      agendaTitles: agendaTitles(event.agenda),
      images: event.images,
    },
  );

  const approved = outcome.status === "safe";
  publishEventsChanged(event.organizerId ? { userId: event.organizerId } : {});
  return {
    ok: true,
    approved,
    flagged: outcome.flagged,
    categories: outcome.categories,
    note: outcome.note,
    message: approved
      ? "OpenAI محتوا را ایمن تشخیص داد؛ رویداد در انتظار تأیید مدیر ماند."
      : outcome.flagged
        ? `رویداد توسط OpenAI رد شد. دلیل: ${outcome.note}`
        : "بررسی هوشمند ممکن نشد؛ رویداد در صف تأیید ماند.",
  };
}

/** Number of free seats left — used by the detail page and the console. */
export async function getSeatsLeft(eventId: string): Promise<number | null> {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { capacity: true },
  });
  if (!event) return null;
  /* No fixed capacity — there is no meaningful number of seats left. */
  if (event.capacity === null) return null;

  const confirmed = await prisma.registration.count({
    where: { eventId, status: "CONFIRMED" },
  });
  return Math.max(0, event.capacity - confirmed);
}
