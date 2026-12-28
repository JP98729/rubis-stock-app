import "server-only";
import { fmtKES, signingDate } from "@/lib/utils";
import { longDate } from "@/lib/reminder";
import type { StockSummary } from "@/lib/summary";
import React from "react";
import { Document, Page, View, Text, Image, Link, StyleSheet, renderToBuffer } from "@react-pdf/renderer";
import { RANGES, RANGE_COLORS, PURE_LOGO, ENJOY_LOGO, rangeLabel } from "@/lib/brand";

const GREEN = "#5E7D1F";
const GREEN_DARK = "#4A6318";
const RED = "#C0392B";
const INK = "#1F2937";
const MUTED = "#6B7280";
const BORDER = "#E5E7EB";
const BG = "#F3F4F6";
const MERCHANDISER_VISIT_FEE_KES = 300;

const styles = StyleSheet.create({
  page: { padding: 30, fontSize: 10, fontFamily: "Helvetica", color: INK },
  logoRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14 },
  pureLogo: { height: 26 },
  enjoyLogo: { height: 16 },
  headerBand: { padding: 14, borderRadius: 4, marginBottom: 16 },
  headerType: { color: "#ffffff", fontSize: 8, fontFamily: "Helvetica-Bold", letterSpacing: 1 },
  headerStore: { color: "#ffffff", fontSize: 16, fontFamily: "Helvetica-Bold", marginTop: 3 },
  headerSub: { color: "#ffffff", fontSize: 10, marginTop: 2 },
  row: { flexDirection: "row", paddingVertical: 3, borderBottomWidth: 0.5, borderBottomColor: BORDER },
  rowLabel: { width: 140, color: MUTED },
  rowValue: { flex: 1, fontFamily: "Helvetica-Bold" },
  sectionTitle: { fontSize: 11, fontFamily: "Helvetica-Bold", marginBottom: 6, marginTop: 4 },
  banner: { padding: 10, borderRadius: 4, marginBottom: 14 },
  bannerText: { fontSize: 10, fontFamily: "Helvetica-Bold" },
  tableHeaderRow: { flexDirection: "row", backgroundColor: BG, paddingVertical: 4, paddingHorizontal: 4 },
  tableHeaderCell: { fontSize: 7, color: MUTED, letterSpacing: 0.5 },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 4,
    paddingHorizontal: 4,
    borderBottomWidth: 0.5,
    borderBottomColor: BORDER,
  },
  tableCell: { fontSize: 9 },
  rangeHeader: { fontSize: 8, fontFamily: "Helvetica-Bold", marginTop: 8, marginBottom: 2, letterSpacing: 0.5 },
  notes: { fontSize: 10, marginBottom: 14 },
  footer: { fontSize: 8, color: MUTED, borderTopWidth: 0.5, borderTopColor: BORDER, paddingTop: 8, marginTop: 10 },
  summaryCard: { padding: 12, borderRadius: 4, marginBottom: 16 },
  summaryValue: { fontSize: 16, fontFamily: "Helvetica-Bold" },
  summaryLabel: { fontSize: 7, color: MUTED, letterSpacing: 0.5, marginBottom: 2 },
});

