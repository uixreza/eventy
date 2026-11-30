"use client";

import { useState } from "react";
import { FileText, Loader2 } from "lucide-react";
import { sileo } from "sileo";
import type { TicketPdfData } from "@/lib/event-types";

type TicketPdfButtonProps = {
  registrationId: string;
  /** The caller's shared ghost-button classes, so the card styles stay in one place. */
  className?: string;
};

/* A4 in points. The whole ticket is painted on a canvas first so the browser
   shapes the Persian text; jsPDF only embeds the finished image. */
const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;

const INK = "#0f172a";
const MUTED = "#64748b";
const LINE = "#e2e8f0";
const SOFT = "#f1f5f9";

/** Right-anchored wrapped text — canvas has no CSS, so Persian needs manual lines. */
function drawWrapped(
  ctx: CanvasRenderingContext2D,
  text: string,
  rightX: number,
  topY: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
  font: string,
) {
  ctx.font = font;
  let line = "";
  let y = topY;
  let drawn = 0;

  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && line) {
      ctx.fillText(line, rightX, y);
      y += lineHeight;
      drawn += 1;
      line = word;
      if (drawn >= maxLines - 1) break;
    } else {
      line = candidate;
    }
  }
  if (line && drawn < maxLines) ctx.fillText(line, rightX, y);
}

/** Wait for an image data URL to be decodable before drawing it. */
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("QR image could not be rendered."));
    image.src = src;
  });
}

async function buildTicketPdf(ticket: TicketPdfData): Promise<string> {
  const [{ jsPDF }, qrcode] = await Promise.all([import("jspdf"), import("qrcode")]);

  /* next/font exposes the generated Morabba family through a CSS variable.
     Reading it (instead of guessing a font name) keeps the PDF in the site's
     typeface even after a font hash changes. */
  const family =
    getComputedStyle(document.documentElement).getPropertyValue("--font-morabba").trim() ||
    "sans-serif";
  await document.fonts.ready;
  await document.fonts.load(`700 30px ${family}`).catch(() => undefined);
  await document.fonts.load(`400 14px ${family}`).catch(() => undefined);

  const qrDataUrl = await qrcode.toDataURL(ticket.verifyUrl, {
    errorCorrectionLevel: "M",
    margin: 1,
    width: 512,
    color: { dark: "#0f172aff", light: "#ffffffff" },
  });
  const qrImage = await loadImage(qrDataUrl);

  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = PAGE_WIDTH * scale;
  canvas.height = PAGE_HEIGHT * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is not available.");
  ctx.scale(scale, scale);
  ctx.textBaseline = "alphabetic";

  // Paper and header.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, PAGE_WIDTH - 1, PAGE_HEIGHT - 1);

  const header = ctx.createLinearGradient(0, 0, PAGE_WIDTH, 174);
  header.addColorStop(0, "#1d4ed8");
  header.addColorStop(1, "#4338ca");
  ctx.fillStyle = header;
  ctx.fillRect(0, 0, PAGE_WIDTH, 174);

  ctx.direction = "ltr";
  ctx.textAlign = "left";
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 34px Arial, sans-serif";
  ctx.fillText("KOOJA", 44, 74);

  ctx.direction = "rtl";
  ctx.textAlign = "right";
  ctx.fillStyle = "#ffffff";
  ctx.font = `700 22px ${family}`;
  ctx.fillText("بلیت رویداد", 550, 122);
  ctx.font = `400 13px ${family}`;
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.fillText("برای بررسی اعتبار، کد QR را اسکن کنید", 550, 148);

  // Event name.
  const cancelled =
    ticket.status === "CANCELLED" || ticket.eventStatus === "CANCELLED";
  ctx.font = `400 13px ${family}`;
  ctx.fillStyle = cancelled ? "#dc2626" : MUTED;
  ctx.fillText(cancelled ? "رویداد لغو شده" : "رویداد", 552, 211);
  ctx.fillStyle = INK;
  ctx.textAlign = "right";
  drawWrapped(ctx, ticket.title, 552, 249, 505, 39, 3, `700 29px ${family}`);

  // Ticket code — printed in latin digits so it can be typed or scanned.
  ctx.fillStyle = SOFT;
  ctx.fillRect(43, 350, 509, 78);
  ctx.strokeStyle = LINE;
  ctx.strokeRect(43.5, 350.5, 508, 77);
  ctx.direction = "rtl";
  ctx.textAlign = "right";
  ctx.fillStyle = MUTED;
  ctx.font = `400 12px ${family}`;
  ctx.fillText("کد بلیت", 536, 378);
  ctx.direction = "ltr";
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.font = "700 27px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillText(ticket.ticketCode, 62, 402);

  // Date and venue.
  ctx.direction = "rtl";
  ctx.textAlign = "right";
  ctx.fillStyle = MUTED;
  ctx.font = `400 12px ${family}`;
  ctx.fillText("تاریخ و زمان", 552, 463);
  ctx.fillStyle = INK;
  ctx.font = `700 17px ${family}`;
  ctx.fillText(ticket.dateTime, 552, 488);

  ctx.fillStyle = MUTED;
  ctx.font = `400 12px ${family}`;
  ctx.fillText("محل برگزاری", 552, 526);
  ctx.fillStyle = INK;
  ctx.font = `700 16px ${family}`;
  drawWrapped(ctx, ticket.venue, 552, 552, 490, 24, 2, `700 16px ${family}`);

  // QR panel.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(55, 590, 176, 176);
  ctx.strokeStyle = LINE;
  ctx.strokeRect(55.5, 590.5, 175, 175);
  ctx.drawImage(qrImage, 64, 599, 158, 158);

  ctx.direction = "rtl";
  ctx.textAlign = "right";
  ctx.fillStyle = INK;
  ctx.font = `700 18px ${family}`;
  ctx.fillText("اعتبار بلیت", 532, 623);
  ctx.fillStyle = MUTED;
  drawWrapped(
    ctx,
    "کد QR را اسکن کنید تا اعتبار این بلیت تأیید شود.",
    532,
    653,
    295,
    23,
    3,
    `400 14px ${family}`,
  );
  ctx.fillStyle = "#94a3b8";
  drawWrapped(
    ctx,
    "این صفحه هیچ اطلاعات شخصی را نشان نمیدهد.",
    532,
    716,
    295,
    20,
    2,
    `400 12px ${family}`,
  );

  // Perforation and footer.
  ctx.save();
  ctx.setLineDash([7, 6]);
  ctx.strokeStyle = LINE;
  ctx.beginPath();
  ctx.moveTo(43, 790);
  ctx.lineTo(552, 790);
  ctx.stroke();
  ctx.restore();

  ctx.direction = "rtl";
  ctx.textAlign = "center";
  ctx.fillStyle = "#94a3b8";
  ctx.font = `400 11px ${family}`;
  ctx.fillText("Kooja • بلیت رسمی رویداد", PAGE_WIDTH / 2, 822);

  const pdf = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, PAGE_WIDTH, PAGE_HEIGHT);
  return pdf.output("bloburl").toString();
}

