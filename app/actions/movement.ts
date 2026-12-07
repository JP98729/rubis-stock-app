"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { sendMovementSummaryEmail } from "@/lib/email";
import { getHeadOfficeCopyEmail } from "@/lib/settings";
import { attachFileToSaleOrder, setSaleOrderReference } from "@/lib/odoo";
import type { MovementType } from "@prisma/client";

export type MovementInput = {
  storeId: number;
  type: MovementType;
  /** The products being logged. Empty for DELIVERY (paperwork only); only
   *  EXPIRED_DAMAGED may send more than one in a single submission. */
  lines: Array<{ sku: string; qty: number; batchCode: string }>;
  date: string;
  time: string;
  merchandiser: string;
  deliveryNote: string;
  deliveryNotePhotoUrl: string | null;
  invoiceNumber: string;
  receivedBy: string;
  notes: string;
  signatureUrl: string | null;
};

export type SubmitResult = { ok: true } | { ok: false; error: string };

const VALID_TYPES: MovementType[] = ["DELIVERY", "SALE", "RETURN", "EXPIRED_DAMAGED"];

export async function submitMovement(input: MovementInput): Promise<SubmitResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Your session expired — sign in again." };
  if (session.role === "branch") {
    if (session.storeId !== input.storeId) {
      return { ok: false, error: "You can only log movements for your own branch." };
    }
  } else if (session.role !== "merchandiser") {
    return { ok: false, error: "Only merchandisers and branch managers can log movements." };
  }

  if (!input.signatureUrl) {
    return { ok: false, error: "Please sign before submitting." };
  }
  if (session.role === "merchandiser" && !input.merchandiser.trim()) {
    return { ok: false, error: "Enter your name before submitting." };
  }

  if (!VALID_TYPES.includes(input.type)) return { ok: false, error: "Pick a movement type." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { ok: false, error: "Select a valid date." };
  if (input.type === "DELIVERY" && !input.deliveryNote.trim()) {
    return { ok: false, error: "Enter the delivery note nr before submitting." };
  }
  if (input.type === "DELIVERY" && !input.invoiceNumber.trim()) {
    return { ok: false, error: "Enter the invoice nr before submitting." };
  }

  const store = await prisma.store.findUnique({
    where: { id: input.storeId },
    select: { id: true, name: true, county: true, type: true },
  });
  if (!store) return { ok: false, error: "That branch no longer exists." };

  // Delivery is logged as paperwork only — no product/quantity to validate.
  const lines: Array<{ sku: string; productName: string; qty: number; batchCode: string }> = [];
  if (input.type !== "DELIVERY") {
    const wanted = input.lines ?? [];
    const max = input.type === "EXPIRED_DAMAGED" ? 50 : 1;
    if (wanted.length < 1 || wanted.length > max) return { ok: false, error: "Choose the product before submitting." };
    for (const line of wanted) {
      const product = await prisma.product.findUnique({
        where: { sku: line.sku },
        select: { sku: true, flavour: true, unavailable: true },
      });
      if (!product) return { ok: false, error: "Unknown product." };
      if (product.unavailable) return { ok: false, error: "This product is not currently made — it can't be logged." };
      const qty = Math.trunc(Number(line.qty) || 0);
      if (qty < 1) return { ok: false, error: `Quantity of ${product.flavour} must be at least 1.` };
      const batchCode = (line.batchCode || "").trim();
      if (input.type === "EXPIRED_DAMAGED" && !batchCode) {
        return { ok: false, error: `Enter the batch code for ${product.flavour} before submitting.` };
      }
      lines.push({ sku: product.sku, productName: product.flavour, qty, batchCode });
    }
  }

  const shared = {
    storeId: input.storeId,
    type: input.type,
    date: input.date,
    time: (input.time || "").trim(),
    merchandiser: (input.merchandiser || "").trim(),
    deliveryNote: input.type === "DELIVERY" ? (input.deliveryNote || "").trim() : "",
    deliveryNotePhotoUrl: input.type === "DELIVERY" ? input.deliveryNotePhotoUrl : null,
    invoiceNumber: input.type === "DELIVERY" ? (input.invoiceNumber || "").trim() : "",
    receivedBy: input.type === "DELIVERY" ? (input.receivedBy || "").trim() : "",
    notes: (input.notes || "").trim(),
    signatureUrl: input.signatureUrl || "",
  };
  // One record per product, all saved together or not at all.
  await prisma.$transaction(
    input.type === "DELIVERY"
      ? [prisma.movement.create({ data: { ...shared, sku: null, qty: 0 } })]
      : lines.map((l) =>
          prisma.movement.create({ data: { ...shared, sku: l.sku, qty: l.qty, batchCode: l.batchCode } })
        )
  );

  const summary = {
    type: input.type,
    date: input.date,
    time: (input.time || "").trim(),
    merchandiser: (input.merchandiser || "").trim(),
    lines,
    deliveryNote: (input.deliveryNote || "").trim(),
    deliveryNotePhotoUrl: input.type === "DELIVERY" ? input.deliveryNotePhotoUrl : null,
    invoiceNumber: (input.invoiceNumber || "").trim(),
    receivedBy: (input.receivedBy || "").trim(),
    notes: (input.notes || "").trim(),
    signatureUrl: input.signatureUrl || "",
  };
  await sendMovementSummaryEmail(store, summary);
  const headOffice = await getHeadOfficeCopyEmail();
  if (headOffice) await sendMovementSummaryEmail(store, summary, headOffice);

  // Best-effort: attach the delivery note straight onto the branch's most recent
  // Odoo Sales Order, so proof of delivery lives on the order it fulfils, and stamp
  // the order's Customer Reference with the same delivery note/invoice nr so the
  // order visibly matches the physical paperwork. No-ops silently if Odoo sync isn't
  // configured or this branch has no order on file yet.
  if (input.type === "DELIVERY") {
    const latestOrder = await prisma.lpoDocument.findFirst({
      where: { storeId: input.storeId, odooSaleOrderId: { not: null } },
      orderBy: { uploadedAt: "desc" },
      select: { odooSaleOrderId: true },
    });
    if (latestOrder?.odooSaleOrderId) {
      if (input.deliveryNotePhotoUrl) {
        const ext = input.deliveryNotePhotoUrl.toLowerCase().endsWith(".pdf") ? "pdf" : "jpg";
        await attachFileToSaleOrder(
          latestOrder.odooSaleOrderId,
          input.deliveryNotePhotoUrl,
          `Delivery note - ${store.name.trim()} - ${input.date}.${ext}`
        );
      }
      const deliveryNote = (input.deliveryNote || "").trim();
      const invoiceNumber = (input.invoiceNumber || "").trim();
      if (deliveryNote || invoiceNumber) {
        const parts = [deliveryNote && `DN ${deliveryNote}`, invoiceNumber && `Inv ${invoiceNumber}`].filter(Boolean);
        await setSaleOrderReference(latestOrder.odooSaleOrderId, parts.join(" / "));
      }
    }
  }

  revalidatePath("/branch");
  revalidatePath("/manager");
  revalidatePath("/merchandiser");
  return { ok: true };
}
