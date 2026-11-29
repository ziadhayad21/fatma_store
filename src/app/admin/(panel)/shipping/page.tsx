import { ShippingForm } from "@/components/admin/ShippingForm";
import { requireAdmin } from "@/lib/admin/auth";
import { governorates } from "@/lib/governorates";

export const metadata = { title: "الشحن" };

export default async function ShippingPage() {
  const { supabase } = await requireAdmin();
  const [{ data: rateRows }, { data: placeRows }] = await Promise.all([
    supabase.from("shipping_rates").select("governorate, fee"),
    supabase.from("shipping_places").select("id, name, fee").order("name"),
  ]);
  const byName = new Map((rateRows ?? []).map((r) => [r.governorate as string, r.fee === null ? null : Number(r.fee)]));
  const rates = governorates.map((g) => ({
    governorate: g,
    fee: byName.get(g) ?? null,
  }));
  const places = (placeRows ?? []).map((p) => ({
    id: p.id as string,
    name: p.name as string,
    fee: Number(p.fee),
  }));
  return (
    <>
      <div className="adm-head">
        <div>
          <h1>أسعار الشحن</h1>
          <p className="adm-sub">سعر الشحن لكل محافظة، مع إمكانية إضافة أماكن مستقلة بأسعار شحن مخصصة.</p>
        </div>
      </div>
      <ShippingForm rates={rates} places={places} />
    </>
  );
}
