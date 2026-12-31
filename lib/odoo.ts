import "server-only";

/**
 * Minimal Odoo JSON-RPC client — no npm dependency needed, Odoo's external API is
 * plain JSON-RPC 2.0 over HTTP. No-ops everywhere when env vars aren't set, so this
 * never blocks an LPO upload if Odoo sync isn't configured yet.
 *
 * Products and customers are static lookups (checked by hand against
 * je-jo-nutbar.odoo.com) rather than a live search on every sync.
 */
/** Rubis orders belong to the Pure Nutritions company in Odoo, not to Je & Jo Nutbar (company 1). */
const PURE_NUTRITIONS_COMPANY_ID = 12;
/** "Rubis Enjoy" price list. Without it Odoo picks the first one of the company, which is Chandarana's. */
const RUBIS_PRICELIST_ID = 28;

/** What a branch pays per pack (KES, before VAT). The Odoo list price isn't the branch price. */
const BRANCH_PRICE_KES = 60;

/** Variants of Peanuts Gourmet "Retail" in Odoo: 60 gr, Branded Bags. */
const SKU_TO_ODOO_PRODUCT_ID: Record<string, number> = {
  "P/CAR/60/01": 17434, // Caramel
  "P/CAR/60/02": 17388, // Chili
  "P/CAR/60/03": 17437, // Coconut
  "P/CAR/60/04": 17389, // Salt
  "P/CAR/60/05": 17435, // Cinnamon
  "P/CAR/60/06": 17436, // Sesame
  "P/CAR/60/07": 17433, // Mint
};

/**
 * Each branch's customer contact in Pure Nutritions, by the app's store id. The ids in
 * Store.odooPartnerId are the old Je & Jo contacts, which can't be used on these orders.
 * A branch that isn't listed (a newly added one) still sends its order by email, only
 * without the Odoo quotation.
 */
const STORE_TO_ODOO_CUSTOMER_ID: Record<number, number> = {
  1: 2849, // Eldama Ravine Codo
  2: 2845, // Chuka Codo
  3: 2853, // Embu Codo
  4: 2927, // Nanyuki Coco
  5: 2843, // Chavakali Codo
  6: 2899, // Litein Codo
  7: 2874, // Karatina Codo
  8: 2851, // Elgon Eldoret Coco
  9: 2880, // Keumbu Codo
  10: 2916, // Migori Codo
  11: 2887, // Kisumu Codo
  12: 2965, // Ukunda Ramisi Coco
  13: 2915, // Meru Forest Codo
  14: 2921, // Mombasa Nyali Codo
  15: 2923, // Mtwapa Codo
  16: 2937, // Nyali Milkway Codo
  17: 2947, // Portreitz Codo
  18: 2814, // Dagoreti Coco
  19: 2817, // Karen Coco
  20: 2820, // Loresho Coco
  21: 2827, // Racecourse Coco
  22: 2836, // Banana Coco
  23: 2841, // Bomas Coco
  24: 2860, // Heile Sailassie Coco
  25: 2861, // Hurlingham Coco
  26: 2862, // Ilmashariani Codo
  27: 2863, // Imara Coco
  28: 2866, // Jogoo Road Coco
  29: 2875, // Kaunda Coco
  30: 2877, // Kenya Cinema Coco
  31: 2878, // Kenyatta Codo
  33: 2889, // Koinange Codo
  34: 2890, // Ktda Coco
  35: 2896, // Lavington Coco
  36: 2896, // Lavington Coco
  37: 2897, // Limuru Road Coco
  38: 2904, // Mai Mahiu Codo
  39: 2905, // Makongeni Coco
  40: 2907, // Makuyu Coco
  41: 2911, // Mausummit Coco
  42: 2913, // Membley Coco
  43: 2930, // Ngong Coco
  44: 2943, // Ojijo Road Coco
  45: 2944, // Pangani Codo
  46: 2948, // Rabai R Codo
  47: 2950, // Rironi Codo
  48: 2951, // Ruiri Junction Coco
  49: 2955, // Sigona Codo
  50: 2959, // Thika Highw Coco
  51: 2960, // Thome Coco
  52: 2962, // Tigoni Coco
  53: 2966, // Un Avenue Codo
  54: 2968, // Viewpoint Coco
  55: 2838, // Barnabus Coco
  56: 2847, // Delamere Coco
  57: 2917, // Milimani Coco
  58: 5943, // Narok Coco, +254 720 876920
  59: 2825, // Narok Coco
  60: 2855, // Enkara Junction Coco
  61: 2928, // Narok Coco
  62: 2906, // Makunga Codo
  63: 2852, // Elgon View Coco
  64: 2816, // Emali Coco
  65: 2823, // Nanyuki High Coco
  66: 2840, // Bellevue Coco
  67: 2873, // Kapsoya Eldoret Codo
  68: 2882, // Kikopey Coco
  69: 2895, // Langata Coco
  70: 2910, // Maua Coco
  71: 2915, // Meru Rd Codo
  72: 2920, // Moi South Lake Coco
  73: 2929, // Ngata Coco
  74: 2956, // Skuta Coco
  75: 2961, // Thompson Coco
  76: 2953, // Shop Bazaar
  77: 2846, // Cinema
  78: 2900, // Lusaka
  79: 2958, // South C
  80: 2891, // Ktda Moi Avenue
  81: 2957, // Somerset
  82: 2813, // Bulbul Coco
  83: 2848, // Eastern Bypass
  84: 2859, // Gikambura Coco
  85: 2867, // Juja
  86: 2883, // Kikuyu Bridge Coco
  87: 2885, // Kimbo
};

