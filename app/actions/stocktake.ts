"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getSession } from "@/lib/session";
import { sendStocktakeSummaryEmail } from "@/lib/email";
import { getHeadOfficeCopyEmail } from "@/lib/settings";
import { createMerchandiserVisitExpense, attachPdfToExpense, attachFileToExpense } from "@/lib/odoo";
import { minStockFor, isOutOfStock } from "@/lib/brand";
import { quotationAfterCount } from "@/lib/auto-order";

export type StocktakeItemInput = {
  sku: string;
  shelfQty: number;
  backStock: number;
  expired: number;
  damaged: number;
  batchCode: string;
  photoUrl: string | null;
};

export type CompetitorInput = {
  brand: string;
  gram: string;
  description: string;
  price: number;
  photoUrl: string | null;
};

export type StocktakeInput = {
  storeId: number;
  date: string;
  visitTime: string;
  merchandiser: string;
  idNumber: string;
  merchandiserPhone: string;
  kraPin: string;
  signatureUrl: string | null;
  notes: string;
  storePhotoUrl: string | null;
  etimsInvoiceUrl: string | null;
  checksPlacement: string | null;
  checksPrices: string | null;
  checksMissing: string | null;
  checksPromotion: string | null;
  checksNotes: string;
  placementPhotoUrl: string | null;
  pricesPhotoUrl: string | null;
  promotionType: string;
  promotionPhotoUrl: string | null;
  competitors: CompetitorInput[];
  embedded: boolean;
  items: StocktakeItemInput[];
};

export type SubmitResult = { ok: true } | { ok: false; error: string };

/**
 * Server-side mirror of the stocktake form validation. The client blocks these first
 * with the original's alert() copy; this is the authoritative check.
 */
function validate(input: StocktakeInput): string | null {
  if (!input.merchandiser.trim()) return "Enter your name before submitting.";
  if (!input.embedded && !input.idNumber.trim()) return "Enter your ID number before submitting.";
  if (!input.embedded && !input.kraPin.trim()) return "Enter your KRA PIN before submitting.";
  if (!input.date) return "Select the date before submitting.";
  if (!input.embedded && !input.visitTime.trim()) return "Select the visit time before submitting.";
  if (!input.embedded && !input.storePhotoUrl) return "Please take a photo of the store before submitting.";
  if (!input.embedded && !input.etimsInvoiceUrl) return "Please upload your KRA eTIMS invoice before submitting.";

  if (!input.embedded) {
    if (
      input.checksPlacement === null ||
      input.checksPrices === null ||
      input.checksMissing === null ||
      input.checksPromotion === null
    ) {
      return "Please answer all four store display questions before submitting.";
    }
    if (
      (input.checksPlacement === "No" || input.checksPrices === "No" || input.checksMissing === "Yes") &&
      !input.checksNotes.trim()
    ) {
      return "You flagged an issue above — please explain the reason before submitting.";
    }
    if (input.checksPlacement !== null && !input.placementPhotoUrl) {
      return "Please take a photo of the shelf for question 1 before submitting.";
    }
    if (input.checksPrices === "No" && !input.pricesPhotoUrl) {
      return "Price tags/prices are incorrect — please take a photo before submitting.";
    }
    if (input.checksPromotion === "Yes" && !input.promotionType.trim()) {
      return "Please describe the type of promotion before submitting.";
    }
    if (input.checksPromotion === "Yes" && !input.promotionPhotoUrl) {
      return "Please take a photo of the promotion display before submitting.";
    }
  }
  if (!input.signatureUrl) return "Please sign before submitting.";

  const missingBatch = input.items.find((i) => (i.expired > 0 || i.damaged > 0) && !i.batchCode.trim());
  if (missingBatch) return `Enter the batch code for ${missingBatch.sku} (expired units) before submitting.`;

  return null;
}

