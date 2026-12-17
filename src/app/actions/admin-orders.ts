"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { isOrderStatus, RETURN_REASON_MAX } from "@/lib/order-status";

export type StatusState = { ok: boolean; message: string; submittedStatus?: string };

export async function updateOrderStatus(_prev: StatusState, formData: FormData): Promise<StatusState> {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const status = formData.get("status");
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) || !isOrderStatus(status)) {
    return { ok: false, message: "بيانات غير صحيحة." };
  }

  const rawReason = formData.get("return_reason");
  const reason = typeof rawReason === "string" ? rawReason.trim() : "";
  if (status === "returned" && (!reason || reason.length > RETURN_REASON_MAX)) {
    return { ok: false, message: "اكتب سبب الإرجاع (حتى ١٠٠٠ حرف).", submittedStatus: status };
  }

  if (["prepared", "shipped", "delivered", "returned"].includes(status)) {
    const { data: order } = await supabase.from("orders").select("deposit_status").eq("id", id).maybeSingle();
    if (order?.deposit_status && order.deposit_status !== "confirmed") return { ok: false, message: "لازم تراجع وتؤكد العربون من تفاصيل الطلب الأول.", submittedStatus: status };
  }
  const update = { status, return_reason: status === "returned" ? reason : null };
  const { data, error } = await supabase.from("orders").update(update).eq("id", id).select("id");
  if (error || !data?.length) return { ok: false, message: "تعذّر تحديث الحالة.", submittedStatus: status };
  revalidatePath("/admin");
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${id}`);
  revalidatePath(`/order/${id}`);
  return { ok: true, message: "اتحدّثت الحالة.", submittedStatus: status };
}

export type OrderEditState = { ok: boolean; message: string };

/** The RPC raises English codes; the screen shows them in Arabic. */
const EDIT_ERRORS: Record<string, string> = {
  "not allowed": "مش مسموح.",
  "order not found": "الطلب مش موجود.",
  "order needs at least one item": "الطلب لازم يبقى فيه منتج واحد على الأقل.",
  "item does not belong to the order": "في منتج مش تابع للطلب ده.",
  "invalid quantity or price": "الكمية من 1 لـ 50، والسعر مش أقل من صفر.",
  "invalid name on piece": "الاسم المطبوع على القطعة مش مظبوط: من 1 لـ 18 حرف للمنتجات اللي نوعها «اكتب اسمك عليه»، وحتى 40 لغيره.",
  "invalid customer details": "راجع بيانات العميل: الاسم، الموبايل، المنطقة، العنوان، والملاحظات.",
  "shipping fee is not set for this governorate": "سعر الشحن مش متحدد للمحافظة دي — ظبطه من صفحة الشحن الأول.",
  "shipping cannot be negative": "سعر الشحن مش أقل من صفر.",
  "deposit details cannot be removed or changed": "مقدرناش نعدّل السعر بسبب قيود العربون. جرّب من غير تغيير الإجمالي.",
};

/**
 * Saves an edited order through public.admin_update_order, the one path allowed to re-price an order.
 * The RPC checks is_admin(), recomputes subtotal/shipping/total from the lines and keeps the deposit state.
 */
export async function updateOrder(formData: FormData): Promise<OrderEditState> {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return { ok: false, message: "بيانات غير صحيحة." };

  let items: unknown = null;
  try {
    items = JSON.parse(String(formData.get("items") ?? "[]"));
  } catch {
    return { ok: false, message: "بيانات المنتجات غير صحيحة." };
  }
  if (!Array.isArray(items) || items.length === 0) return { ok: false, message: "الطلب لازم يبقى فيه منتج واحد على الأقل." };

  const { error } = await supabase.rpc("admin_update_order", {
    p_order: {
      id,
      customer_name: String(formData.get("customer_name") ?? ""),
      phone: String(formData.get("phone") ?? ""),
      governorate: String(formData.get("governorate") ?? ""),
      area: String(formData.get("area") ?? ""),
      address: String(formData.get("address") ?? ""),
      notes: String(formData.get("notes") ?? ""),
      shipping: String(formData.get("shipping") ?? ""),
    },
    p_items: items,
  });
  if (error) return { ok: false, message: EDIT_ERRORS[error.message] ?? "تعذّر حفظ التعديلات. جرّب تاني." };

  revalidatePath("/admin");
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${id}`);
  revalidatePath(`/admin/orders/${id}/edit`);
  revalidatePath(`/order/${id}`);
  return { ok: true, message: "اتحفظت التعديلات." };
}

export async function confirmOrderDeposit(_prev: StatusState, formData: FormData): Promise<StatusState> {
  const { supabase } = await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return { ok: false, message: "بيانات غير صحيحة." };
  const { data, error } = await supabase.from("orders").update({ deposit_status: "confirmed" }).eq("id", id).eq("deposit_status", "submitted").not("payment_proof_path", "is", null).select("id");
  if (error || !data?.length) return { ok: false, message: "تعذّر تأكيد العربون. راجع إثبات التحويل وحالة الطلب." };
  revalidatePath("/admin/orders");
  revalidatePath(`/admin/orders/${id}`);
  revalidatePath(`/order/${id}`);
  return { ok: true, message: "تم تأكيد العربون بعد المراجعة." };
}
