import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendStocktakeReminderEmails, sendStockSummaryEmail } from "@/lib/email";
import { getStockSummary } from "@/lib/queries";
import { catchUpQuotations } from "@/lib/auto-order";
import { countOpensOn, latestStocktakeDay, stocktakeReminder } from "@/lib/reminder";
import { getHeadOfficeCopyEmail, PURE_EMAIL } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Called once a day by Vercel Cron (see vercel.json). Emails all branches the day before month
 * end, the branches that have not counted yet on the last day, and the stock control summary to
 * the office on the 1st. Each goes out only once per month however often this is called.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new NextResponse("Not authorised", { status: 401 });
  }

  // Quotations for month-end counts that do not have one yet (Odoo was down, or counted before this existed).
  const quotations = await catchUpQuotations().catch((e) => {
    console.error("catch-up of quotations failed:", e instanceof Error ? e.message : e);
    return 0;
  });
  if (quotations) console.log("automatic quotations made:", quotations);

  const { due, isStocktakeDay, today, monthKey, dateLabel } = stocktakeReminder();
  if (today.endsWith("-01")) return sendMonthlySummary();
  if (isStocktakeDay) return sendStocktakeDayEmails(today, monthKey, dateLabel);
  if (!due) return NextResponse.json({ sent: 0, reason: "Not the reminder day." });

  // Kept apart from the last-day reminder, which is marked with the plain month key.
  const reminderMonth = `${monthKey}-eve`;
  const existing = await prisma.message.findFirst({ where: { autoReminder: true, reminderMonth } });
  if (existing) return NextResponse.json({ sent: 0, reason: "Already sent this month." });

  // The same notice inside the app, which also reaches branches with no email saved.
  const notice = await prisma.message.create({
    data: {
      subject: `Reminder: stocktake tomorrow, ${dateLabel}`,
      body: `The month-end stocktake is tomorrow, ${dateLabel}. You can count today or tomorrow.`,
      audience: "ALL",
      from: "Rubis Head Office (automated)",
      autoReminder: true,
      reminderMonth,
    },
  });

  const stores = await prisma.store.findMany({ select: { name: true, contactEmail: true, seedEmail: true } });
  const branches = stores
    .map((s) => ({ name: s.name, email: (s.contactEmail || s.seedEmail || "").trim() }))
    .filter((b) => b.email);

  try {
    const result = await sendStocktakeReminderEmails(branches, dateLabel, monthKey);
    console.log("stocktake reminder:", result, "branches without email:", stores.length - branches.length);
    return NextResponse.json(result);
  } catch (e) {
    console.error("stocktake reminder failed:", e instanceof Error ? e.message : e);
    await prisma.message.delete({ where: { id: notice.id } }).catch(() => {});
    return NextResponse.json({ error: "Send failed." }, { status: 500 });
  }
}

/** Runs a monthly send once: the key is saved first and removed again if the send fails. */
async function oncePerMonth(key: string, send: () => Promise<object>) {
  try {
    await prisma.setting.create({ data: { key, value: new Date().toISOString() } });
  } catch {
    return NextResponse.json({ sent: 0, reason: "Already sent this month." });
  }
  try {
    const result = await send();
    console.log(key, result);
    return NextResponse.json(result);
  } catch (e) {
    console.error(`${key} failed:`, e instanceof Error ? e.message : e);
    await prisma.setting.delete({ where: { key } }).catch(() => {});
    return NextResponse.json({ error: "Send failed." }, { status: 500 });
  }
}

/** The in-app notice for the day itself is made by ensureMonthEndReminder; this adds the email. */
function sendStocktakeDayEmails(today: string, monthKey: string, dateLabel: string) {
  return oncePerMonth(`stocktakeDayEmail-${monthKey}`, async () => {
    const stores = await prisma.store.findMany({
      where: { stocktakes: { none: { date: { gte: countOpensOn(today) } } } },
      select: { name: true, contactEmail: true, seedEmail: true },
    });
    const branches = stores
      .map((s) => ({ name: s.name, email: (s.contactEmail || s.seedEmail || "").trim() }))
      .filter((b) => b.email);
    return sendStocktakeReminderEmails(branches, dateLabel, monthKey, "today");
  });
}

/** On the 1st: the summary of the count that just ended, for Pure Nutritions and head office. */
function sendMonthlySummary() {
  return oncePerMonth(`stockSummaryEmail-${latestStocktakeDay()}`, async () => {
    const [summary, copy] = await Promise.all([getStockSummary(), getHeadOfficeCopyEmail()]);
    const to = copy ? [PURE_EMAIL, copy] : [PURE_EMAIL];
    await sendStockSummaryEmail(to, summary);
    return { sent: to.length, counted: summary.counted.length, notCounted: summary.notCounted.length };
  });
}