function odooConfig() {
  const url = process.env.ODOO_URL;
  const db = process.env.ODOO_DB;
  const username = process.env.ODOO_USERNAME;
  const apiKey = process.env.ODOO_API_KEY;
  if (!url || !db || !username || !apiKey) return null;
  return { url, db, username, apiKey };
}

let cachedUid: number | null = null;

async function jsonRpc<T>(url: string, service: string, method: string, args: unknown[]): Promise<T> {
  const res = await fetch(`${url}/jsonrpc`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service, method, args }, id: Date.now() }),
  });
  const json = (await res.json()) as { result?: T; error?: { message?: string; data?: { message?: string } } };
  if (json.error) throw new Error(json.error.data?.message || json.error.message || "Odoo RPC error");
  return json.result as T;
}

async function authenticate(): Promise<{ url: string; db: string; uid: number; apiKey: string } | null> {
  const cfg = odooConfig();
  if (!cfg) return null;
  if (cachedUid === null) {
    cachedUid = await jsonRpc<number>(cfg.url, "common", "authenticate", [cfg.db, cfg.username, cfg.apiKey, {}]);
  }
  return { url: cfg.url, db: cfg.db, uid: cachedUid, apiKey: cfg.apiKey };
}

const MERCHANDISER_VISIT_FEE_KES = 300;

/**
 * Fixed values copied from a real hr.expense record the user created by hand in
 * Odoo as a template (id 738, "Visiting Rubis Stores Merchandiser") — same
 * employee/account/vendor/payment method on every visit; only name/date change.
 */
const MERCHANDISER_EXPENSE_TEMPLATE = {
  employeeId: 1, // Joan Gracious Omondi
  productId: 77, // [EXP_GEN] EXPENSES
  accountId: 112, // 510100 Marketing
  vendorId: 288, // Innocent Morara
  journalId: 27, // MPESA SAFARICOM  4116561
  paymentMethodLineId: 55, // Manual Payment (MPESA SAFARICOM  4116561)
};

/**
 * Creates a draft expense in Odoo for a merchandiser's visit (fixed KES 300 fee),
 * mirroring the hand-made template expense. Returns null (never throws) whenever
 * Odoo sync isn't configured — a stocktake submission must never fail because of
 * this, it's a bonus record for accounting.
 */
export async function createMerchandiserVisitExpense(input: {
  branchName: string;
  merchandiser: string;
  date: string;
}): Promise<{ id: number; name: string } | null> {
  try {
    const auth = await authenticate();
    if (!auth) return null;

    const name = `Visiting ${input.branchName.trim()} — ${input.merchandiser}`;

    const id = await jsonRpc<number>(auth.url, "object", "execute_kw", [
      auth.db,
      auth.uid,
      auth.apiKey,
      "hr.expense",
      "create",
      [
        {
          name,
          date: input.date,
          employee_id: MERCHANDISER_EXPENSE_TEMPLATE.employeeId,
          product_id: MERCHANDISER_EXPENSE_TEMPLATE.productId,
          quantity: 1,
          price_unit: MERCHANDISER_VISIT_FEE_KES,
          // price_unit alone is silently recomputed back to 0 by Odoo (it derives
          // from the product's cost); total_amount_currency is the field that
          // actually has to be set for the amount to stick — confirmed by hand
          // against the live instance before shipping this.
          total_amount_currency: MERCHANDISER_VISIT_FEE_KES,
          payment_mode: "company_account",
          journal_id: MERCHANDISER_EXPENSE_TEMPLATE.journalId,
          payment_method_line_id: MERCHANDISER_EXPENSE_TEMPLATE.paymentMethodLineId,
          vendor_id: MERCHANDISER_EXPENSE_TEMPLATE.vendorId,
          account_id: MERCHANDISER_EXPENSE_TEMPLATE.accountId,
        },
      ],
    ]);

    const [expense] = await jsonRpc<Array<{ name: string }>>(auth.url, "object", "execute_kw", [
      auth.db,
      auth.uid,
      auth.apiKey,
      "hr.expense",
      "read",
      [[id], ["name"]],
    ]);

    return { id, name: expense?.name || name };
  } catch {
    return null;
  }
}

