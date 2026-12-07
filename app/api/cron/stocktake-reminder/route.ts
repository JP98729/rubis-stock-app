import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { sendStocktakeReminderEmails } from "@/lib/email";
import { stocktakeReminder } from "@/lib/reminder";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Called once a day by Vercel Cron (see vercel.json). Does nothing except on the day
 * 3 days before month end, and sends only once per month however often it is called.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new NextResponse("Not authorised", { status: 401 });
  }

  const { due, monthKey, dateLabel } = stocktakeReminder();
  if (!due) return NextResponse.json({ sent: 0, reason: "Not the reminder day." });

  // Kept apart from the last-day reminder, which is marked with the plain month key.
  const reminderMonth = `${monthKey}-early`;
  const existing = await prisma.message.findFirst({ where: { autoReminder: true, reminderMonth } });
  if (existing) return NextResponse.json({ sent: 0, reason: "Already sent this month." });

  // The same notice inside the app, which also reaches branches with no email saved.
  const notice = await prisma.message.create({
    data: {
      subject: `Reminder: stocktake on ${dateLabel}`,
      body: `The month-end stocktake is in 3 days, on ${dateLabel}. Please make sure your branch counts its stock on that day.`,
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
