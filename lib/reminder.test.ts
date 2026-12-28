import { describe, expect, it } from "vitest";
import { countOpensOn, currentStocktakeRound, groupByPhone, kenyanMobile, latestStocktakeDay, stocktakeReminder, whatsAppReminderLink } from "./reminder";

const at = (iso: string) => stocktakeReminder(new Date(iso));

describe("stocktakeReminder", () => {
  it("is due the day before the last day of the month", () => {
    expect(at("2026-12-30T05:00:00Z").due).toBe(true); // 31 days
    expect(at("2026-11-29T05:00:00Z").due).toBe(true); // 30 days
    expect(at("2027-02-27T05:00:00Z").due).toBe(true); // 28 days
    expect(at("2028-02-28T05:00:00Z").due).toBe(true); // leap year
  });

  it("is not due on other days", () => {
    expect(at("2026-12-28T05:00:00Z").due).toBe(false);
    expect(at("2026-12-29T05:00:00Z").due).toBe(false);
    expect(at("2026-12-31T05:00:00Z").due).toBe(false);
  });

  it("uses the date in Kenya and names the stocktake day", () => {
    const r = at("2026-12-29T22:00:00Z"); // already the 30th in Nairobi
    expect(r.due).toBe(true);
    expect(r.monthKey).toBe("2026-12");
    expect(r.dateLabel).toContain("31 December 2026");
  });
});

describe("stocktake day", () => {
  it("is only the last day of the month, in Kenya", () => {
    expect(at("2026-12-31T05:00:00Z").isStocktakeDay).toBe(true);
    expect(at("2026-12-30T22:00:00Z").isStocktakeDay).toBe(true); // already the 31st in Nairobi
    expect(at("2026-12-30T05:00:00Z").isStocktakeDay).toBe(false);
    expect(at("2027-02-28T05:00:00Z").isStocktakeDay).toBe(true);
  });
});

describe("currentStocktakeRound", () => {
  const round = (iso: string) => currentStocktakeRound(new Date(iso));
  it("runs from 2 days before until a week after month end", () => {
    expect(round("2026-12-28T05:00:00Z")).toBeNull();
    expect(round("2026-12-29T05:00:00Z")).toMatchObject({ date: "2026-12-31", when: "before" });
    expect(round("2026-12-30T05:00:00Z")).toMatchObject({ date: "2026-12-31", when: "eve" });
    expect(round("2026-12-31T05:00:00Z")).toMatchObject({ date: "2026-12-31", when: "today" });
    expect(round("2027-01-01T05:00:00Z")).toMatchObject({ date: "2026-12-31", when: "after" });
    expect(round("2027-01-07T05:00:00Z")).toMatchObject({ date: "2026-12-31", when: "after" });
    expect(round("2027-01-08T05:00:00Z")).toBeNull();
  });
});

describe("WhatsApp reminder", () => {
  it("accepts Kenyan mobiles only", () => {
    expect(kenyanMobile("+254 712 345678")).toBe("254712345678");
    expect(kenyanMobile("0712345678")).toBe("254712345678");
    expect(kenyanMobile("112345678")).toBe("254112345678");
    expect(kenyanMobile("+254 0712 345678")).toBe("254712345678");
    expect(kenyanMobile("+254 20 2755000")).toBeNull(); // landline
    expect(kenyanMobile("071234567822")).toBeNull(); // too long
    expect(kenyanMobile("")).toBeNull();
  });

  it("sends one message to a manager with several branches", () => {
    const { contacts, unreachable } = groupByPhone([
      { name: "Rubis A ", phone: "+254 712 345678" },
      { name: "Rubis B", phone: "0712345678" },
      { name: "Rubis C", phone: "" },
    ]);
    expect(contacts).toEqual([{ phone: "254712345678", stores: ["Rubis A", "Rubis B"] }]);
    expect(unreachable).toEqual([{ name: "Rubis C", phone: "" }]);
    const link = whatsAppReminderLink(contacts[0], currentStocktakeRound(new Date("2026-12-31T05:00:00Z"))!);
    expect(link.startsWith("https://wa.me/254712345678?text=")).toBe(true);
    expect(decodeURIComponent(link)).toContain("Rubis A, Rubis B");
    expect(decodeURIComponent(link)).toContain("Today, Thursday");
  });
});

describe("latestStocktakeDay", () => {
  it("is the last month end, or today on the last day", () => {
    expect(latestStocktakeDay(new Date("2027-01-01T05:00:00Z"))).toBe("2026-12-31");
    expect(latestStocktakeDay(new Date("2026-12-31T05:00:00Z"))).toBe("2026-12-31");
    expect(latestStocktakeDay(new Date("2026-12-28T05:00:00Z"))).toBe("2026-11-30");
    expect(latestStocktakeDay(new Date("2027-03-01T05:00:00Z"))).toBe("2027-02-28");
  });
});

it("accepts counts on both of the last 2 days", () => {
  expect(countOpensOn("2026-12-31")).toBe("2026-12-30");
  expect(countOpensOn("2027-02-28")).toBe("2027-02-27");
});

it("names both count days in the first WhatsApp message", () => {
  const text = (iso: string) =>
    decodeURIComponent(whatsAppReminderLink({ phone: "254712345678", stores: ["Rubis A"] }, currentStocktakeRound(new Date(iso))!));
  expect(text("2026-12-29T05:00:00Z")).toContain("on Wednesday, 30 December 2026 and Thursday, 31 December 2026");
  expect(text("2026-12-29T05:00:00Z")).not.toContain("tomorrow");
  expect(text("2026-12-30T05:00:00Z")).toContain("tomorrow");
});
