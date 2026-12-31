import "server-only";
import { prisma } from "@/lib/prisma";
import { COUNT_START, canOrder } from "@/lib/brand";
import { countOpensOn, currentStocktakeRound } from "@/lib/reminder";
import { getProducts, getStoreStock } from "@/lib/queries";
import { createDraftSalesOrder, setDraftSalesOrderLines } from "@/lib/odoo";

/**
 * After the month-end count, a draft quotation is made in Odoo by itself for every orderable
 * product the branch holds less than its minimum of. It is only a quotation: the courier and
 * the branch hear nothing until the branch manager sends the order, and that order then uses
 * this same quotation instead of making a second one.
 *
 * Which quotation belongs to which branch and month is kept in the Setting table.
 */
const prefix = (storeId: number) => `autoOrder-${storeId}-`;

type Quotation = { id: number; name: string };
type Item = { sku: string; reorder: number };

function parse(value: string): Quotation | null {
  try {
    const q = JSON.parse(value);
    return q && q.id ? { id: q.id, name: q.name } : null;
  } catch {
    return null;
  }
}

/** How long after the month end the branch's own order still belongs to that count's quotation. */
const REUSE_DAYS = 14;

/** The branch's recent automatic quotation that no order has been sent for yet. */
async function openQuotation(storeId: number): Promise<(Quotation & { key: string }) | null> {
  const row = await prisma.setting.findFirst({ where: { key: { startsWith: prefix(storeId) } }, orderBy: { key: "desc" } });
  const quotation = row && parse(row.value);
  if (!row || !quotation) return null;
  const age = Date.now() - new Date(`${row.key.slice(prefix(storeId).length)}T00:00:00+03:00`).getTime();
  if (age > REUSE_DAYS * 24 * 60 * 60 * 1000) return null;
  const sent = await prisma.courierDispatch.findFirst({
    where: { storeId, odooSaleOrderId: quotation.id },
    select: { id: true },
  });
  return sent ? null : { ...quotation, key: row.key };
}

/** For an order the branch sends itself: use the open automatic quotation, else make a new one. */
export async function quotationForOrder(storeId: number, items: Item[]): Promise<Quotation | null> {
  const open = await openQuotation(storeId).catch(() => null);
  if (open) {
    if ((await setDraftSalesOrderLines(open.id, items)) !== "gone") return { id: open.id, name: open.name };
    await prisma.setting.delete({ where: { key: open.key } }).catch(() => {});
  }
  return createDraftSalesOrder(storeId, items);
}

/**
 * Makes (or brings up to date) the quotation for this month-end count. Returns null when there
 * is nothing to do. Never throws: saving a count must not fail because of this.
 */
export async function quotationAfterCount(storeId: number, now = new Date()): Promise<Quotation | null> {
  try {
    const round = currentStocktakeRound(now);
    if (!round || round.when === "before") return null; // not a month-end count
    const opens = countOpensOn(round.date);

    // An order already sent for this count, or one still on its way: do not order twice.
    const twoWeeksAgo = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
    const already = await prisma.courierDispatch.findFirst({
      where: {
        storeId,
        OR: [
          { createdAt: { gte: new Date(`${opens}T00:00:00+03:00`) } },
          { createdAt: { gte: twoWeeksAgo }, status: { not: "delivered" } },
        ],
      },
      select: { id: true },
    });
    if (already) return null;

    const stock = await getStoreStock(storeId, await getProducts());
    if (!stock.lastStocktakeDate || stock.lastStocktakeDate < opens || opens < COUNT_START) return null;
    const items = stock.rows
      .filter((r) => r.belowMinimum && r.reorder > 0 && canOrder(r))
      .map((r) => ({ sku: r.sku, reorder: r.reorder }));
    if (items.length === 0) return null;

    const key = prefix(storeId) + round.date;
    const existing = await prisma.setting.findUnique({ where: { key } });
    if (existing) {
      // A second count in the same month: the newer numbers replace the old ones.
      const quotation = parse(existing.value);
      if (!quotation) return null; // being made right now
      return (await setDraftSalesOrderLines(quotation.id, items)) === "updated" ? quotation : null;
    }

    // Saved first, so two counts arriving together cannot make two quotations.
    await prisma.setting.create({ data: { key, value: "" } });
    const quotation = await createDraftSalesOrder(storeId, items);
    if (!quotation) {
      await prisma.setting.delete({ where: { key } }); // tried again by the daily job
      return null;
    }
    await prisma.setting.update({ where: { key }, data: { value: JSON.stringify(quotation) } });
    return quotation;
  } catch (e) {
    console.error(`automatic quotation for store ${storeId} failed:`, e instanceof Error ? e.message : e);
    return null;
  }
}

/** Daily: makes the quotations that are still missing for this month's counts. */
export async function catchUpQuotations(now = new Date()): Promise<number> {
  const round = currentStocktakeRound(now);
  if (!round || round.when === "before") return 0;
  const counted = await prisma.store.findMany({
    where: { stocktakes: { some: { date: { gte: countOpensOn(round.date) } } } },
    select: { id: true },
  });
  const done = await prisma.setting.findMany({
    where: { key: { startsWith: "autoOrder-", endsWith: round.date } },
    select: { key: true },
  });
  const have = new Set(done.map((d) => d.key));
  let made = 0;
  const started = Date.now();
  for (const { id } of counted) {
    if (have.has(prefix(id) + round.date)) continue;
    if (Date.now() - started > 30_000) break; // the rest tomorrow; the job has 60 seconds
    if (await quotationAfterCount(id, now)) made += 1;
  }
  return made;
}
