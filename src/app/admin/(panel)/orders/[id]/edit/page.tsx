import Link from "next/link";
import { notFound } from "next/navigation";
import { OrderEditForm, type EditItem } from "@/components/admin/OrderEditForm";
import { requireAdmin } from "@/lib/admin/auth";
import { formatDay } from "@/lib/admin/format";
import { governorates } from "@/lib/governorates";
import { isOrderStatus, STATUS_AR } from "@/lib/order-status";
import type { ProductImage } from "@/lib/types";

export const metadata = { title: "تعديل الطلب" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Row = {
  id: string;
  name_snapshot: string;
  mode: "standard" | "name" | "design";
  text: string | null;
  custom_name: string | null;
  qty: number;
  unit_price: number | string;
  pieces: unknown[] | null;
  product_id: string | null;
  product_image_snapshot: ProductImage | null;
};

export default async function OrderEditPage({ params }: PageProps<"/admin/orders/[id]/edit">) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase } = await requireAdmin();

  const [{ data: order }, { data: rates }] = await Promise.all([
    supabase
      .from("orders")
      .select(
        "id, number, status, created_at, customer_name, phone, governorate, area, address, notes, subtotal, shipping, total, deposit_amount, deposit_status, deposit_percent, order_items(id, name_snapshot, mode, text, custom_name, qty, unit_price, pieces, product_id, product_image_snapshot)",
      )
      .eq("id", id)
      .maybeSingle(),
    supabase.from("shipping_rates").select("governorate, fee"),
  ]);
  if (!order) notFound();
  const status = String(order.status);

  const rows = (order.order_items ?? []) as Row[];
  // the same thumbnail the order page shows: the product photo at the time of the order
  const ids = [...new Set(rows.map((r) => r.product_id).filter((x): x is string => !!x))];
  const { data: prods } = ids.length
    ? await supabase.from("products").select("id, images").in("id", ids)
    : { data: [] as { id: string; images: ProductImage[] | null }[] };
  const photos = new Map((prods ?? []).map((p) => [p.id, (p.images as ProductImage[] | null)?.[0] ?? null]));

  const fees: Record<string, number | null> = {};
  for (const r of rates ?? []) fees[String(r.governorate)] = r.fee === null ? null : Number(r.fee);

  const items: EditItem[] = ((order.order_items ?? []) as Row[])
    .slice()
    .sort((a, b) => a.name_snapshot.localeCompare(b.name_snapshot, "ar"))
    .map((it) => {
      const couples = (it.pieces?.length ?? 0) > 0;
      return {
        id: it.id,
        name_snapshot: it.name_snapshot,
        mode: it.mode,
        // couples names live on their pieces: this screen does not rewrite them
        name: couples ? "" : ((it.custom_name ?? "").trim() || (it.mode === "name" ? (it.text ?? "").trim() : "")),
        nameLocked: couples,
        qty: Number(it.qty),
        unit_price: Number(it.unit_price),
        image: it.product_image_snapshot ?? (it.product_id ? photos.get(it.product_id) ?? null : null),
      };
    });
  return (
    <div className="adm-order-screen adm-od">
      <header className="adm-od-head">
        <div className="adm-od-title">
          <Link href={`/admin/orders/${order.id}`} className="adm-od-back">← رجوع للطلب</Link>
          <div className="adm-od-title-row">
            <h1>تعديل الطلب <bdi dir="ltr">#{order.number}</bdi></h1>
            {isOrderStatus(status) && (
              <span className="adm-pill" data-s={status}>{STATUS_AR[status]}</span>
            )}
          </div>
          <time className="adm-sub" dateTime={order.created_at}>{formatDay(order.created_at)}</time>
        </div>
      </header>

      <OrderEditForm
        order={{
          id: order.id,
          number: order.number,
          customer_name: order.customer_name,
          phone: order.phone,
          governorate: order.governorate,
          area: order.area,
          address: order.address,
          notes: order.notes ?? "",
          shipping: Number(order.shipping),
          total: Number(order.total),
          deposit_amount: Number(order.deposit_amount ?? 0),
          deposit_status: order.deposit_status ?? null,
          deposit_percent: order.deposit_percent === null ? null : Number(order.deposit_percent),
        }}
        items={items}
        fees={fees}
        governorates={governorates}
      />
    </div>
  );
}
