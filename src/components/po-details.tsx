import { fmtDate, inrExact } from "@/lib/format";
import type { PurchaseOrder } from "@/lib/po-import";

const money = (value: number | null) => (value == null ? "—" : inrExact(value));

/** The facts read from a purchase order. */
export function PoDetails({ po }: { po: PurchaseOrder }) {
  const facts: [string, string][] = [
    ["PO number", po.orderNo],
    ["PO date", po.orderDate ? fmtDate(po.orderDate) : ""],
    ["Contractor on PO", po.vendor.name],
    ["Delivery date", po.deliveryDate ? fmtDate(po.deliveryDate) : ""],
    ["Site", po.site],
  ];
  const totals: [string, number | null][] = [
    ["Amount before GST", po.subtotal],
    ["GST", po.gstAmount],
    ["TDS deducted", po.tdsAmount],
    ["PO grand total", po.grandTotal],
  ];
  return (
    <div className="space-y-4 text-sm">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
        {facts
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="mt-0.5 break-words font-medium">{value}</dd>
            </div>
          ))}
      </dl>
      <ul className="divide-y divide-border border-y border-border">
        {po.items.map((item, index) => (
          <li key={index} className="flex justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="break-words">{item.description}</p>
              <p className="text-xs text-muted-foreground">
                {item.quantity ?? "—"} {item.unit} × {money(item.rate)}
              </p>
            </div>
            <span className="num shrink-0 font-medium">{money(item.amount)}</span>
          </li>
        ))}
      </ul>
      <dl className="space-y-1">
        {totals
          .filter(([, value]) => value != null)
          .map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3 last:font-semibold">
              <dt>{label}</dt>
              <dd className="num">{money(value)}</dd>
            </div>
          ))}
      </dl>
      {po.paymentTerms && (
        <div>
          <p className="text-xs text-muted-foreground">Payment terms</p>
          <p className="mt-0.5 whitespace-pre-wrap break-words">{po.paymentTerms}</p>
        </div>
      )}
    </div>
  );
}
