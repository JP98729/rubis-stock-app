"use client";

import { useState } from "react";
import { AlertTriangle, Bell, CheckCircle2, ClipboardList, MessageCircle, Package, PenTool, Send, Trophy, Truck } from "lucide-react";
import { AMBER, GREEN, GREEN_DARK, RANGES, RANGE_COLORS, RANGE_TINT, RUBIS_LOGO, canOrder, isOutOfStock, COLLECT_TITLE, packLine, type PackToCollect } from "@/lib/brand";
import { ORDER_NOT_CONFIRMED, fmtKES, sendFailed, signingDate } from "@/lib/utils";
import { Badge, ProductThumb, RangeName, QtyStepper } from "../ui";
import { ToastView, useToast } from "../toast";
import { DeliveryBanner, DeliveryCalendar } from "../delivery";
import { TopBranchSpotlight, type SpotlightRow } from "../spotlight";
import { StocktakeForm } from "../stocktake-form";
import { MovementForm } from "../movement-form";
import { BranchContactEditor, ManagerPhotoUploader } from "./contact-editor";
import { LpoUploader } from "./lpo-uploader";
import { SignaturePad } from "../signature-pad";
import { logout } from "@/app/actions/auth";
import { placeManualOrder } from "@/app/actions/branch";
import type { LpoDocumentDTO, MessageDTO, ProductDTO, StoreDTO } from "@/lib/queries";
import type { StockRow } from "@/lib/stock";

type Tab = "overview" | "stocktake" | "movement" | "messages" | "delivery";