/**
 * Fixed values copied from a real hr.expense record the user created by hand in
 * Odoo as a template (id 198, "Courier Service") — same employee/account/payment
 * method every time; only vendor (depends on which courier), amount, and
 * name/date change.
 */
const COURIER_EXPENSE_TEMPLATE = {
  employeeId: 1, // Joan Gracious Omondi
  productId: 77, // [EXP_GEN] EXPENSES
  accountId: 117, // 510600 SHIPPING COURIER
  journalId: 14, // EQUITY BANK  0020285874495
  paymentMethodLineId: 5, // Manual Payment (EQUITY BANK  0020285874495)
  // Vincent Kamau Mania's own Odoo contact for Nairobi deliveries; the template's
  // original vendor (UFANISI COURIER SERVICES) is reused for CMB Bridge Logistics,
  // which doesn't have an Odoo contact of its own yet.
  nairobiVendorId: 907,
  defaultVendorId: 363,
};

/**
 * Creates a draft expense in Odoo for a courier's delivery fee, mirroring the
 * hand-made "Courier Service" template. Returns null (never throws) whenever
 * Odoo sync isn't configured — a courier's document upload must never fail
 * because of this, it's a bonus record for accounting.
 */
export async function createCourierExpense(input: {
  storeName: string;
  orderRef: string;
  feeKES: number;
  date: string;
  isNairobi: boolean;
}): Promise<{ id: number; name: string } | null> {
  try {
    const auth = await authenticate();
    if (!auth) return null;

    const name = `Courier delivery — ${input.storeName.trim()} — ${input.orderRef}`;
    const vendorId = input.isNairobi ? COURIER_EXPENSE_TEMPLATE.nairobiVendorId : COURIER_EXPENSE_TEMPLATE.defaultVendorId;

    const id = await jsonRpc<number>(auth.url, "object", "execute_kw", [
      auth.db,
      auth.uid,
      auth.apiKey,
      "hr.expense",
      "create",
      [
        {
          name,
          date: input.date,
          employee_id: COURIER_EXPENSE_TEMPLATE.employeeId,
          product_id: COURIER_EXPENSE_TEMPLATE.productId,
          quantity: 1,
          price_unit: input.feeKES,
          // Same quirk as the merchandiser expense: price_unit alone gets silently
          // recomputed back to 0 by Odoo, total_amount_currency is what sticks.
          total_amount_currency: input.feeKES,
          payment_mode: "company_account",
          journal_id: COURIER_EXPENSE_TEMPLATE.journalId,
          payment_method_line_id: COURIER_EXPENSE_TEMPLATE.paymentMethodLineId,
          vendor_id: vendorId,
          account_id: COURIER_EXPENSE_TEMPLATE.accountId,
        },
      ],
    ]);

    const [expense] = await jsonRpc<Array<{ name: string }>>(auth.url, "object", "execute_kw", [
      auth.db,
      auth.uid,
      auth.apiKey,
      "hr.expense",
      "read",
      [[id], ["name"]],
    ]);

    return { id, name: expense?.name || name };
  } catch {
    return null;
  }
}

function orderLinesFor(items: Array<{ sku: string; reorder: number }>) {
  return items
    .filter((i) => i.reorder > 0 && SKU_TO_ODOO_PRODUCT_ID[i.sku])
    .map((i) => [
      0,
      0,
      {
        product_id: SKU_TO_ODOO_PRODUCT_ID[i.sku],
        product_uom_qty: i.reorder,
        price_unit: BRANCH_PRICE_KES,
      },
    ]);
}

/**
 * Puts new quantities on a quotation that already exists. "locked" when it has been confirmed
 * in Odoo (left as it is), "gone" when it was cancelled or deleted, "failed" when Odoo could
 * not be reached. Never throws.
 */
