import "server-only";
import { fmtKES, signingDate } from "@/lib/utils";
import { longDate } from "@/lib/reminder";
import type { StockSummary } from "@/lib/summary";
import { RANGES, RANGE_COLORS, COURIER_PICKUP_ADDRESS, courierNameForCounty, courierFeeKES, rangeLabel, countPacks, packLine, COLLECT_TITLE, type PackToCollect } from "@/lib/brand";
import { renderStocktakeSummaryPdf, renderMovementSummaryPdf, renderOrderSummaryPdf, renderStockSummaryPdf } from "@/lib/pdf";

const NOTIFY_EMAIL = "info@pure-nutritions.com";
/** Courier service — CC'd on order notifications (Place Order / LPO upload) so they know what to deliver and where. */
const COURIER_EMAIL = "fortain.jp@gmail.com";
/** Nairobi county orders go to a dedicated bike courier instead of the general courier company. */
const NAIROBI_COURIER_EMAIL = "je.jo.nutbar@gmail.com";

function courierEmailForCounty(county: string): string {
  return county.trim().toLowerCase() === "nairobi" ? NAIROBI_COURIER_EMAIL : COURIER_EMAIL;
}
function courierCcForCounty(county: string): string {
  return `${courierNameForCounty(county)} <${courierEmailForCounty(county)}>`;
}
/** Fixed pickup point where the courier collects the box from — Pure Nutrition's own location, not the branch. */
export const PICKUP_ADDRESS = COURIER_PICKUP_ADDRESS;
const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || "Rubis Enjoy <onboarding@resend.dev>";
const MERCHANDISER_VISIT_FEE_KES = 300;

/** Mail programs such as Gmail don't show pictures built into the text, so emails link to the files in public/email. */
const APP_URL = process.env.APP_BASE_URL || "https://rubis-stock-app.vercel.app";
const PURE_LOGO = `${APP_URL}/email/pure.jpg`;
const ENJOY_LOGO = `${APP_URL}/email/enjoy.jpg`;

const GREEN = "#5E7D1F";
const GREEN_DARK = "#4A6318";
const RED = "#C0392B";
const INK = "#1F2937";
const MUTED = "#6B7280";
const BORDER = "#E5E7EB";
const BG = "#F3F4F6";