export async function submitStocktake(input: StocktakeInput): Promise<SubmitResult> {
  const session = await getSession();
  if (!session) return { ok: false, error: "Your session expired — sign in again." };

  // A branch manager can only ever submit an embedded stocktake for their own store.
  if (session.role === "branch") {
    if (!input.embedded || session.storeId !== input.storeId) {
      return { ok: false, error: "You can only submit a stocktake for your own branch." };
    }
  } else if (session.role !== "merchandiser") {
    return { ok: false, error: "Only merchandisers and branch managers can submit a stocktake." };
  } else if (input.embedded) {
    return { ok: false, error: "Merchandiser stocktakes must include the full store display check." };
  }

  const problem = validate(input);
  if (problem) return { ok: false, error: problem };

  const store = await prisma.store.findUnique({
    where: { id: input.storeId },
    select: { id: true, name: true, county: true, type: true },
  });
  if (!store) return { ok: false, error: "That branch no longer exists." };

  const products = await prisma.product.findMany({ select: { sku: true, flavour: true, range: true, unavailable: true } });
  const outOfStock = new Set(products.filter(isOutOfStock).map((p) => p.sku));
  const known = new Set(products.map((p) => p.sku));
  const productNames = new Map(products.map((p) => [p.sku, p.flavour]));
  const productRanges = new Map(products.map((p) => [p.sku, p.range]));
  const items = input.items.filter((i) => known.has(i.sku));

  // Legacy scalar fields kept in sync for older reporting code that still reads them.
  const competitors = input.embedded ? [] : input.competitors;
  const legacyCompetitorBrands = competitors.map((c) => c.brand.trim()).filter(Boolean).join(", ");
  const legacyCompetitorPhotoUrl = competitors[0]?.photoUrl ?? null;

  await prisma.stocktake.create({
    data: {
      storeId: input.storeId,
      date: input.date,
      visitTime: input.embedded ? "" : input.visitTime.trim(),
      merchandiser: input.merchandiser.trim(),
      idNumber: input.embedded ? "" : input.idNumber.trim(),
      merchandiserPhone: input.embedded ? "" : input.merchandiserPhone.trim(),
      kraPin: input.embedded ? "" : input.kraPin.trim(),
      signatureUrl: input.signatureUrl!,
      notes: input.notes.trim(),
      storePhotoUrl: input.embedded ? null : input.storePhotoUrl,
      etimsInvoiceUrl: input.embedded ? null : input.etimsInvoiceUrl,
      checksPlacement: input.embedded ? null : input.checksPlacement,
      checksPrices: input.embedded ? null : input.checksPrices,
      checksMissing: input.embedded ? null : input.checksMissing,
      checksPromotion: input.embedded ? null : input.checksPromotion,
      checksNotes: input.embedded ? "" : input.checksNotes.trim(),
      placementPhotoUrl: input.embedded ? null : input.placementPhotoUrl,
      pricesPhotoUrl: input.embedded ? null : input.pricesPhotoUrl,
      promotionType: !input.embedded && input.checksPromotion === "Yes" ? input.promotionType.trim() : "",
      promotionPhotoUrl: !input.embedded && input.checksPromotion === "Yes" ? input.promotionPhotoUrl : null,
      competitorBrands: legacyCompetitorBrands,
      competitorPhotoUrl: legacyCompetitorPhotoUrl,
      competitorBrand1: competitors[0]?.brand.trim() || null,
      competitorGram1: competitors[0]?.gram.trim() || null,
      competitorDescription1: competitors[0]?.description.trim() || null,
      competitorPrice1: competitors[0]?.price ?? null,
      competitorPhotoUrl1: competitors[0]?.photoUrl ?? null,
      competitorBrand2: competitors[1]?.brand.trim() || null,
      competitorGram2: competitors[1]?.gram.trim() || null,
      competitorDescription2: competitors[1]?.description.trim() || null,
      competitorPrice2: competitors[1]?.price ?? null,
      competitorPhotoUrl2: competitors[1]?.photoUrl ?? null,
      competitorBrand3: competitors[2]?.brand.trim() || null,
      competitorGram3: competitors[2]?.gram.trim() || null,
      competitorDescription3: competitors[2]?.description.trim() || null,
      competitorPrice3: competitors[2]?.price ?? null,
      competitorPhotoUrl3: competitors[2]?.photoUrl ?? null,
      photoTaken: items.some((i) => !!i.photoUrl),
      embedded: input.embedded,
      items: {
        create: items.map((i) => ({
          sku: i.sku,
          shelfQty: Math.max(0, Math.trunc(Number(i.shelfQty) || 0)),
          backStock: Math.max(0, Math.trunc(Number(i.backStock) || 0)),
          expired: Math.max(0, Math.trunc(Number(i.expired) || 0)),
          damaged: Math.max(0, Math.trunc(Number(i.damaged) || 0)),
          batchCode: (i.batchCode || "").trim(),
          photoUrl: i.photoUrl,
        })),
      },
    },
  });

  revalidatePath("/branch");
  revalidatePath("/manager");
  revalidatePath("/merchandiser");

  // Remember this merchandiser's KRA PIN and phone against their own login (not the
  // shared backup code) so both auto-fill next visit instead of being retyped every time.
  if (session.role === "merchandiser" && session.merchandiserId && !input.embedded) {
    const profileUpdate: { kraPin?: string; phone?: string } = {};
    if (input.kraPin.trim()) profileUpdate.kraPin = input.kraPin.trim();
    if (input.merchandiserPhone.trim()) profileUpdate.phone = input.merchandiserPhone.trim();
    if (Object.keys(profileUpdate).length > 0) {
      await prisma.merchandiser.update({ where: { id: session.merchandiserId }, data: profileUpdate }).catch(() => {});
    }
  }

  let expense: { id: number; name: string } | null = null;
  if (!input.embedded) {
    expense = await createMerchandiserVisitExpense({
      branchName: store.name,
      merchandiser: input.merchandiser.trim(),
      date: input.date,
    });
  }

  const quotation = await quotationAfterCount(store.id);

  const summary = {
    date: input.date,
    visitTime: input.embedded ? "" : input.visitTime.trim(),
    merchandiser: input.merchandiser.trim(),
    idNumber: input.idNumber.trim(),
    merchandiserPhone: input.embedded ? "" : input.merchandiserPhone.trim(),
    kraPin: input.embedded ? "" : input.kraPin.trim(),
    embedded: input.embedded,
    signatureUrl: input.signatureUrl!,
    notes: input.notes.trim(),
    checksPlacement: input.checksPlacement,
    checksPrices: input.checksPrices,
    checksMissing: input.checksMissing,
    // A flavour we are out of stock of could not be counted, so it is not reported as low.
    items: items.filter((i) => !outOfStock.has(i.sku)).map((i) => ({
      name: productNames.get(i.sku) || i.sku,
      range: productRanges.get(i.sku) || "Other",
      shelfQty: i.shelfQty,
      backStock: i.backStock,
      expired: i.expired,
      damaged: i.damaged,
      batchCode: i.batchCode,
    })),
    competitors: competitors.map((c) => ({ brand: c.brand, gram: c.gram, description: c.description, price: c.price })),
  };
  const pdfBuffer = await sendStocktakeSummaryEmail(
    store,
    { ...summary, quotationName: quotation?.name ?? null },
    minStockFor(store.county)
  );

  // Head office gets its own copy, without the merchandiser's private details or fee.
  const headOffice = await getHeadOfficeCopyEmail();
  if (headOffice) {
    await sendStocktakeSummaryEmail(
      store,
      { ...summary, idNumber: "", merchandiserPhone: "", kraPin: "", embedded: true },
      minStockFor(store.county),
      headOffice
    );
  }

  // Best-effort: put the stocktake PDF right on the expense record it's the receipt
  // for, so the KES 300 fee and the visit it paid for live in the same place in Odoo.
  if (expense && pdfBuffer) {
    await attachPdfToExpense(expense.id, pdfBuffer, `Stocktake ${store.name.trim()} ${input.date}.pdf`);
  }
  // Best-effort: also attach the merchandiser's own eTIMS invoice for their fee.
  if (expense && !input.embedded && input.etimsInvoiceUrl) {
    const ext = input.etimsInvoiceUrl.toLowerCase().endsWith(".pdf") ? "pdf" : "jpg";
    await attachFileToExpense(
      expense.id,
      input.etimsInvoiceUrl,
      `eTIMS invoice ${input.merchandiser.trim()} ${input.date}.${ext}`
    );
  }

  return { ok: true };
}
