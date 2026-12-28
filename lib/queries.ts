import "server-only";
import { prisma } from "./prisma";
import { COUNT_START, RANGES, courierFeeKES, minStockFor } from "./brand";
import { storeCodeFor } from "./codes";
import {
  computeStoreStock,
  computeMonthlySalesLeaderboard,
  type StockProduct,
  type StoreStock,
  type MovementTypeName,
} from "./stock";
import { latestStocktakeDay } from "./reminder";
import { buildStockSummary, type StockSummary } from "./summary";
import { currentMonthKey, isLastDayOfMonth, timeAgo, todayStr, messageAppliesToStore } from "./utils";

export type ProductDTO = StockProduct;

export type StoreDTO = {
  id: number;
  name: string;
  type: string;
  county: string;
  address: string;
  zipCode: string;
  /** Effective contact details — branch-manager override wins over the seed value. */
  phone: string;
  email: string;
  phoneOverridden: boolean;
  emailOverridden: boolean;
  managerPhotoUrl: string | null;
  managerName: string | null;
  approvalStatus: string;
  code: string;
  lastActive: string;
};

/** Catalogue order matching the original PRODUCTS array: range order, then SKU. */
export async function getProducts(): Promise<ProductDTO[]> {
  const rows = await prisma.product.findMany();
  return rows
    .map((p) => ({
      sku: p.sku,
      barcode: p.barcode,
      range: p.range,
      flavour: p.flavour,
      price: p.price,
      target: p.target,
      unavailable: p.unavailable,
    }))
    .sort((a, b) => {
      const ra = RANGES.indexOf(a.range);
      const rb = RANGES.indexOf(b.range);
      if (ra !== rb) return ra - rb;
      return a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0;
    });
}

export async function getStores(): Promise<StoreDTO[]> {
  const rows = await prisma.store.findMany({ orderBy: { id: "asc" } });
  return rows.map(toStoreDTO);
}

export async function getStore(id: number): Promise<StoreDTO | null> {
  const row = await prisma.store.findUnique({ where: { id } });
  return row ? toStoreDTO(row) : null;
}

export type LpoDocumentDTO = {
  id: string;
  url: string;
  filename: string;
  uploadedAt: string;
  odooSaleOrderName: string | null;
};

function toLpoDocumentDTO(r: {
  id: string;
  url: string;
  filename: string;
  uploadedAt: Date;
  odooSaleOrderName: string | null;
}): LpoDocumentDTO {
  return {
    id: r.id,
    url: r.url,
    filename: r.filename,
    uploadedAt: timeAgo(r.uploadedAt),
    odooSaleOrderName: r.odooSaleOrderName,
  };
}

/** A branch's own uploaded LPOs, newest first. */
export async function getLpoDocuments(storeId: number): Promise<LpoDocumentDTO[]> {
  const rows = await prisma.lpoDocument.findMany({ where: { storeId }, orderBy: { uploadedAt: "desc" } });
  return rows.map(toLpoDocumentDTO);
}

/** LPOs for every store in one query, grouped by storeId — used by the manager's Order Summary. */
export async function getLpoDocumentsByStore(): Promise<Record<number, LpoDocumentDTO[]>> {
  const rows = await prisma.lpoDocument.findMany({ orderBy: { uploadedAt: "desc" } });
  const byStore: Record<number, LpoDocumentDTO[]> = {};
  for (const r of rows) {
    (byStore[r.storeId] ??= []).push(toLpoDocumentDTO(r));
  }
  return byStore;
}

type StoreRow = {
  id: number;
  name: string;
  type: string;
  county: string;
  address: string;
  zipCode: string | null;
  seedPhone: string;
  seedEmail: string;
  contactPhone: string | null;
  contactEmail: string | null;
  managerPhotoUrl: string | null;
  managerName: string | null;
  approvalStatus: string;
  lastActiveAt: Date | null;
};

