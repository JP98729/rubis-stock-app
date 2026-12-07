import { describe, expect, it } from "vitest";
import { stocktakeReminder } from "./reminder";

const at = (iso: string) => stocktakeReminder(new Date(iso));

describe("stocktakeReminder", () => {
  it("is due 3 days before the last day of the month", () => {
    expect(at("2026-12-28T05:00:00Z").due).toBe(true); // 31 days
    expect(at("2026-11-27T05:00:00Z").due).toBe(true); // 30 days
    expect(at("2027-02-25T05:00:00Z").due).toBe(true); // 28 days
    expect(at("2028-02-26T05:00:00Z").due).toBe(true); // leap year
  });

  it("is not due on other days", () => {
    expect(at("2026-12-27T05:00:00Z").due).toBe(false);
    expect(at("2026-12-29T05:00:00Z").due).toBe(false);
    expect(at("2026-12-31T05:00:00Z").due).toBe(false);
  });

  it("uses the date in Kenya and names the stocktake day", () => {
    const r = at("2026-12-27T22:00:00Z"); // already the 28th in Nairobi
    expect(r.due).toBe(true);
    expect(r.monthKey).toBe("2026-12");
    expect(r.dateLabel).toContain("31 December 2026");
  });
});