/** Reminds the branch, in its order email, which packs go back with the delivery. */
function collectText(packs: PackToCollect[]): string {
  return packs.length ? [`${COLLECT_TITLE}:`, ...packs.map((p) => `  ${packLine(p)}`)].join("\n") : "";
}
function collectHtml(packs: PackToCollect[]): string {
  if (!packs.length) return "";
  return `<div style="font-size:13px;color:${INK};background:#FEF6F5;border:1px solid #F5C4BE;border-radius:8px;padding:12px 14px;margin-top:14px;">
    <div style="font-weight:700;color:${RED};margin-bottom:4px;">${COLLECT_TITLE}</div>
    ${packs.map((p) => `<div>${esc(packLine(p))}</div>`).join("")}
  </div>`;
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * A short, human-readable, traceable reference for an order — printed on the email
 * and PDF so a specific order can always be pointed back to (e.g. in a dispute).
 * Generated once by the caller (app/actions/branch.ts) so the same ref can also be
 * stored on the CourierDispatch row created for that order.
 */
export function newOrderRef(): string {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `ORD-${stamp}-${rand}`;
}

/**
 * Sends a stocktake summary email from the server the moment a stocktake is saved —
 * no dependence on the submitter's own device/mail app. Silently no-ops when
 * RESEND_API_KEY isn't set (e.g. local dev) so it never blocks a submission. Returns
 * the generated PDF buffer (or null) so the caller can also push it to Odoo.
 */
export async function sendStocktakeSummaryEmail(
  store: { name: string; county: string; type: string },
  entry: {
    date: string;
    visitTime: string;
    merchandiser: string;
    idNumber: string;
    merchandiserPhone: string;
    kraPin: string;
    embedded: boolean;
    signatureUrl: string;
    notes: string;
    checksPlacement: string | null;
    checksPrices: string | null;
    checksMissing: string | null;
    items: Array<{
      name: string;
      range: string;
      shelfQty: number;
      backStock: number;
      expired: number;
      damaged: number;
      batchCode: string;
    }>;
    competitors: Array<{ brand: string; gram: string; description: string; price: number }>;
    /** Draft quotation made in Odoo by itself after a month-end count. */
    quotationName?: string | null;
  },
  minStock: number,
  to: string = NOTIFY_EMAIL
): Promise<Buffer | null> {
  if (!process.env.RESEND_API_KEY) return null;

  const flagged = entry.checksPlacement === "No" || entry.checksPrices === "No" || entry.checksMissing === "Yes";
  const lowStockCount = entry.items.filter((it) => it.shelfQty + it.backStock < minStock).length;
  const subject = `Stocktake submitted — ${store.name.trim()} — ${entry.date}`;

  // Plain-text fallback for clients that don't render HTML.
  const itemLine = (it: (typeof entry.items)[number]) => {
    const onHand = it.shelfQty + it.backStock;
    const extras = [
      it.expired ? `expired ${it.expired}` : "",
      it.damaged ? `damaged ${it.damaged}` : "",
      (it.expired || it.damaged) && it.batchCode ? `batch ${it.batchCode}` : "",
    ].filter(Boolean);
    const flag = onHand < minStock ? " — LOW" : "";
    return `  ${it.name}: shelf ${it.shelfQty}, back ${it.backStock}, total ${onHand}${extras.length ? ` (${extras.join(", ")})` : ""}${flag}`;
  };
  const itemLines = RANGES.flatMap((range) => {
    const rangeItems = entry.items.filter((it) => it.range === range);
    if (rangeItems.length === 0) return [];
    return [`  ${rangeLabel(range)}:`, ...rangeItems.map(itemLine)];
  });
  const competitorLines = entry.competitors.map(
    (c, i) => `  ${i + 1}. ${c.brand} (${c.gram}) — ${c.description} — KES ${c.price}`
  );
  const text = [
    `Branch: ${store.name.trim()} (${store.county} · ${store.type})`,
    `Date: ${entry.date}${entry.visitTime ? ` at ${entry.visitTime}` : ""}`,
    `Submitted by: ${entry.merchandiser}${entry.idNumber ? ` (ID ${entry.idNumber})` : ""}${entry.merchandiserPhone ? ` — ${entry.merchandiserPhone}` : ""}${entry.kraPin ? ` — KRA PIN ${entry.kraPin}` : ""}`,
    !entry.embedded ? `*** Service fee for this visit: KES ${MERCHANDISER_VISIT_FEE_KES} — logged as a draft expense in Odoo ***` : "",
    "",
    `Products below minimum stock (${minStock} units): ${lowStockCount}`,
    entry.quotationName ? `Quotation created in Odoo by itself: ${entry.quotationName}` : "",
    entry.checksPlacement !== null ? `Store display check flagged an issue: ${flagged ? "Yes — see app for details" : "No"}` : "",
    entry.notes ? `Notes: ${entry.notes}` : "",
    "",
    "Stock counts:",
    ...itemLines,
    ...(competitorLines.length > 0 ? ["", "Competitor check:", ...competitorLines] : []),
    "",
    entry.signatureUrl ? `Signature: ${entry.signatureUrl}` : "",
    "Full details and photos are in the Rubis Enjoy Stock & Reorder app.",
  ]
    .filter(Boolean)
    .join("\n");

  // HTML version — table-based layout for email-client compatibility.
  const stockRow = (it: (typeof entry.items)[number]) => {
    const onHand = it.shelfQty + it.backStock;
    const low = onHand < minStock;
    const extras = [
      it.expired ? `${it.expired} expired` : "",
      it.damaged ? `${it.damaged} damaged` : "",
      (it.expired || it.damaged) && it.batchCode ? `batch ${it.batchCode}` : "",
    ]
      .filter(Boolean)
      .join(", ");
    return `
        <tr>
          <td style="padding:8px 10px;border-bottom:1px solid ${BORDER};font-size:13px;color:${INK};">${esc(it.name)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${BORDER};font-size:13px;color:${INK};text-align:center;">${it.shelfQty}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${BORDER};font-size:13px;color:${INK};text-align:center;">${it.backStock}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${BORDER};font-size:13px;text-align:center;font-weight:600;color:${low ? RED : INK};">${onHand}${low ? " ⚠" : ""}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${BORDER};font-size:12px;color:${RED};">${extras ? esc(extras) : ""}</td>
        </tr>`;
  };
  const stockRows = RANGES.map((range) => {
    const rangeItems = entry.items.filter((it) => it.range === range);
    if (rangeItems.length === 0) return "";
    const color = RANGE_COLORS[range] || MUTED;
    return `
        <tr>
          <td colspan="5" style="padding:10px 10px 6px;font-size:11px;font-weight:700;color:${color};text-transform:uppercase;letter-spacing:0.03em;">${esc(rangeLabel(range))}</td>
        </tr>
        ${rangeItems.map(stockRow).join("")}`;
  }).join("");

  const competitorRows = entry.competitors
    .map(
      (c, i) => `
        <tr>
          <td style="padding:8px 10px;border-bottom:1px solid ${BORDER};font-size:13px;color:${INK};">${i + 1}. ${esc(c.brand)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${BORDER};font-size:13px;color:${MUTED};text-align:center;">${esc(c.gram)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${BORDER};font-size:13px;color:${MUTED};">${esc(c.description)}</td>
          <td style="padding:8px 10px;border-bottom:1px solid ${BORDER};font-size:13px;color:${INK};text-align:right;font-weight:600;">KES ${c.price}</td>
        </tr>`
    )
    .join("");

  const html = `
<div style="background:${BG};padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid ${BORDER};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border-bottom:1px solid ${BORDER};">
      <tr>
        <td style="padding:12px 24px;">
          <img src="${PURE_LOGO}" alt="Pure Nutrition" height="48" style="height:48px;width:auto;vertical-align:middle;" />
        </td>
        <td style="padding:12px 24px;text-align:right;">
          <img src="${ENJOY_LOGO}" alt="Rubis Enjoy" height="28" style="height:28px;width:auto;vertical-align:middle;" />
        </td>
      </tr>
    </table>
    <div style="background:${GREEN};padding:20px 24px;">
      <div style="color:#ffffff;font-size:18px;font-weight:700;">${esc(store.name.trim())}</div>
      <div style="color:#EFFBDD;font-size:13px;margin-top:2px;">${esc(store.county)} · ${esc(store.type)}</div>
    </div>

    <div style="padding:20px 24px;">
      <table role="presentation" width="100%" style="font-size:13px;color:${INK};margin-bottom:16px;">
        <tr>
          <td style="padding:3px 0;color:${MUTED};width:120px;">Date</td>
          <td style="padding:3px 0;font-weight:600;">${esc(entry.date)}${entry.visitTime ? ` at ${esc(entry.visitTime)}` : ""}</td>
        </tr>
        <tr>
          <td style="padding:3px 0;color:${MUTED};">Submitted by</td>
          <td style="padding:3px 0;font-weight:600;">${esc(entry.merchandiser)}${entry.idNumber ? ` (ID ${esc(entry.idNumber)})` : ""}${entry.merchandiserPhone ? ` — ${esc(entry.merchandiserPhone)}` : ""}${entry.kraPin ? ` — KRA ${esc(entry.kraPin)}` : ""}</td>
        </tr>
      </table>

      ${
        !entry.embedded
          ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:16px;">
              <tr>
                <td style="background:#FFF8EC;border:1px solid #F5DFAF;border-radius:8px;padding:12px 14px;">
                  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="font-size:13px;color:#8A5A00;font-weight:600;">🧾 Merchandiser service fee</td>
                      <td style="font-size:16px;color:#8A5A00;font-weight:700;text-align:right;">KES ${MERCHANDISER_VISIT_FEE_KES}</td>
                    </tr>
                  </table>
                  <div style="font-size:11px;color:#A07A2E;margin-top:2px;">Logged automatically as a draft expense in Odoo</div>
                </td>
              </tr>
            </table>`
          : ""
      }

      ${
        lowStockCount > 0 || flagged
          ? `<div style="background:#FEF6F5;border:1px solid #FBD9D4;border-radius:8px;padding:10px 14px;margin-bottom:16px;">
              ${lowStockCount > 0 ? `<div style="color:${RED};font-size:13px;font-weight:600;">⚠ ${lowStockCount} product${lowStockCount === 1 ? "" : "s"} below minimum stock (${minStock} units)</div>` : ""}
              ${
                entry.checksPlacement !== null && flagged
                  ? `<div style="color:${RED};font-size:13px;margin-top:${lowStockCount > 0 ? "4px" : "0"};">⚠ Store display check flagged an issue — see app for details</div>`
                  : ""
              }
            </div>`
          : `<div style="background:#F3F6E8;border:1px solid #DFE6C8;border-radius:8px;padding:10px 14px;margin-bottom:16px;color:${GREEN_DARK};font-size:13px;font-weight:600;">✓ No stock or display issues flagged</div>`
      }

      ${
        entry.quotationName
          ? `<div style="background:#F3F6E8;border:1px solid #DFE6C8;border-radius:8px;padding:10px 14px;margin-bottom:16px;color:${GREEN_DARK};font-size:13px;font-weight:600;">🛒 Quotation ${esc(entry.quotationName)} created in Odoo by itself</div>`
          : ""
      }

      ${entry.notes ? `<div style="font-size:13px;color:${INK};margin-bottom:16px;"><span style="color:${MUTED};">Notes:</span> ${esc(entry.notes)}</div>` : ""}

      <div style="font-size:13px;font-weight:700;color:${INK};margin-bottom:8px;">Stock counts</div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:20px;">
        <tr style="background:${BG};">
          <th style="padding:8px 10px;text-align:left;font-size:11px;color:${MUTED};text-transform:uppercase;">Product</th>
          <th style="padding:8px 10px;text-align:center;font-size:11px;color:${MUTED};text-transform:uppercase;">Shelf</th>
          <th style="padding:8px 10px;text-align:center;font-size:11px;color:${MUTED};text-transform:uppercase;">Back</th>
          <th style="padding:8px 10px;text-align:center;font-size:11px;color:${MUTED};text-transform:uppercase;">Total</th>
          <th style="padding:8px 10px;text-align:left;font-size:11px;color:${MUTED};text-transform:uppercase;"></th>
        </tr>
        ${stockRows}
      </table>

      ${
        competitorRows
          ? `<div style="font-size:13px;font-weight:700;color:${INK};margin-bottom:8px;">Competitor check</div>
             <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:20px;">
               <tr style="background:${BG};">
                 <th style="padding:8px 10px;text-align:left;font-size:11px;color:${MUTED};text-transform:uppercase;">Brand</th>
                 <th style="padding:8px 10px;text-align:center;font-size:11px;color:${MUTED};text-transform:uppercase;">Weight</th>
                 <th style="padding:8px 10px;text-align:left;font-size:11px;color:${MUTED};text-transform:uppercase;">Description</th>
                 <th style="padding:8px 10px;text-align:right;font-size:11px;color:${MUTED};text-transform:uppercase;">Price</th>
               </tr>
               ${competitorRows}
             </table>`
          : ""
      }

      ${
        entry.signatureUrl
          ? `<div style="font-size:11px;color:${MUTED};margin-bottom:6px;">Signed by ${esc(entry.merchandiser)}</div>
             <img src="${entry.signatureUrl}" alt="Signature" style="max-width:220px;border:1px solid ${BORDER};border-radius:8px;background:#ffffff;margin-bottom:16px;" />`
          : ""
      }

      <div style="font-size:12px;color:${MUTED};border-top:1px solid ${BORDER};padding-top:14px;">
        Full details and photos are in the Rubis Enjoy Stock &amp; Reorder app.
      </div>
    </div>
  </div>
</div>`;

  let pdfBuffer: Buffer | null = null;
  try {
    pdfBuffer = await renderStocktakeSummaryPdf(store, entry, minStock);
  } catch {
    // The PDF is a bonus attachment — never let a rendering failure block the email.
  }

  try {
    const { Resend } = await import("resend");
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to,
      subject,
      html,
      text,
      attachments: pdfBuffer
        ? [
            {
              filename: `Stocktake ${store.name.trim()} ${entry.date}.pdf`,
              content: pdfBuffer,
              contentType: "application/pdf",
            },
          ]
        : undefined,
    });
    if (error) console.error("sendStocktakeSummaryEmail failed:", error.message);
  } catch (e) {
    // Email is a bonus notification, not part of the submission contract — never throw.
    console.error("sendStocktakeSummaryEmail failed:", e instanceof Error ? e.message : e);
  }

  return pdfBuffer;
}

const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  DELIVERY: "Delivery",
  SALE: "Sale",
  RETURN: "Return",
  EXPIRED_DAMAGED: "Expired/Damaged",
};

/**
 * Sends a movement-log summary email the moment a Delivery/Sale/Return/Expired-
 * Damaged is saved. Same silent no-op behavior as the stocktake email when
 * RESEND_API_KEY isn't set.
 */
export async function sendMovementSummaryEmail(
  store: { name: string; county: string; type: string },
  entry: {
    type: string;
    date: string;
    time: string;
    merchandiser: string;
    lines: Array<{ productName: string; qty: number; batchCode: string }>;
    deliveryNote: string;
    deliveryNotePhotoUrl: string | null;
    invoiceNumber: string;
    receivedBy: string;
    notes: string;
    signatureUrl: string;
  },
  to: string = NOTIFY_EMAIL
) {
  if (!process.env.RESEND_API_KEY) return;

  const typeLabel = MOVEMENT_TYPE_LABELS[entry.type] || entry.type;
  const typeColor = entry.type === "EXPIRED_DAMAGED" ? RED : GREEN_DARK;
  const typeTint = entry.type === "EXPIRED_DAMAGED" ? "#FEF6F5" : "#F3F6E8";
  const typeTintBorder = entry.type === "EXPIRED_DAMAGED" ? "#F5C4BE" : "#DFE6C8";
  const isDelivery = entry.type === "DELIVERY";
  const subject = `${typeLabel} logged — ${store.name.trim()} — ${entry.date}`;

  const text = [
    `Branch: ${store.name.trim()} (${store.county} · ${store.type})`,
    `Type: ${typeLabel}`,
    `Date: ${entry.date}${entry.time ? ` at ${entry.time}` : ""}`,
    entry.merchandiser ? `Logged by: ${entry.merchandiser}` : "",
    ...entry.lines.map((l) => `${l.qty} x ${l.productName}${l.batchCode ? ` (batch ${l.batchCode})` : ""}`),
    isDelivery ? `Delivery note nr: ${entry.deliveryNote}` : "",
    isDelivery ? `Invoice nr: ${entry.invoiceNumber}` : "",
    isDelivery && entry.receivedBy ? `Received by: ${entry.receivedBy}` : "",
    entry.notes ? `Notes: ${entry.notes}` : "",
    "",
    entry.signatureUrl ? `Signature: ${entry.signatureUrl}` : "",
    "Full details are in the Rubis Enjoy Stock & Reorder app.",
  ]
    .filter(Boolean)
    .join("\n");

  // Headline summary card — the one fact the reader actually cares about.
  const summaryCard = isDelivery
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
         <tr>
           <td style="width:50%;">
             <div style="font-size:11px;color:${MUTED};text-transform:uppercase;letter-spacing:0.03em;">Delivery note nr</div>
             <div style="font-size:16px;font-weight:700;color:${INK};margin-top:2px;">${esc(entry.deliveryNote)}</div>
           </td>
           <td style="width:50%;">
             <div style="font-size:11px;color:${MUTED};text-transform:uppercase;letter-spacing:0.03em;">Invoice nr</div>
             <div style="font-size:16px;font-weight:700;color:${INK};margin-top:2px;">${esc(entry.invoiceNumber)}</div>
           </td>
         </tr>
       </table>`
    : entry.lines
        .map(
          (l) =>
            `<div style="font-size:18px;font-weight:700;color:${INK};padding:3px 0;">${l.qty} × ${esc(l.productName)}${
              l.batchCode ? ` <span style="font-size:12px;font-weight:400;color:${MUTED};">batch ${esc(l.batchCode)}</span>` : ""
            }</div>`
        )
        .join("");

  const detailRows = [
    { label: "Date", value: `${esc(entry.date)}${entry.time ? ` at ${esc(entry.time)}` : ""}` },
    entry.merchandiser ? { label: "Logged by", value: esc(entry.merchandiser) } : null,
    isDelivery && entry.receivedBy ? { label: "Received by", value: esc(entry.receivedBy) } : null,
  ].filter((r): r is { label: string; value: string } => !!r);

  const html = `
<div style="background:${BG};padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid ${BORDER};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border-bottom:1px solid ${BORDER};">
      <tr>
        <td style="padding:12px 24px;">
          <img src="${PURE_LOGO}" alt="Pure Nutrition" height="48" style="height:48px;width:auto;vertical-align:middle;" />
        </td>
        <td style="padding:12px 24px;text-align:right;">
          <img src="${ENJOY_LOGO}" alt="Rubis Enjoy" height="28" style="height:28px;width:auto;vertical-align:middle;" />
        </td>
      </tr>
    </table>
    <div style="background:${typeColor};padding:20px 24px;">
      <div style="color:#ffffff;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;opacity:0.85;">${esc(typeLabel)}</div>
      <div style="color:#ffffff;font-size:18px;font-weight:700;margin-top:2px;">${esc(store.name.trim())}</div>
      <div style="color:#ffffff;font-size:13px;margin-top:2px;opacity:0.9;">${esc(store.county)} · ${esc(store.type)}</div>
    </div>

    <div style="padding:20px 24px;">
      <div style="background:${typeTint};border:1px solid ${typeTintBorder};border-radius:8px;padding:14px 16px;margin-bottom:18px;">
        ${summaryCard}
      </div>

      <table role="presentation" width="100%" style="font-size:13px;color:${INK};margin-bottom:16px;">
        ${detailRows
          .map(
            (r) =>
              `<tr>
                 <td style="padding:3px 0;color:${MUTED};width:120px;">${r.label}</td>
                 <td style="padding:3px 0;font-weight:600;">${r.value}</td>
               </tr>`
          )
          .join("")}
      </table>

      ${entry.notes ? `<div style="font-size:13px;color:${INK};margin-bottom:16px;"><span style="color:${MUTED};">Notes:</span> ${esc(entry.notes)}</div>` : ""}

      ${
        isDelivery && entry.deliveryNotePhotoUrl
          ? entry.deliveryNotePhotoUrl.toLowerCase().endsWith(".pdf")
            ? `<div style="font-size:11px;color:${MUTED};margin-bottom:8px;">Delivery note</div>
               <a href="${entry.deliveryNotePhotoUrl}" style="display:inline-block;font-size:13px;font-weight:600;color:${typeColor};background:${typeTint};border:1px solid ${typeTintBorder};border-radius:8px;padding:10px 14px;text-decoration:none;margin-bottom:16px;">📄 View delivery note (PDF)</a>`
            : `<div style="font-size:11px;color:${MUTED};margin-bottom:8px;">Delivery note photo</div>
               <img src="${entry.deliveryNotePhotoUrl}" alt="Delivery note" style="max-width:100%;border-radius:8px;border:1px solid ${BORDER};margin-bottom:16px;" />`
          : ""
      }

      ${
        entry.signatureUrl
          ? `<div style="font-size:11px;color:${MUTED};margin-bottom:6px;">Signed${entry.merchandiser ? ` by ${esc(entry.merchandiser)}` : ""}</div>
             <img src="${entry.signatureUrl}" alt="Signature" style="max-width:220px;border:1px solid ${BORDER};border-radius:8px;background:#ffffff;margin-bottom:16px;" />`
          : ""
      }

      <div style="font-size:12px;color:${MUTED};border-top:1px solid ${BORDER};padding-top:14px;">
        Full details are in the Rubis Enjoy Stock &amp; Reorder app.
      </div>
    </div>
  </div>
</div>`;

  try {
    const { Resend } = await import("resend");
    const resend = new Resend(process.env.RESEND_API_KEY);
    let pdfBuffer: Buffer | null = null;
    try {
      pdfBuffer = await renderMovementSummaryPdf(store, entry);
    } catch {
      // The PDF is a bonus attachment — never let a rendering failure block the email.
    }
    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to,
      subject,
      html,
      text,
      attachments: pdfBuffer
        ? [
            {
              filename: `${typeLabel} ${store.name.trim()} ${entry.date}.pdf`,
              content: pdfBuffer,
              contentType: "application/pdf",
            },
          ]
        : undefined,
    });
    if (error) console.error("sendMovementSummaryEmail failed:", error.message);
  } catch (e) {
    // Email is a bonus notification, not part of the submission contract — never throw.
    console.error("sendMovementSummaryEmail failed:", e instanceof Error ? e.message : e);
  }
}