/**
 * Opens the participant's ticket as a printable PDF. A blank tab is opened on
 * the click itself (before any await) so popup blockers do not swallow it; if
 * one still blocks us, the PDF is downloaded instead.
 */
export default function TicketPdfButton({
  registrationId,
  className = "",
}: TicketPdfButtonProps) {
  const [busy, setBusy] = useState(false);

  async function showTicket() {
    if (busy) return;

    const preview = window.open("", "_blank");
    setBusy(true);
    try {
      const response = await fetch(
        `/api/dashboard/registrations/${encodeURIComponent(registrationId)}/ticket`,
        { cache: "no-store" },
      );
      if (!response.ok) throw new Error(`Ticket request failed: ${response.status}`);

      const ticket = (await response.json()) as TicketPdfData;
      const pdfUrl = await buildTicketPdf(ticket);

      if (preview) {
        preview.location.href = pdfUrl;
        preview.focus();
      } else {
        const link = document.createElement("a");
        link.href = pdfUrl;
        link.download = `kooja-ticket-${ticket.ticketCode}.pdf`;
        link.click();
        sileo.info({
          title: "بلیت ذخیره شد",
          description: "نمایشگر پاپاپ مسدود بود؛ فایل PDF دانلود شد.",
        });
      }
    } catch {
      preview?.close();
      sileo.error({
        title: "نمایش بلیت ممکن نشد",
        description: "دوباره تلاش کنید.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={showTicket}
      disabled={busy}
      aria-label="مشاهده بلیت به صورت PDF"
      className={`inline-flex items-center justify-center gap-1.5 disabled:cursor-wait disabled:opacity-70 ${className}`}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
      مشاهده بلیت (PDF)
    </button>
  );
}
