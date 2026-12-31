import { TopBar } from "@/components/top-bar";
import { BranchLogin } from "@/components/login-forms";
import { BranchManagerView } from "@/components/branch/branch-view";
import { COUNT_START, isOutOfStock } from "@/lib/brand";
import { countOpensOn } from "@/lib/reminder";
import { requireRole } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import {
  ensureMonthEndReminder,
  getLeaderboard,
  getLpoDocuments,
  getMessagesForStore,
  getMonthlyReward,
  getProducts,
  getStore,
  getStoreStock,
  getStores,
} from "@/lib/queries";
import { getPacksToCollect } from "@/lib/collection";
import { audienceLabel, currentMonthKey, isLastDayOfMonth, monthLabel, todayStr } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function BranchPage() {
  const session = await requireRole("branch");
  const store = session?.storeId ? await getStore(session.storeId) : null;

  if (!session || !store) {
    return (
      <>
        <TopBar role={null} />
        <BranchLogin />
      </>
    );
  }

  await ensureMonthEndReminder();

  const [products, stores] = await Promise.all([getProducts(), getStores()]);
  const stock = await getStoreStock(store.id, products);
  const monthKey = currentMonthKey();
  const [leaderboard, reward, msgs, lpoDocuments] = await Promise.all([
    getLeaderboard(monthKey, stores, products),
    getMonthlyReward(monthKey),
    getMessagesForStore(store),
    getLpoDocuments(store.id),
  ]);

  // The LPO is filled in from the latest stock count. Once an order has gone out after
  // that count, it isn't filled in again, so the same count can't be ordered twice.
  const [lastCount, lastOrder] = await Promise.all([
    prisma.stocktake.findFirst({
      where: { storeId: store.id, date: { gte: COUNT_START } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      select: { id: true, createdAt: true },
    }),
    prisma.courierDispatch.findFirst({
      where: { storeId: store.id },
      orderBy: { createdAt: "desc" },
      select: { orderRef: true, createdAt: true, status: true },
    }),
  ]);
  const sentForCount = !!lastCount && !!lastOrder && lastOrder.createdAt >= lastCount.createdAt;
  const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
  const stillOnTheWay =
    !sentForCount && !!lastOrder && lastOrder.status !== "delivered" && lastOrder.createdAt >= fourteenDaysAgo;
  const lpo = {
    countKey: lastCount?.id.toString() ?? "none",
    sentRef: sentForCount ? lastOrder!.orderRef : null,
    openRef: stillOnTheWay ? lastOrder!.orderRef : null,
  };

  const toCollect = await getPacksToCollect(store.id);

  const myRank = leaderboard.findIndex((r) => r.store.id === store.id);
  const today = todayStr();
  const needsMonthEndCount = isLastDayOfMonth() && (stock.lastStocktakeDate ?? "") < countOpensOn(today);

  const audienceLabels = Object.fromEntries(msgs.messages.map((m) => [m.id, audienceLabel(m, stores)]));

  return (
    <>
      <TopBar role="branch" />
      <BranchManagerView
        store={store}
        products={products}
        today={today}
        orderItems={stock.rows.filter((r) => r.reorder > 0)}
        outOfStockItems={stock.rows.filter(isOutOfStock)}
        hasStocktake={stock.hasStocktake}
        lpo={lpo}
        toCollect={toCollect}
        needsMonthEndCount={needsMonthEndCount}
        approvalStatus={store.approvalStatus}
        leaderboard={leaderboard}
        myRank={myRank}
        monthKey={monthKey}
        monthLabelText={monthLabel(monthKey)}
        reward={reward}
        messages={msgs.messages}
        recentCount={msgs.recentCount}
        audienceLabels={audienceLabels}
        lpoDocuments={lpoDocuments}
      />
    </>
  );
}
