import "server-only";
import { prisma } from "@/lib/prisma";
import type { PackToCollect } from "@/lib/brand";

/** Entries logged before this rule started are not sent to the courier. */
const COLLECTION_START = new Date("2026-12-07T00:00:00+03:00");

/**
 * Expired/damaged packs that go back with a delivery: everything logged since the
 * branch's previous delivery. Pass `deliveredAt` for a delivery already made.
 */
export async function getPacksToCollect(storeId: number, deliveredAt: Date | null = null): Promise<PackToCollect[]> {
  const upTo = deliveredAt ?? new Date();
  const previous = await prisma.courierDispatch.findFirst({
    where: { storeId, deliveredAt: { lt: upTo } },
    orderBy: { deliveredAt: "desc" },
    select: { deliveredAt: true },
  });
  const from =
    previous?.deliveredAt && previous.deliveredAt > COLLECTION_START ? previous.deliveredAt : COLLECTION_START;
  const rows = await prisma.movement.findMany({
    where: { storeId, type: "EXPIRED_DAMAGED", createdAt: { gt: from, lte: upTo } },
    orderBy: { createdAt: "asc" },
    select: { qty: true, batchCode: true, product: { select: { flavour: true } } },
  });
  return rows.map((r) => ({ flavour: r.product?.flavour ?? "Pack", qty: r.qty, batchCode: r.batchCode }));
}
