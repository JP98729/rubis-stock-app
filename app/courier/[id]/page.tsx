import { prisma } from "@/lib/prisma";
import { CourierActions } from "@/components/courier/courier-actions";
import { RUBIS_LOGO, PURE_LOGO, courierNameForCounty, courierFeeKES, countPacks } from "@/lib/brand";
import { getPacksToCollect } from "@/lib/collection";
import { timeAgo } from "@/lib/utils";
import { PICKUP_ADDRESS } from "@/lib/email";
import { getStoreCoords, distanceKm as computeDistanceKm, mapsDirectionsUrl } from "@/lib/geo";
import { acceptCourierDispatchDuringRender } from "@/app/actions/courier";

export const dynamic = "force-dynamic";

/**
 * Public page — no login. The dispatch id in the URL (an unguessable cuid from the
 * order email) is the courier's only credential, same trust model as a package
 * tracking link.
 */
export default async function CourierDispatchPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ accept?: string }>;
}) {
  const { id } = await params;
  const { accept } = await searchParams;
  const dispatch = await prisma.courierDispatch.findUnique({
    where: { id },
    include: {
      store: {
        select: { id: true, name: true, county: true, type: true, address: true, contactPhone: true, seedPhone: true, lat: true, lng: true },
      },
    },
  });

  if (!dispatch) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="text-center">
          <div className="font-bold text-lg mb-1">Link not found</div>
          <div className="text-sm text-gray-500">This dispatch link doesn&apos;t exist or has been removed.</div>
        </div>
      </div>
    );
  }

  // The email's "Accept & Upload" button links here with ?accept=1, so tapping it
  // from the inbox accepts the dispatch in one tap — no separate button needed.
  if (accept === "1" && dispatch.status === "pending") {
    await acceptCourierDispatchDuringRender(id);
    dispatch.status = "accepted";
  }

  const packs = countPacks(await getPacksToCollect(dispatch.store.id, dispatch.deliveredAt));
  const storeCoords = await getStoreCoords(dispatch.store);
  const distanceKm = storeCoords ? computeDistanceKm(storeCoords) : null;
  const mapsUrl = mapsDirectionsUrl(
    storeCoords ?? `${dispatch.store.name.trim()}, ${dispatch.store.county}, Kenya`
  );
  const phone = dispatch.store.contactPhone || dispatch.store.seedPhone || "";
  // Rounds to 2 decimals and strips trailing zeros (avoids Odoo's raw floats like 47.67000000000001).
  const weightKg =
    dispatch.shippingWeightKg != null ? Math.round(dispatch.shippingWeightKg * 100) / 100 : null;

  return (
    <div className="min-h-screen bg-gray-50 px-4 py-6 max-w-lg mx-auto">
      <div className="flex items-center gap-2 mb-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={RUBIS_LOGO} alt="Rubis" className="h-9 w-9 rounded-lg object-cover" />
        <div>
          <div className="font-bold text-sm">Rubis Enjoy — Courier</div>
          <div className="text-[11px] text-gray-400">
            {courierNameForCounty(dispatch.store.county)} · Order ref {dispatch.orderRef}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-4 flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={PURE_LOGO} alt="Pure Nutrition" className="h-10 w-10 rounded-lg object-cover shrink-0" />
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wide text-gray-400">📍 Collect from</div>
          <div className="text-sm text-gray-800 mt-0.5">{PICKUP_ADDRESS}</div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-4 mb-4">
        <div className="text-[11px] font-bold uppercase tracking-wide text-gray-400 mb-1">🏁 Deliver to</div>
        <div className="font-bold text-base">{dispatch.store.name.trim()}</div>
        <div className="text-xs text-gray-500 mt-0.5">
          {dispatch.store.county} · {dispatch.store.type}
        </div>
        {dispatch.store.address && <div className="text-xs text-gray-500 mt-1">{dispatch.store.address}</div>}
        {phone && <div className="text-xs text-gray-500 mt-1">{phone}</div>}
        {distanceKm != null && (
          <div className="text-xs text-gray-500 mt-1">📍 ~{distanceKm} km from pickup</div>
        )}
        {dispatch.odooSaleOrderName && (
          <div className="text-xs text-gray-500 mt-1">Odoo order: {dispatch.odooSaleOrderName}</div>
        )}
        <div className="text-[11px] text-gray-400 mt-2 mb-2">Placed {timeAgo(dispatch.createdAt)}</div>
        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold"
          style={{ background: "#F3F6E8", color: "#4A6318" }}
        >
          🧭 Open in Google Maps
        </a>
      </div>

      {weightKg != null && (
        <div className="rounded-xl p-4 mb-4 text-center" style={{ background: "#F3F6E8" }}>
          <div className="text-3xl">📦</div>
          <div className="text-[11px] font-bold uppercase tracking-wide mt-1" style={{ color: "#4A6318" }}>
            Shipping weight
          </div>
          <div className="text-2xl font-bold mt-0.5" style={{ color: "#4A6318" }}>
            {weightKg} kg
          </div>
          <div className="text-xs mt-2 pt-2 border-t" style={{ color: "#4A6318", borderColor: "#DFE6C8" }}>
            Delivery fee: <span className="font-bold">KES {courierFeeKES(weightKg)}</span>
          </div>
        </div>
      )}

      {packs > 0 && (
        <div className="rounded-xl border border-red-100 bg-red-50 p-4 mb-4 text-sm font-bold text-red-600">
          ↩️ Also collect {packs} expired/damaged pack{packs === 1 ? "" : "s"} from the branch when you deliver, and
          bring them back to Pure Nutritions.
        </div>
      )}

      <CourierActions
        dispatchId={dispatch.id}
        initialStatus={dispatch.status}
        initialDeliveryNoteUrl={dispatch.deliveryNoteUrl}
        initialWaybillUrl={dispatch.waybillUrl}
        initialEtimsInvoiceUrl={dispatch.etimsInvoiceUrl}
        initialSubmittedAt={dispatch.submittedAt}
        initialCourierIdNumber={dispatch.courierIdNumber}
        feeKES={weightKg != null ? courierFeeKES(weightKg) : null}
      />
    </div>
  );
}
