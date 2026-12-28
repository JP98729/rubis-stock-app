import { NextResponse } from "next/server";
import { requireRole } from "@/lib/session";
import { getStockSummary } from "@/lib/queries";
import { renderStockSummaryPdf } from "@/lib/pdf";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Manager-only download of the month-end stock control summary, with the figures of this moment. */
export async function GET() {
  const session = await requireRole("manager");
  if (!session) return new NextResponse("Not authorised", { status: 403 });

  const summary = await getStockSummary();
  const pdf = await renderStockSummaryPdf(summary);
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Rubis stock control ${summary.roundDate}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
