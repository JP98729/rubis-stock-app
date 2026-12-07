"use client";

import { useState } from "react";
import { ArrowLeft, CheckCircle2, ChevronDown, CreditCard, MapPin, PenTool, Phone, Store as StoreIcon } from "lucide-react";
import { AMBER, GREEN, GREEN_DARK, RANGES, RANGE_COLORS, RANGE_TINT } from "@/lib/brand";
import { Badge, NumField, YesNoQuestion, RangeName } from "./ui";
import { PlacementPhotoCapture, ProductPhotoPicker } from "./photo";
import { SignaturePad } from "./signature-pad";
import { submitStocktake, type StocktakeItemInput } from "@/app/actions/stocktake";
import type { ProductDTO } from "@/lib/queries";

type ItemState = {
  shelfQty: number;
  backStock: number;
  expired: number;
  damaged: number;
  batchCode: string;
  photoUrl: string | null;
};

export function StocktakeForm({
  store,
  products,
  today,
  embedded,
  defaultName,
  defaultKraPin,
  defaultPhone,
  managerPhotoUrl,
  managerName,
  managerPhone,
  onBack,
  onDone,
  onSaved,
}: {
  store: { id: number; name: string; county: string; type: string };
  products: ProductDTO[];
  today: string;
  embedded?: boolean;
  defaultName?: string;
  defaultKraPin?: string;
  defaultPhone?: string;
  managerPhotoUrl?: string | null;
  managerName?: string | null;
  managerPhone?: string | null;
  onBack: () => void;
  /** Called from the post-submit confirmation screen — defaults to onBack if not given. */
  onDone?: () => void;
  onSaved: (msg: string) => void;
}) {
  const [merchandiser, setMerchandiser] = useState(defaultName || "");
  const [idNumber, setIdNumber] = useState("");
  const [merchandiserPhone, setMerchandiserPhone] = useState(defaultPhone || "");
  const [kraPin, setKraPin] = useState(defaultKraPin || "");
  const [visitDate, setVisitDate] = useState(today);
  const [visitTime, setVisitTime] = useState(() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  });
  const [signature, setSignature] = useState<string | null>(null);
  const [notes, setNotes] = useState("");
  const [checks, setChecks] = useState<{
    placement: string | null;
    prices: string | null;
    missing: string | null;
    promotion: string | null;
  }>({ placement: null, prices: null, missing: null, promotion: null });
  const [promotionType, setPromotionType] = useState("");
  const [promotionPhoto, setPromotionPhoto] = useState<string | null>(null);
  const [checksNotes, setChecksNotes] = useState("");
  const [storePhoto, setStorePhoto] = useState<string | null>(null);
  const [etimsInvoice, setEtimsInvoice] = useState<string | null>(null);
  const [placementPhoto, setPlacementPhoto] = useState<string | null>(null);
  const [pricesPhoto, setPricesPhoto] = useState<string | null>(null);
  const [competitors, setCompetitors] = useState<
    Array<{ brand: string; gram: string; description: string; price: string; photoUrl: string | null }>
  >([
    { brand: "", gram: "", description: "", price: "", photoUrl: null },
    { brand: "", gram: "", description: "", price: "", photoUrl: null },
    { brand: "", gram: "", description: "", price: "", photoUrl: null },
  ]);
  function updCompetitor(
    index: number,
    field: "brand" | "gram" | "description" | "price" | "photoUrl",
    val: string | null
  ) {
    setCompetitors((prev) => prev.map((c, i) => (i === index ? { ...c, [field]: val } : c)));
  }
  const [items, setItems] = useState<Record<string, ItemState>>(() =>
    products.reduce<Record<string, ItemState>>((acc, p) => {
      acc[p.sku] = { shelfQty: 0, backStock: 0, expired: 0, damaged: 0, batchCode: "", photoUrl: null };
      return acc;
    }, {})
  );
  const [openRange, setOpenRange] = useState<string | null>(RANGES[0]);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  function upd<K extends keyof ItemState>(sku: string, field: K, val: ItemState[K]) {
    setItems((prev) => ({ ...prev, [sku]: { ...prev[sku], [field]: val } }));
  }
  function setCheck(key: keyof typeof checks, val: string) {
    setChecks((prev) => ({ ...prev, [key]: val }));
  }

  async function handleSubmit() {
    setError("");
    // Client-side gate, reproducing the original's message copy exactly. The server
    // re-runs the same rules in app/actions/stocktake.ts.
    if (!merchandiser.trim()) return setError("Enter your name before submitting.");
    if (!embedded && !idNumber.trim()) return setError("Enter your ID number before submitting.");
    if (!embedded && !kraPin.trim()) return setError("Enter your KRA PIN before submitting.");
    if (!visitDate) return setError("Select the date before submitting.");
    if (!embedded && !visitTime) return setError("Select the visit time before submitting.");
    if (!embedded && !storePhoto) return setError("Please take a photo of the store before submitting.");
    if (!embedded && !etimsInvoice) return setError("Please upload your KRA eTIMS invoice before submitting.");
    if (!embedded) {
      if (checks.placement === null || checks.prices === null || checks.missing === null || checks.promotion === null)
        return setError("Please answer all four store display questions before submitting.");
      if ((checks.placement === "No" || checks.prices === "No" || checks.missing === "Yes") && !checksNotes.trim())
        return setError("You flagged an issue above — please explain the reason before submitting.");
      if (checks.placement !== null && !placementPhoto)
        return setError("Please take a photo of the shelf for question 1 before submitting.");
      if (checks.prices === "No" && !pricesPhoto)
        return setError("Price tags/prices are incorrect — please take a photo before submitting.");
      if (checks.promotion === "Yes" && !promotionType.trim())
        return setError("Please describe the type of promotion before submitting.");
      if (checks.promotion === "Yes" && !promotionPhoto)
        return setError("Please take a photo of the promotion display before submitting.");
    }
    if (!signature) return setError("Please sign before submitting.");
    const missingBatchProduct = products.find(
      (p) => (items[p.sku].expired > 0 || items[p.sku].damaged > 0) && !items[p.sku].batchCode.trim()
    );
    if (missingBatchProduct) {
      return setError(`Enter the batch code for ${missingBatchProduct.flavour} (expired/damaged units) before submitting.`);
    }

    setSubmitting(true);
    const payload: StocktakeItemInput[] = products.map((p) => ({ sku: p.sku, ...items[p.sku] }));
    const res = await submitStocktake({
      storeId: store.id,
      date: visitDate,
      visitTime: embedded ? "" : visitTime,
      merchandiser: merchandiser.trim(),
      idNumber: idNumber.trim(),
      merchandiserPhone: merchandiserPhone.trim(),
      kraPin: kraPin.trim(),
      signatureUrl: signature,
      notes: notes.trim(),
      storePhotoUrl: storePhoto,
      etimsInvoiceUrl: etimsInvoice,
      checksPlacement: checks.placement,
      checksPrices: checks.prices,
      checksMissing: checks.missing,
      checksPromotion: checks.promotion,
      checksNotes: checksNotes.trim(),
      placementPhotoUrl: placementPhoto,
      pricesPhotoUrl: pricesPhoto,
      promotionType: promotionType.trim(),
      promotionPhotoUrl: promotionPhoto,
      competitors: competitors.map((c) => ({
        brand: c.brand.trim(),
        gram: c.gram.trim(),
        description: c.description.trim(),
        price: Number(c.price) || 0,
        photoUrl: c.photoUrl,
      })),
      embedded: !!embedded,
      items: payload,
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onSaved("Stocktake saved");
    setSubmitted(true);
  }

  if (submitted) {
    return (
      <div className={embedded ? "" : "px-4 pt-4"}>
        <div className="bg-white rounded-xl border border-gray-200 p-6 flex flex-col items-center text-center gap-3 mt-6">
          <div
            className="w-16 h-16 rounded-full flex items-center justify-center"
            style={{ background: "#F3F6E8" }}
          >
            <CheckCircle2 size={36} style={{ color: GREEN_DARK }} />
          </div>
          <div>
            <div className="font-bold text-lg" style={{ color: GREEN_DARK }}>
              Submitted!
            </div>
            <div className="text-sm text-gray-500 mt-1">
              Your stocktake for {store.name.trim()} has been sent to Pure Nutrition.
            </div>
          </div>
          <div className="text-sm text-gray-700 leading-relaxed">
            {embedded
              ? "Thank you for your service!"
              : "Thank you for your service! Your payment will be made within 24 hours."}
          </div>
          <button
            onClick={onDone || onBack}
            className="w-full mt-2 rounded-lg py-2.5 text-sm font-bold text-white"
            style={{ background: GREEN }}
          >
            Back to main {embedded ? "page" : "menu"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={embedded ? "" : "px-4 pt-4"}>
      {!embedded && (
        <button onClick={onBack} className="flex items-center gap-1 text-sm text-gray-500 mb-3">
          <ArrowLeft size={15} /> Back to branches
        </button>
      )}
      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-3">
        <div className="font-bold text-sm">{store.name.trim()}</div>
        <div className="text-xs text-gray-400 mt-0.5">
          {store.county} · {store.type}
        </div>
        {(managerPhotoUrl || managerName || managerPhone) && (
          <div className="flex items-center gap-3 mt-3 p-2.5 rounded-lg" style={{ background: "#F3F6E8" }}>
            {managerPhotoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={managerPhotoUrl}
                alt="Branch manager"
                className="w-24 h-24 rounded-full object-cover border-2 border-white shadow-sm shrink-0"
              />
            ) : (
              <div className="w-24 h-24 rounded-full bg-white flex items-center justify-center shrink-0 border-2 border-white shadow-sm">
                <StoreIcon size={32} style={{ color: GREEN_DARK }} />
              </div>
            )}
            <div className="text-sm" style={{ color: GREEN_DARK }}>
              <div className="font-semibold">{managerName || "Branch manager on file"}</div>
              {managerPhone && (
                <a href={`tel:${managerPhone}`} className="underline">
                  {managerPhone}
                </a>
              )}
              <div className="text-xs">
                {managerPhotoUrl
                  ? "Confirm you're speaking with this person before starting."
                  : "No photo on file yet — confirm their name in person."}
              </div>
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 gap-2 mt-3">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-gray-500 font-medium">Your name</span>
            <input
              value={merchandiser}
              onChange={(e) => setMerchandiser(e.target.value)}
              placeholder="e.g. Innocent Morarain"
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
            />
          </label>
          <div className="flex flex-col gap-2">
            {!embedded && (
              <div className="flex gap-2">
                <label className="flex flex-col gap-1 flex-1">
                  <span className="text-[11px] text-gray-500 font-medium flex items-center gap-1">
                    <CreditCard size={12} /> ID number
                  </span>
                  <input
                    value={idNumber}
                    onChange={(e) => setIdNumber(e.target.value)}
                    placeholder="National ID / Staff ID"
                    className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  />
                </label>
                <label className="flex flex-col gap-1 flex-1">
                  <span className="text-[11px] text-gray-500 font-medium flex items-center gap-1">
                    <Phone size={12} /> Your phone (optional)
                  </span>
                  <input
                    value={merchandiserPhone}
                    onChange={(e) => setMerchandiserPhone(e.target.value)}
                    placeholder="+254 7XX XXX XXX"
                    className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  />
                </label>
              </div>
            )}
            {!embedded && (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-gray-500 font-medium flex items-center gap-1">
                  <CreditCard size={12} /> KRA PIN
                </span>
                <input
                  value={kraPin}
                  onChange={(e) => setKraPin(e.target.value)}
                  placeholder="e.g. A012345678Z"
                  className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
                />
              </label>
            )}
            <div className={embedded ? "grid grid-cols-1 gap-2" : "flex gap-2"}>
              <label className="flex flex-col gap-1 flex-1">
                <span className="text-[11px] text-gray-500 font-medium">Date</span>
                <input
                  type="date"
                  value={visitDate}
                  onChange={(e) => setVisitDate(e.target.value)}
                  className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
                />
              </label>
              {!embedded && (
                <label className="flex flex-col gap-1 flex-1">
                  <span className="text-[11px] text-gray-500 font-medium">Time</span>
                  <input
                    type="time"
                    value={visitTime}
                    onChange={(e) => setVisitTime(e.target.value)}
                    className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
                  />
                </label>
              )}
            </div>
            {!embedded && (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-gray-500 font-medium flex items-center gap-1">
                  <StoreIcon size={12} /> Photo of the store — required
                </span>
                <PlacementPhotoCapture photo={storePhoto} onChange={setStorePhoto} />
              </label>
            )}
            {!embedded && (
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-gray-500 font-medium flex items-center gap-1">
                  <CreditCard size={12} /> Your KRA eTIMS invoice for this visit — required
                </span>
                <div className="text-[11px] text-gray-400 bg-gray-50 border border-gray-200 rounded-lg px-2.5 py-2 leading-relaxed">
                  <div className="mb-1.5">
                    No invoice yet? Dial <span className="font-semibold text-gray-600">*222#</span> and follow these steps:
                  </div>
                  <ol className="list-decimal list-inside flex flex-col gap-0.5">
                    <li>Welcome to eCitizen</li>
                    <li>
                      Choose <span className="font-semibold text-gray-600">5. KRA Service</span>
                    </li>
                    <li>
                      Choose <span className="font-semibold text-gray-600">5. ETIMS</span>
                    </li>
                    <li>
                      Choose <span className="font-semibold text-gray-600">1. Sales Invoice</span>
                    </li>
                    <li>
                      Choose <span className="font-semibold text-gray-600">1. A00400762C</span>
                    </li>
                    <li>
                      Type Pin nr Pure Nutritions: <span className="font-semibold text-gray-600">A007747135E</span>
                    </li>
                    <li>
                      Type: <span className="font-semibold text-gray-600">Merchandising</span>
                    </li>
                    <li>
                      Type Quantity: <span className="font-semibold text-gray-600">1</span>
                    </li>
                    <li>
                      Type: <span className="font-semibold text-gray-600">300</span>
                    </li>
                    <li>
                      Type: <span className="font-semibold text-gray-600">1</span>
                    </li>
                    <li>Download</li>
                  </ol>
                  <div className="mt-1.5">Screenshot it and upload below.</div>
                  <a
                    href="tel:*222%23"
                    className="mt-2 flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold"
                    style={{ background: GREEN, color: "#ffffff" }}
                  >
                    <Phone size={13} /> Dial *222# now
                  </a>
                </div>
                <PlacementPhotoCapture photo={etimsInvoice} onChange={setEtimsInvoice} allowLibrary />
              </label>
            )}
          </div>
        </div>
      </div>

      {RANGES.map((range) => {
        const rangeProducts = products.filter((p) => p.range === range);
        const isOpen = openRange === range;
        const rc = RANGE_COLORS[range];
        return (
          <div
            key={range}
            className="bg-white rounded-xl border border-gray-200 mb-3 overflow-hidden"
            style={{ borderLeft: `4px solid ${rc}` }}
          >
            <button
              onClick={() => setOpenRange(isOpen ? null : range)}
              className="w-full flex items-center justify-between px-4 py-3"
              style={{ background: RANGE_TINT[range] }}
            >
              <span className="font-semibold text-sm" style={{ color: rc }}>
                <RangeName range={range} />
              </span>
              <ChevronDown size={16} style={{ color: rc }} className={`transition ${isOpen ? "rotate-180" : ""}`} />
            </button>
            {isOpen && (
              <div className="px-4 pb-4 flex flex-col gap-3">
                {rangeProducts.map((p) => (
                  <div key={p.sku} className="border-t border-gray-100 pt-3">
                    <div className="flex items-center gap-2.5 mb-2">
                      <ProductPhotoPicker
                        product={p}
                        value={items[p.sku].photoUrl}
                        onChange={(v) => upd(p.sku, "photoUrl", v)}
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate flex items-center gap-1.5">
                          {p.flavour}
                          {p.unavailable && <Badge color={AMBER}>Not currently made</Badge>}
                        </div>
                        <div className="text-[10px] text-gray-400 truncate">
                          SKU {p.sku}
                          {p.barcode ? ` · ${p.barcode}` : ""}
                        </div>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <NumField
                        label="Shelf"
                        value={items[p.sku].shelfQty}
                        onChange={(v) => upd(p.sku, "shelfQty", v)}
                        disabled={p.unavailable}
                      />
                      <NumField
                        label="Back stock"
                        value={items[p.sku].backStock}
                        onChange={(v) => upd(p.sku, "backStock", v)}
                        disabled={p.unavailable}
                      />
                      <NumField
                        label="Expired"
                        value={items[p.sku].expired}
                        onChange={(v) => upd(p.sku, "expired", v)}
                        danger={items[p.sku].expired > 0}
                        disabled={p.unavailable}
                      />
                      <NumField
                        label="Damaged"
                        value={items[p.sku].damaged}
                        onChange={(v) => upd(p.sku, "damaged", v)}
                        danger={items[p.sku].damaged > 0}
                        disabled={p.unavailable}
                      />
                    </div>
                    {(items[p.sku].expired > 0 || items[p.sku].damaged > 0) && (
                      <label className="flex flex-col gap-1 mt-2">
                        <span className="text-[11px] text-red-500 font-medium">
                          Batch code (for the expired/damaged units) — required
                        </span>
                        <input
                          value={items[p.sku].batchCode}
                          onChange={(e) => upd(p.sku, "batchCode", e.target.value)}
                          placeholder="e.g. L-240813-C"
                          className="border border-red-200 bg-red-50 rounded-lg px-3 py-2 text-sm"
                        />
                      </label>
                    )}
                    {(items[p.sku].expired > 0 || items[p.sku].damaged > 0) && (
                      <div className="flex items-start gap-1.5 mt-2 text-[11px] text-red-500">
                        <MapPin size={13} className="shrink-0 mt-0.5" />
                        <span>
                          Send expired/damaged returns to: Upper Kabete, Ndumbuini, Kwa Daggy, Kiambu, Nairobi
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {!embedded && (
        <>
          <div className="bg-white rounded-xl border border-gray-200 p-4 mb-3">
            <div className="font-semibold text-sm mb-3">Store Display Check</div>
            <div className="flex flex-col gap-3">
              <YesNoQuestion
                label="1. Is product well placed &amp; visible?"
                value={checks.placement}
                onChange={(v) => setCheck("placement", v)}
              />
              <YesNoQuestion
                label="2. Are the price tags &amp; prices correct?"
                value={checks.prices}
                onChange={(v) => setCheck("prices", v)}
              />
              <YesNoQuestion
                label="3. Are there missing items?"
                value={checks.missing}
                onChange={(v) => setCheck("missing", v)}
                invertColor
              />
              <YesNoQuestion
                label="4. Are the products on promotion?"
                value={checks.promotion}
                onChange={(v) => setCheck("promotion", v)}
                neutral
              />
            </div>
            {checks.promotion === "Yes" && (
              <div className="mt-3 p-3 rounded-lg" style={{ background: "#EFF6FF", border: "1px solid #BFDBFE" }}>
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-medium" style={{ color: "#1D4ED8" }}>
                    Type of promotion — required
                  </span>
                  <input
                    value={promotionType}
                    onChange={(e) => setPromotionType(e.target.value)}
                    placeholder="e.g. Buy 2 get 1 free, 20% off, bundle deal"
                    className="border border-blue-200 bg-white rounded-lg px-3 py-2 text-sm"
                  />
                </label>
                <div className="mt-3">
                  <span className="text-[11px] font-medium" style={{ color: "#1D4ED8" }}>
                    Photo of the promotion display — required
                  </span>
                  <PlacementPhotoCapture photo={promotionPhoto} onChange={setPromotionPhoto} tone="neutral" />
                </div>
              </div>
            )}
            {(checks.placement === "No" || checks.prices === "No" || checks.missing === "Yes") && (
              <label className="flex flex-col gap-1 mt-3">
                <span className="text-[11px] text-red-500 font-medium">Explain the issue(s) above — required</span>
                <textarea
                  value={checksNotes}
                  onChange={(e) => setChecksNotes(e.target.value)}
                  placeholder="What's wrong, and what needs fixing?"
                  className="border border-red-200 bg-red-50 rounded-lg px-3 py-2 text-sm"
                  rows={2}
                />
              </label>
            )}
            {checks.placement !== null && (
              <div className="mt-3">
                <span
                  className="text-[11px] font-medium"
                  style={{ color: checks.placement === "Yes" ? GREEN_DARK : "#C0392B" }}
                >
                  Photo of the shelf — required{checks.placement === "Yes" ? " (proof of good display)" : ""}
                </span>
                <PlacementPhotoCapture
                  photo={placementPhoto}
                  onChange={setPlacementPhoto}
                  tone={checks.placement === "Yes" ? "good" : "bad"}
                />
              </div>
            )}
            {checks.prices === "No" && (
              <div className="mt-3">
                <span className="text-[11px] text-red-500 font-medium">Photo of the price tag(s) — required</span>
                <PlacementPhotoCapture photo={pricesPhoto} onChange={setPricesPhoto} />
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-4 mb-3">
            <div className="font-semibold text-sm mb-1">Competitor Check</div>
            <div className="text-[11px] text-gray-400 mb-3">
              Optional — record up to 3 competitor brands carried in this outlet, each with its weight,
              description, price, and a photo.
            </div>
            <div className="flex flex-col gap-4">
              {competitors.map((c, i) => (
                <div key={i} className={i > 0 ? "pt-4 border-t border-gray-100" : ""}>
                  <div className="text-[11px] font-semibold text-gray-500 mb-1.5">Competitor {i + 1}</div>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium" style={{ color: "#1D4ED8" }}>
                      Brand name (optional)
                    </span>
                    <input
                      value={c.brand}
                      onChange={(e) => updCompetitor(i, "brand", e.target.value)}
                      placeholder="e.g. Kim-Nuts"
                      className="border border-blue-200 bg-blue-50 rounded-lg px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1 mt-2">
                    <span className="text-[11px] font-medium" style={{ color: "#1D4ED8" }}>
                      Weight (g) (optional)
                    </span>
                    <input
                      value={c.gram}
                      onChange={(e) => updCompetitor(i, "gram", e.target.value)}
                      placeholder="e.g. 60g"
                      className="border border-blue-200 bg-blue-50 rounded-lg px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1 mt-2">
                    <span className="text-[11px] font-medium" style={{ color: "#1D4ED8" }}>
                      Item description (optional)
                    </span>
                    <input
                      value={c.description}
                      onChange={(e) => updCompetitor(i, "description", e.target.value)}
                      placeholder="e.g. Roasted salted cashew nuts"
                      className="border border-blue-200 bg-blue-50 rounded-lg px-3 py-2 text-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1 mt-2">
                    <span className="text-[11px] font-medium" style={{ color: "#1D4ED8" }}>
                      Price (KES) (optional)
                    </span>
                    <input
                      type="number"
                      min="0"
                      inputMode="numeric"
                      value={c.price}
                      onChange={(e) => updCompetitor(i, "price", e.target.value)}
                      placeholder="e.g. 100"
                      className="border border-blue-200 bg-blue-50 rounded-lg px-3 py-2 text-sm"
                    />
                  </label>
                  <div className="mt-2">
                    <span className="text-[11px] font-medium" style={{ color: "#1D4ED8" }}>
                      Photo (optional)
                    </span>
                    <PlacementPhotoCapture
                      photo={c.photoUrl}
                      onChange={(url) => updCompetitor(i, "photoUrl", url)}
                      tone="neutral"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-3">
        <div className="text-[11px] text-gray-400 mb-2">
          Tap a product&apos;s photo icon above to attach a shelf photo for that item. General notes for this visit:
        </div>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Notes (optional) — anything the manager should know"
          className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm"
          rows={2}
        />
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-3">
        <div className="text-sm font-semibold mb-1 flex items-center gap-1.5">
          <PenTool size={14} /> Sign to confirm
        </div>
        <div className="text-[11px] text-gray-400 mb-2">
          I confirm the counts above are accurate as of today&apos;s visit.
        </div>
        <SignaturePad onChange={setSignature} />
        {!signature && <div className="text-[11px] text-amber-600 mt-1">Signature required before submitting.</div>}
      </div>

      {error && (
        <div className="rounded-lg px-3 py-2.5 text-sm mb-3" style={{ background: "#FEF6F5", color: "#C0392B" }}>
          {error}
        </div>
      )}

      <button
        onClick={handleSubmit}
        disabled={submitting}
        className="w-full py-3 rounded-xl text-white font-bold text-sm mb-6 disabled:opacity-60"
        style={{ background: GREEN }}
      >
        {submitting ? "Saving…" : "Sign & Submit Stocktake"}
      </button>
    </div>
  );
}
