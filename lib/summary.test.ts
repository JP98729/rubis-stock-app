import { describe, expect, it } from "vitest";
import { computeStoreStock, type StockProduct } from "./stock";
import { buildStockSummary } from "./summary";

const product = (sku: string, extra: Partial<StockProduct> = {}): StockProduct => ({
  sku, barcode: "", range: "Pure Gourmet Range", flavour: sku, price: 100, target: 12, unavailable: false, ...extra,
});
const products = [
  product("A"),
  product("B"),
  product("HIDDEN", { unavailable: true }),
  product("RUBIS", { range: "Gourmet Range" }), // counted, but can't be ordered
];
const count = (date: string, a: number, b: number) =>
  computeStoreStock(products, [{ date, createdAt: date, items: [
    { sku: "A", shelfQty: a, backStock: 0, expired: 0, damaged: 0 },
    { sku: "B", shelfQty: b, backStock: 0, expired: 0, damaged: 0 },
    { sku: "RUBIS", shelfQty: 3, backStock: 0, expired: 0, damaged: 0 },
  ] }], []);
const store = (id: number) => ({ id, name: `Rubis ${id} `, county: "Nairobi", type: "COCO", phone: "" });

describe("buildStockSummary", () => {
  const s = buildStockSummary("2026-12-31", [store(1), store(2), store(3), store(4)], {
    1: count("2026-12-30", 10, 0), // the day before counts too
    2: count("2027-01-01", 12, 12), // one day late still counts
    3: count("2026-12-29", 5, 5), // too early
    4: computeStoreStock(products, [], []),
  });

  it("separates branches that counted from those that did not", () => {
    expect(s.counted.map((c) => c.name)).toEqual(["Rubis 1", "Rubis 2"]);
    expect(s.notCounted).toMatchObject([{ name: "Rubis 3", lastDate: "2026-12-29" }, { name: "Rubis 4", lastDate: null }]);
  });

  it("adds up counted branches only, without unavailable products", () => {
    expect(s.counted[0]).toMatchObject({ packs: 13, outOfStock: 1, belowMinimum: 1, reorder: 14, value: 1400 });
    expect(s.totals).toEqual({ packs: 40, reorder: 14, value: 1400, storesWithGaps: 1 });
    expect(s.products).toEqual([
      { flavour: "B", range: "Pure Gourmet Range", packs: 12, storesOut: 1, reorder: 12, orderable: true },
      { flavour: "A", range: "Pure Gourmet Range", packs: 22, storesOut: 0, reorder: 2, orderable: true },
      { flavour: "RUBIS", range: "Gourmet Range", packs: 6, storesOut: 0, reorder: 0, orderable: false },
    ]);
  });
});
