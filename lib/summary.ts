import { canOrder } from "./brand";
import { countOpensOn } from "./reminder";
import type { StoreStock } from "./stock";

export type SummaryStore = { id: number; name: string; county: string; type: string; phone: string };

export type StockSummary = {
  /** Month-end count this summary is about, "YYYY-MM-DD". */
  roundDate: string;
  totalStores: number;
  counted: Array<{
    name: string;
    county: string;
    date: string;
    packs: number;
    outOfStock: number;
    belowMinimum: number;
    reorder: number;
    value: number;
  }>;
  notCounted: Array<{ name: string; county: string; phone: string; lastDate: string | null }>;
  products: Array<{ flavour: string; range: string; packs: number; storesOut: number; reorder: number; orderable: boolean }>;
  totals: { packs: number; reorder: number; value: number; storesWithGaps: number };
};

/**
 * The month-end stock control in figures. Only branches that counted from the day
 * before month end are added up: older counts would make the totals look right when they aren't.
 * Stock covers every product; empty, low and reorder only the products branches can order.
 */
export function buildStockSummary(
  roundDate: string,
  stores: SummaryStore[],
  stock: Record<number, StoreStock>
): StockSummary {
  const counted: StockSummary["counted"] = [];
  const notCounted: StockSummary["notCounted"] = [];
  const products = new Map<string, StockSummary["products"][number]>();

  for (const store of stores) {
    const s = stock[store.id];
    const lastDate = s?.lastStocktakeDate ?? null;
    if (!lastDate || lastDate < countOpensOn(roundDate)) {
      notCounted.push({ name: store.name.trim().replace(/\s+/g, " "), county: store.county, phone: store.phone, lastDate });
      continue;
    }
    const all = s.rows.filter((r) => !r.unavailable);
    const rows = all.filter(canOrder);
    for (const r of all) {
      const orderable = canOrder(r);
      const p = products.get(r.sku) ?? { flavour: r.flavour, range: r.range, packs: 0, storesOut: 0, reorder: 0, orderable };
      p.packs += r.current;
      if (orderable) {
        p.storesOut += r.current === 0 ? 1 : 0;
        p.reorder += r.reorder;
      }
      products.set(r.sku, p);
    }
    counted.push({
      name: store.name.trim().replace(/\s+/g, " "),
      county: store.county,
      date: lastDate,
      packs: all.reduce((a, r) => a + r.current, 0),
      outOfStock: rows.filter((r) => r.current === 0).length,
      belowMinimum: rows.filter((r) => r.belowMinimum && r.current > 0).length,
      reorder: rows.reduce((a, r) => a + r.reorder, 0),
      value: rows.reduce((a, r) => a + r.reorder * r.price, 0),
    });
  }

  counted.sort((a, b) => b.outOfStock - a.outOfStock || b.reorder - a.reorder || a.name.localeCompare(b.name));
  notCounted.sort((a, b) => a.name.localeCompare(b.name));
  const sum = (key: "packs" | "reorder" | "value") => counted.reduce((a, c) => a + c[key], 0);
  return {
    roundDate,
    totalStores: stores.length,
    counted,
    notCounted,
    products: [...products.values()].sort(
      (a, b) => Number(b.orderable) - Number(a.orderable) || b.reorder - a.reorder || b.packs - a.packs
    ),
    totals: {
      packs: sum("packs"),
      reorder: sum("reorder"),
      value: sum("value"),
      storesWithGaps: counted.filter((c) => c.outOfStock > 0).length,
    },
  };
}
