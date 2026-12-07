/** How many days before the month-end stocktake the branch managers are emailed. */
export const REMINDER_DAYS_BEFORE = 3;

/**
 * The month's stocktake is on its last day. Returns that day, and whether today (in
 * Kenya) is the day to send the early reminder for it.
 */
export function stocktakeReminder(now = new Date()) {
  const today = now.toLocaleDateString("en-CA", { timeZone: "Africa/Nairobi" }); // YYYY-MM-DD
  const [year, month, day] = today.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthKey = today.slice(0, 7);
  const dateLabel = new Date(Date.UTC(year, month - 1, lastDay)).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return { due: lastDay - day === REMINDER_DAYS_BEFORE, monthKey, dateLabel };
}