function toStoreDTO(s: StoreRow): StoreDTO {
  return {
    id: s.id,
    name: s.name,
    type: s.type,
    county: s.county,
    address: s.address,
    zipCode: s.zipCode || "",
    phone: s.contactPhone || s.seedPhone || "",
    email: s.contactEmail || s.seedEmail || "",
    phoneOverridden: !!s.contactPhone,
    emailOverridden: !!s.contactEmail,
    managerPhotoUrl: s.managerPhotoUrl,
    managerName: s.managerName,
    approvalStatus: s.approvalStatus,
    code: storeCodeFor(s.id),
    lastActive: s.lastActiveAt ? timeAgo(s.lastActiveAt) : "Never",
  };
}

/**
 * Computes the derived stock position for every branch in one pass:
 * latest stocktake per store (+ its items) replayed forward with movements.
 */
export async function getAllStoreStock(products: ProductDTO[]): Promise<Record<number, StoreStock>> {
  const [stores, stocktakes, movements] = await Promise.all([
    prisma.store.findMany({ select: { id: true, county: true }, orderBy: { id: "asc" } }),
    prisma.stocktake.findMany({
      where: { date: { gte: COUNT_START } },
      select: { id: true, storeId: true, date: true, createdAt: true },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
    prisma.movement.findMany({
      where: { date: { gte: COUNT_START } },
      select: { storeId: true, sku: true, type: true, qty: true, date: true },
    }),
  ]);

  const latestByStore = new Map<number, { id: string; date: string; createdAt: Date }>();
  for (const st of stocktakes) if (!latestByStore.has(st.storeId)) latestByStore.set(st.storeId, st);

  const latestIds = [...latestByStore.values()].map((s) => s.id);
  const items = latestIds.length
    ? await prisma.stocktakeItem.findMany({
        where: { stocktakeId: { in: latestIds } },
        select: { stocktakeId: true, sku: true, shelfQty: true, backStock: true, expired: true, damaged: true },
      })
    : [];
  const itemsByStocktake = new Map<string, typeof items>();
  for (const it of items) {
    const arr = itemsByStocktake.get(it.stocktakeId) ?? [];
    arr.push(it);
    itemsByStocktake.set(it.stocktakeId, arr);
  }

  const movementsByStore = new Map<number, Array<{ sku: string; type: MovementTypeName; qty: number; date: string }>>();
  for (const m of movements) {
    const arr = movementsByStore.get(m.storeId) ?? [];
    arr.push({ sku: m.sku ?? "", type: m.type as MovementTypeName, qty: m.qty, date: m.date });
    movementsByStore.set(m.storeId, arr);
  }

  const out: Record<number, StoreStock> = {};
  for (const s of stores) {
    const latest = latestByStore.get(s.id);
    out[s.id] = computeStoreStock(
      products,
      latest ? [{ date: latest.date, createdAt: latest.createdAt, items: itemsByStocktake.get(latest.id) ?? [] }] : [],
      movementsByStore.get(s.id) ?? [],
      minStockFor(s.county)
    );
  }
  return out;
}

export async function getStoreStock(storeId: number, products: ProductDTO[]): Promise<StoreStock> {
  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { county: true } });
  const latest = await prisma.stocktake.findFirst({
    where: { storeId, date: { gte: COUNT_START } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    select: {
      date: true,
      createdAt: true,
      items: { select: { sku: true, shelfQty: true, backStock: true, expired: true, damaged: true } },
    },
  });
  const movements = await prisma.movement.findMany({
    where: { storeId, date: { gte: COUNT_START } },
    select: { sku: true, type: true, qty: true, date: true },
  });
  return computeStoreStock(
    products,
    latest ? [{ date: latest.date, createdAt: latest.createdAt, items: latest.items }] : [],
    movements.map((m) => ({ sku: m.sku ?? "", type: m.type as MovementTypeName, qty: m.qty, date: m.date })),
    minStockFor(store?.county ?? "")
  );
}

/** Figures for the month-end stock control summary (the PDF sent on the 1st and the manager's download). */
export async function getStockSummary(): Promise<StockSummary> {
  const [products, stores] = await Promise.all([getProducts(), getStores()]);
  return buildStockSummary(latestStocktakeDay(), stores, await getAllStoreStock(products));
}

// ---------- Leaderboard & monthly reward ----------

export type LeaderboardEntry = { store: StoreDTO; units: number; value: number };

export async function getLeaderboard(monthKey: string, stores: StoreDTO[], products: ProductDTO[]) {
  const movements = await prisma.movement.findMany({
    where: { type: "SALE", date: { startsWith: monthKey } },
    select: { storeId: true, sku: true, type: true, qty: true, date: true },
  });
  const priceBySku = Object.fromEntries(products.map((p) => [p.sku, p.price]));
  const rows = computeMonthlySalesLeaderboard(
    movements.map((m) => ({ storeId: m.storeId, sku: m.sku ?? "", type: m.type as MovementTypeName, qty: m.qty, date: m.date })),
    priceBySku,
    monthKey
  );
  const byId = new Map(stores.map((s) => [s.id, s]));
  return rows
    .map((r) => ({ store: byId.get(r.storeId)!, units: r.units, value: r.value }))
    .filter((r) => !!r.store) as LeaderboardEntry[];
}

export async function getMonthlyReward(monthKey: string) {
  const row = await prisma.monthlyReward.findUnique({ where: { monthKey } });
  return { monthKey, note: row?.note ?? "", sent: row?.sent ?? false };
}

// ---------- Messages ----------

export type MessageDTO = {
  id: string;
  subject: string;
  body: string;
  audience: "ALL" | "COUNTY" | "TYPE" | "STORE";
  county: string | null;
  storeType: string | null;
  storeId: number | null;
  from: string;
  createdAtLabel: string;
  createdAtIso: string;
};

function toMessageDTO(m: {
  id: string;
  subject: string;
  body: string;
  audience: string;
  county: string | null;
  storeType: string | null;
  storeId: number | null;
  from: string;
  createdAt: Date;
}): MessageDTO {
  return {
    id: m.id,
    subject: m.subject,
    body: m.body,
    audience: m.audience as MessageDTO["audience"],
    county: m.county,
    storeType: m.storeType,
    storeId: m.storeId,
    from: m.from,
    // Rendered server-side so the relative label can't drift between server and client.
    createdAtLabel: timeAgo(m.createdAt),
    createdAtIso: m.createdAt.toISOString(),
  };
}

export async function getAllMessages(): Promise<MessageDTO[]> {
  const rows = await prisma.message.findMany({ orderBy: { createdAt: "desc" } });
  return rows.map(toMessageDTO);
}

export async function getMessagesForStore(store: StoreDTO): Promise<{ messages: MessageDTO[]; recentCount: number }> {
  const rows = await prisma.message.findMany({ orderBy: { createdAt: "desc" } });
  const applicable = rows.filter((m) =>
    messageAppliesToStore(
      { audience: m.audience as MessageDTO["audience"], county: m.county, storeType: m.storeType, storeId: m.storeId },
      store
    )
  );
  const recentCount = applicable.filter((m) => Date.now() - m.createdAt.getTime() < 7 * 86400000).length;
  return { messages: applicable.map(toMessageDTO), recentCount };
}

/**
 * Auto-posts the month-end stocktake reminder once per month, triggered by whoever
 * opens the app first on the last calendar day. Deduped by reminderMonth.
 */
export async function ensureMonthEndReminder(): Promise<void> {
  if (!isLastDayOfMonth()) return;
  const mk = currentMonthKey();
  const existing = await prisma.message.findFirst({ where: { autoReminder: true, reminderMonth: mk } });
  if (existing) return;
  try {
    await prisma.message.create({
      data: {
        subject: "Reminder: submit today's month-end stock count",
        body: "Today is the last day of the month. Please complete your stocktake before the day ends, so next month's order and delivery reflect what's actually on your shelf.",
        audience: "ALL",
        from: "Rubis Head Office (automated)",
        autoReminder: true,
        reminderMonth: mk,
      },
    });
  } catch {
    // A concurrent request won the race — harmless.
  }
}

// ---------- Alerts: latest stocktake with display checks, per store ----------

export type LatestCheckDTO = {
  storeId: number;
  date: string;
  checksPlacement: string | null;
  checksPrices: string | null;
  checksMissing: string | null;
  checksPromotion: string | null;
  checksNotes: string;
  placementPhotoUrl: string | null;
  pricesPhotoUrl: string | null;
  promotionType: string;
  promotionPhotoUrl: string | null;
  competitorBrands: string;
  competitorPhotoUrl: string | null;
  /** Structured 3-brand competitor check; empty for older stocktakes recorded before this existed. */
  competitors: Array<{ brand: string; gram: string; description: string; price: number; photoUrl: string | null }>;
};

/** The single most recent stocktake per store that actually carried display checks. */
export async function getLatestChecksByStore(): Promise<Record<number, LatestCheckDTO>> {
  const rows = await prisma.stocktake.findMany({
    where: { date: { gte: COUNT_START } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    select: {
      storeId: true,
      date: true,
      checksPlacement: true,
      checksPrices: true,
      checksMissing: true,
      checksPromotion: true,
      checksNotes: true,
      placementPhotoUrl: true,
      pricesPhotoUrl: true,
      promotionType: true,
      promotionPhotoUrl: true,
      competitorBrands: true,
      competitorPhotoUrl: true,
      competitorBrand1: true,
      competitorGram1: true,
      competitorDescription1: true,
      competitorPrice1: true,
      competitorPhotoUrl1: true,
      competitorBrand2: true,
      competitorGram2: true,
      competitorDescription2: true,
      competitorPrice2: true,
      competitorPhotoUrl2: true,
      competitorBrand3: true,
      competitorGram3: true,
      competitorDescription3: true,
      competitorPrice3: true,
      competitorPhotoUrl3: true,
    },
  });
  const out: Record<number, LatestCheckDTO> = {};
  const seen = new Set<number>();
  for (const r of rows) {
    // Only the latest stocktake per store counts — matching the original, checks are
    // never aggregated across visits.
    if (seen.has(r.storeId)) continue;
    seen.add(r.storeId);
    if (r.checksPlacement === null && r.checksPrices === null && r.checksMissing === null && r.checksPromotion === null)
      continue;
    const competitors = [
      {
        brand: r.competitorBrand1,
        gram: r.competitorGram1,
        description: r.competitorDescription1,
        price: r.competitorPrice1,
        photoUrl: r.competitorPhotoUrl1,
      },
      {
        brand: r.competitorBrand2,
        gram: r.competitorGram2,
        description: r.competitorDescription2,
        price: r.competitorPrice2,
        photoUrl: r.competitorPhotoUrl2,
      },
      {
        brand: r.competitorBrand3,
        gram: r.competitorGram3,
        description: r.competitorDescription3,
        price: r.competitorPrice3,
        photoUrl: r.competitorPhotoUrl3,
      },
    ]
      .filter((c) => c.brand)
      .map((c) => ({
        brand: c.brand as string,
        gram: c.gram ?? "",
        description: c.description ?? "",
        price: c.price ?? 0,
        photoUrl: c.photoUrl,
      }));
    out[r.storeId] = {
      storeId: r.storeId,
      date: r.date,
      checksPlacement: r.checksPlacement,
      checksPrices: r.checksPrices,
      checksMissing: r.checksMissing,
      checksPromotion: r.checksPromotion,
      checksNotes: r.checksNotes,
      placementPhotoUrl: r.placementPhotoUrl,
      pricesPhotoUrl: r.pricesPhotoUrl,
      promotionType: r.promotionType,
      promotionPhotoUrl: r.promotionPhotoUrl,
      competitorBrands: r.competitorBrands,
      competitorPhotoUrl: r.competitorPhotoUrl,
      competitors,
    };
  }
  return out;
}

export type RecentStocktakeDTO = {
  id: string;
  storeId: number;
  storeName: string;
  merchandiser: string;
  idNumber: string;
  merchandiserPhone: string;
  /// merchandiserPhone if set, otherwise this merchandiser's phone from their most
  /// recent OTHER visit that had one — lets the UI pre-fill instead of asking the
  /// manager to retype/look up a number the app has already seen before.
  suggestedPhone: string;
  kraPin: string;
  date: string;
  visitTime: string;
  signatureUrl: string;
  hasIssue: boolean;
};

export async function getRecentStocktakes(limit = 8): Promise<RecentStocktakeDTO[]> {
  const rows = await prisma.stocktake.findMany({
    where: { date: { gte: COUNT_START } },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: limit,
    select: {
      id: true,
      storeId: true,
      merchandiser: true,
      idNumber: true,
      merchandiserPhone: true,
      kraPin: true,
      date: true,
      visitTime: true,
      signatureUrl: true,
      checksPlacement: true,
      checksPrices: true,
      checksMissing: true,
      store: { select: { name: true } },
    },
  });

  const needPhoneFor = new Set(
    rows.filter((r) => !r.merchandiserPhone.trim()).map((r) => r.merchandiser.trim().toLowerCase())
  );
  const phoneByMerchandiser = new Map<string, string>();
  if (needPhoneFor.size > 0) {
    const phoneRows = await prisma.stocktake.findMany({
      where: { merchandiserPhone: { not: "" } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 200,
      select: { merchandiser: true, merchandiserPhone: true },
    });
    for (const p of phoneRows) {
      const key = p.merchandiser.trim().toLowerCase();
      if (needPhoneFor.has(key) && !phoneByMerchandiser.has(key)) {
        phoneByMerchandiser.set(key, p.merchandiserPhone);
      }
    }
  }

  return rows.map((r) => ({
    id: r.id,
    storeId: r.storeId,
    storeName: r.store.name,
    merchandiser: r.merchandiser,
    idNumber: r.idNumber,
    merchandiserPhone: r.merchandiserPhone,
    suggestedPhone: r.merchandiserPhone || phoneByMerchandiser.get(r.merchandiser.trim().toLowerCase()) || "",
    kraPin: r.kraPin,
    date: r.date,
    visitTime: r.visitTime,
    signatureUrl: r.signatureUrl,
    hasIssue: r.checksPlacement === "No" || r.checksPrices === "No" || r.checksMissing === "Yes",
  }));
}

export async function getCounts() {
  const [stocktakes, movements] = await Promise.all([
    prisma.stocktake.count({ where: { date: { gte: COUNT_START } } }),
    prisma.movement.count({ where: { date: { gte: COUNT_START } } }),
  ]);
  return { stocktakes, movements };
}

export async function getMerchandisers() {
  return prisma.merchandiser.findMany({ orderBy: { createdAt: "asc" } });
}

export type CourierDispatchRow = {
  id: string;
  orderRef: string;
  storeName: string;
  county: string;
  status: string;
  weightKg: number | null;
  feeKES: number | null;
  placedAgo: string;
  hasWaybill: boolean;
  hasEtims: boolean;
  complete: boolean;
};

/**
 * A courier's dispatches, split into what still needs action (not yet delivered,
 * or missing the waybill/eTIMS invoice) vs fully wrapped up. `isNairobi` picks
 * which courier's dispatches to show — matches the county-based routing used
 * everywhere else (courierNameForCounty et al).
 */
export async function getCourierDispatchesForScope(
  isNairobi: boolean
): Promise<{ needsAction: CourierDispatchRow[]; completed: CourierDispatchRow[] }> {
  const dispatches = await prisma.courierDispatch.findMany({
    include: { store: { select: { name: true, county: true } } },
    orderBy: { createdAt: "desc" },
    take: 300,
  });

  const rows: CourierDispatchRow[] = dispatches
    .filter((d) => (d.store.county.trim().toLowerCase() === "nairobi") === isNairobi)
    .map((d) => {
      const weightKg = d.shippingWeightKg != null ? Math.round(d.shippingWeightKg * 100) / 100 : null;
      const hasWaybill = !!d.waybillUrl;
      const hasEtims = !!d.etimsInvoiceUrl;
      return {
        id: d.id,
        orderRef: d.orderRef,
        storeName: d.store.name.trim(),
        county: d.store.county,
        status: d.status,
        weightKg,
        feeKES: weightKg != null ? courierFeeKES(weightKg) : null,
        placedAgo: timeAgo(d.createdAt),
        hasWaybill,
        hasEtims,
        complete: !!d.submittedAt,
      };
    });

  return {
    needsAction: rows.filter((r) => !r.complete),
    completed: rows.filter((r) => r.complete).slice(0, 20),
  };
}

export { todayStr, currentMonthKey };