function LogoRow() {
  return (
    <View style={styles.logoRow}>
      {/* eslint-disable-next-line jsx-a11y/alt-text */}
      <Image src={PURE_LOGO} style={styles.pureLogo} />
      {/* eslint-disable-next-line jsx-a11y/alt-text */}
      <Image src={ENJOY_LOGO} style={styles.enjoyLogo} />
    </View>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

/** Wraps a JPEG/PNG photo into a single-page PDF, so a phone photo can be delivered as a PDF file. */
export async function renderPhotoAsPdf(imageBuffer: Buffer): Promise<Buffer> {
  return renderToBuffer(
    <Document>
      <Page size="A4" style={{ padding: 24 }}>
        {/* eslint-disable-next-line jsx-a11y/alt-text */}
        <Image src={imageBuffer} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
      </Page>
    </Document>
  );
}

export async function renderStocktakeSummaryPdf(
  store: { name: string; county: string; type: string },
  entry: {
    date: string;
    visitTime: string;
    merchandiser: string;
    idNumber: string;
    merchandiserPhone: string;
    kraPin: string;
    embedded: boolean;
    signatureUrl: string;
    notes: string;
    checksPlacement: string | null;
    checksPrices: string | null;
    checksMissing: string | null;
    items: Array<{
      name: string;
      range: string;
      shelfQty: number;
      backStock: number;
      expired: number;
      damaged: number;
      batchCode: string;
    }>;
    competitors: Array<{ brand: string; gram: string; description: string; price: number }>;
  },
  minStock: number
): Promise<Buffer> {
  const flagged = entry.checksPlacement === "No" || entry.checksPrices === "No" || entry.checksMissing === "Yes";
  const lowStockCount = entry.items.filter((it) => it.shelfQty + it.backStock < minStock).length;

  const doc = (
    <Document>
      <Page size="A4" style={styles.page}>
        <LogoRow />
        <View style={[styles.headerBand, { backgroundColor: GREEN }]}>
          <Text style={styles.headerStore}>{store.name.trim()}</Text>
          <Text style={styles.headerSub}>
            {store.county} · {store.type}
          </Text>
        </View>

        <DetailRow label="Date" value={entry.visitTime ? `${entry.date} at ${entry.visitTime}` : entry.date} />
        <DetailRow
          label="Submitted by"
          value={[
            entry.merchandiser,
            entry.idNumber ? `ID ${entry.idNumber}` : "",
            entry.merchandiserPhone,
            entry.kraPin ? `KRA ${entry.kraPin}` : "",
          ]
            .filter(Boolean)
            .join(" — ")}
        />

        {!entry.embedded && (
          <View style={[styles.banner, { backgroundColor: "#FFF8EC" }]}>
            <Text style={[styles.bannerText, { color: "#8A5A00" }]}>
              Merchandiser service fee: KES {MERCHANDISER_VISIT_FEE_KES} (logged as a draft expense in Odoo)
            </Text>
          </View>
        )}

        <View
          style={[
            styles.banner,
            { backgroundColor: lowStockCount > 0 || flagged ? "#FEF6F5" : "#F3F6E8", marginTop: 4 },
          ]}
        >
          {lowStockCount > 0 && (
            <Text style={[styles.bannerText, { color: RED }]}>
              {lowStockCount} product{lowStockCount === 1 ? "" : "s"} below minimum stock ({minStock} units)
            </Text>
          )}
          {entry.checksPlacement !== null && flagged && (
            <Text style={[styles.bannerText, { color: RED, marginTop: lowStockCount > 0 ? 2 : 0 }]}>
              Store display check flagged an issue — see app for details
            </Text>
          )}
          {!(lowStockCount > 0 || flagged) && (
            <Text style={[styles.bannerText, { color: GREEN_DARK }]}>No stock or display issues flagged</Text>
          )}
        </View>

        {entry.notes ? <Text style={styles.notes}>Notes: {entry.notes}</Text> : null}

        <Text style={styles.sectionTitle}>Stock counts</Text>
        <View style={styles.tableHeaderRow}>
          <Text style={[styles.tableHeaderCell, { flex: 3 }]}>PRODUCT</Text>
          <Text style={[styles.tableHeaderCell, { flex: 1, textAlign: "center" }]}>SHELF</Text>
          <Text style={[styles.tableHeaderCell, { flex: 1, textAlign: "center" }]}>BACK</Text>
          <Text style={[styles.tableHeaderCell, { flex: 1, textAlign: "center" }]}>TOTAL</Text>
          <Text style={[styles.tableHeaderCell, { flex: 2 }]}></Text>
        </View>
        {RANGES.map((range) => {
          const rangeItems = entry.items.filter((it) => it.range === range);
          if (rangeItems.length === 0) return null;
          return (
            <View key={range}>
              <Text style={[styles.rangeHeader, { color: RANGE_COLORS[range] || MUTED }]}>{rangeLabel(range)}</Text>
              {rangeItems.map((it, i) => {
                const onHand = it.shelfQty + it.backStock;
                const low = onHand < minStock;
                const extras = [
                  it.expired ? `${it.expired} expired` : "",
                  it.damaged ? `${it.damaged} damaged` : "",
                  (it.expired || it.damaged) && it.batchCode ? `batch ${it.batchCode}` : "",
                ]
                  .filter(Boolean)
                  .join(", ");
                return (
                  <View style={styles.tableRow} key={i}>
                    <Text style={[styles.tableCell, { flex: 3 }]}>{it.name}</Text>
                    <Text style={[styles.tableCell, { flex: 1, textAlign: "center" }]}>{it.shelfQty}</Text>
                    <Text style={[styles.tableCell, { flex: 1, textAlign: "center" }]}>{it.backStock}</Text>
                    <Text
                      style={[
                        styles.tableCell,
                        { flex: 1, textAlign: "center", fontFamily: "Helvetica-Bold", color: low ? RED : INK },
                      ]}
                    >
                      {onHand}
                    </Text>
                    <Text style={[styles.tableCell, { flex: 2, color: RED, fontSize: 8 }]}>{extras}</Text>
                  </View>
                );
              })}
            </View>
          );
        })}

        {entry.competitors.length > 0 && (
          <View>
            <Text style={styles.sectionTitle}>Competitor check</Text>
            <View style={styles.tableHeaderRow}>
              <Text style={[styles.tableHeaderCell, { flex: 2 }]}>BRAND</Text>
              <Text style={[styles.tableHeaderCell, { flex: 1, textAlign: "center" }]}>WEIGHT</Text>
              <Text style={[styles.tableHeaderCell, { flex: 3 }]}>DESCRIPTION</Text>
              <Text style={[styles.tableHeaderCell, { flex: 1, textAlign: "right" }]}>PRICE</Text>
            </View>
            {entry.competitors.map((c, i) => (
              <View style={styles.tableRow} key={i}>
                <Text style={[styles.tableCell, { flex: 2 }]}>
                  {i + 1}. {c.brand}
                </Text>
                <Text style={[styles.tableCell, { flex: 1, textAlign: "center", color: MUTED }]}>{c.gram}</Text>
                <Text style={[styles.tableCell, { flex: 3, color: MUTED }]}>{c.description}</Text>
                <Text style={[styles.tableCell, { flex: 1, textAlign: "right", fontFamily: "Helvetica-Bold" }]}>
                  KES {c.price}
                </Text>
              </View>
            ))}
          </View>
        )}

        {entry.signatureUrl ? (
          <View style={{ marginTop: 10 }}>
            <Text style={[styles.summaryLabel, { marginBottom: 4 }]}>SIGNED BY {entry.merchandiser.toUpperCase()}</Text>
            {/* eslint-disable-next-line jsx-a11y/alt-text */}
            <Image src={entry.signatureUrl} style={{ maxWidth: 180, borderRadius: 4 }} />
          </View>
        ) : null}

        <Text style={styles.footer}>Generated automatically by the Rubis Enjoy Stock &amp; Reorder app.</Text>
      </Page>
    </Document>
  );

  return renderToBuffer(doc);
}

const MOVEMENT_TYPE_LABELS: Record<string, string> = {
  DELIVERY: "Delivery",
  SALE: "Sale",
  RETURN: "Return",
  EXPIRED_DAMAGED: "Expired/Damaged",
};

export async function renderMovementSummaryPdf(
  store: { name: string; county: string; type: string },
  entry: {
    type: string;
    date: string;
    time: string;
    merchandiser: string;
    lines: Array<{ productName: string; qty: number; batchCode: string }>;
    deliveryNote: string;
    deliveryNotePhotoUrl: string | null;
    invoiceNumber: string;
    receivedBy: string;
    notes: string;
    signatureUrl: string;
  }
): Promise<Buffer> {
  const typeLabel = MOVEMENT_TYPE_LABELS[entry.type] || entry.type;
  const typeColor = entry.type === "EXPIRED_DAMAGED" ? RED : GREEN_DARK;
  const typeTint = entry.type === "EXPIRED_DAMAGED" ? "#FEF6F5" : "#F3F6E8";
  const isDelivery = entry.type === "DELIVERY";

  const doc = (
    <Document>
      <Page size="A4" style={styles.page}>
        <LogoRow />
        <View style={[styles.headerBand, { backgroundColor: typeColor }]}>
          <Text style={styles.headerType}>{typeLabel.toUpperCase()}</Text>
          <Text style={styles.headerStore}>{store.name.trim()}</Text>
          <Text style={styles.headerSub}>
            {store.county} · {store.type}
          </Text>
        </View>

        <View style={[styles.summaryCard, { backgroundColor: typeTint }]}>
          {isDelivery ? (
            <View style={{ flexDirection: "row" }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.summaryLabel}>DELIVERY NOTE NR</Text>
                <Text style={styles.summaryValue}>{entry.deliveryNote}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.summaryLabel}>INVOICE NR</Text>
                <Text style={styles.summaryValue}>{entry.invoiceNumber}</Text>
              </View>
            </View>
          ) : (
            entry.lines.map((l, i) => (
              <Text key={i} style={styles.summaryValue}>
                {l.qty} × {l.productName}
                {l.batchCode ? ` — batch ${l.batchCode}` : ""}
              </Text>
            ))
          )}
        </View>

        <DetailRow label="Date" value={entry.time ? `${entry.date} at ${entry.time}` : entry.date} />
        {entry.merchandiser ? <DetailRow label="Logged by" value={entry.merchandiser} /> : null}
        {isDelivery && entry.receivedBy ? <DetailRow label="Received by" value={entry.receivedBy} /> : null}

        {entry.notes ? <Text style={[styles.notes, { marginTop: 10 }]}>Notes: {entry.notes}</Text> : null}

        {isDelivery && entry.deliveryNotePhotoUrl ? (
          <View style={{ marginTop: 10 }}>
            <Text style={[styles.summaryLabel, { marginBottom: 4 }]}>DELIVERY NOTE</Text>
            {entry.deliveryNotePhotoUrl.toLowerCase().endsWith(".pdf") ? (
              <Link src={entry.deliveryNotePhotoUrl} style={{ fontSize: 10, color: GREEN_DARK }}>
                View delivery note (PDF)
              </Link>
            ) : (
              // eslint-disable-next-line jsx-a11y/alt-text
              <Image src={entry.deliveryNotePhotoUrl} style={{ maxWidth: 300, borderRadius: 4 }} />
            )}
          </View>
        ) : null}

        {entry.signatureUrl ? (
          <View style={{ marginTop: 10 }}>
            <Text style={[styles.summaryLabel, { marginBottom: 4 }]}>
              SIGNED{entry.merchandiser ? ` BY ${entry.merchandiser.toUpperCase()}` : ""}
            </Text>
            {/* eslint-disable-next-line jsx-a11y/alt-text */}
            <Image src={entry.signatureUrl} style={{ maxWidth: 180, borderRadius: 4 }} />
          </View>
        ) : null}

        <Text style={styles.footer}>Generated automatically by the Rubis Enjoy Stock &amp; Reorder app.</Text>
      </Page>
    </Document>
  );

  return renderToBuffer(doc);
}

export async function renderOrderSummaryPdf(
  store: { name: string; county: string; type: string },
  items: Array<{ sku: string; flavour: string; reorder: number }>,
  odooOrderName: string | null,
  orderRef: string,
  placedByName: string,
  placedByFunction: string,
  signatureUrl: string | null,
  deliveryAddress: string | null = null,
  note: string | null = null
): Promise<Buffer> {
  const doc = (
    <Document>
      <Page size="A4" style={styles.page}>
        <LogoRow />
        <View style={[styles.headerBand, { backgroundColor: GREEN_DARK }]}>
          <Text style={styles.headerType}>LOCAL PURCHASE ORDER (LPO)</Text>
          <Text style={styles.headerStore}>{store.name.trim()}</Text>
          <Text style={styles.headerSub}>
            {store.county} · {store.type}
          </Text>
        </View>

        <DetailRow label="LPO number" value={orderRef} />
        <DetailRow label="Date" value={signingDate()} />
        <DetailRow label="Placed by" value={placedByName} />
        <DetailRow label="Function" value={placedByFunction} />
        {deliveryAddress ? <DetailRow label="Delivery address" value={deliveryAddress} /> : null}
        {odooOrderName ? <DetailRow label="Odoo Sales Order" value={odooOrderName} /> : null}

        <View style={{ marginTop: 10 }}>
          <View style={styles.tableHeaderRow}>
            <Text style={[styles.tableHeaderCell, { flex: 3 }]}>PRODUCT</Text>
            <Text style={[styles.tableHeaderCell, { flex: 1, textAlign: "center" }]}>QTY</Text>
          </View>
          {items.map((it, i) => (
            <View style={styles.tableRow} key={i}>
              <View style={{ flex: 3 }}>
                <Text style={styles.tableCell}>{it.flavour}</Text>
                <Text style={{ fontSize: 7, color: MUTED }}>{it.sku}</Text>
              </View>
              <Text style={[styles.tableCell, { flex: 1, textAlign: "center", fontFamily: "Helvetica-Bold" }]}>
                {it.reorder}
              </Text>
            </View>
          ))}
        </View>

        {note ? (
          <View style={{ marginTop: 10 }}>
            <Text style={[styles.summaryLabel, { marginBottom: 4 }]}>NOTE</Text>
            <Text style={styles.tableCell}>{note}</Text>
          </View>
        ) : null}

        {signatureUrl ? (
          <View style={{ marginTop: 10 }}>
            <Text style={[styles.summaryLabel, { marginBottom: 4 }]}>SIGNED ON {signingDate().toUpperCase()}</Text>
            {/* eslint-disable-next-line jsx-a11y/alt-text */}
            <Image src={signatureUrl} style={{ maxWidth: 180, borderRadius: 4 }} />
          </View>
        ) : null}

        <Text style={styles.footer}>
          Placed directly from the branch's own reorder list in the Rubis Enjoy Stock &amp; Reorder app.
        </Text>
      </Page>
    </Document>
  );

  return renderToBuffer(doc);
}

type Column = { label: string; width?: number; right?: boolean };

function SummaryTable({ columns, rows }: { columns: Column[]; rows: string[][] }) {
  const cell = (c: Column) => ({
    ...(c.width ? { width: c.width } : { flex: 1 }),
    textAlign: c.right ? ("right" as const) : ("left" as const),
    paddingRight: 6,
  });
  return (
    <View style={{ marginBottom: 14 }}>
      <View style={styles.tableHeaderRow} minPresenceAhead={40}>
        {columns.map((c) => (
          <Text key={c.label} style={[styles.tableHeaderCell, cell(c)]}>
            {c.label.toUpperCase()}
          </Text>
        ))}
      </View>
      {rows.map((r, i) => (
        <View key={i} style={styles.tableRow} wrap={false}>
          {r.map((v, j) => (
            <Text key={j} style={[styles.tableCell, cell(columns[j])]}>
              {v}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

const shortDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Month-end stock control of all branches: who counted, what is short, who still has to count. */
export async function renderStockSummaryPdf(s: StockSummary): Promise<Buffer> {
  const num = (n: number) => n.toLocaleString("en-US");
  const figures: Array<[string, string]> = [
    ["BRANCHES COUNTED", `${s.counted.length} of ${s.totalStores}`],
    ["WITH EMPTY PRODUCTS", num(s.totals.storesWithGaps)],
    ["PACKS TO REORDER", num(s.totals.reorder)],
    ["REORDER VALUE", fmtKES(s.totals.value)],
  ];

  return renderToBuffer(
    <Document title={`Rubis stock control ${s.roundDate}`}>
      <Page size="A4" style={styles.page}>
        <LogoRow />
        <View style={[styles.headerBand, { backgroundColor: GREEN }]}>
          <Text style={styles.headerType}>STOCK CONTROL SUMMARY</Text>
          <Text style={styles.headerStore}>Rubis, all branches</Text>
          <Text style={styles.headerSub}>Month-end count of {longDate(new Date(`${s.roundDate}T00:00:00Z`))}</Text>
        </View>

        <View style={[styles.summaryCard, { backgroundColor: "#F3F6E8", flexDirection: "row" }]}>
          {figures.map(([label, value]) => (
            <View key={label} style={{ flex: 1, paddingRight: 6 }}>
              <Text style={styles.summaryLabel}>{label}</Text>
              <Text style={[styles.summaryValue, { fontSize: 13 }]}>{value}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.notes}>
          Made on {signingDate()}. Stock and reorder figures cover only the branches that counted in the last 2
          days of the month or later.
        </Text>

        {s.counted.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>Products</Text>
            <SummaryTable
              columns={[
                { label: "Product" },
                { label: "In stock", width: 65, right: true },
                { label: "Branches empty", width: 90, right: true },
                { label: "To reorder", width: 70, right: true },
              ]}
              rows={s.products.map((p) => [
                `${p.flavour}, ${p.range}`,
                num(p.packs),
                p.orderable ? num(p.storesOut) : "-",
                p.orderable ? num(p.reorder) : "Not ordered",
              ])}
            />
            <Text style={styles.sectionTitle}>Branches that counted ({s.counted.length})</Text>
            <SummaryTable
              columns={[
                { label: "Branch" },
                { label: "Count date", width: 65 },
                { label: "In stock", width: 50, right: true },
                { label: "Empty", width: 42, right: true },
                { label: "Low", width: 36, right: true },
                { label: "Reorder", width: 50, right: true },
                { label: "Value", width: 72, right: true },
              ]}
              rows={s.counted.map((c) => [
                `${c.name}, ${c.county}`,
                shortDate(c.date),
                num(c.packs),
                num(c.outOfStock),
                num(c.belowMinimum),
                num(c.reorder),
                fmtKES(c.value),
              ])}
            />
          </>
        )}

        <Text style={styles.sectionTitle}>Branches that did not count ({s.notCounted.length})</Text>
        {s.notCounted.length === 0 ? (
          <Text style={styles.notes}>All branches counted.</Text>
        ) : (
          <SummaryTable
            columns={[{ label: "Branch" }, { label: "Phone", width: 110 }, { label: "Last count", width: 80 }]}
            rows={s.notCounted.map((n) => [
              `${n.name}, ${n.county}`,
              n.phone || "No number",
              n.lastDate ? shortDate(n.lastDate) : "Never",
            ])}
          />
        )}
        <Text style={styles.footer}>
          Empty = products with no packs left. Low = below the minimum stock but not empty. Both count only products that
          can be ordered. Values use the app prices.
        </Text>
      </Page>
    </Document>
  );
}