export function BranchManagerView({
  store,
  products,
  today,
  orderItems,
  outOfStockItems,
  hasStocktake,
  lpo,
  toCollect,
  needsMonthEndCount,
  approvalStatus,
  leaderboard,
  myRank,
  monthKey,
  monthLabelText,
  reward,
  messages,
  recentCount,
  audienceLabels,
  lpoDocuments,
}: {
  store: StoreDTO;
  products: ProductDTO[];
  today: string;
  orderItems: StockRow[];
  /** Shown in the order list as "Out of stock"; never part of an order. */
  outOfStockItems: StockRow[];
  hasStocktake: boolean;
  /** Which stock count the LPO belongs to, and whether it has already been sent. */
  lpo: { countKey: string; sentRef: string | null; openRef: string | null };
  /** Expired/damaged packs the courier takes back with the next delivery. */
  toCollect: PackToCollect[];
  needsMonthEndCount: boolean;
  approvalStatus: string;
  leaderboard: SpotlightRow[];
  myRank: number;
  monthKey: string;
  monthLabelText: string;
  reward: { note: string; sent: boolean };
  messages: MessageDTO[];
  recentCount: number;
  audienceLabels: Record<string, string>;
  lpoDocuments: LpoDocumentDTO[];
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const { toast, showToast } = useToast();
  const isLeading = myRank === 0;
  const [orderBusy, setOrderBusy] = useState(false);
  const [orderError, setOrderError] = useState("");
  const [orderConfirmed, setOrderConfirmed] = useState(false);
  // The LPO is filled in by the system: each box starts at what's missing after the
  // latest stock count, and the manager can still change it before signing. Typed
  // changes and the "already sent" lock both belong to that one count.
  const [edits, setEdits] = useState<{ key: string; qty: Record<string, number> }>({ key: lpo.countKey, qty: {} });
  const typed = edits.key === lpo.countKey ? edits.qty : {};
  const lpoReady = hasStocktake && !lpo.sentRef;
  const orderQty: Record<string, number> = Object.fromEntries(
    orderItems
      .filter(canOrder)
      .map((r) => [r.sku, typed[r.sku] ?? (lpoReady && r.stocktakeDate ? r.reorder : 0)])
  );
  const lpoUnits = Object.values(orderQty).reduce((sum, n) => sum + n, 0);
  // Once a manager uses one order method, hide the other — placing an order both
  // ways would send Pure Nutrition two orders for the same reorder. Session-only:
  // resets on reload, matching what was asked for (not a persisted lock).
  const [used, setUsed] = useState<{ key: string; method: "order" | "lpo" } | null>(null);
  const orderMethodUsed = used?.key === lpo.countKey ? used.method : null;
  const setOrderMethodUsed = (method: "order" | "lpo") => setUsed({ key: lpo.countKey, method });
  const [orderSignature, setOrderSignature] = useState<string | null>(null);
  const [orderName, setOrderName] = useState(store.managerName || "");
  const [orderFunction, setOrderFunction] = useState("");
  const [orderEmail, setOrderEmail] = useState("");

  // The signature box comes back empty after leaving the tab, so forget the old one.
  function goTab(next: Tab) {
    if (next !== tab) setOrderSignature(null);
    setTab(next);
  }

  async function handlePlaceOrder() {
    if (!orderName.trim()) {
      setOrderError("Please enter your name before placing the order.");
      return;
    }
    if (!orderFunction.trim()) {
      setOrderError("Please select your function before placing the order.");
      return;
    }
    if (!store.email && (!orderEmail.trim() || !orderEmail.includes("@"))) {
      setOrderError("Please enter your email before placing the order.");
      return;
    }
    if (!orderSignature) {
      setOrderError("Please sign before placing the order.");
      return;
    }
    setOrderBusy(true);
    setOrderError("");
    const result = await placeManualOrder(orderQty, orderName.trim(), orderFunction.trim(), orderSignature, orderEmail.trim())
      .catch(sendFailed(ORDER_NOT_CONFIRMED));
    if (result.ok) {
      setOrderConfirmed(true);
      setOrderMethodUsed("order");
      setTimeout(() => setOrderConfirmed(false), 5000);
      showToast(`Order sent to Pure Nutrition — ${result.itemCount} product${result.itemCount === 1 ? "" : "s"}.`);
    } else {
      setOrderError(result.error);
    }
    setOrderBusy(false);
  }

  // Shown under the button, so a manager can see why it is still grey.
  const orderMissing = [
    lpoUnits === 0 && "number of packs",
    !orderName.trim() && "your name",
    !orderFunction.trim() && "your function",
    !store.email && !orderEmail.includes("@") && "your email",
    !orderSignature && "your signature",
  ].filter((m): m is string => !!m);
  const orderBlocked = orderBusy || orderMethodUsed === "order" || orderMissing.length > 0;

  const tabs: Array<{ key: Tab; label: string; icon: typeof ClipboardList; badge?: number }> = [
    { key: "overview", label: "Orders", icon: ClipboardList },
    { key: "stocktake", label: "Stocktake", icon: Package },
    { key: "movement", label: "Movement", icon: Truck },
    { key: "messages", label: "Messages", icon: MessageCircle, badge: recentCount },
    { key: "delivery", label: "Delivery", icon: Bell },
  ];

  return (
    <div className="max-w-md mx-auto pb-24">
      <ToastView toast={toast} />
      <div className="px-4 pt-4">
        <div className="flex items-center gap-2 mb-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={RUBIS_LOGO} alt="Rubis" className="h-8 w-auto" />
          <div>
            <div className="font-bold text-sm leading-none">Rubis Enjoy</div>
            <div className="text-[11px] text-gray-400 leading-none mt-0.5">Branch Manager</div>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-200 p-4 flex items-center justify-between mb-3">
          <div className="flex-1 min-w-0">
            <div className="font-bold text-sm">{store.name.trim()}</div>
            <div className="text-xs text-gray-400 mt-0.5">
              {store.county} · {store.type} · code {store.code}
            </div>
            <BranchContactEditor
              phone={store.phone}
              email={store.email}
              address={store.address}
              county={store.county}
              zipCode={store.zipCode}
              onSaved={showToast}
            />
          </div>
          <form action={logout}>
            <button
              type="submit"
              className="text-xs font-semibold text-gray-400 border border-gray-200 rounded-lg px-2.5 py-1.5 shrink-0"
            >
              Log out
            </button>
          </form>
        </div>
        <div className="mb-3">
          <ManagerPhotoUploader photoUrl={store.managerPhotoUrl} name={store.managerName} onSaved={showToast} />
        </div>
        <DeliveryBanner today={today} />
        {myRank >= 0 && (
          <div
            className="rounded-xl px-4 py-2.5 flex items-center justify-between text-sm mt-3"
            style={isLeading ? { background: "#FFF9EC", border: "1px solid #F5D98A" } : { background: "#F3F4F6" }}
          >
            <span className="font-semibold flex items-center gap-1.5" style={{ color: isLeading ? "#B8860B" : "#4b5563" }}>
              {isLeading && <Trophy size={14} />}{" "}
              {isLeading ? "You're #1 in sales this month!" : `#${myRank + 1} in sales this month`}
            </span>
            <span className="text-xs text-gray-500">
              {leaderboard[myRank].units} units · {fmtKES(leaderboard[myRank].value)}
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1.5 px-4 pt-3">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => goTab(t.key)}
            className={`relative flex items-center justify-center gap-1.5 px-2 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
              tab === t.key ? "text-white" : "bg-white text-gray-500 border border-gray-200"
            }`}
            style={tab === t.key ? { background: GREEN } : {}}
          >
            <t.icon size={14} /> {t.label}
            {!!t.badge && (
              <span className="absolute -top-1.5 -right-1.5 bg-red-500 text-white text-[9px] font-bold rounded-full w-4 h-4 flex items-center justify-center">
                {t.badge}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="px-4 pt-3">
        {tab === "overview" && (
          <div className="flex flex-col gap-4">
            {needsMonthEndCount && (
              <button
                onClick={() => goTab("stocktake")}
                className="rounded-xl px-4 py-3 flex items-center gap-3 text-left"
                style={{ background: "#FEF6F5", border: "1px solid #F5C4BE" }}
              >
                <AlertTriangle size={20} style={{ color: "#C0392B" }} className="shrink-0" />
                <div>
                  <div className="text-sm font-semibold" style={{ color: "#C0392B" }}>
                    Today is the last day of the month
                  </div>
                  <div className="text-xs text-gray-600 mt-0.5">
                    Submit your stock count today — tap here to start your stocktake.
                  </div>
                </div>
              </button>
            )}
            <TopBranchSpotlight
              leaderboard={leaderboard}
              monthKey={monthKey}
              monthLabelText={monthLabelText}
              reward={reward}
              highlightStoreId={store.id}
            />
            <div className="text-sm font-bold text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3">
              Classic Range is not available anymore — HQ working on new design bags.
            </div>
            {toCollect.length > 0 && (
              <div className="text-sm text-gray-700 bg-red-50 border border-red-100 rounded-xl px-4 py-3">
                <div className="font-bold text-red-600 mb-1">{COLLECT_TITLE}</div>
                {toCollect.map((p, i) => (
                  <div key={i}>{packLine(p)}</div>
                ))}
              </div>
            )}
            <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-100 flex items-center justify-between">
                <span className="font-semibold text-sm">
                  {lpo.sentRef ? "LPO sent" : lpoReady && lpoUnits > 0 ? "Your LPO is ready" : "Reorder needed"}
                </span>
                <Badge color={approvalStatus === "approved" ? GREEN_DARK : AMBER}>
                  {approvalStatus === "approved" ? "Approved" : "Pending approval"}
                </Badge>
              </div>
              {lpo.sentRef ? (
                <div className="px-4 py-3 text-xs bg-gray-50 border-b border-gray-100 text-gray-600">
                  LPO {lpo.sentRef} was already sent for your last stock count. Do a new stock count to make the
                  next one.
                </div>
              ) : lpoReady && lpoUnits > 0 ? (
                <div className="px-4 py-3 text-xs border-b border-gray-100" style={{ background: "#F3F6E8", color: GREEN_DARK }}>
                  Filled in from your last stock count. Check the numbers, sign below and send.
                </div>
              ) : null}
              {lpo.openRef && (
                <div className="px-4 py-3 text-xs text-amber-700 bg-amber-50 border-b border-amber-100">
                  Order {lpo.openRef} has not been marked as delivered yet. Check before you order the same products
                  again.
                </div>
              )}
              {orderItems.length === 0 ? (
                <div className="text-sm text-gray-400 py-8 text-center">
                  No reorder needed right now — you&apos;re fully stocked.
                </div>
              ) : (
                <div>
                  {RANGES.map((range) => {
                    const rangeItems = [...orderItems, ...outOfStockItems].filter((r) => r.range === range);
                    if (rangeItems.length === 0) return null;
                    const rc = RANGE_COLORS[range];
                    return (
                      <div key={range}>
                        <div
                          className="px-4 py-1.5 text-[11px] font-bold uppercase tracking-wide"
                          style={{ background: RANGE_TINT[range], color: rc }}
                        >
                          <RangeName range={range} />
                        </div>
                        <div className="divide-y divide-gray-50">
                          {rangeItems.map((r) => (
                            <div key={r.sku} className="px-4 py-2.5 flex items-center gap-3 text-sm">
                              <ProductThumb product={r} size={28} />
                              <div className="flex-1">
                                <div className="font-medium">{r.flavour}</div>
                                <div className="text-[11px] text-gray-400">
                                  {r.sku} · on hand {r.current}
                                </div>
                              </div>
                              {!canOrder(r) || r.unavailable ? (
                                <span className="text-[11px] font-semibold text-red-500 text-right w-20">
                                  {isOutOfStock(r) ? "Out of stock" : "Not available to order"}
                                </span>
                              ) : (
                                <QtyStepper
                                  value={orderQty[r.sku] ?? 0}
                                  onChange={(qty) => setEdits({ key: lpo.countKey, qty: { ...typed, [r.sku]: qty } })}
                                  label={r.flavour}
                                  color={AMBER}
                                />
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {!hasStocktake && (
                <div className="px-4 py-3 text-xs text-amber-700 bg-amber-50 border-t border-amber-100">
                  No stocktake submitted yet for your branch — do one under the Stocktake tab so your order summary
                  reflects real numbers.
                </div>
              )}
            </div>
            {orderItems.length > 0 && orderMethodUsed !== "lpo" && (
              <div className="flex flex-col gap-2">
                <div className="bg-white rounded-xl border border-gray-200 p-4">
                  <div className="text-sm font-semibold mb-1 flex items-center gap-1.5">
                    <PenTool size={14} /> Sign to confirm
                  </div>
                  <div className="text-[11px] text-gray-400 mb-2">I confirm this order is accurate.</div>
                  <label className="text-[11px] text-gray-500 font-semibold">Your name</label>
                  <input
                    type="text"
                    value={orderName}
                    onChange={(e) => setOrderName(e.target.value)}
                    placeholder="Type your full name"
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm mt-1 mb-3"
                  />
                  <label className="text-[11px] text-gray-500 font-semibold">Your function</label>
                  <select
                    value={orderFunction}
                    onChange={(e) => setOrderFunction(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm mt-1 mb-3 bg-white"
                  >
                    <option value="">Select your function</option>
                    <option value="Branch manager">Branch manager</option>
                    <option value="Sales person">Sales person</option>
                    <option value="Supervisor">Supervisor</option>
                  </select>
                  {!store.email && (
                    <>
                      <label className="text-[11px] text-gray-500 font-semibold">Your email</label>
                      <input
                        type="email"
                        value={orderEmail}
                        onChange={(e) => setOrderEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm mt-1 mb-3"
                      />
                      <div className="text-[11px] text-gray-400 -mt-2 mb-3">
                        So we can send you a copy of every order you place.
                      </div>
                    </>
                  )}
                  <label className="text-[11px] text-gray-500 font-semibold">Date</label>
                  <input
                    type="text"
                    readOnly
                    value={signingDate()}
                    className="w-full border border-gray-200 bg-gray-50 rounded-lg px-3 py-2 text-sm mt-1 mb-3"
                  />
                  <SignaturePad onChange={setOrderSignature} />
                  {!orderSignature && (
                    <div className="text-[11px] text-amber-600 mt-1">Signature required before placing the order.</div>
                  )}
                </div>
                <button
                  onClick={handlePlaceOrder}
                  disabled={orderBlocked}
                  className="w-full flex items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-bold text-white"
                  style={{ background: orderBlocked ? "#9CA3AF" : GREEN }}
                >
                  <Send size={16} /> {orderBusy ? "Sending…" : "Sign & Send LPO"}
                </button>
                {!orderBusy && orderMethodUsed !== "order" && orderMissing.length > 0 && (
                  <div className="text-xs font-semibold text-amber-700 text-center">
                    Still needed: {orderMissing.join(", ")}
                  </div>
                )}
                {orderError && <div className="text-xs text-red-600">{orderError}</div>}
                {orderConfirmed && (
                  <div
                    className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold"
                    style={{ background: "#F3F6E8", color: GREEN_DARK }}
                  >
                    <CheckCircle2 size={16} className="shrink-0" />
                    LPO sent to Pure Nutrition!
                  </div>
                )}
                {orderMethodUsed !== "order" && (
                  <div className="text-center text-[11px] text-gray-400">— or upload your own signed LPO below —</div>
                )}
              </div>
            )}
            {orderMethodUsed !== "order" && (
              <LpoUploader
                documents={lpoDocuments}
                onSaved={showToast}
                onUploaded={() => setOrderMethodUsed("lpo")}
              />
            )}
          </div>
        )}
        {tab === "stocktake" && (
          <StocktakeForm
            store={store}
            products={products}
            today={today}
            embedded
            onBack={() => setTab("overview")}
            onSaved={showToast}
          />
        )}
        {tab === "movement" && (
          <MovementForm
            store={store}
            products={products}
            today={today}
            embedded
            onBack={() => setTab("overview")}
            onSaved={showToast}
          />
        )}
        {tab === "messages" && (
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-100 font-semibold text-sm flex items-center gap-1.5">
              <MessageCircle size={15} /> Messages from Rubis Head Office
            </div>
            {messages.length === 0 ? (
              <div className="text-sm text-gray-400 py-8 text-center">No messages yet.</div>
            ) : (
              <div className="divide-y divide-gray-50">
                {messages.map((m) => (
                  <div key={m.id} className="px-4 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-medium text-sm">{m.subject}</div>
                      <span className="text-[10px] text-gray-400 whitespace-nowrap">{m.createdAtLabel}</span>
                    </div>
                    <div className="text-xs text-gray-400 mt-0.5">{audienceLabels[m.id]}</div>
                    <div className="text-sm text-gray-600 mt-1.5 whitespace-pre-wrap">{m.body}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {tab === "delivery" && <DeliveryCalendar today={today} county={store.county} />}
      </div>
    </div>
  );
}
