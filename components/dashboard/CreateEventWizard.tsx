"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Bold,
  Check,
  Clock,
  Crown,
  Eye,
  GripVertical,
  ImagePlus,
  Images,
  Lightbulb,
  Link2,
  List,
  MapPin,
  Plus,
  Save,
  ShieldAlert,
  Sparkles,
  Tag,
  Ticket,
  Trash2,
  Type,
  Users,
  X,
} from "lucide-react";
import { jalaaliMonthLength } from "jalaali-js";
import { sileo } from "sileo";
import { createEvent, type EventInput } from "@/app/actions/events";
import { eventTabs } from "@/lib/data";
import {
  EVENT_IMAGE_INPUT_TYPES,
  eventImageUrl,
  isEventImageInputType,
  isLocalEventPreview,
  MAX_EVENT_IMAGE_BYTES,
  MAX_EVENT_IMAGES,
} from "@/lib/event-images";
import { todayJalali } from "@/lib/jalali";
import { eventMapCenter, type MapPoint } from "@/lib/map";
import { faNumber, normalizeDigits, shamsiMonths, toFa } from "@/lib/utils";
import { useLocation } from "@/components/layout/LocationProvider";
import EventMap from "@/components/maps/EventMap";
import PhotoTeamPrompt from "@/components/dashboard/PhotoTeamPrompt";
import CalendarPicker, {
  jalaliThursday,
  shiftedJalaliDate,
  type WizardDate,
} from "./create-event/CalendarPicker";
import EventPreview from "./create-event/EventPreview";
import {
  CheckLine,
  Chip,
  CounterPill,
  Field,
  INPUT_WELL,
  InputWell,
  Panel,
  Segmented,
} from "./create-event/ui";

/* This wizard is used only by `/dashboard/events/new`. The edit form stays on
   `NewEventForm`; both write through the same validated server action. */

const categories = eventTabs.slice(1);
const STEPS = [
  { title: "اطلاعات پایه", short: "اطلاعات", icon: Sparkles },
  { title: "زمان و مکان", short: "زمان و مکان", icon: Clock },
  { title: "انتشار", short: "انتشار", icon: Check },
] as const;

/** Shortcut chips still write the real category values the database expects. */
const CATEGORY_SHORTCUTS = [
  { label: "فناوری و هوش مصنوعی", value: eventTabs[1] },
  { label: "وبینار آنلاین", value: eventTabs[4] },
  { label: "کسب و کار", value: eventTabs[2] },
];

const TIPS = [
  "عنوان کوتاه و واضح انتخاب کنید؛ جستجوی صفحه کشف ابتدا عنوان را مطابقت میدهد.",
  "دقیق ترین دسته را انتخاب کنید تا مخاطبان مناسب رویداد را پیدا کنند.",
  "حداقل ۲۴ ساعت قبل از شروع رویداد، آن را منتشر کنید.",
];

const coverGradients = [
  "from-blue-600 via-indigo-500 to-purple-600",
  "from-amber-500 via-orange-500 to-red-500",
  "from-emerald-500 via-teal-500 to-cyan-600",
  "from-sky-500 via-blue-500 to-indigo-600",
  "from-pink-500 via-rose-500 to-fuchsia-600",
  "from-violet-600 via-fuchsia-500 to-pink-500",
];

export const DRAFT_KEY = "kooja:create-event:draft:v1";

type Draft = {
  title: string;
  category: string;
  description: string;
  date: WizardDate;
  hour: number;
  minute: number;
  duration: number;
  mode: "inperson" | "online";
  venue: string;
  link: string;
  capacity: string;
  capacityUnlimited: boolean;
  highlights: string[];
  agenda: { time: string; title: string }[];
  priceType: "free" | "paid";
  price: string;
  promoted: boolean;
  gradient: string;
};

