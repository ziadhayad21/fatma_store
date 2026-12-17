"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState, useTransition } from "react";
import { updateOrder } from "@/app/actions/admin-orders";
import { formatPrice } from "@/lib/format";
import { roundMoney } from "@/lib/pricing/discount";

export type EditItem = {
  id: string;
  name_snapshot: string;
  mode: "standard" | "name" | "design";
  /** the name printed on the piece today (text for «اكتب اسمك عليه», custom_name otherwise) */
  name: string;
  /** couples items keep their names on the pieces */
  nameLocked: boolean;
  qty: number;
  unit_price: number;
  /** the product photo, when there is one */
  image?: { src: string; position?: string } | null;
};

type Props = {
  order: {
    id: string;
    number: number | string;
    customer_name: string;
    phone: string;
    governorate: string;
    area: string;
    address: string;
    notes: string;
    shipping: number;
    total: number;
    deposit_amount: number;
    deposit_status: string | null;
    deposit_percent: number | null;
  };
  items: EditItem[];
  /** governorate → shipping fee (null = not set yet) */
  fees: Record<string, number | null>;
  governorates: readonly string[];
};

const MODE_LABEL: Record<EditItem["mode"], string> = {
  name: "اكتب اسمك عليه",
  design: "بتصميم العميل",
  standard: "زي ما هو",
};

const PHONE = /^01[0125][0-9]{8}$/;

/**
 * Every field of an order in one form. Nothing is written until the admin confirms the dialog,
 * which shows the money before and after (total + what is still to collect).
 */
