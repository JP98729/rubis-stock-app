import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { packsWeightKg } from "./brand";
import { createDraftSalesOrder } from "./odoo";

type Rpc = { params: { method: string; args: unknown[] } };
const calls: Rpc[] = [];

beforeEach(() => {
  calls.length = 0;
  vi.stubEnv("ODOO_URL", "http://odoo.test");
  vi.stubEnv("ODOO_DB", "db");
  vi.stubEnv("ODOO_USERNAME", "user");
  vi.stubEnv("ODOO_API_KEY", "key");
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    const call = JSON.parse(init.body) as Rpc;
    calls.push(call);
    const result = call.params.method === "authenticate" ? 2 : call.params.args[4] === "create" ? 77 : [{ name: "SO/1" }];
    return { json: async () => ({ result }) };
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("createDraftSalesOrder", () => {
  it("makes the order in Pure Nutritions, for the branch's contact there, at the branch price", async () => {
    const order = await createDraftSalesOrder(1, [
      { sku: "P/CAR/60/01", reorder: 12 },
      { sku: "RUB/P/CAR/60/01", reorder: 5 }, // Rubis pack: not on these orders
      { sku: "P/CAR/60/06", reorder: 0 },
    ]);
    expect(order).toEqual({ id: 77, name: "SO/1" });
    const create = calls.find((c) => c.params.args[4] === "create")!.params.args;
    expect(create[3]).toBe("sale.order");
    expect(create[5]).toEqual([
      { company_id: 12, partner_id: 2849, pricelist_id: 28, order_line: [[0, 0, { product_id: 17434, product_uom_qty: 12, price_unit: 60 }]] },
    ]);
    expect(create[6]).toEqual({ context: { allowed_company_ids: [12] } });
  });

  it("makes no order for a branch without a contact in Pure Nutritions", async () => {
    expect(await createDraftSalesOrder(999, [{ sku: "P/CAR/60/01", reorder: 1 }])).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

it("weighs an order for the courier when Odoo has no product weight", () => {
  expect(packsWeightKg([{ reorder: 12 }, { reorder: 6 }])).toBe(1.26);
});