export async function setDraftSalesOrderLines(
  saleOrderId: number,
  items: Array<{ sku: string; reorder: number }>
): Promise<"updated" | "locked" | "gone" | "failed"> {
  try {
    const auth = await authenticate();
    if (!auth) return "failed";
    const call = <T>(method: string, args: unknown[], kwargs: object = {}) =>
      jsonRpc<T>(auth.url, "object", "execute_kw", [auth.db, auth.uid, auth.apiKey, "sale.order", method, args, kwargs]);
    const context = { allowed_company_ids: [PURE_NUTRITIONS_COMPANY_ID] };

    const [order] = await call<Array<{ state: string }>>("search_read", [[["id", "=", saleOrderId]]], {
      fields: ["state"],
      context,
    });
    if (!order || order.state === "cancel") return "gone";
    if (order.state !== "draft" && order.state !== "sent") return "locked";

    const lines = orderLinesFor(items);
    // [5] removes the old lines; never leave a quotation empty.
    if (lines.length > 0) {
      await call("write", [[saleOrderId], { order_line: [[5, 0, 0], ...lines] }], { context });
    }
    return "updated";
  } catch (e) {
    console.error("setDraftSalesOrderLines failed:", e instanceof Error ? e.message : e);
    return "failed";
  }
}

/**
 * Creates a draft Sales Order in Odoo for a branch's current reorder — one line per
 * product with an actual reorder quantity, in the Pure Nutritions company. Returns null
 * (never throws) whenever Odoo sync isn't configured, the branch has no customer there, or there's
 * nothing to order; the LPO upload itself must never fail because of this.
 */