export function OrderEditForm({ order, items, fees, governorates }: Props) {
  const router = useRouter();
  const uid = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");

  const [name, setName] = useState(order.customer_name);
  const [phone, setPhone] = useState(order.phone);
  const [governorate, setGovernorate] = useState(order.governorate);
  const [area, setArea] = useState(order.area);
  const [address, setAddress] = useState(order.address);
  const [notes, setNotes] = useState(order.notes);
  const [shipping, setShipping] = useState(String(order.shipping));
  const [lines, setLines] = useState<EditItem[]>(items);

  const shippingValue = Number(shipping);
  const shippingOk = Number.isFinite(shippingValue) && shippingValue >= 0;
  const subtotal = roundMoney(lines.reduce((sum, l) => sum + Number(l.unit_price) * Number(l.qty), 0));
  const total = roundMoney(subtotal + (shippingOk ? shippingValue : 0));
  const depositPaid = order.deposit_status === "confirmed" ? order.deposit_amount : 0;
  const remaining = roundMoney(total - depositPaid);
  const oldRemaining = roundMoney(order.total - depositPaid);
  const newDeposit = order.deposit_percent === null ? null : roundMoney(total * (order.deposit_percent / 100));

  const errors = useMemo(() => {
    const e: Record<string, string> = {};
    if (name.trim().length < 2) e.name = "اكتب اسم العميل (حرفين على الأقل).";
    if (!PHONE.test(phone.trim())) e.phone = "رقم موبايل مصري صحيح: 11 رقم يبدأ ب 010 أو 011 أو 012 أو 015.";
    if (!area.trim()) e.area = "اكتب المنطقة.";
    if (address.trim().length < 3) e.address = "اكتب العنوان.";
    if (notes.length > 1000) e.notes = "الملاحظات أقصى 1000 حرف.";
    if (!shippingOk) e.shipping = "اكتب سعر شحن صحيح.";
    for (const l of lines) {
      if (!l.nameLocked) {
        const n = l.name.trim();
        if (l.mode === "name" && (n.length < 1 || n.length > 18)) e[`name-${l.id}`] = "الاسم المطبوع مطلوب، من 1 لـ 18 حرف.";
        if (l.mode !== "name" && n.length > 40) e[`name-${l.id}`] = "الاسم المطبوع أقصى 40 حرف.";
      }
      if (!(Number(l.qty) >= 1 && Number(l.qty) <= 50)) e[`qty-${l.id}`] = "من 1 لـ 50.";
      if (!(Number(l.unit_price) >= 0)) e[`price-${l.id}`] = "سعر غير صحيح.";
    }
    return e;
  }, [name, phone, area, address, notes, shippingOk, lines]);
  const valid = Object.keys(errors).length === 0;

  const changedFields = [
    name !== order.customer_name ? "الاسم" : "",
    phone !== order.phone ? "الموبايل" : "",
    governorate !== order.governorate ? "المحافظة" : "",
    area !== order.area ? "المنطقة" : "",
    address !== order.address ? "العنوان" : "",
    notes !== order.notes ? "الملاحظات" : "",
    lines.some((l, i) => l.name !== items[i].name) ? "الاسم المطبوع" : "",
    lines.some((l, i) => Number(l.qty) !== items[i].qty) ? "الكميات" : "",
    lines.some((l, i) => Number(l.unit_price) !== items[i].unit_price) ? "أسعار المنتجات" : "",
  ].filter(Boolean);

  const moneyRows = [
    { label: "الشحن", was: order.shipping, now: shippingOk ? shippingValue : 0 },
    { label: "الإجمالي", was: order.total, now: total, key: true },
    { label: "المتبقي عند الاستلام", was: oldRemaining, now: remaining, key: true },
  ].filter((r) => r.was !== r.now);

  const nothingToSave = moneyRows.length === 0 && changedFields.length === 0;

  function pickGovernorate(next: string) {
    setGovernorate(next);
    const fee = fees[next];
    setShipping(typeof fee === "number" ? String(fee) : "");
  }

  function setLine(id: string, patch: Partial<EditItem>) {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  function openDialog() {
    setError("");
    if (!valid || nothingToSave) return;
    dialog.current?.showModal();
  }

  function save() {
    const fd = new FormData();
    fd.set("id", order.id);
    fd.set("customer_name", name.trim());
    fd.set("phone", phone.trim());
    fd.set("governorate", governorate);
    fd.set("area", area.trim());
    fd.set("address", address.trim());
    fd.set("notes", notes);
    fd.set("shipping", String(shippingValue));
    fd.set(
      "items",
      JSON.stringify(
        lines.map((l) => ({
          id: l.id,
          qty: Number(l.qty),
          unit_price: Number(l.unit_price),
          // a locked (couples) line sends no name at all: its names live on the pieces
          ...(l.nameLocked ? {} : { name: l.name.trim() }),
        })),
      ),
    );
    start(async () => {
      const res = await updateOrder(fd);
      if (!res.ok) {
        setError(res.message);
        return;
      }
      dialog.current?.close();
      router.push(`/admin/orders/${order.id}?saved=1`);
      router.refresh();
    });
  }

  const sentence = (() => {
    const totalRow = moneyRows.find((r) => r.label === "الإجمالي");
    const restRow = moneyRows.find((r) => r.label === "المتبقي عند الاستلام");
    const parts: string[] = [];
    if (totalRow) parts.push(`الإجمالي اتغير من ${formatPrice(totalRow.was)} لـ ${formatPrice(totalRow.now)}`);
    if (restRow) parts.push(`والمتبقي عند الاستلام من ${formatPrice(restRow.was)} لـ ${formatPrice(restRow.now)}`);
    if (!parts.length) return "مفيش تغيير في السعر. التعديل هيحفظ بيانات الطلب بس.";
    return `${parts.join("، ")}. راجع الفرق قبل الحفظ.`;
  })();

  return (
    <>
      <form
        className="adm-od-grid"
        onSubmit={(event) => {
          event.preventDefault();
          openDialog();
        }}
      >
        <div className="adm-od-main">
          <section className="adm-card" aria-labelledby={`${uid}-customer`}>
            <h2 id={`${uid}-customer`}>بيانات العميل</h2>
            <div className="adm-row" style={{ marginTop: 12 }}>
              <div className={`adm-f${name !== order.customer_name ? " adm-changed" : ""}`}>
                <label htmlFor={`${uid}-name`}>الاسم</label>
                <input id={`${uid}-name`} type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} dir="auto" />
                {errors.name && <span className="adm-err" role="alert">{errors.name}</span>}
              </div>
              <div className={`adm-f${phone !== order.phone ? " adm-changed" : ""}`}>
                <label htmlFor={`${uid}-phone`}>الموبايل</label>
                <input id={`${uid}-phone`} type="text" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} dir="ltr" />
                {errors.phone && <span className="adm-err" role="alert">{errors.phone}</span>}
              </div>
            </div>
            <div className="adm-row" style={{ marginTop: 12 }}>
              <div className={`adm-f${governorate !== order.governorate ? " adm-changed" : ""}`}>
                <label htmlFor={`${uid}-gov`}>المحافظة</label>
                <select id={`${uid}-gov`} value={governorate} onChange={(e) => pickGovernorate(e.target.value)}>
                  {governorates.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
                <span className="adm-hint">
                  {typeof fees[governorate] === "number"
                    ? `سعر الشحن للمحافظة: ${formatPrice(fees[governorate] as number)}`
                    : "سعر الشحن مش متحدد للمحافظة دي — ظبطه من صفحة الشحن الأول."}
                </span>
              </div>
              <div className={`adm-f${area !== order.area ? " adm-changed" : ""}`}>
                <label htmlFor={`${uid}-area`}>المنطقة</label>
                <input id={`${uid}-area`} type="text" value={area} onChange={(e) => setArea(e.target.value)} maxLength={120} dir="auto" />
                {errors.area && <span className="adm-err" role="alert">{errors.area}</span>}
              </div>
            </div>
            <div className={`adm-f${address !== order.address ? " adm-changed" : ""}`} style={{ marginTop: 12 }}>
              <label htmlFor={`${uid}-address`}>العنوان</label>
              <textarea id={`${uid}-address`} value={address} onChange={(e) => setAddress(e.target.value)} maxLength={500} rows={2} dir="auto" />
              {errors.address && <span className="adm-err" role="alert">{errors.address}</span>}
            </div>
            <div className={`adm-f${notes !== order.notes ? " adm-changed" : ""}`} style={{ marginTop: 12 }}>
              <label htmlFor={`${uid}-notes`}>ملاحظات الطلب</label>
              <textarea id={`${uid}-notes`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} rows={2} dir="auto" />
              <span className="adm-hint">{notes.length}/1000</span>
              {errors.notes && <span className="adm-err" role="alert">{errors.notes}</span>}
            </div>
          </section>

          <section className="adm-card" aria-labelledby={`${uid}-items`} style={{ marginTop: 16 }}>
            <h2 id={`${uid}-items`}>المنتجات</h2>
            <div>
              {lines.map((line) => (
                <div className="adm-ed-item" key={line.id}>
                  {line.image?.src ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a stored snapshot, not optimizable
                    <img className="adm-ed-thumb" src={line.image.src} alt="" style={{ objectPosition: line.image.position }} />
                  ) : (
                    <span className="adm-ed-thumb" aria-hidden="true" />
                  )}
                  <div>
                    <div className="adm-ed-name" dir="auto">{line.name_snapshot}</div>
                    <div className="adm-ed-sub">{MODE_LABEL[line.mode]}</div>
                  </div>
                  <div className="adm-f">
                    <label htmlFor={`${uid}-q-${line.id}`}>الكمية</label>
                    <input
                      id={`${uid}-q-${line.id}`}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={50}
                      value={line.qty}
                      onChange={(e) => setLine(line.id, { qty: Number(e.target.value) })}
                    />
                    {errors[`qty-${line.id}`] && <span className="adm-err" role="alert">{errors[`qty-${line.id}`]}</span>}
                  </div>
                  <div className={`adm-f${Number(line.unit_price) !== items.find((x) => x.id === line.id)?.unit_price ? " adm-changed" : ""}`}>
                    <label htmlFor={`${uid}-p-${line.id}`}>سعر القطعة</label>
                    <input
                      id={`${uid}-p-${line.id}`}
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      value={line.unit_price}
                      onChange={(e) => setLine(line.id, { unit_price: Number(e.target.value) })}
                    />
                    {errors[`price-${line.id}`] && <span className="adm-err" role="alert">{errors[`price-${line.id}`]}</span>}
                  </div>
                  <div className="adm-ed-line-total">{formatPrice(roundMoney(Number(line.unit_price) * Number(line.qty)))}</div>
                  {line.nameLocked ? (
                    <p className="adm-hint adm-ed-namefield">أسماء قطع الباكدج بتتعدل من قطعها، مش من هنا.</p>
                  ) : (
                    <div className="adm-f adm-ed-namefield">
                      <label htmlFor={`${uid}-n-${line.id}`}>
                        الاسم المطبوع على القطعة{" "}
                        <span className="adm-hint">{line.mode === "name" ? "(مطلوب، حتى 18 حرف)" : "(اختياري، حتى 40 حرف)"}</span>
                      </label>
                      <input
                        id={`${uid}-n-${line.id}`}
                        type="text"
                        value={line.name}
                        onChange={(e) => setLine(line.id, { name: e.target.value })}
                        maxLength={line.mode === "name" ? 18 : 40}
                        dir="auto"
                      />
                      {errors[`name-${line.id}`] && <span className="adm-err" role="alert">{errors[`name-${line.id}`]}</span>}
                    </div>
                  )}
                </div>
              ))}
              <div className="adm-ed-total-row">
                <span>إجمالي المنتجات</span>
                <strong>{formatPrice(subtotal)}</strong>
              </div>
            </div>
          </section>
        </div>

        <aside className="adm-od-side">
            <section className="adm-card" aria-labelledby={`${uid}-pay`}>
              <h2 id={`${uid}-pay`}>الدفع</h2>
              <div className={`adm-f${shipping !== String(order.shipping) ? " adm-changed" : ""}`} style={{ marginTop: 12 }}>
                <label htmlFor={`${uid}-ship`}>الشحن</label>
                <input
                  id={`${uid}-ship`}
                  type="text"
                  inputMode="decimal"
                  value={shipping}
                  onChange={(e) => setShipping(e.target.value)}
                />
                <span className="adm-hint">
                  بيتحسب من المحافظة ({formatPrice(typeof fees[governorate] === "number" ? (fees[governorate] as number) : 0)})، وتقدر تعدله.
                </span>
                {errors.shipping && <span className="adm-err" role="alert">{errors.shipping}</span>}
              </div>
              <dl className="adm-od-dl adm-od-money" style={{ marginTop: 12 }}>
                <dt>المنتجات</dt><dd>{formatPrice(subtotal)}</dd>
                <dt>الشحن</dt><dd>{formatPrice(shippingOk ? shippingValue : 0)}</dd>
                <dt className="total">الإجمالي</dt><dd className="total">{formatPrice(total)}</dd>
                {order.deposit_status && (
                  <>
                    <dt>العربون{order.deposit_percent ? ` (${order.deposit_percent}%)` : ""}</dt>
                    <dd>{formatPrice(order.deposit_status === "confirmed" ? order.deposit_amount : (newDeposit ?? order.deposit_amount))}</dd>
                  </>
                )}
              </dl>
              <div className="adm-od-collect">
                <span>المتبقي عند الاستلام</span>
                <strong>{formatPrice(remaining)}</strong>
                {order.deposit_status !== "confirmed" && order.deposit_status && newDeposit !== null && (
                  <small>{formatPrice(roundMoney(total - newDeposit))} بعد تأكيد العربون</small>
                )}
              </div>
          </section>

          <div className="adm-ed-bar">
            <button type="submit" className="adm-btn primary" disabled={pending || !valid || nothingToSave}>
              حفظ التعديلات
            </button>
            <Link href={`/admin/orders/${order.id}`} className="adm-btn ghost">إلغاء</Link>
            <span className="adm-hint">{nothingToSave ? "مفيش تغييرات لسه." : "هيظهرلك ملخص الفرق قبل الحفظ."}</span>
          </div>
        </aside>
      </form>

      <dialog ref={dialog} className="adm-status-dialog adm-diff-dialog" aria-labelledby={`${uid}-dt`}>
        <div className="adm-dialog-header">
          <h2 id={`${uid}-dt`} className="adm-dialog-title">تأكيد حفظ التعديلات</h2>
          <p className="adm-dialog-desc">{sentence}</p>
        </div>

        {moneyRows.length > 0 && (
          <ul className="adm-diff">
            {moneyRows.map((r) => {
              const delta = roundMoney(r.now - r.was);
              return (
                <li className={`adm-diff-row${r.key ? " key" : ""}`} key={r.label}>
                  <span className="adm-diff-label">{r.label}</span>
                  <span className="adm-diff-old">{formatPrice(r.was)}</span>
                  <span className="adm-diff-arrow" aria-hidden="true">←</span>
                  <span className="adm-diff-new">{formatPrice(r.now)}</span>
                  <span className={`adm-diff-delta${delta < 0 ? " down" : ""}`}><bdi dir="ltr">{delta > 0 ? "+" : ""}{delta}</bdi></span>
                </li>
              );
            })}
          </ul>
        )}

        {changedFields.length > 0 && <p className="adm-diff-note">هيتحفظ كمان: {changedFields.join("، ")}.</p>}
        {order.deposit_status && order.deposit_status !== "confirmed" && newDeposit !== null && (
          <p className="adm-diff-note">العربون هيتحسب من جديد على الإجمالي الجديد: {formatPrice(newDeposit)}.</p>
        )}
        {error && <span className="adm-err" role="alert">{error}</span>}

        <div className="adm-dialog-actions">
          <button type="button" className="adm-btn primary" onClick={save} disabled={pending}>
            {pending ? "جاري الحفظ…" : "تأكيد الحفظ"}
          </button>
          <button type="button" className="adm-btn ghost" onClick={() => dialog.current?.close()} disabled={pending}>
            رجوع للتعديل
          </button>
        </div>
      </dialog>
    </>
  );
}
