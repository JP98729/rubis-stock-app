"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  MapPin,
  PenTool,
  Phone,
  RotateCcw,
  ShoppingCart,
  Store as StoreIcon,
  Truck,
} from "lucide-react";
import type { MovementType } from "@prisma/client";
import { GREEN, GREEN_DARK, RANGES, rangeLabel } from "@/lib/brand";
import { ProductThumb, QtyStepper } from "./ui";
import { PlacementPhotoCapture } from "./photo";
import { SignaturePad } from "./signature-pad";
import { NOT_SAVED, sendFailed } from "@/lib/utils";
import { submitMovement } from "@/app/actions/movement";
import type { ProductDTO } from "@/lib/queries";

const TYPES: Array<{ key: MovementType; label: string; icon: typeof Truck; desc: string }> = [
  { key: "DELIVERY", label: "Delivery", icon: Truck, desc: "Stock delivered to branch" },
  { key: "SALE", label: "Sale", icon: ShoppingCart, desc: "Units sold" },
  { key: "RETURN", label: "Return", icon: RotateCcw, desc: "Customer return, back on shelf" },
  { key: "EXPIRED_DAMAGED", label: "Expired/Damaged", icon: AlertTriangle, desc: "Removed from shelf. Keep the packs ready — they are collected on the day of the next delivery." },
];