export async function createDraftSalesOrder(
  storeId: number,
  items: Array<{ sku: string; reorder: number }>
): Promise<{ id: number; name: string } | null> {
  const customerId = STORE_TO_ODOO_CUSTOMER_ID[storeId];
  if (!customerId) return null;
  try {
    const auth = await authenticate();
    if (!auth) return null;

    const orderLines = orderLinesFor(items);
    if (orderLines.length === 0) return null;

    const id = await jsonRpc<number>(auth.url, "object", "execute_kw", [
      auth.db,
      auth.uid,
      auth.apiKey,
      "sale.order",
      "create",
      [
        {
          company_id: PURE_NUTRITIONS_COMPANY_ID,
          partner_id: customerId,
          pricelist_id: RUBIS_PRICELIST_ID,
          order_line: orderLines,
        },
      ],
      // Makes Odoo take the VAT, warehouse and order number from Pure Nutritions too.
      { context: { allowed_company_ids: [PURE_NUTRITIONS_COMPANY_ID] } },
    ]);

    const [order] = await jsonRpc<Array<{ name: string }>>(auth.url, "object", "execute_kw", [
      auth.db,
      auth.uid,
      auth.apiKey,
      "sale.order",
      "read",
      [[id], ["name"]],
    ]);

    return { id, name: order?.name || `#${id}` };
  } catch (e) {
    // Odoo sync is a bonus, not part of the upload contract — never throw.
    console.error("createDraftSalesOrder failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * Reads Odoo's computed "Shipping Weight" (kg) off a Sales Order, shown to the
 * courier instead of per-product quantities. Returns null (never throws) whenever
 * Odoo sync isn't configured or the field isn't set.
 */
export async function getSaleOrderShippingWeight(saleOrderId: number): Promise<number | null> {
  try {
    const auth = await authenticate();
    if (!auth) return null;

    const [order] = await jsonRpc<Array<{ shipping_weight?: number }>>(auth.url, "object", "execute_kw", [
      auth.db,
      auth.uid,
      auth.apiKey,
      "sale.order",
      "read",
      [[saleOrderId], ["shipping_weight"]],
    ]);

    return typeof order?.shipping_weight === "number" ? order.shipping_weight : null;
  } catch {
    return null;
  }
}

function mimetypeFor(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase();
  if (ext === "pdf") return "application/pdf";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  return "image/jpeg";
}

/**
 * Low-level: uploads a file buffer as an ir.attachment on any Odoo record. Returns
 * false (never throws) whenever Odoo sync isn't configured or anything goes wrong —
 * an attachment is always a bonus, never part of the calling action's contract.
 */
async function attachBufferToOdoo(
  model: string,
  resId: number,
  buffer: Buffer,
  filename: string,
  mimetype: string
): Promise<boolean> {
  try {
    const auth = await authenticate();
    if (!auth) return false;

    await jsonRpc<number>(auth.url, "object", "execute_kw", [
      auth.db,
      auth.uid,
      auth.apiKey,
      "ir.attachment",
      "create",
      [
        {
          name: filename,
          datas: buffer.toString("base64"),
          res_model: model,
          res_id: resId,
          mimetype,
        },
      ],
    ]);

    return true;
  } catch {
    return false;
  }
}

/**
 * Attaches a file (e.g. a delivery note) to an existing Sales Order in Odoo, so proof
 * of delivery lives right on the order it fulfils. Fetches the file from its own
 * public URL (Vercel Blob) and uploads it as an ir.attachment. Returns false whenever
 * the URL isn't publicly fetchable (local dev) or anything else goes wrong.
 */
export async function attachFileToSaleOrder(saleOrderId: number, fileUrl: string, filename: string): Promise<boolean> {
  try {
    if (!/^https?:\/\//i.test(fileUrl)) return false;
    const res = await fetch(fileUrl);
    if (!res.ok) return false;
    const buffer = Buffer.from(await res.arrayBuffer());
    return attachBufferToOdoo("sale.order", saleOrderId, buffer, filename, mimetypeFor(filename));
  } catch {
    return false;
  }
}

/**
 * Attaches the stocktake summary PDF to the merchandiser visit expense created for
 * it, so the receipt for the KES 300 fee sits right alongside the visit record it's
 * for — no manual upload needed.
 */
export async function attachPdfToExpense(expenseId: number, pdfBuffer: Buffer, filename: string): Promise<boolean> {
  return attachBufferToOdoo("hr.expense", expenseId, pdfBuffer, filename, "application/pdf");
}

/**
 * Attaches a file (e.g. the merchandiser's own KRA eTIMS invoice for their visit
 * fee) to their visit expense in Odoo. Same fetch-from-URL pattern as
 * attachFileToSaleOrder. Returns false whenever the URL isn't publicly fetchable
 * (local dev) or anything else goes wrong.
 */
export async function attachFileToExpense(expenseId: number, fileUrl: string, filename: string): Promise<boolean> {
  try {
    if (!/^https?:\/\//i.test(fileUrl)) return false;
    const res = await fetch(fileUrl);
    if (!res.ok) return false;
    const buffer = Buffer.from(await res.arrayBuffer());
    return attachBufferToOdoo("hr.expense", expenseId, buffer, filename, mimetypeFor(filename));
  } catch {
    return false;
  }
}

/**
 * Attaches an order summary PDF to a Sales Order's paperclip icon in Odoo — same
 * idea as attachPdfToExpense, for the order placed directly from the reorder list.
 */
export async function attachPdfToSaleOrder(saleOrderId: number, pdfBuffer: Buffer, filename: string): Promise<boolean> {
  return attachBufferToOdoo("sale.order", saleOrderId, pdfBuffer, filename, "application/pdf");
}

/**
 * Writes the delivery note nr / invoice nr onto a Sales Order's Customer Reference
 * field, so the order carries the same numbers as the physical paperwork attached to
 * it. Returns false (never throws) whenever Odoo sync isn't configured or fails.
 */
export async function setSaleOrderReference(saleOrderId: number, reference: string): Promise<boolean> {
  try {
    const auth = await authenticate();
    if (!auth) return false;

    await jsonRpc<boolean>(auth.url, "object", "execute_kw", [
      auth.db,
      auth.uid,
      auth.apiKey,
      "sale.order",
      "write",
      [[saleOrderId], { client_order_ref: reference }],
    ]);

    return true;
  } catch {
    return false;
  }
}

/**
 * Posts a chatter note onto a Sales Order containing a clickable link — used for
 * the "Notify [courier] via WhatsApp" link, so it can be tapped straight from
 * Odoo's own order view instead of only from the app. `htmlBody` is rendered as
 * HTML in the chatter, same as any other Odoo log note. Returns false (never
 * throws) whenever Odoo sync isn't configured or fails.
 *
 * Creates the mail.message directly (not via sale.order's message_post()) — Odoo's
 * message_post(), reached through the external execute_kw RPC path this app uses,
 * defensively HTML-escapes the body regardless of message_type/subtype (a stored-XSS
 * guard against untrusted external callers). Confirmed live: escaped when sent via
 * message_post from this exact RPC path, rendered correctly when the mail.message
 * row is created directly instead — same res_model/res_id linkage is all Odoo's
 * chatter widget needs to display it, so a direct create() shows up identically.
 */
export async function postSaleOrderMessage(saleOrderId: number, htmlBody: string): Promise<boolean> {
  try {
    const auth = await authenticate();
    if (!auth) return false;

    await jsonRpc<number>(auth.url, "object", "execute_kw", [
      auth.db,
      auth.uid,
      auth.apiKey,
      "mail.message",
      "create",
      [
        {
          model: "sale.order",
          res_id: saleOrderId,
          body: htmlBody,
          message_type: "comment",
          subtype_id: 2, // mail.mt_note "Note" — same subtype the UI's "Log note" button uses
        },
      ],
    ]);

    return true;
  } catch {
    return false;
  }
}
