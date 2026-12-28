/** Branches are alerted on the last 2 days of the month: this many days before the stocktake, and on the day. */
export const REMINDER_DAYS_BEFORE = 1;

/** The WhatsApp list opens one day before the first email, so there is time to send the messages. */
const WHATSAPP_DAYS_BEFORE = REMINDER_DAYS_BEFORE + 1;

/** How long into the new month branches that missed the count are still chased. */
const CHASE_DAYS_AFTER = 7;

function lastDayOf(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)); // month is 1-12, so day 0 of the next one
}

export const longDate = (d: Date) =>
  d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function kenyaToday(now: Date) {
  const today = now.toLocaleDateString("en-CA", { timeZone: "Africa/Nairobi" }); // YYYY-MM-DD
  const [year, month, day] = today.split("-").map(Number);
  return { today, year, month, day };
}

/**
 * The month's stocktake is on its last day. Returns that day, and whether today (in
 * Kenya) is the day to send the early reminder for it, or the stocktake day itself.
 */
export function stocktakeReminder(now = new Date()) {
  const { today, year, month, day } = kenyaToday(now);
  const last = lastDayOf(year, month);
  const daysLeft = last.getUTCDate() - day;
  return {
    due: daysLeft === REMINDER_DAYS_BEFORE,
    isStocktakeDay: daysLeft === 0,
    today,
    monthKey: today.slice(0, 7),
    dateLabel: longDate(last),
  };
}

/** First day on which a count is accepted for the month-end stocktake of `lastDay` ("YYYY-MM-DD"). */
export function countOpensOn(lastDay: string): string {
  const d = new Date(`${lastDay}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - REMINDER_DAYS_BEFORE);
  return d.toISOString().slice(0, 10);
}

/** The latest month-end count day that has arrived (today, when today is the last day), "YYYY-MM-DD". */
export function latestStocktakeDay(now = new Date()): string {
  const { today, year, month, day } = kenyaToday(now);
  return lastDayOf(year, month).getUTCDate() === day ? today : lastDayOf(year, month - 1).toISOString().slice(0, 10);
}

export type StocktakeRound = { date: string; dateLabel: string; when: "before" | "eve" | "today" | "after" };

/** The month-end count branches should be reminded of now, or null in the middle of the month. */
export function currentStocktakeRound(now = new Date()): StocktakeRound | null {
  const { year, month, day } = kenyaToday(now);
  const late = day <= CHASE_DAYS_AFTER;
  const last = late ? lastDayOf(year, month - 1) : lastDayOf(year, month);
  const daysLeft = last.getUTCDate() - day;
  if (!late && daysLeft > WHATSAPP_DAYS_BEFORE) return null;
  return {
    date: last.toISOString().slice(0, 10),
    dateLabel: longDate(last),
    when: late ? "after" : daysLeft === 0 ? "today" : daysLeft === 1 ? "eve" : "before",
  };
}

/** Kenyan mobile number as WhatsApp wants it (2547XXXXXXXX), or null for landlines and typing mistakes. */
export function kenyanMobile(raw: string): string | null {
  const digits = raw.replace(/\D/g, "").replace(/^254/, "").replace(/^0/, "");
  return /^[17]\d{8}$/.test(digits) ? `254${digits}` : null;
}

export type ReminderContact = { phone: string; stores: string[] };

/** One contact per phone number, since some managers look after several branches. */
export function groupByPhone(stores: Array<{ name: string; phone: string }>) {
  const byPhone = new Map<string, string[]>();
  const unreachable: Array<{ name: string; phone: string }> = [];
  for (const s of stores) {
    const phone = kenyanMobile(s.phone);
    if (!phone) unreachable.push({ name: s.name.trim(), phone: s.phone });
    else byPhone.set(phone, [...(byPhone.get(phone) ?? []), s.name.trim()]);
  }
  const contacts: ReminderContact[] = [...byPhone].map(([phone, names]) => ({ phone, stores: names }));
  return { contacts, unreachable };
}

/** wa.me link that opens WhatsApp with the reminder filled in; the manager taps Send. */
export function whatsAppReminderLink(contact: ReminderContact, round: StocktakeRound): string {
  const line = {
    before: `The month-end stock count is on ${longDate(new Date(`${countOpensOn(round.date)}T00:00:00Z`))} and ${round.dateLabel}. Please count your stock on one of these two days.`,
    eve: `The month-end stock count is tomorrow, ${round.dateLabel}. You can count today or tomorrow.`,
    today: `Today, ${round.dateLabel}, is the month-end stock count. Please count your stock and submit it before the day ends.`,
    after: `We have not received your month-end stock count of ${round.dateLabel} yet. Please count your stock and submit it today.`,
  }[round.when];
  const text =
    `Hello, this is Pure Nutritions, about: ${contact.stores.join(", ")}.\n\n${line}\n\n` +
    `Open the app and log in with your branch code: https://rubis-stock-app.vercel.app/branch\n\nThank you.`;
  return `https://wa.me/${contact.phone}?text=${encodeURIComponent(text)}`;
}