export default function CreateEventWizard({
  organizerName,
  phoneVerified,
  categoryIcons,
  promotionPrice,
  fresh = false,
}: {
  organizerName: string;
  /** Google sign-ups start false until an OTP is typed in settings. */
  phoneVerified: boolean;
  categoryIcons: Record<string, string>;
  promotionPrice: number;
  /** When true, ignore any saved draft and start with a clean form. */
  fresh?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { location: centralLocation } = useLocation();

  const today = useMemo(() => todayJalali(), []);
  const [step, setStep] = useState(0);
  const [maxVisited, setMaxVisited] = useState(0);

  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState<WizardDate>(() => shiftedJalaliDate(today, 1));
  const [hour, setHour] = useState(16);
  const [minute, setMinute] = useState(0);
  const [duration, setDuration] = useState(2);
  const [mode, setMode] = useState<"inperson" | "online">("inperson");
  const [venue, setVenue] = useState("");
  const [mapPoint, setMapPoint] = useState<MapPoint | null>(() =>
    eventMapCenter(centralLocation.city),
  );
  const [link, setLink] = useState("");
  const [capacity, setCapacity] = useState("");
  const [capacityUnlimited, setCapacityUnlimited] = useState(false);
  const [highlights, setHighlights] = useState<string[]>([]);
  const [agenda, setAgenda] = useState<{ time: string; title: string }[]>([]);
  const [priceType, setPriceType] = useState<"free" | "paid">("free");
  const [price, setPrice] = useState("");
  const [promoted, setPromoted] = useState(false);
  const [gradient, setGradient] = useState(
    () => coverGradients[Math.floor(Math.random() * coverGradients.length)],
  );
  const [images, setImages] = useState<string[]>([]);
  const [imageFiles, setImageFiles] = useState<(File | null)[]>([]);

  const [saveState, setSaveState] = useState<"saved" | "saving">("saved");
  const [draftRestored, setDraftRestored] = useState(false);
  const [showPhotoPrompt, setShowPhotoPrompt] = useState(false);
  const [draggedHighlight, setDraggedHighlight] = useState<number | null>(null);

  const previewUrls = useRef<string[]>([]);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const publishing = useRef(false);

  /* Shared by the desktop wheel-style time box and the mobile time input. */
  function setTimeValue(value: string) {
    const [h, m] = value.split(":").map(Number);
    if (!Number.isFinite(h)) return;
    setHour(Math.min(23, Math.max(0, h)));
    setMinute(Math.min(59, Math.max(0, Number.isFinite(m) ? m : 0)));
  }

  function shiftDate(days: number) {
    setDate(shiftedJalaliDate(today, days));
  }

  function pickThursday() {
    setDate(jalaliThursday(today));
  }

  const draft = useMemo<Draft>(
    () => ({
      title,
      category,
      description,
      date,
      hour,
      minute,
      duration,
      mode,
      venue,
      link,
      capacity,
      capacityUnlimited,
      highlights,
      agenda,
      priceType,
      price,
      promoted,
      gradient,
    }),
    [
      title,
      category,
      description,
      date,
      hour,
      minute,
      duration,
      mode,
      venue,
      link,
      capacity,
      capacityUnlimited,
      highlights,
      agenda,
      priceType,
      price,
      promoted,
      gradient,
    ],
  );

  /* Restore only plain form values. Uploaded files are deliberately not
     persisted — a blob URL dies with the page, so a restored draft asks for
     photos again instead of showing a broken cover. */
  useEffect(() => {
    /* Defer to after hydration: the server renders a blank form, and the
       browser fills in a saved draft once the client has mounted. */
    let active = true;
    const timer = setTimeout(() => {
      if (!active) return;
      try {
        const startFresh =
          fresh || new URLSearchParams(window.location.search).get("fresh") === "1";
        if (startFresh) {
          localStorage.removeItem(DRAFT_KEY);
          previewUrls.current.forEach((url) => URL.revokeObjectURL(url));
          previewUrls.current = [];
          setStep(0);
          setMaxVisited(0);
          setTitle("");
          setCategory("");
          setDescription("");
          setDate(shiftedJalaliDate(today, 1));
          setHour(16);
          setMinute(0);
          setDuration(2);
          setMode("inperson");
          setVenue("");
          setMapPoint(eventMapCenter(centralLocation.city));
          setLink("");
          setCapacity("");
          setCapacityUnlimited(false);
          setHighlights([]);
          setAgenda([]);
          setPriceType("free");
          setPrice("");
          setPromoted(false);
          setGradient(coverGradients[Math.floor(Math.random() * coverGradients.length)]);
          setImages([]);
          setImageFiles([]);
          setShowPhotoPrompt(false);
          setDraggedHighlight(null);
          setSaveState("saved");
          setDraftRestored(true);
          router.replace("/dashboard/events/new", { scroll: false });
          return;
        }
        const raw = localStorage.getItem(DRAFT_KEY);
        if (raw) {
          const saved = JSON.parse(raw) as Partial<Draft>;
          if (typeof saved.title === "string") setTitle(saved.title);
          if (typeof saved.category === "string") setCategory(saved.category);
          if (typeof saved.description === "string") setDescription(saved.description);
          if (saved.date && Number.isInteger(saved.date.jd)) setDate(saved.date);
          if (Number.isInteger(saved.hour)) setHour(saved.hour!);
          if (Number.isInteger(saved.minute)) setMinute(saved.minute!);
          if (Number.isInteger(saved.duration)) setDuration(saved.duration!);
          if (saved.mode === "inperson" || saved.mode === "online") setMode(saved.mode);
          if (typeof saved.venue === "string") setVenue(saved.venue);
          if (typeof saved.link === "string") setLink(saved.link);
          if (typeof saved.capacity === "string") setCapacity(saved.capacity);
          if (typeof saved.capacityUnlimited === "boolean") {
            setCapacityUnlimited(saved.capacityUnlimited);
          }
          if (Array.isArray(saved.highlights)) setHighlights(saved.highlights);
          if (Array.isArray(saved.agenda)) setAgenda(saved.agenda);
          if (saved.priceType === "free" || saved.priceType === "paid") {
            setPriceType(saved.priceType);
          }
          if (typeof saved.price === "string") setPrice(saved.price);
          if (typeof saved.promoted === "boolean") setPromoted(saved.promoted);
          if (typeof saved.gradient === "string") setGradient(saved.gradient);
        }
      } catch {
        /* A corrupt draft is ignored; the blank form is still usable. */
      }
      setDraftRestored(true);
    }, 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [fresh, router, today, centralLocation.city]);

  useEffect(() => {
    if (!draftRestored || publishing.current) return;
    let active = true;
    const statusTimer = setTimeout(() => {
      if (active && !publishing.current) setSaveState("saving");
    }, 0);
    const saveTimer = setTimeout(() => {
      if (!active || publishing.current) return;
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      } catch {
        /* Private browsing can block storage — the wizard still works. */
      }
      if (active && !publishing.current) setSaveState("saved");
    }, 400);
    return () => {
      active = false;
      clearTimeout(statusTimer);
      clearTimeout(saveTimer);
    };
  }, [draft, draftRestored]);

  /* Release browser preview memory when the wizard closes. */
  useEffect(
    () => () => {
      previewUrls.current.forEach((url) => URL.revokeObjectURL(url));
    },
    [],
  );

  const priceNumber = Number(price) || 0;
  const previewHighlights = highlights.map((item) => item.trim()).filter(Boolean);
  const previewAgenda = agenda
    .map((row) => ({ time: row.time.trim(), title: row.title.trim() }))
    .filter((row) => row.time && row.title);
  const dateLabel = `${shamsiMonths[date.jm - 1].label} ${toFa(date.jd)} · ${toFa(pad2(hour))}:${toFa(
    pad2(minute),
  )}`;
  const endTime = `${toFa(pad2((hour + duration) % 24))}:${toFa(pad2(minute))}`;
  const isLastStep = step === STEPS.length - 1;
  const statusLabel = saveState === "saving" ? "در حال ذخیره…" : "ذخیره خودکار شد";

  function validateStep(index: number): boolean {
    if (index === 0) {
      if (!title.trim()) return fail("عنوان رویداد را وارد کنید", "این فیلد الزامی است.");
      if (title.trim().length < 5) {
        return fail("عنوان خیلی کوتاه است", "حداقل ۵ کاراکتر وارد کنید.");
      }
      if (!category) return fail("دستهبندی انتخاب کنید", "هر رویداد باید یک دسته داشته باشد.");
      if (description.trim().length < 10) {
        return fail("توضیحات رویداد را بنویسید", "شرکتکنندگان به حداقل ۱۰ کاراکتر توضیح نیاز دارند.");
      }
      if (!capacityUnlimited && (!capacity || Number(capacity) < 1)) {
        return fail("ظرفیت را مشخص کنید", "تعداد شرکتکنندگان را وارد کنید یا نامحدود را انتخاب کنید.");
      }
      if (
        agenda.some(
          (row) =>
            (row.time.trim() || row.title.trim()) &&
            (!row.time.trim() || !row.title.trim()),
        )
      ) {
        return fail("ردیف برنامه ناقص است", "هر ردیف به زمان و عنوان جلسه نیاز دارد.");
      }
      if (priceType === "paid" && priceNumber < 1) {
        return fail("قیمت بلیت را تعیین کنید", "بلیت پولی باید قیمتی بالاتر از صفر داشته باشد.");
      }
    }

    if (index === 1) {
      if (mode === "inperson" && !venue.trim()) {
        return fail("آدرس محل برگزاری را وارد کنید", "رویداد حضوری به محل برگزاری نیاز دارد.");
      }
      if (mode === "inperson" && !mapPoint) {
        return fail("مکان دقیق را روی نقشه مشخص کنید", "روی نقشه کلیک کنید تا مکان رویداد تعیین شود.");
      }
      if (mode === "online" && !link.trim()) {
        return fail("لینک جلسه را وارد کنید", "رویداد آنلاین به لینک پیوستن نیاز دارد.");
      }
    }

    return true;
  }

  function fail(title: string, description: string) {
    sileo.error({ title, description });
    return false;
  }

  function goNext() {
    if (!validateStep(step)) return;
    const next = Math.min(STEPS.length - 1, step + 1);
    setStep(next);
    setMaxVisited((current) => Math.max(current, next));
  }

  function goBack() {
    setStep((current) => Math.max(0, current - 1));
  }

  function jumpTo(index: number) {
    if (index <= maxVisited) setStep(index);
  }

  function persistDraft() {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      setSaveState("saved");
      sileo.success({ title: "پیشنویس ذخیره شد", description: "در این دستگاه میتوانید به آن بازگردید." });
    } catch {
      sileo.error({ title: "ذخیره پیشنویس ناموفق بود", description: "فضای ذخیره مرورگر در دسترس نیست." });
    }
  }

  /* ── Photos ─────────────────────────────────────────────────── */
  function prepareFile(file: File) {
    if (!isEventImageInputType(file.type)) {
      fail("قالب فایل پشتیبانی نمیشود", "از قالبهای AVIF، WebP، PNG، JPG یا HEIC استفاده کنید.");
      return null;
    }
    if (file.size === 0 || file.size > MAX_EVENT_IMAGE_BYTES) {
      fail("حجم تصویر زیاد است", "هر تصویر باید ۱۰ مگابایت یا کوچکتر باشد.");
      return null;
    }
    const preview = URL.createObjectURL(file);
    previewUrls.current.push(preview);
    return { preview, file };
  }

  function handleImages(event: React.ChangeEvent<HTMLInputElement>, target: "cover" | "gallery") {
    const input = event.currentTarget;
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (files.length === 0) return;

    if (target === "cover") {
      const prepared = prepareFile(files[0]);
      if (!prepared) return;
      const oldCover = images[0];
      if (oldCover && isLocalEventPreview(oldCover)) {
        URL.revokeObjectURL(oldCover);
        previewUrls.current = previewUrls.current.filter((url) => url !== oldCover);
      }
      setImages((current) => [prepared.preview, ...current.slice(1)]);
      setImageFiles((current) => [prepared.file, ...current.slice(1)]);
      return;
    }

    const room = MAX_EVENT_IMAGES - images.length;
    if (room <= 0) {
      fail("همه جایگاههای تصویر پر است", `هر رویداد حداکثر ${toFa(MAX_EVENT_IMAGES)} تصویر میپذیرد.`);
      return;
    }
    if (files.length > room) {
      fail("برخی تصاویر رد شدند", `فقط ${toFa(room)} جایگاه آزاد است.`);
    }

    const addedPreviews: string[] = [];
    const addedFiles: File[] = [];
    for (const file of files.slice(0, room)) {
      const prepared = prepareFile(file);
      if (prepared) {
        addedPreviews.push(prepared.preview);
        addedFiles.push(prepared.file);
      }
    }
    if (addedPreviews.length === 0) return;
    setImages((current) => [...current, ...addedPreviews].slice(0, MAX_EVENT_IMAGES));
    setImageFiles((current) => [...current, ...addedFiles].slice(0, MAX_EVENT_IMAGES));
  }

  function removeImage(index: number) {
    const removed = images[index];
    if (removed && isLocalEventPreview(removed)) {
      URL.revokeObjectURL(removed);
      previewUrls.current = previewUrls.current.filter((url) => url !== removed);
    }
    setImages((current) => current.filter((_, position) => position !== index));
    setImageFiles((current) => current.filter((_, position) => position !== index));
  }

  /* ── Repeatable lists ───────────────────────────────────────── */
  function addHighlight() {
    if (highlights.length >= 10) return;
    setHighlights((current) => [...current, ""]);
  }

  function updateHighlight(index: number, value: string) {
    setHighlights((current) => current.map((item, i) => (i === index ? value : item)));
  }

  function reorderHighlight(from: number, to: number) {
    if (from === to) return;
    setHighlights((current) => {
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }

  function addAgendaRow() {
    setAgenda((current) =>
      current.length >= 15 ? current : [...current, { time: "16:00", title: "" }],
    );
  }

  function updateAgendaRow(index: number, field: "time" | "title", value: string) {
    setAgenda((current) =>
      current.map((row, i) => (i === index ? { ...row, [field]: value } : row)),
    );
  }

  function formatDescription(kind: "bold" | "list" | "link") {
    const input = descriptionRef.current;
    if (!input) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const selected = description.slice(start, end);
    let inserted = "";
    let cursor = 0;

    if (kind === "bold") {
      inserted = `**${selected || "متن پررنگ"}**`;
      cursor = selected ? inserted.length : 2;
    } else if (kind === "list") {
      const lines = (selected || "آیتم فهرست").split("\n");
      inserted = lines.map((line) => `- ${line}`).join("\n");
      cursor = inserted.length;
    } else {
      inserted = `[${selected || "متن لینک"}](https://)`;
      cursor = selected ? inserted.length : 1;
    }

    setDescription(description.slice(0, start) + inserted + description.slice(end));
    requestAnimationFrame(() => {
      input.focus();
      const caret = start + cursor;
      input.setSelectionRange(caret, caret);
    });
  }

  /* ── Submit ─────────────────────────────────────────────────── */
  function requestPublish() {
    if (!phoneVerified) {
      sileo.warning({
        title: "تأیید شماره موبایل لازم است",
        description: "برای ثبت رویداد، ابتدا شماره موبایل خود را در تنظیمات حساب تأیید کنید.",
      });
      return;
    }
    for (let index = 0; index < STEPS.length - 1; index += 1) {
      if (!validateStep(index)) {
        setStep(index);
        return;
      }
    }
    setShowPhotoPrompt(true);
  }

  function publish(needsPhotographyTeam: boolean) {
    if (publishing.current) return;
    if (!phoneVerified) {
      sileo.warning({
        title: "تأیید شماره موبایل لازم است",
        description: "برای ثبت رویداد، ابتدا شماره موبایل خود را در تنظیمات حساب تأیید کنید.",
      });
      return;
    }
    publishing.current = true;
    setShowPhotoPrompt(false);

    const payload: EventInput = {
      title: title.trim(),
      category,
      description: description.trim(),
      jy: date.jy,
      jm: date.jm,
      jd: date.jd,
      hour,
      minute,
      mode: mode === "online" ? "ONLINE" : "INPERSON",
      venue: venue.trim(),
      /* The exact point is only sent for in-person events. */
      latitude: mode === "online" ? null : (mapPoint?.lat ?? null),
      longitude: mode === "online" ? null : (mapPoint?.lng ?? null),
      city: mode === "online" ? "آنلاین" : centralLocation.city,
      onlineUrl: link.trim(),
      capacity: capacityUnlimited ? null : Number(capacity),
      highlights: highlights.map((item) => item.trim()).filter(Boolean),
      agenda: agenda
        .map((row) => ({ time: row.time.trim(), title: row.title.trim() }))
        .filter((row) => row.time && row.title),
      price: priceType === "free" ? null : priceNumber,
      coverGradient: gradient,
      images: images.map((src) => (isLocalEventPreview(src) ? "" : src)),
      needsPhotographyTeam,
      promoted,
    };

    const body = new FormData();
    body.append("payload", JSON.stringify(payload));
    images.forEach((src, index) => {
      const file = isLocalEventPreview(src) ? imageFiles[index] : null;
      if (file) body.append(`image-${index}`, file);
    });

    startTransition(async () => {
      const result = await createEvent(body);
      if (!result.ok) {
        publishing.current = false;
        fail(result.error, "فرم را بررسی و دوباره تلاش کنید.");
        return;
      }
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        /* Storage may be blocked; publishing itself already succeeded. */
      }
      sileo.success({
        title: "رویداد ارسال شد",
        description: result.message ?? "پس از تأیید داوران Kooja نمایش داده میشود.",
      });
      router.push("/dashboard/events");
      router.refresh();
    });
  }

  const cover = images[0];
  const checklist = [
    { done: Boolean(title.trim() && title.trim().length >= 5), label: "عنوان رویداد" },
    { done: Boolean(category), label: "دستهبندی" },
    { done: description.trim().length >= 10, label: "توضیحات" },
    { done: capacityUnlimited || Number(capacity) >= 1, label: "ظرفیت یا نامحدود" },
    { done: Boolean(date.jd && (hour || minute === 0)), label: "تاریخ و زمان شروع" },
    {
      done: mode === "online" ? Boolean(link.trim()) : Boolean(venue.trim() && mapPoint),
      label: mode === "online" ? "لینک جلسه" : "محل برگزاری و مکان دقیق",
    },
  ];

  return (
    <div
      dir="rtl"
      lang="fa"
      className="mx-auto w-full max-w-7xl rounded-3xl border border-slate-200 bg-canvas p-4 text-slate-900 shadow-xl shadow-slate-200/60 sm:p-6 lg:p-8 dark:border-slate-700 dark:text-slate-100 dark:shadow-black/30"
    >
      {/* ── Workspace header ──────────────────────────────────── */}
      <div className="hidden items-start justify-between gap-4 sm:flex">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-blue-50 text-blue-700 ring-1 ring-blue-100 dark:bg-blue-950/60 dark:text-blue-300 dark:ring-blue-900">
            <Plus className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">ایجاد رویداد جدید</h1>
            <p className="mt-1 text-xs font-medium tabular-nums text-slate-400">
              مرحله {toFa(step + 1)} از {toFa(STEPS.length)} — {STEPS[step].title}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider ${
              saveState === "saved"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                saveState === "saved" ? "bg-emerald-500" : "animate-pulse bg-amber-500"
              }`}
            />
            {statusLabel}
          </span>
          <Link
            href="/dashboard/events"
            className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-600 transition-colors hover:border-blue-600 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-white"
          >
            بازگشت به رویدادهای من
          </Link>
        </div>
      </div>

      {/* Compact mobile header */}
      <div className="sm:hidden">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard/events"
            aria-label="بازگشت به رویدادهای من"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
          >
            <ArrowLeft className="h-4 w-4 rotate-180" />
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-bold tracking-tight">ایجاد رویداد جدید</h1>
            <p className="mt-0.5 text-[11px] font-medium tabular-nums text-slate-600 dark:text-slate-400">
              مرحله {toFa(step + 1)} از {toFa(STEPS.length)} — {STEPS[step].short}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40 px-2.5 py-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {saveState === "saved" ? "ذخیره شد" : "در حال ذخیره"}
          </span>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {STEPS.map((item, index) => (
            <div key={item.short}>
              <div
                className={`h-1 rounded-full transition-colors ${
                  index <= step ? "bg-blue-600" : "bg-slate-200 dark:bg-slate-700"
                }`}
              />
              <p
                className={`mt-1.5 truncate text-[9px] font-bold uppercase tracking-wide ${
                  index === step ? "text-blue-700 dark:text-blue-300" : "text-slate-500 dark:text-slate-400"
                }`}
              >
                {item.short}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* ── Desktop stepper ───────────────────────────────────── */}
      <nav
        aria-label="مراحل ایجاد رویداد"
        className="mt-6 hidden rounded-2xl border border-slate-200 bg-white p-4 sm:block dark:border-slate-700 dark:bg-slate-900"
      >
        <ol className="flex items-start">
          {STEPS.map((item, index) => {
            const Icon = item.icon;
            const done = index < step;
            const current = index === step;
            const last = index === STEPS.length - 1;
            return (
              <li key={item.title} className="relative flex flex-1 flex-col items-center text-center">
                {!last && (
                  <span
                    aria-hidden="true"
                    className={`absolute start-1/2 top-5 h-0.5 w-full ${
                      done ? "bg-emerald-500" : "bg-slate-200 dark:bg-slate-700"
                    }`}
                  />
                )}
                <button
                  type="button"
                  onClick={() => jumpTo(index)}
                  disabled={index > maxVisited}
                  aria-current={current ? "step" : undefined}
                  className="relative z-10 flex flex-col items-center gap-2 disabled:cursor-not-allowed"
                >
                  <span
                    className={`grid h-10 w-10 place-items-center rounded-xl border transition-all ${
                      done
                        ? "border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-400"
                        : current
                          ? "border-blue-600 bg-blue-600 text-white shadow-lg shadow-blue-600/25"
                          : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-500"
                    }`}
                  >
                    {done ? <Check className="h-4 w-4" strokeWidth={3} /> : <Icon className="h-4 w-4" />}
                  </span>
                  <span
                    className={`text-[11px] font-bold ${
                      current ? "text-blue-700 dark:text-blue-300" : done ? "text-slate-700 dark:text-slate-300" : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {item.title}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <form onSubmit={(e) => e.preventDefault()} className="mt-6 space-y-6">
        {!phoneVerified && (
          <div className="flex flex-wrap items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 dark:border-red-900/70 dark:bg-red-950/40">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-red-100 text-red-600 dark:bg-red-900/70 dark:text-red-300">
              <ShieldAlert className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-extrabold text-red-700 dark:text-red-300">
                شماره موبایل شما تأیید نشده است
              </p>
              <p className="mt-1 text-xs leading-5 text-red-600/90 dark:text-red-300/80">
                چون با Google وارد شدهاید، شماره ذخیره شده تا حالا تأیید نشده است. برای ثبت
                رویداد، کد تایید شماره را از تنظیمات حساب بگیرید.
              </p>
            </div>
            <Link
              href="/dashboard/settings"
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-[11px] font-bold text-white transition-colors hover:bg-red-700"
            >
              رفتن به تنظیمات
              <ArrowLeft className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}
        <div className="grid gap-6 lg:grid-cols-12 lg:items-start">
          <div className="space-y-6 lg:col-span-8">
            {/* ── Step 1 ───────────────────────────────────────── */}
            {step === 0 && (
              <>
                <Panel
                  icon={Images}
                  title="تصاویر رویداد"
                  description="اولین تصویر به عنوان جلد نمایش داده میشود. تا شش عکس اضافه کنید."
                  aside={<CounterPill value={images.length} max={MAX_EVENT_IMAGES} />}
                >
                  <input
                    id="event-cover-input"
                    type="file"
                    accept={EVENT_IMAGE_INPUT_TYPES.join(",")}
                    onChange={(event) => handleImages(event, "cover")}
                    className="sr-only"
                  />
                  <input
                    id="event-gallery-input"
                    type="file"
                    multiple
                    accept={EVENT_IMAGE_INPUT_TYPES.join(",")}
                    onChange={(event) => handleImages(event, "gallery")}
                    className="sr-only"
                  />

                  {/* Desktop hero + five secondary slots */}
                  <div className="hidden gap-3 sm:grid sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
                    {cover ? (
                      <div className="relative aspect-video overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950">
                        <Image
                          src={isLocalEventPreview(cover) ? cover : eventImageUrl(cover)}
                          alt="جلد رویداد"
                          fill
                          unoptimized
                          sizes="(max-width: 1280px) 40vw, 480px"
                          className="object-cover"
                        />
                        <label
                          htmlFor="event-cover-input"
                          className="absolute bottom-2 start-2 cursor-pointer rounded-lg bg-slate-950/80 px-2.5 py-1.5 text-[10px] font-bold text-white backdrop-blur hover:text-blue-300 dark:bg-slate-900/90"
                        >
                          تغییر جلد
                        </label>
                        <button
                          type="button"
                          onClick={() => removeImage(0)}
                          aria-label="حذف جلد"
                          className="absolute end-2 top-2 grid h-7 w-7 place-items-center rounded-lg bg-slate-950/80 text-white hover:text-red-400 dark:bg-slate-900/90"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <label
                        htmlFor="event-cover-input"
                        className="flex aspect-video cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center transition-colors hover:border-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:hover:border-blue-500"
                      >
                        <ImagePlus className="h-6 w-6 text-blue-600 dark:text-blue-400" />
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-100">افزودن تصویر جلد (۱۶:۹)</span>
                        <span className="font-mono text-[10px] text-slate-500">کشیدن یا انتخاب فایل</span>
                      </label>
                    )}

                    <div className="grid grid-cols-3 gap-2">
                      {Array.from({ length: 5 }, (_, offset) => {
                        const index = offset + 1;
                        const src = images[index];
                        return src ? (
                          <div
                            key={`slot-${index}`}
                            className="relative aspect-square overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950"
                          >
                            <Image
                              src={isLocalEventPreview(src) ? src : eventImageUrl(src)}
                              alt={`عکس ${toFa(index + 1)}`}
                              fill
                              unoptimized
                              sizes="100px"
                              className="object-cover"
                            />
                            <button
                              type="button"
                              onClick={() => removeImage(index)}
                              aria-label={`حذف عکس ${toFa(index + 1)}`}
                              className="absolute end-1 top-1 grid h-6 w-6 place-items-center rounded-md bg-slate-950/80 text-white hover:text-red-400 dark:bg-slate-900/90"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ) : (
                          <label
                            key={`slot-${index}`}
                            htmlFor="event-gallery-input"
                            className="grid aspect-square cursor-pointer place-items-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-slate-500 transition-colors hover:border-blue-600 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-950 dark:hover:text-slate-200"
                          >
                            <Plus className="h-4 w-4" />
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  {/* Mobile cover card */}
                  <label
                    htmlFor="event-cover-input"
                    className="flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center sm:hidden dark:border-slate-700 dark:bg-slate-950"
                  >
                    {cover ? (
                      <span className="relative block h-28 w-full overflow-hidden rounded-lg">
                        <Image
                          src={isLocalEventPreview(cover) ? cover : eventImageUrl(cover)}
                          alt="جلد رویداد"
                          fill
                          unoptimized
                          sizes="100vw"
                          className="object-cover"
                        />
                      </span>
                    ) : (
                      <ImagePlus className="h-6 w-6 text-blue-600 dark:text-blue-400" />
                    )}
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      {cover ? "تغییر تصویر جلد" : "افزودن تصویر جلد (۱۶:۹)"}
                    </span>
                  </label>

                  <div className="mt-4 flex flex-wrap items-center gap-2">
                    {["AVIF", "WebP", "PNG / JPG", "HEIC"].map((format) => (
                      <span
                        key={format}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[9px] tracking-wider text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400"
                      >
                        {format}
                      </span>
                    ))}
                    <span className="ms-auto font-mono text-[9px] tracking-wider text-slate-500 dark:text-slate-400">
                      حداکثر ۱۰ مگابایت • بهینهشده به WebP
                    </span>
                  </div>
                </Panel>

                <Panel
                  icon={Sparkles}
                  title="اطلاعات اصلی"
                  description="مواردی که هنگام کشف رویداد دیده میشوند."
                >
                  <div className="space-y-5">
                    <Field
                      label="عنوان رویداد"
                      htmlFor="event-title"
                      required
                      helper="عنوان واضح همان چیزی است که مردم جستجو میکنند. آن را کوتاه و مشخص نگه دارید."
                      counter={<CounterPill value={title.length} max={80} />}
                    >
                      <InputWell icon={Type}>
                        <input
                          id="event-title"
                          type="text"
                          dir="auto"
                          maxLength={80}
                          value={title}
                          onChange={(event) => setTitle(event.target.value)}
                          placeholder="هکاتون هوش مصنوعی تهران"
                          className={`${INPUT_WELL} ps-10`}
                        />
                      </InputWell>
                    </Field>

                    <div>
                      <Field
                        label="دستهبندی"
                        htmlFor="event-category"
                        required
                        helper="دستهبندی، فیلتر کردن صفحه کشف رویدادها را بهتر میکند."
                      >
                        <InputWell icon={Tag}>
                          <select
                            id="event-category"
                            dir="auto"
                            value={category}
                            onChange={(event) => setCategory(event.target.value)}
                            className={`${INPUT_WELL} ps-10`}
                          >
                            <option value="">دسته را انتخاب کنید...</option>
                            {categories.map((option) => (
                              <option key={option} value={option}>
                                {option}
                              </option>
                            ))}
                          </select>
                        </InputWell>
                      </Field>
                      <div className="no-scrollbar -mx-1 mt-3 flex gap-2 overflow-x-auto px-1 pb-1">
                        {CATEGORY_SHORTCUTS.map((shortcut) => (
                          <Chip
                            key={shortcut.label}
                            active={category === shortcut.value}
                            title={shortcut.value}
                            onClick={() => setCategory(shortcut.value)}
                          >
                            {shortcut.label}
                          </Chip>
                        ))}
                      </div>
                    </div>

                    <div>
                      <Field
                        label="ظرفیت رویداد"
                        htmlFor="event-capacity"
                        helper={
                          capacityUnlimited
                            ? "هیچ محدودیتی وجود ندارد؛ ثبتنام باز میماند و لیست انتظاری تشکیل نمیشود."
                            : "پس از پر شدن ظرفیت، سایر متقاضیان به لیست انتظار اضافه میشوند."
                        }
                        counter={
                          <label className="flex cursor-pointer items-center gap-1.5 text-[10px] font-bold tracking-wider text-slate-500 dark:text-slate-400">
                            <input
                              type="checkbox"
                              checked={capacityUnlimited}
                              onChange={(event) => {
                                setCapacityUnlimited(event.target.checked);
                                if (event.target.checked) setCapacity("");
                              }}
                              className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-600 dark:border-slate-700 dark:accent-blue-500"
                            />
                            نامحدود
                          </label>
                        }
                      >
                        <InputWell icon={Users} suffix="نفر">
                          <input
                            id="event-capacity"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            dir="ltr"
                            disabled={capacityUnlimited}
                            value={capacityUnlimited ? "" : capacity}
                            onChange={(event) =>
                              setCapacity(normalizeDigits(event.target.value).slice(0, 6))
                            }
                            placeholder="۵۰"
                            className={`${INPUT_WELL} ps-10 pe-20 tabular-nums disabled:cursor-not-allowed disabled:opacity-50`}
                          />
                        </InputWell>
                      </Field>
                      <div className="no-scrollbar -mx-1 mt-3 hidden gap-2 overflow-x-auto px-1 pb-1 sm:flex">
                        {[25, 50, 100, 200].map((preset) => (
                          <Chip
                            key={preset}
                            active={!capacityUnlimited && capacity === String(preset)}
                            disabled={capacityUnlimited}
                            onClick={() => setCapacity(String(preset))}
                          >
                            <span className="tabular-nums">{toFa(preset)}</span>
                          </Chip>
                        ))}
                      </div>
                    </div>

                    <Field
                      label="توضیحات رویداد"
                      htmlFor="event-description"
                      helper="رویداد، سخنرانان، پیشنیازها و هر نکته دیگری را معرفی کنید."
                      counter={<CounterPill value={description.length} max={500} />}
                    >
                      <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:focus-within:border-blue-500 dark:focus-within:ring-blue-500/25">
                        <div className="hidden items-center gap-1 border-b border-slate-200 px-2 py-1.5 sm:flex dark:border-slate-700">
                          <button
                            type="button"
                            onClick={() => formatDescription("bold")}
                            aria-label="پررنگ کردن متن انتخابشده"
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-200"
                          >
                            <Bold className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => formatDescription("list")}
                            aria-label="فهرست"
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-200"
                          >
                            <List className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => formatDescription("link")}
                            aria-label="درج لینک"
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700 dark:text-slate-400 dark:hover:bg-white/5 dark:hover:text-slate-200"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                          </button>
                          <span className="ms-auto font-mono text-[9px] tracking-wider text-slate-500 dark:text-slate-400">
                            Markdown
                          </span>
                        </div>
                        <textarea
                          id="event-description"
                          ref={descriptionRef}
                          rows={5}
                          dir="auto"
                          maxLength={500}
                          value={description}
                          onChange={(event) => setDescription(event.target.value)}
                          placeholder="درباره رویداد، سخنرانان، پیشنیازها و نکات کلیدی بنویسید…"
                          className="w-full resize-y bg-transparent px-3.5 py-3 text-sm leading-6 text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100 dark:placeholder:text-slate-500"
                        />
                      </div>
                    </Field>
                  </div>
                </Panel>

                <Panel
                  icon={Users}
                  title="تجربه شرکتکنندگان و برنامه"
                  description="این فهرستها با همان ترتیبی که اینجا میبینید در صفحه عمومی رویداد نمایش داده میشوند."
                >
                  <div className="space-y-6">
                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-bold tracking-wide text-slate-700 dark:text-slate-300">
                          چه چیزی در انتظارتان است؟
                        </span>
                        <CounterPill value={highlights.length} max={10} />
                      </div>
                      <div className="mt-3 space-y-2">
                        {highlights.map((item, index) => (
                          <div
                            key={`highlight-${index}`}
                            draggable
                            onDragStart={() => setDraggedHighlight(index)}
                            onDragOver={(event) => event.preventDefault()}
                            onDrop={() => {
                              if (draggedHighlight !== null) {
                                reorderHighlight(draggedHighlight, index);
                              }
                              setDraggedHighlight(null);
                            }}
                            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5 dark:border-slate-700 dark:bg-slate-950"
                          >
                            <span className="cursor-grab px-1 text-slate-400 active:cursor-grabbing dark:text-slate-500">
                              <GripVertical className="h-4 w-4" />
                            </span>
                            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
                              <Check className="h-3 w-3" strokeWidth={3} />
                            </span>
                            <input
                              type="text"
                              dir="auto"
                              maxLength={120}
                              value={item}
                              onChange={(event) => updateHighlight(index, event.target.value)}
                              placeholder="مثلاً: مربیگری تخصصی در طول رویداد"
                              aria-label={`انتظار ${toFa(index + 1)}`}
                              className="min-w-0 flex-1 bg-transparent px-1 py-2 text-xs text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100 dark:placeholder:text-slate-500"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setHighlights((current) =>
                                  current.filter((_, i) => i !== index),
                                )
                              }
                              aria-label={`حذف انتظار ${toFa(index + 1)}`}
                              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:text-red-400 dark:text-slate-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={addHighlight}
                        disabled={highlights.length >= 10}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-[11px] font-bold text-slate-600 hover:border-blue-600 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        افزودن مورد
                      </button>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xs font-bold tracking-wide text-slate-700 dark:text-slate-300">
                          برنامه زمانی
                        </span>
                        <CounterPill value={agenda.length} max={15} />
                      </div>
                      <div className="mt-3 space-y-2">
                        {agenda.map((row, index) => (
                          <div
                            key={`agenda-${index}`}
                            className="grid grid-cols-[104px_minmax(0,1fr)_32px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1.5 dark:border-slate-700 dark:bg-slate-950"
                          >
                            <input
                              type="time"
                              dir="ltr"
                              value={row.time}
                              onChange={(event) =>
                                updateAgendaRow(index, "time", event.target.value)
                              }
                              aria-label={`زمان جلسه ${toFa(index + 1)}`}
                              className={`${INPUT_WELL} px-2 text-center tabular-nums`}
                            />
                            <input
                              type="text"
                              dir="auto"
                              maxLength={120}
                              value={row.title}
                              onChange={(event) =>
                                updateAgendaRow(index, "title", event.target.value)
                              }
                              placeholder="مثلاً: پذیرش و خوشامدگویی"
                              aria-label={`عنوان جلسه ${toFa(index + 1)}`}
                              className={`${INPUT_WELL} px-3`}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setAgenda((current) => current.filter((_, i) => i !== index))
                              }
                              aria-label={`حذف جلسه ${toFa(index + 1)}`}
                              className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:text-red-400 dark:text-slate-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={addAgendaRow}
                        disabled={agenda.length >= 15}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-2 text-[11px] font-bold text-slate-600 hover:border-blue-600 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        افزودن ردیف
                      </button>
                    </div>
                  </div>
                </Panel>

                <Panel
                  icon={Ticket}
                  title="نوع بلیت"
                  description="رویدادهای رایگان نشان سبز میگیرند و رویدادهای پولی قیمت را روی کارت نشان میدهند."
                >
                  <Segmented
                    label="نوع بلیت"
                    value={priceType}
                    options={[
                      { value: "free", label: "رایگان" },
                      { value: "paid", label: "پولی" },
                    ]}
                    onChange={setPriceType}
                  />
                  {priceType === "paid" && (
                    <div className="mt-5">
                      <Field
                        label="قیمت بلیت"
                        htmlFor="event-price"
                        helper="قیمت به تومان ذخیره میشود؛ واحد پولی مورد استفاده در Kooja."
                      >
                        <InputWell icon={Ticket} suffix="تومان">
                          <input
                            id="event-price"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            dir="ltr"
                            value={price}
                            onChange={(event) =>
                              setPrice(
                                normalizeDigits(event.target.value)
                                  .replace(/[^0-9]/g, "")
                                  .slice(0, 9),
                              )
                            }
                            placeholder="۲۹۰۰۰۰"
                            className={`${INPUT_WELL} ps-10 pe-24 tabular-nums`}
                          />
                        </InputWell>
                      </Field>
                    </div>
                  )}
                </Panel>
              </>
            )}

            {/* ── Step 2 ───────────────────────────────────────── */}
            {step === 1 && (
              <>
                <Panel
                  icon={Clock}
                  title="زمان رویداد"
                  description="تاریخ و زمان شروع را انتخاب کنید. مدت زمان فقط در پیشنمایش نشان داده میشود."
                >
                  <div className="hidden gap-4 lg:grid lg:grid-cols-2">
                    <CalendarPicker
                      key={`${date.jy}-${date.jm}-${date.jd}`}
                      date={date}
                      today={today}
                      onChange={setDate}
                    />
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-950">
                      <p className="font-mono text-[10px] tracking-widest text-slate-500 dark:text-slate-400">
                        زمان شروع
                      </p>
                      <input
                        type="time"
                        dir="ltr"
                        aria-label="زمان شروع"
                        value={`${pad2(hour)}:${pad2(minute)}`}
                        onChange={(event) => setTimeValue(event.target.value)}
                        className={`${INPUT_WELL} mt-2 text-center text-lg font-bold tabular-nums`}
                      />
                      <div className="mt-4 flex flex-wrap gap-2">
                        {["10:00", "16:00", "18:00"].map((value) => (
                          <Chip
                            key={value}
                            active={`${pad2(hour)}:${pad2(minute)}` === value}
                            onClick={() => setTimeValue(value)}
                          >
                            <span className="tabular-nums">{toFa(value)}</span>
                          </Chip>
                        ))}
                      </div>
                      <p className="mt-5 font-mono text-[10px] tracking-widest text-slate-500 dark:text-slate-400">
                        مدت زمان
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {[1, 2, 3].map((value) => (
                          <Chip
                            key={value}
                            active={duration === value}
                            onClick={() => setDuration(value)}
                          >
                            <span className="tabular-nums">{toFa(value)} ساعت</span>
                          </Chip>
                        ))}
                      </div>
                      <p className="mt-4 font-mono text-[10px] tracking-wider text-slate-500 dark:text-slate-400">
                        پایان در ساعت <span className="text-blue-700 dark:text-blue-300">{toFa(endTime)}</span>
                      </p>
                    </div>
                  </div>

                  {/* Mobile date + time controls */}
                  <div className="space-y-4 lg:hidden">
                    <div className="grid grid-cols-3 gap-2">
                      <label className="text-[10px] font-bold tracking-wider text-slate-500 dark:text-slate-400">
                        روز
                        <select
                          value={date.jd}
                          onChange={(event) =>
                            setDate((current) => ({ ...current, jd: Number(event.target.value) }))
                          }
                          className={`${INPUT_WELL} mt-1 px-2 text-center tabular-nums`}
                        >
                          {Array.from(
                            { length: jalaaliMonthLength(date.jy, date.jm) },
                            (_, index) => index + 1,
                          ).map((day) => (
                            <option key={day} value={day}>
                              {toFa(day)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-[10px] font-bold tracking-wider text-slate-500 dark:text-slate-400">
                        ماه
                        <select
                          value={date.jm}
                          onChange={(event) => {
                            const month = Number(event.target.value);
                            setDate((current) => ({
                              ...current,
                              jm: month,
                              jd: Math.min(
                                current.jd,
                                jalaaliMonthLength(current.jy, month),
                              ),
                            }));
                          }}
                          className={`${INPUT_WELL} mt-1 px-2 text-center`}
                        >
                          {shamsiMonths.map((month) => (
                            <option key={month.value} value={month.value}>
                              {month.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="text-[10px] font-bold tracking-wider text-slate-500 dark:text-slate-400">
                        سال
                        <select
                          value={date.jy}
                          onChange={(event) => setDate((current) => ({ ...current, jy: Number(event.target.value) }))}
                          className={`${INPUT_WELL} mt-1 px-2 text-center tabular-nums`}
                        >
                          {[today.jy, today.jy + 1].map((year) => (
                            <option key={year} value={year}>
                              {toFa(year)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                      <Chip onClick={() => shiftDate(1)}>فردا</Chip>
                      <Chip onClick={pickThursday}>پنجشنبه آینده</Chip>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="text-[10px] font-bold tracking-wider text-slate-500 dark:text-slate-400">
                        زمان شروع
                        <input
                          type="time"
                          dir="ltr"
                          value={`${pad2(hour)}:${pad2(minute)}`}
                          onChange={(event) => setTimeValue(event.target.value)}
                          className={`${INPUT_WELL} mt-1 px-2 text-center tabular-nums`}
                        />
                      </label>
                      <label className="text-[10px] font-bold tracking-wider text-slate-500 dark:text-slate-400">
                        مدت زمان
                        <select
                          value={duration}
                          onChange={(event) => setDuration(Number(event.target.value))}
                          className={`${INPUT_WELL} mt-1 px-2 text-center tabular-nums`}
                        >
                          {[1, 2, 3].map((value) => (
                            <option key={value} value={value}>
                              {toFa(value)} ساعت
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                </Panel>

                <Panel
                  icon={MapPin}
                  title="قالب و مکان"
                  description="رویدادهای آنلاین آدرس و نقشه را به طور کامل پنهان میکنند."
                >
                  <Segmented
                    label="قالب رویداد"
                    value={mode}
                    options={[
                      { value: "inperson", label: "حضوری" },
                      { value: "online", label: "آنلاین" },
                    ]}
                    onChange={setMode}
                  />

                  {mode === "inperson" ? (
                    <div className="mt-5 space-y-5">
                      <Field
                        label="آدرس محل برگزاری"
                        htmlFor="event-venue"
                        required
                        helper="مکانی را بنویسید که شرکتکنندگان هنگام رسیدن باید دنبال آن بگردند."
                      >
                        <InputWell icon={MapPin}>
                          <input
                            id="event-venue"
                            type="text"
                            dir="auto"
                            value={venue}
                            onChange={(event) => setVenue(event.target.value)}
                            placeholder="دانشگاه شریف، سالن اندیشه"
                            className={`${INPUT_WELL} ps-10`}
                          />
                        </InputWell>
                      </Field>

                      <div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-xs font-bold tracking-wide text-slate-700 dark:text-slate-300">
                            مکان دقیق روی نقشه
                          </span>
                          <span className="font-mono text-[10px] tracking-wider text-slate-500 dark:text-slate-400">
                            برای تعیین مکان کلیک کنید
                          </span>
                        </div>
                        <div className="relative mt-2 overflow-hidden rounded-xl border border-slate-200 [&_.leaflet-tile-pane] dark:border-slate-700:[filter:invert(0.9)_hue-rotate(180deg)_brightness(0.85)_contrast(0.9)]">
                          <EventMap
                            selectable
                            city={centralLocation.city}
                            point={mapPoint}
                            onSelect={setMapPoint}
                            className="h-64"
                          />
                          <span className="pointer-events-none absolute bottom-3 right-12 z-[1100] rounded-lg bg-white/95 px-2 py-1 font-mono text-[9px] uppercase tracking-wider text-slate-700 shadow-md dark:bg-slate-900/95 dark:text-slate-200">
                            استفاده از مکان فعلی
                          </span>
                          <span className="pointer-events-none absolute bottom-3 left-3 z-[1100] rounded-lg border border-blue-200 bg-white/95 px-2.5 py-1.5 font-mono text-[10px] tabular-nums text-blue-700 shadow-md dark:border-blue-900 dark:bg-slate-900/95 dark:text-blue-300">
                            {mapPoint
                              ? `${toFa(mapPoint.lat.toFixed(5))}, ${toFa(mapPoint.lng.toFixed(5))}`
                              : "—"}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-5">
                      <Field
                        label="لینک جلسه یا پلتفرم"
                        htmlFor="event-link"
                        helper="پس از تأیید، فقط برای شرکتکنندگان تأییدشده نمایش داده میشود."
                      >
                        <InputWell icon={Link2}>
                          <input
                            id="event-link"
                            type="url"
                            dir="ltr"
                            value={link}
                            onChange={(event) => setLink(event.target.value)}
                            placeholder="https://meet.google.com/abc-defg-hij"
                            className={`${INPUT_WELL} ps-10 text-left`}
                          />
                        </InputWell>
                      </Field>
                    </div>
                  )}
                </Panel>
              </>
            )}

            {/* ── Step 3 ───────────────────────────────────────── */}
            {step === 2 && (
              <>
                <div className="lg:hidden">
                  <EventPreview
                    title={title}
                    category={category}
                    categoryIcons={categoryIcons}
                    description={description}
                    images={images}
                    gradient={gradient}
                    mode={mode}
                    venue={venue}
                    city={centralLocation.city}
                    dateLabel={dateLabel}
                    duration={duration}
                    organizerName={organizerName}
                    priceType={priceType}
                    price={priceNumber}
                    capacity={capacity}
                    capacityUnlimited={capacityUnlimited}
                    highlights={previewHighlights}
                    agenda={previewAgenda}
                    promoted={promoted}
                    compact
                  />
                </div>

                <div className="hidden gap-4 lg:grid lg:grid-cols-2">
                  <Panel
                    icon={Sparkles}
                    title="اطلاعات پایه"
                    aside={
                      <button
                        type="button"
                        onClick={() => setStep(0)}
                        className="text-[11px] font-bold text-blue-700 dark:text-blue-300 hover:text-white"
                      >
                        ویرایش
                      </button>
                    }
                  >
                    <dl className="space-y-3 text-xs">
                      <SummaryRow label="عنوان" value={title || "—"} />
                      <SummaryRow label="دستهبندی" value={category || "—"} />
                      <SummaryRow
                        label="ظرفیت"
                        value={capacityUnlimited ? "نامحدود" : capacity ? `${faNumber(Number(capacity))} نفر` : "—"}
                      />
                      <SummaryRow
                        label="بلیت"
                        value={priceType === "free" ? "رایگان" : `${faNumber(priceNumber)} تومان`}
                      />
                      <SummaryRow
                        label="فهرستها"
                        value={`${toFa(previewHighlights.length)} مورد · ${toFa(previewAgenda.length)} جلسه`}
                      />
                    </dl>
                  </Panel>

                  <Panel
                    icon={Clock}
                    title="زمان و مکان"
                    aside={
                      <button
                        type="button"
                        onClick={() => setStep(1)}
                        className="text-[11px] font-bold text-blue-700 dark:text-blue-300 hover:text-white"
                      >
                        ویرایش
                      </button>
                    }
                  >
                    <dl className="space-y-3 text-xs">
                      <SummaryRow label="شروع" value={dateLabel} />
                      <SummaryRow label="مدت زمان" value={`${toFa(duration)} ساعت · پایان ${toFa(endTime)}`} />
                      <SummaryRow label="قالب" value={mode === "online" ? "آنلاین" : "حضوری"} />
                      <SummaryRow
                        label={mode === "online" ? "لینک جلسه" : "محل برگزاری"}
                        value={(mode === "online" ? link : venue) || "—"}
                      />
                      <SummaryRow label="شهر" value={centralLocation.city} />
                    </dl>
                  </Panel>
                </div>

                <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 sm:p-6 dark:border-amber-900 dark:bg-amber-950/30">
                  <div className="flex items-start gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30">
                      <Crown className="h-4 w-4" />
                    </span>
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">نمایش برجسته رویداد؟</h2>
                      <p className="mt-1 text-xs leading-5 text-slate-400">
                        پس از تأیید داوران، رویداد شما با نشان ویژه در بالای صفحه اصلی
                        و فهرست رویدادها قرار میگیرد.
                      </p>
                    </div>
                  </div>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3 dark:border-amber-900 dark:bg-slate-950">
                    <div>
                      <p className="font-mono text-[10px] tracking-wider text-amber-700 dark:text-amber-300">
                        هزینه نمایش ویژه
                      </p>
                      <p className="mt-0.5 text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {faNumber(promotionPrice)} تومان
                      </p>
                    </div>
                    <Segmented
                      label="نمایش ویژه"
                      value={promoted ? "yes" : "no"}
                      options={[
                        { value: "no", label: "خیر" },
                        { value: "yes", label: "بله، نمایش ویژه" },
                      ]}
                      onChange={(value) => setPromoted(value === "yes")}
                    />
                  </div>
                  <p className="mt-2 text-[11px] text-slate-500">
                    در حال حاضر فقط انتخاب شما ذخیره میشود؛ پرداخت بعداً انجام میشود.
                  </p>
                </section>

                <section className="hidden rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:block dark:border-slate-700 dark:bg-slate-900">
                  <h2 className="text-sm font-bold">آماده انتشار</h2>
                  <p className="mt-2 text-xs leading-6 text-slate-600 dark:text-slate-400">
                    پس از ارسال، رویداد وارد صف بررسی میشود و پس از تأیید در صفحه کشف
                    نمایش داده میشود.
                  </p>
                  <div className="mt-5 flex items-center justify-end gap-3">
                    <Link
                      href="/dashboard/events"
                      className="text-xs font-bold text-slate-500 hover:text-blue-700 dark:text-slate-400 dark:hover:text-white"
                    >
                      لغو
                    </Link>
                    <button
                      type="button"
                      onClick={requestPublish}
                      disabled={pending || !phoneVerified}
                      className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-bold text-white shadow-lg shadow-blue-600/25 hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <Check className="h-4 w-4" />
                      {pending ? "در حال انتشار…" : "انتشار رویداد"}
                    </button>
                  </div>
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 lg:hidden dark:border-slate-700 dark:bg-slate-900">
                  <h2 className="flex items-center gap-2 text-sm font-bold">
                    <Lightbulb className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                    نکات انتشار
                  </h2>
                  <ul className="mt-3 space-y-2">
                    {TIPS.map((tip) => (
                      <li key={tip} className="flex items-start gap-2 text-xs leading-6 text-slate-600 dark:text-slate-400">
                        <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" strokeWidth={3} />
                        {tip}
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            )}
          </div>

          {/* ── Sticky preview sidebar (desktop only) ─────────── */}
          <aside className="hidden space-y-4 lg:col-span-4 lg:sticky lg:top-28 lg:block">
            <div>
              <p className="mb-2 flex items-center gap-1.5 font-mono text-[10px] tracking-widest text-slate-500 dark:text-slate-400">
                <Eye className="h-3 w-3" />
                پیشنمایش زنده کارت رویداد
              </p>
              <EventPreview
                title={title}
                category={category}
                categoryIcons={categoryIcons}
                description={description}
                images={images}
                gradient={gradient}
                mode={mode}
                venue={venue}
                city={centralLocation.city}
                dateLabel={dateLabel}
                duration={duration}
                organizerName={organizerName}
                priceType={priceType}
                price={priceNumber}
                capacity={capacity}
                capacityUnlimited={capacityUnlimited}
                highlights={previewHighlights}
                agenda={previewAgenda}
                promoted={promoted}
              />
            </div>

            <Panel
              icon={isLastStep ? Lightbulb : Check}
              title={isLastStep ? "نکات انتشار" : "چکلیست مرحله"}
            >
              {isLastStep ? (
                <ul className="space-y-2">
                  {TIPS.map((tip) => (
                    <li key={tip} className="flex items-start gap-2 text-xs leading-6 text-slate-600 dark:text-slate-400">
                      <Check className="mt-1 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" strokeWidth={3} />
                      {tip}
                    </li>
                  ))}
                </ul>
              ) : (
                <ul className="space-y-2">
                  {checklist.map((item) => (
                    <CheckLine key={item.label} done={item.done}>
                      {item.label}
                    </CheckLine>
                  ))}
                </ul>
              )}
            </Panel>
          </aside>
        </div>

        {/* ── Bottom action bar ───────────────────────────────── */}
        <div className="sticky bottom-0 z-30 -mx-4 flex items-center justify-between gap-3 border-t border-slate-200 bg-canvas/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 dark:border-slate-700 dark:bg-slate-900/95">
          <button
            type="button"
            onClick={goBack}
            disabled={step === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[11px] font-bold text-slate-600 transition-colors hover:border-blue-600 hover:text-blue-700 disabled:cursor-not-allowed disabled:opacity-35 sm:text-xs dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5 rotate-180" />
            مرحله قبل
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={persistDraft}
              className="hidden items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-600 transition-colors hover:border-blue-600 hover:text-blue-700 lg:inline-flex dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:text-white"
            >
              <Save className="h-3.5 w-3.5" />
              ذخیره پیشنویس
            </button>
            <button
              type="button"
              onClick={isLastStep ? requestPublish : goNext}
              disabled={pending || (isLastStep && !phoneVerified)}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-[11px] font-bold text-white shadow-lg shadow-blue-600/30 transition-all hover:bg-blue-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 sm:px-5 sm:text-xs"
            >
              {isLastStep ? (
                <>
                  <Check className="h-4 w-4" />
                  {pending ? "در حال انتشار…" : "انتشار رویداد"}
                </>
              ) : (
                <>
                  {step === 0 ? "مرحله بعد: زمان و مکان" : "مرحله بعد: انتشار"}
                  <ArrowRight className="h-4 w-4 rotate-180" />
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      {showPhotoPrompt && <PhotoTeamPrompt pending={pending} onAnswer={publish} />}
    </div>
  );
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 pb-2 last:border-0 last:pb-0 dark:border-slate-700/60">
      <dt className="shrink-0 font-mono text-[10px] tracking-wider text-slate-500 dark:text-slate-400">
        {label}
      </dt>
      <dd className="min-w-0 text-end text-slate-800 dark:text-slate-100" dir="auto">
        {value}
      </dd>
    </div>
  );
}