/**
 * Sends the manual-order notification to Pure Nutrition when a branch manager
 * places an order directly from their reorder list (no LPO document). Unlike the
 * emails above, this one IS the delivery mechanism for the order itself, not a
 * bonus — so a send failure is thrown back to the caller instead of swallowed.
 */
export async function sendManualOrderEmail(
  store: { name: string; county: string; type: string },
  items: Array<{ sku: string; flavour: string; reorder: number }>,
  odooOrderName: string | null,
  managerEmail: string | null,
  placedByName: string,
  placedByFunction: string,
  signatureUrl: string | null,
  orderRef: string,
  courierLink: string | null,
  deliveryAddress: string | null = null,
  note: string | null = null,
  toCollect: PackToCollect[] = []
): Promise<Buffer | null> {
  if (!process.env.RESEND_API_KEY) {
    throw new Error("Email isn't set up on the server — ask Pure Nutrition to check RESEND_API_KEY.");
  }

  const now = new Date();
  const timestamp = now.toISOString().slice(0, 16).replace("T", " at ") + " UTC";
  const subject = `Order placed — ${store.name.trim()} — ${orderRef}`;
  const text = [
    `Order reference: ${orderRef}`,
    `Branch: ${store.name.trim()} (${store.county} · ${store.type})`,
    `Placed by: ${placedByName} (${placedByFunction})`,
    `Placed: ${timestamp}`,
    deliveryAddress ? `Delivery address: ${deliveryAddress}` : "",
    odooOrderName ? `Odoo Sales Order: ${odooOrderName}` : "",
    "",
    "Items ordered:",
    ...items.map((i) => `  ${i.flavour} (${i.sku}): ${i.reorder}`),
    "",
    note ? `Note: ${note}` : "",
    collectText(toCollect),
    courierLink ? `${courierNameForCounty(store.county)} — accept dispatch & upload signed delivery note: ${courierLink}?accept=1` : "",
    signatureUrl ? `Signature: ${signatureUrl}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const rows = items
    .map(
      (i) =>
        `<tr>
           <td style="padding:6px 10px;border-bottom:1px solid ${BORDER};">${esc(i.flavour)}<div style="font-size:11px;color:${MUTED};">${esc(i.sku)}</div></td>
           <td style="padding:6px 10px;border-bottom:1px solid ${BORDER};text-align:right;font-weight:700;">${i.reorder}</td>
         </tr>`
    )
    .join("");

  const html = `
<div style="background:${BG};padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid ${BORDER};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border-bottom:1px solid ${BORDER};">
      <tr>
        <td style="padding:12px 24px;">
          <img src="${PURE_LOGO}" alt="Pure Nutrition" height="48" style="height:48px;width:auto;vertical-align:middle;" />
        </td>
        <td style="padding:12px 24px;text-align:right;">
          <img src="${ENJOY_LOGO}" alt="Rubis Enjoy" height="28" style="height:28px;width:auto;vertical-align:middle;" />
        </td>
      </tr>
    </table>
    <div style="background:${GREEN_DARK};padding:20px 24px;">
      <div style="color:#ffffff;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;opacity:0.85;">Order placed</div>
      <div style="color:#ffffff;font-size:18px;font-weight:700;margin-top:2px;">${esc(store.name.trim())}</div>
      <div style="color:#ffffff;font-size:13px;margin-top:2px;opacity:0.9;">${esc(store.county)} · ${esc(store.type)}</div>
    </div>
    <div style="padding:20px 24px;">
      <div style="background:${BG};border-radius:8px;padding:10px 14px;margin-bottom:14px;display:flex;justify-content:space-between;font-size:12px;">
        <span style="color:${MUTED};">Order ref <strong style="color:${INK};font-family:monospace;">${esc(orderRef)}</strong> &middot; </span>
        <span style="color:${MUTED};">${esc(timestamp)}</span>
      </div>
      <div style="font-size:13px;color:${INK};margin-bottom:14px;"><span style="color:${MUTED};">Placed by:</span> <strong>${esc(placedByName)}</strong> <span style="color:${MUTED};">(${esc(placedByFunction)})</span></div>
      ${
        deliveryAddress
          ? `<div style="font-size:13px;color:${INK};margin-bottom:14px;"><span style="color:${MUTED};">Delivery address:</span> <strong>${esc(deliveryAddress)}</strong></div>`
          : ""
      }
      ${
        odooOrderName
          ? `<div style="font-size:13px;color:${INK};margin-bottom:14px;"><span style="color:${MUTED};">Odoo Sales Order:</span> <strong>${esc(odooOrderName)}</strong></div>`
          : ""
      }
      <table role="presentation" width="100%" style="border-collapse:collapse;font-size:13px;color:${INK};">
        <tr style="background:${BG};">
          <th style="padding:6px 10px;text-align:left;font-size:11px;color:${MUTED};text-transform:uppercase;">Product</th>
          <th style="padding:6px 10px;text-align:right;font-size:11px;color:${MUTED};text-transform:uppercase;">Qty</th>
        </tr>
        ${rows}
      </table>
      ${collectHtml(toCollect)}
      ${
        note
          ? `<div style="font-size:13px;color:${INK};background:${BG};border-radius:8px;padding:10px 14px;margin-top:14px;"><span style="color:${MUTED};">Note:</span> ${esc(note)}</div>`
          : ""
      }
      ${
        courierLink
          ? `<div style="margin-top:16px;text-align:center;">
               <a href="${courierLink}?accept=1" style="display:inline-block;font-size:14px;font-weight:700;color:#ffffff;background:${GREEN_DARK};border-radius:8px;padding:12px 20px;text-decoration:none;">🚚 ${courierNameForCounty(store.county)}: Accept & Upload Delivery Note</a>
             </div>`
          : ""
      }
      ${
        signatureUrl
          ? `<div style="font-size:11px;color:${MUTED};margin-top:16px;margin-bottom:6px;">Signed</div>
             <img src="${signatureUrl}" alt="Signature" style="max-width:220px;border:1px solid ${BORDER};border-radius:8px;background:#ffffff;" />`
          : ""
      }
      <div style="font-size:12px;color:${MUTED};border-top:1px solid ${BORDER};padding-top:14px;margin-top:16px;">
        Placed directly from the branch's own reorder list in the Rubis Enjoy Stock &amp; Reorder app.
      </div>
    </div>
  </div>
</div>`;

  let pdfBuffer: Buffer | null = null;
  try {
    pdfBuffer = await renderOrderSummaryPdf(
      store,
      items,
      odooOrderName,
      orderRef,
      placedByName,
      placedByFunction,
      signatureUrl,
      deliveryAddress,
      note
    );
  } catch {
    // The PDF is a bonus attachment — never let a rendering failure block the email.
  }

  const { Resend } = await import("resend");
  const resend = new Resend(process.env.RESEND_API_KEY);
  const { error } = await resend.emails.send({
    from: FROM_EMAIL,
    to: NOTIFY_EMAIL,
    cc: [managerEmail].filter((e): e is string => !!e),
    subject,
    html,
    text,
    attachments: pdfBuffer
      ? [{ filename: `Order ${store.name.trim()} ${orderRef}.pdf`, content: pdfBuffer, contentType: "application/pdf" }]
      : undefined,
  });
  if (error) throw new Error(error.message || "Failed to send the order email.");

  return pdfBuffer;
}

/**
 * Sends a notification to Pure Nutrition when a branch manager uploads a signed LPO
 * document. A bonus notification like the stocktake/movement emails — the LPO record
 * is already saved either way, so a send failure here is swallowed, not thrown.
 */
export async function sendLpoUploadEmail(
  store: { name: string; county: string; type: string },
  filename: string,
  fileUrl: string,
  items: Array<{ sku: string; flavour: string; reorder: number }>,
  odooOrderName: string | null,
  managerEmail: string | null,
  orderRef: string,
  courierLink: string | null,
  toCollect: PackToCollect[] = []
): Promise<void> {
  if (!process.env.RESEND_API_KEY) return;

  try {
    const timestamp = new Date().toISOString().slice(0, 16).replace("T", " at ") + " UTC";
    const subject = `LPO uploaded — ${store.name.trim()} — ${orderRef}`;
    const text = [
      `Order reference: ${orderRef}`,
      `Branch: ${store.name.trim()} (${store.county} · ${store.type})`,
      `Uploaded: ${timestamp}`,
      `File: ${filename} — ${fileUrl}`,
      odooOrderName ? `Odoo Sales Order: ${odooOrderName}` : "",
      items.length
        ? ["", "Reorder items:", ...items.map((i) => `  ${i.flavour} (${i.sku}): ${i.reorder}`)].join("\n")
        : "",
      collectText(toCollect),
      "",
      courierLink ? `${courierNameForCounty(store.county)} — accept dispatch & upload signed delivery note: ${courierLink}?accept=1` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const rows = items
      .map(
        (i) =>
          `<tr>
             <td style="padding:6px 10px;border-bottom:1px solid ${BORDER};">${esc(i.flavour)}<div style="font-size:11px;color:${MUTED};">${esc(i.sku)}</div></td>
             <td style="padding:6px 10px;border-bottom:1px solid ${BORDER};text-align:right;font-weight:700;">${i.reorder}</td>
           </tr>`
      )
      .join("");

    const html = `
<div style="background:${BG};padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid ${BORDER};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border-bottom:1px solid ${BORDER};">
      <tr>
        <td style="padding:12px 24px;">
          <img src="${PURE_LOGO}" alt="Pure Nutrition" height="48" style="height:48px;width:auto;vertical-align:middle;" />
        </td>
        <td style="padding:12px 24px;text-align:right;">
          <img src="${ENJOY_LOGO}" alt="Rubis Enjoy" height="28" style="height:28px;width:auto;vertical-align:middle;" />
        </td>
      </tr>
    </table>
    <div style="background:${GREEN_DARK};padding:20px 24px;">
      <div style="color:#ffffff;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;opacity:0.85;">LPO uploaded</div>
      <div style="color:#ffffff;font-size:18px;font-weight:700;margin-top:2px;">${esc(store.name.trim())}</div>
      <div style="color:#ffffff;font-size:13px;margin-top:2px;opacity:0.9;">${esc(store.county)} · ${esc(store.type)}</div>
    </div>
    <div style="padding:20px 24px;">
      <div style="background:${BG};border-radius:8px;padding:10px 14px;margin-bottom:14px;display:flex;justify-content:space-between;font-size:12px;">
        <span style="color:${MUTED};">Order ref <strong style="color:${INK};font-family:monospace;">${esc(orderRef)}</strong> &middot; </span>
        <span style="color:${MUTED};">${esc(timestamp)}</span>
      </div>
      <a href="${fileUrl}" style="display:inline-block;font-size:13px;font-weight:600;color:${GREEN_DARK};background:#F3F6E8;border-radius:8px;padding:10px 14px;text-decoration:none;margin-bottom:16px;">📄 View uploaded LPO (${esc(filename)})</a>
      ${
        odooOrderName
          ? `<div style="font-size:13px;color:${INK};margin-bottom:14px;"><span style="color:${MUTED};">Odoo Sales Order:</span> <strong>${esc(odooOrderName)}</strong></div>`
          : ""
      }
      ${
        items.length
          ? `<table role="presentation" width="100%" style="border-collapse:collapse;font-size:13px;color:${INK};">
               <tr style="background:${BG};">
                 <th style="padding:6px 10px;text-align:left;font-size:11px;color:${MUTED};text-transform:uppercase;">Product</th>
                 <th style="padding:6px 10px;text-align:right;font-size:11px;color:${MUTED};text-transform:uppercase;">Qty</th>
               </tr>
               ${rows}
             </table>`
          : ""
      }
      ${collectHtml(toCollect)}
      ${
        courierLink
          ? `<div style="margin-top:16px;text-align:center;">
               <a href="${courierLink}?accept=1" style="display:inline-block;font-size:14px;font-weight:700;color:#ffffff;background:${GREEN_DARK};border-radius:8px;padding:12px 20px;text-decoration:none;">🚚 ${courierNameForCounty(store.county)}: Accept & Upload Delivery Note</a>
             </div>`
          : ""
      }
      <div style="font-size:12px;color:${MUTED};border-top:1px solid ${BORDER};padding-top:14px;margin-top:16px;">
        Uploaded from the branch's own account in the Rubis Enjoy Stock &amp; Reorder app.
      </div>
    </div>
  </div>
</div>`;

    const { Resend } = await import("resend");
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: NOTIFY_EMAIL,
      cc: [managerEmail].filter((e): e is string => !!e),
      subject,
      html,
      text,
    });
    if (error) console.error("sendLpoUploadEmail failed:", error.message);
  } catch (e) {
    // Bonus notification — the LPO document itself is already saved either way.
    console.error("sendLpoUploadEmail failed:", e instanceof Error ? e.message : e);
  }
}

/** Rounds to 2 decimals and strips trailing zeros (avoids Odoo's raw floats like 47.67000000000001). */
function formatKg(kg: number): string {
  return (Math.round(kg * 100) / 100).toString();
}

/**
 * Sent directly to the courier company when a new order comes in — no product
 * names or quantities at all (the courier shouldn't see what's in the box), just
 * the branch, Odoo's computed shipping weight, and the link to accept/upload the
 * delivery note. Bonus notification: the order itself is already saved either way,
 * so a send failure here is swallowed, not thrown.
 */
export async function sendCourierDispatchEmail(
  store: { name: string; county: string; type: string; address?: string },
  orderRef: string,
  shippingWeightKg: number | null,
  courierLink: string,
  toCollect: PackToCollect[] = []
): Promise<void> {
  if (!process.env.RESEND_API_KEY) return;

  try {
    const subject = `New dispatch — ${store.name.trim()} — ${orderRef}`;
    const packs = countPacks(toCollect);
    const collectNote = packs
      ? `Also collect ${packs} expired/damaged pack${packs === 1 ? "" : "s"} from the branch when you deliver, and bring them back to Pure Nutritions.`
      : "";
    const text = [
      `Order reference: ${orderRef}`,
      `Collect from: ${PICKUP_ADDRESS}`,
      `Deliver to: ${store.name.trim()} (${store.county} · ${store.type})`,
      store.address ? `Delivery address: ${store.address}` : "",
      shippingWeightKg != null ? `Shipping weight: ${formatKg(shippingWeightKg)} kg` : "",
      shippingWeightKg != null ? `Delivery fee: KES ${courierFeeKES(shippingWeightKg)}` : "",
      collectNote,
      "",
      `Accept dispatch & upload delivery note: ${courierLink}?accept=1`,
    ]
      .filter(Boolean)
      .join("\n");

    const html = `
<div style="background:${BG};padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid ${BORDER};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border-bottom:1px solid ${BORDER};">
      <tr>
        <td style="padding:12px 24px;">
          <img src="${PURE_LOGO}" alt="Pure Nutrition" height="48" style="height:48px;width:auto;vertical-align:middle;" />
        </td>
        <td style="padding:12px 24px;text-align:right;">
          <img src="${ENJOY_LOGO}" alt="Rubis Enjoy" height="28" style="height:28px;width:auto;vertical-align:middle;" />
        </td>
      </tr>
    </table>
    <div style="background:${GREEN_DARK};padding:20px 24px;">
      <div style="color:#ffffff;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;opacity:0.85;">New dispatch</div>
      <div style="color:#ffffff;font-size:18px;font-weight:700;margin-top:2px;">${esc(store.name.trim())}</div>
      <div style="color:#ffffff;font-size:13px;margin-top:2px;opacity:0.9;">${esc(store.county)} · ${esc(store.type)}${store.address ? ` · ${esc(store.address)}` : ""}</div>
    </div>
    <div style="padding:20px 24px;">
      <div style="background:${BG};border-radius:8px;padding:10px 14px;margin-bottom:14px;font-size:12px;color:${MUTED};">
        Order ref <strong style="color:${INK};font-family:monospace;">${esc(orderRef)}</strong>
      </div>
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
        <img src="${PURE_LOGO}" alt="Pure Nutrition" width="40" height="40" style="width:40px;height:40px;border-radius:8px;object-fit:cover;flex-shrink:0;" />
        <div>
          <div style="font-size:11px;color:${MUTED};text-transform:uppercase;letter-spacing:0.04em;font-weight:700;">📍 Collect from</div>
          <div style="font-size:14px;color:${INK};margin-top:2px;">${esc(PICKUP_ADDRESS)}</div>
        </div>
      </div>
      <div style="margin-bottom:14px;">
        <div style="font-size:11px;color:${MUTED};text-transform:uppercase;letter-spacing:0.04em;font-weight:700;">🏁 Deliver to</div>
        <div style="font-size:14px;color:${INK};margin-top:2px;">${esc(store.name.trim())}${store.address ? ` — ${esc(store.address)}` : ""}</div>
      </div>
      ${
        shippingWeightKg != null
          ? `<div style="background:#F3F6E8;border-radius:8px;padding:16px;margin-bottom:16px;text-align:center;">
               <div style="font-size:28px;">📦</div>
               <div style="font-size:11px;color:${GREEN_DARK};text-transform:uppercase;letter-spacing:0.04em;font-weight:700;margin-top:4px;">Shipping weight</div>
               <div style="font-size:24px;font-weight:700;color:${GREEN_DARK};margin-top:2px;">${formatKg(shippingWeightKg)} kg</div>
               <div style="font-size:12px;color:${GREEN_DARK};margin-top:6px;padding-top:6px;border-top:1px solid #DFE6C8;">Delivery fee: <strong>KES ${courierFeeKES(shippingWeightKg)}</strong></div>
             </div>`
          : ""
      }
      ${
        collectNote
          ? `<div style="background:#FEF6F5;border:1px solid #F5C4BE;border-radius:8px;padding:12px 14px;margin-bottom:16px;font-size:14px;font-weight:700;color:${RED};">↩️ ${collectNote}</div>`
          : ""
      }
      <div style="text-align:center;">
        <a href="${courierLink}?accept=1" style="display:inline-block;font-size:14px;font-weight:700;color:#ffffff;background:${GREEN_DARK};border-radius:8px;padding:12px 20px;text-decoration:none;">🚚 Accept & Upload Delivery Note</a>
      </div>
    </div>
  </div>
</div>`;

    const { Resend } = await import("resend");
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { data, error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: courierEmailForCounty(store.county),
      subject,
      html,
      text,
    });
    if (error) throw new Error(error.message || "Resend rejected the courier dispatch email.");
    console.log("sendCourierDispatchEmail sent:", data?.id);
  } catch (e) {
    console.error("sendCourierDispatchEmail failed:", e instanceof Error ? e.message : e);
  }
}

/**
 * Confirms back to Pure Nutrition and the branch when the courier acts on a
 * dispatch — accepting it, or uploading the signed/stamped delivery note. Bonus
 * notification: the dispatch record itself is already saved either way, so a send
 * failure here is swallowed, not thrown.
 */
export async function sendCourierStatusEmail(
  store: { name: string; county: string; type: string },
  orderRef: string,
  event: "accepted" | "delivered" | "waybill" | "etims",
  managerEmail: string | null,
  fileUrl?: string | null
): Promise<void> {
  if (!process.env.RESEND_API_KEY) return;

  try {
    const docLabel = event === "waybill" ? "Waybill" : event === "etims" ? "eTIMS invoice" : "Delivery note";
    const label =
      event === "accepted"
        ? `${courierNameForCounty(store.county)} accepted dispatch`
        : event === "waybill"
        ? `${courierNameForCounty(store.county)} uploaded the waybill`
        : event === "etims"
        ? `${courierNameForCounty(store.county)} uploaded the eTIMS invoice`
        : `${courierNameForCounty(store.county)} delivered — note uploaded`;
    const subject = `${label} — ${store.name.trim()} — ${orderRef}`;
    const text = [
      `Order reference: ${orderRef}`,
      `Branch: ${store.name.trim()} (${store.county} · ${store.type})`,
      event === "accepted"
        ? "The courier has accepted this dispatch."
        : event === "waybill"
        ? "The courier has uploaded the waybill."
        : event === "etims"
        ? "The courier has uploaded their KRA eTIMS invoice for this delivery."
        : "The courier has delivered and uploaded the signed/stamped delivery note.",
      fileUrl ? `${docLabel}: ${fileUrl}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const html = `
<div style="background:${BG};padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid ${BORDER};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;border-bottom:1px solid ${BORDER};">
      <tr>
        <td style="padding:12px 24px;">
          <img src="${PURE_LOGO}" alt="Pure Nutrition" height="48" style="height:48px;width:auto;vertical-align:middle;" />
        </td>
        <td style="padding:12px 24px;text-align:right;">
          <img src="${ENJOY_LOGO}" alt="Rubis Enjoy" height="28" style="height:28px;width:auto;vertical-align:middle;" />
        </td>
      </tr>
    </table>
    <div style="background:${GREEN_DARK};padding:20px 24px;">
      <div style="color:#ffffff;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;opacity:0.85;">${esc(label)}</div>
      <div style="color:#ffffff;font-size:18px;font-weight:700;margin-top:2px;">${esc(store.name.trim())}</div>
      <div style="color:#ffffff;font-size:13px;margin-top:2px;opacity:0.9;">${esc(store.county)} · ${esc(store.type)}</div>
    </div>
    <div style="padding:20px 24px;">
      <div style="background:${BG};border-radius:8px;padding:10px 14px;margin-bottom:14px;font-size:12px;color:${MUTED};">
        Order ref <strong style="color:${INK};font-family:monospace;">${esc(orderRef)}</strong>
      </div>
      <div style="font-size:13px;color:${INK};margin-bottom:14px;">
        ${
          event === "accepted"
            ? "The courier has accepted this dispatch and will deliver it."
            : event === "waybill"
            ? "The courier has uploaded the waybill for this order."
            : event === "etims"
            ? "The courier has uploaded their KRA eTIMS invoice for this delivery."
            : "The courier has delivered this order and uploaded the signed/stamped delivery note."
        }
      </div>
      ${
        fileUrl
          ? fileUrl.toLowerCase().endsWith(".pdf")
            ? `<a href="${fileUrl}" style="display:inline-block;font-size:13px;font-weight:600;color:${GREEN_DARK};background:#F3F6E8;border-radius:8px;padding:10px 14px;text-decoration:none;">📄 View ${docLabel.toLowerCase()} (PDF)</a>`
            : `<img src="${fileUrl}" alt="${docLabel}" style="max-width:100%;border-radius:8px;border:1px solid ${BORDER};" />`
          : ""
      }
    </div>
  </div>
</div>`;

    const { Resend } = await import("resend");
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { data, error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: NOTIFY_EMAIL,
      cc: [managerEmail, courierCcForCounty(store.county)].filter((e): e is string => !!e),
      subject,
      html,
      text,
    });
    if (error) throw new Error(error.message || "Resend rejected the courier status email.");
    console.log("sendCourierStatusEmail sent:", data?.id);
  } catch (e) {
    // Bonus notification — never block the courier's action on this — but log so a
    // silent Resend failure (bad address, rate limit, etc.) is still visible.
    console.error("sendCourierStatusEmail failed:", e instanceof Error ? e.message : e);
  }
}