export function MovementForm({
  store,
  products,
  today,
  embedded,
  defaultName,
  onBack,
  onSaved,
}: {
  store: {
    id: number;
    name: string;
    county: string;
    type: string;
    address?: string;
    phone?: string;
    managerPhotoUrl?: string | null;
    managerName?: string | null;
  };
  products: ProductDTO[];
  today: string;
  embedded?: boolean;
  defaultName?: string;
  onBack: () => void;
  onSaved: (msg: string) => void;
}) {
  const availableProducts = products.filter((p) => !p.unavailable);
  const [merchandiser, setMerchandiser] = useState(defaultName || "");
  const [type, setType] = useState<MovementType>("DELIVERY");
  // Expired/Damaged can list several products; Sale and Return use the first line only.
  const [lines, setLines] = useState([{ id: 0, sku: availableProducts[0]?.sku ?? "", qty: 1, batchCode: "" }]);
  const [date, setDate] = useState(today);
  const [time, setTime] = useState(() => {
    const now = new Date();
    return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  });
  const [deliveryNote, setDeliveryNote] = useState("");
  const [deliveryNotePhotoUrl, setDeliveryNotePhotoUrl] = useState<string | null>(null);
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [receivedBy, setReceivedBy] = useState("");
  const [notes, setNotes] = useState("");
  const [signature, setSignature] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const typeLabel = TYPES.find((t) => t.key === type)?.label ?? "";
  const shownLines = type === "DELIVERY" ? [] : type === "EXPIRED_DAMAGED" ? lines : lines.slice(0, 1);
  const nameOf = (sku: string) => availableProducts.find((p) => p.sku === sku)?.flavour ?? sku;
  const setLine = (id: number, change: Partial<(typeof lines)[number]>) =>
    setLines((all) => all.map((l) => (l.id === id ? { ...l, ...change } : l)));
  const addLine = () =>
    setLines((all) => [
      ...all,
      { id: all[all.length - 1].id + 1, sku: availableProducts[0]?.sku ?? "", qty: 1, batchCode: "" },
    ]);

  async function handleSubmit() {
    setError("");
    if (!embedded && !merchandiser.trim()) return setError("Enter your name before submitting.");
    if (type === "DELIVERY" && !deliveryNote.trim()) return setError("Enter the delivery note nr before submitting.");
    if (type === "DELIVERY" && !invoiceNumber.trim()) return setError("Enter the invoice nr before submitting.");
    const noQty = shownLines.find((l) => l.qty < 1);
    if (noQty) return setError(`Enter the quantity of ${nameOf(noQty.sku)} before submitting.`);
    const noBatch = type === "EXPIRED_DAMAGED" && shownLines.find((l) => !l.batchCode.trim());
    if (noBatch) return setError(`Enter the batch code for ${nameOf(noBatch.sku)} before submitting.`);
    if (!signature) return setError("Please sign before submitting.");
    setSubmitting(true);
    const res = await submitMovement({
      storeId: store.id,
      type,
      lines: shownLines.map(({ sku, qty, batchCode }) => ({ sku, qty, batchCode })),
      date,
      time,
      merchandiser: embedded ? "" : merchandiser.trim(),
      deliveryNote: type === "DELIVERY" ? deliveryNote : "",
      deliveryNotePhotoUrl: type === "DELIVERY" ? deliveryNotePhotoUrl : null,
      invoiceNumber: type === "DELIVERY" ? invoiceNumber : "",
      receivedBy: type === "DELIVERY" ? receivedBy : "",
      notes,
      signatureUrl: signature,
    }).catch(sendFailed(NOT_SAVED));
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onSaved(`${typeLabel} logged${shownLines.length > 1 ? ` — ${shownLines.length} products` : ""}`);
    onBack();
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
        {store.address && (
          <div className="text-xs text-gray-500 mt-1.5 flex items-center gap-1.5">
            <MapPin size={12} className="text-gray-400 shrink-0" /> {store.address}
          </div>
        )}
        {store.phone && (
          <a href={`tel:${store.phone}`} className="text-xs text-gray-500 mt-1 flex items-center gap-1.5 underline">
            <Phone size={12} className="text-gray-400 shrink-0" /> {store.phone}
          </a>
        )}
        {!embedded && (store.managerPhotoUrl || store.managerName) && (
          <div className="flex items-center gap-3 mt-3 p-2.5 rounded-lg" style={{ background: "#F3F6E8" }}>
            {store.managerPhotoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={store.managerPhotoUrl}
                alt="Branch manager"
                className="w-16 h-16 rounded-full object-cover border-2 border-white shadow-sm shrink-0"
              />
            ) : (
              <div className="w-16 h-16 rounded-full bg-white flex items-center justify-center shrink-0 border-2 border-white shadow-sm">
                <StoreIcon size={24} style={{ color: GREEN_DARK }} />
              </div>
            )}
            <div className="text-sm" style={{ color: GREEN_DARK }}>
              <div className="font-semibold">{store.managerName || "Branch manager on file"}</div>
              <div className="text-xs">
                {store.managerPhotoUrl
                  ? "Confirm you're speaking with this person before starting."
                  : "No photo on file yet — confirm their name in person."}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-3 flex flex-col gap-3">
        {!embedded && (
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-gray-500 font-medium">Your name</span>
            <input
              value={merchandiser}
              onChange={(e) => setMerchandiser(e.target.value)}
              placeholder="e.g. Innocent Morarain"
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
            />
          </label>
        )}
        <div className="grid grid-cols-2 gap-2">
          {TYPES.map((t) => (
            <button
              key={t.key}
              onClick={() => setType(t.key)}
              className={`flex flex-col items-center gap-1 py-2.5 rounded-lg border text-xs font-semibold text-center px-1 ${
                type === t.key ? "text-white border-transparent" : "border-gray-200 text-gray-500"
              }`}
              style={type === t.key ? { background: t.key === "EXPIRED_DAMAGED" ? "#C0392B" : GREEN } : {}}
            >
              <t.icon size={16} /> {t.label}
            </button>
          ))}
        </div>
        <div className="text-[11px] text-gray-400 -mt-1">{TYPES.find((t) => t.key === type)?.desc}</div>
        {shownLines.map((line, index) => {
          const product = availableProducts.find((p) => p.sku === line.sku);
          const many = type === "EXPIRED_DAMAGED";
          return (
            <div
              key={line.id}
              className={`flex flex-col gap-3 ${many ? "rounded-lg border border-red-100 p-3" : ""}`}
            >
              {shownLines.length > 1 && (
                <div className="flex items-center justify-between -mb-1">
                  <span className="text-xs font-bold text-red-600">Product {index + 1}</span>
                  <button
                    type="button"
                    onClick={() => setLines((all) => all.filter((l) => l.id !== line.id))}
                    className="text-[11px] text-gray-500 underline"
                  >
                    Remove
                  </button>
                </div>
              )}
              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-gray-500 font-medium">Product</span>
                <select
                  value={line.sku}
                  onChange={(e) => setLine(line.id, { sku: e.target.value })}
                  className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
                >
                  {RANGES.map((r) => (
                    <optgroup key={r} label={rangeLabel(r)}>
                      {availableProducts
                        .filter((p) => p.range === r)
                        .map((p) => (
                          <option key={p.sku} value={p.sku}>
                            {p.flavour}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
                {product && (
                  <div className="flex items-center gap-2 mt-1">
                    <ProductThumb product={product} size={24} />
                    <span className="text-[11px] text-gray-400">
                      SKU {product.sku}
                      {product.barcode ? ` · Barcode ${product.barcode}` : ""}
                    </span>
                  </div>
                )}
              </label>
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-gray-500 font-medium">Quantity</span>
                <QtyStepper
                  value={line.qty}
                  onChange={(qty) => setLine(line.id, { qty })}
                  label={product?.flavour ?? "product"}
                  color={GREEN_DARK}
                />
              </div>
              {many && (
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] text-red-500 font-medium">Batch code — required</span>
                  <input
                    value={line.batchCode}
                    onChange={(e) => setLine(line.id, { batchCode: e.target.value })}
                    placeholder="e.g. L-240813-C"
                    className="border border-red-200 bg-red-50 rounded-lg px-3 py-2 text-sm"
                  />
                </label>
              )}
            </div>
          );
        })}
        {type === "EXPIRED_DAMAGED" && (
          <button
            type="button"
            onClick={addLine}
            className="w-full py-2.5 rounded-lg border border-dashed border-red-300 text-sm font-bold text-red-600"
          >
            + Add another product
          </button>
        )}
        <div className="flex gap-2">
          <label className="flex flex-col gap-1 flex-1">
            <span className="text-[11px] text-gray-500 font-medium">Date</span>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
            />
          </label>
        </div>
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-gray-500 font-medium">Time</span>
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
          />
        </label>
        {type === "DELIVERY" && (
          <div className="flex gap-2">
            <label className="flex flex-col gap-1 flex-1">
              <span className="text-[11px] font-medium" style={{ color: "#1D4ED8" }}>
                Delivery note nr — required
              </span>
              <input
                value={deliveryNote}
                onChange={(e) => setDeliveryNote(e.target.value)}
                placeholder="e.g. DN-2026-0813"
                className="border border-blue-200 bg-blue-50 rounded-lg px-3 py-2 text-sm"
              />
            </label>
            <label className="flex flex-col gap-1 flex-1">
              <span className="text-[11px] font-medium" style={{ color: "#1D4ED8" }}>
                Invoice nr — required
              </span>
              <input
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="e.g. INV-2026-0813"
                className="border border-blue-200 bg-blue-50 rounded-lg px-3 py-2 text-sm"
              />
            </label>
          </div>
        )}
        {type === "DELIVERY" && (
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-gray-500 font-medium">Received by (optional)</span>
            <input
              value={receivedBy}
              onChange={(e) => setReceivedBy(e.target.value)}
              placeholder="Name of the person at the store who received it"
              className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
            />
          </label>
        )}
        {type === "DELIVERY" && (
          <div>
            <span className="text-[11px] text-gray-500 font-medium">Photo of the delivery note (optional)</span>
            <PlacementPhotoCapture
              photo={deliveryNotePhotoUrl}
              onChange={setDeliveryNotePhotoUrl}
              tone="neutral"
              allowLibrary
            />
          </div>
        )}
        <label className="flex flex-col gap-1">
          <span className="text-[11px] text-gray-500 font-medium">Notes (optional)</span>
          <input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="border border-gray-300 rounded-lg px-3 py-2 text-sm"
          />
        </label>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-3">
        <div className="text-sm font-semibold mb-1 flex items-center gap-1.5">
          <PenTool size={14} /> Sign to confirm
        </div>
        <div className="text-[11px] text-gray-400 mb-2">I confirm the details above are accurate.</div>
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
        {submitting ? "Saving…" : `Log ${typeLabel}${shownLines.length > 1 ? ` (${shownLines.length} products)` : ""}`}
      </button>
    </div>
  );
}
