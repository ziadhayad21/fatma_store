import { COUPLE_MODE_LABEL, pieceLine, type StoredPiece } from "@/lib/couples";
import { fontLabel } from "@/lib/name-fonts";
import { colorLabel } from "@/lib/product-rules";
import type { FontId, OrderMode } from "@/lib/types";

type ItemOption = {
  mode: OrderMode;
  text: string | null;
  font: FontId | null;
  color?: string | null;
  color_name?: string | null;
  pieces?: StoredPiece[] | null;
};

/**
 * The name printed on the piece, when there is one: the name the admin typed on the order wins,
 * then the name the customer typed at checkout (mode = 'name'). Null when the piece has no name,
 * so the line is simply not printed.
 *
 * The word after «الاسم على» is the category's own noun (categories.piece_noun_ar), so a new category
 * says its piece and a kids apron still says «المريلة». A category with no noun prints «القطعة».
 */
export function itemNameLine(item: {
  mode: OrderMode;
  text: string | null;
  custom_name?: string | null;
  piece_noun?: string | null;
  pieces?: StoredPiece[] | null;
}): { label: string; name: string } | null {
  // couples: every piece has its own name on its own line (itemPieceLines)
  if (item.pieces?.length) return null;
  const name = (item.custom_name ?? "").trim() || (item.mode === "name" ? (item.text ?? "").trim() : "");
  if (!name) return null;
  const noun = (item.piece_noun ?? "").trim() || "القطعة";
  return { label: `الاسم على ${noun}`, name };
}

/** One short line for an order item: option · colour · font. Same wording on the order page and the invoice. */
export function itemOptionLine(item: ItemOption): string {
  // couples: the option (+ the shared font); colours and names are on the per-piece lines
  if (item.pieces?.length) {
    const font = item.mode === "name" ? item.pieces[0]?.font : null;
    return [COUPLE_MODE_LABEL[item.mode], font ? `خط ${fontLabel(font)}` : null].filter(Boolean).join(" · ");
  }
  // the name itself has its own line (itemNameLine), so it is not repeated here
  const parts = [item.mode === "name" ? "اكتب اسمك عليه" : item.mode === "design" ? "بتصميم العميل" : "زي ما هو"];
  const color = item.color ? colorLabel(item) : null;
  if (color) parts.push(`اللون: ${color}`);
  if (item.mode === "name" && item.font) parts.push(`خط ${fontLabel(item.font)}`);
  return parts.join(" · ");
}

/** Couples item: "المريلة الأولى: أسود — Beso kitchen", one per piece (empty for other items). */
export function itemPieceLines(item: Pick<ItemOption, "mode" | "pieces">): string[] {
  return (item.pieces ?? []).map((p, i) =>
    pieceLine(p.label || `القطعة ${i + 1}`, { colorName: p.color_name ?? p.color, text: p.text, designName: p.design_name }, item.mode),
  );
}