/**
 * Month-end stocktake reminder (the day before, or on the day itself), one email per branch so no branch sees
 * another's address. Throws if the send is rejected, so the caller can retry.
 */
export async function sendStocktakeReminderEmails(
  branches: Array<{ name: string; email: string }>,
  dateLabel: string,
  monthKey: string,
  when: "eve" | "today" = "eve"
): Promise<{ sent: number; failed: number }> {
  if (!process.env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is not set.");

  const today = when === "today";
  const subject = today ? `Today: month-end stocktake, ${dateLabel}` : `Reminder: stocktake tomorrow, ${dateLabel}`;
  const heading = today ? "Stocktake today" : "Stocktake tomorrow";
  const intro = today ? "Today is the month-end stocktake:" : "The month-end stocktake is tomorrow:";
  const ask = today
    ? "Please count your stock and submit it in the app before the day ends, so your next order matches what is on your shelf."
    : "You can count today or tomorrow. Please submit it in the app, so your next order matches what is on your shelf.";
  const link = "https://rubis-stock-app.vercel.app/branch";
  const emails = branches.map((b) => {
    const name = b.name.trim();
    return {
      from: FROM_EMAIL,
      to: b.email,
      replyTo: NOTIFY_EMAIL,
      subject,
      text: `Dear Branch Manager, ${name}\n\n${intro} ${dateLabel}.\n${ask}\n\nOpen the app: ${link}\n\nPure Nutritions`,
      html: `
<div style="background:${BG};padding:24px;font-family:Arial,Helvetica,sans-serif;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid ${BORDER};border-radius:12px;overflow:hidden;">
    <div style="background:${GREEN_DARK};color:#ffffff;padding:18px 20px;font-size:18px;font-weight:700;">${heading}</div>
    <div style="padding:20px;color:${INK};font-size:14px;line-height:1.6;">
      <p>Dear Branch Manager, <strong>${esc(name)}</strong></p>
      <p>${intro} <strong>${dateLabel}</strong>.</p>
      <p>${ask}</p>
      <p style="text-align:center;margin:20px 0;">
        <a href="${link}" style="display:inline-block;font-weight:700;color:#ffffff;background:${GREEN_DARK};border-radius:8px;padding:12px 20px;text-decoration:none;">Open the stock app</a>
      </p>
      <p style="color:${MUTED};font-size:12px;">Pure Nutritions</p>
    </div>
  </div>
</div>`,
    };
  });

  const { Resend } = await import("resend");
  const resend = new Resend(process.env.RESEND_API_KEY);
  let sent = 0;
  // Resend takes up to 100 emails per batch. "permissive" sends the good ones even
  // if one address is rejected.
  for (let i = 0; i < emails.length; i += 100) {
    const chunk = emails.slice(i, i + 100);
    const { data, error } = await resend.batch.send(chunk, {
      batchValidation: "permissive",
      idempotencyKey: `stocktake-reminder-${monthKey}-${when}-${i}`,
    });
    if (error) throw new Error(error.message || "Resend rejected the stocktake reminder.");
    const rejected = data?.errors ?? [];
    rejected.forEach((r) => console.error("stocktake reminder rejected:", chunk[r.index]?.to, r.message));
    sent += chunk.length - rejected.length;
  }
  return { sent, failed: emails.length - sent };
}

/** The month-end stock control summary as a PDF, sent on the 1st. Throws if rejected, so the caller can retry. */
export async function sendStockSummaryEmail(to: string[], s: StockSummary): Promise<void> {
  if (!process.env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is not set.");
  const pdf = await renderStockSummaryPdf(s);
  const lines = [
    `Month-end count of ${longDate(new Date(`${s.roundDate}T00:00:00Z`))}.`,
    `${s.counted.length} of ${s.totalStores} branches counted; ${s.notCounted.length} did not.`,
    `${s.totals.storesWithGaps} of the counted branches have empty products.`,
    `To reorder: ${s.totals.reorder} packs, ${fmtKES(s.totals.value)}.`,
    "The full list is in the attached PDF.",
  ];

  const { Resend } = await import("resend");
  const resend = new Resend(process.env.RESEND_API_KEY);
  const { error } = await resend.emails.send(
    {
      from: FROM_EMAIL,
      to,
      replyTo: NOTIFY_EMAIL,
      subject: `Rubis stock control summary, ${s.roundDate}: ${s.counted.length} of ${s.totalStores} counted`,
      text: lines.join("\n"),
      html: `<div style="font-family:Arial,Helvetica,sans-serif;color:${INK};font-size:14px;line-height:1.6;">${lines.map((l) => `<p style="margin:0 0 8px;">${esc(l)}</p>`).join("")}</div>`,
      attachments: [{ filename: `Rubis stock control ${s.roundDate}.pdf`, content: pdf, contentType: "application/pdf" }],
    },
    { idempotencyKey: `stock-summary-${s.roundDate}` }
  );
  if (error) throw new Error(error.message || "Resend rejected the stock summary.");
}

/** Spreadsheet file for Excel. A leading =, +, - or @ is quoted so it isn't run as a formula. */
function toCsv(headers: string[], rows: string[][]): string {
  const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  return "\uFEFF" + [headers, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
}

/** A list from the manager's screen, sent as a table. Throws if rejected. */
export async function sendListEmail(
  to: string,
  title: string,
  headers: string[],
  rows: string[][],
  file?: { name: string; headers: string[]; rows: string[][] }
): Promise<void> {
  if (!process.env.RESEND_API_KEY) throw new Error("Email isn't set up on the server.");

  const subject = `${title} — ${signingDate()}`;
  const cell = `padding:5px 8px;border-bottom:1px solid ${BORDER};text-align:left;`;
  const html = `
<div style="font-family:Arial,Helvetica,sans-serif;color:${INK};">
  <div style="font-size:16px;font-weight:700;margin-bottom:10px;">${esc(subject)}</div>
  <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:12px;">
    <tr style="background:${BG};">${headers.map((h) => `<th style="${cell}">${esc(h)}</th>`).join("")}</tr>
    ${rows.map((r) => `<tr>${r.map((v) => `<td style="${cell}">${esc(v || "—")}</td>`).join("")}</tr>`).join("")}
  </table>
</div>`;
  const text = [subject, "", headers.join(" | "), ...rows.map((r) => r.map((v) => v || "—").join(" | "))].join("\n");

  const { Resend } = await import("resend");
  const resend = new Resend(process.env.RESEND_API_KEY);
  const { error } = await resend.emails.send({
    from: FROM_EMAIL,
    to,
    replyTo: NOTIFY_EMAIL,
    subject,
    html,
    text,
    attachments: file
      ? [{ filename: file.name, content: Buffer.from(toCsv(file.headers, file.rows)), contentType: "text/csv" }]
      : undefined,
  });
  if (error) throw new Error(error.message || "The email was rejected.");
}
