import { describe, expect, it } from "vitest";
import { itemNameLine, itemOptionLine } from "./order-item";

describe("itemNameLine", () => {
  it("uses the name typed at checkout for «اكتب اسمك عليه»", () => {
    expect(itemNameLine({ mode: "name", text: "Chef Nariman", piece_noun: "المريلة" })).toEqual({
      label: "الاسم على المريلة",
      name: "Chef Nariman",
    });
  });

  it("prefers the name the admin typed (custom_name) over the checkout text", () => {
    expect(
      itemNameLine({ mode: "name", text: "Chef Nariman", custom_name: "Chef Fatma", piece_noun: "الفوطة" }),
    ).toEqual({ label: "الاسم على الفوطة", name: "Chef Fatma" });
  });

  it("prints a design item's name from custom_name", () => {
    expect(itemNameLine({ mode: "design", text: null, custom_name: "Chef Nariman", piece_noun: "المريلة" })).toEqual({
      label: "الاسم على المريلة",
      name: "Chef Nariman",
    });
  });

  it("stays hidden when the piece has no name", () => {
    expect(itemNameLine({ mode: "design", text: null, custom_name: null, piece_noun: "المريلة" })).toBeNull();
    expect(itemNameLine({ mode: "standard", text: null, piece_noun: "الشنطة" })).toBeNull();
    expect(itemNameLine({ mode: "name", text: "   ", piece_noun: "المريلة" })).toBeNull();
  });

  it("falls back to «القطعة» when the category has no noun", () => {
    expect(itemNameLine({ mode: "name", text: "Beso", piece_noun: null })).toEqual({
      label: "الاسم على القطعة",
      name: "Beso",
    });
  });

  it("keeps couples names on their own piece lines", () => {
    const pieces = [{ label: "المريلة الأولى", color: "black", color_name: "أسود", text: "Beso", font: null, design_path: null, design_name: null }];
    expect(itemNameLine({ mode: "name", text: null, piece_noun: "المريلة", pieces })).toBeNull();
  });
});

describe("itemOptionLine", () => {
  it("does not repeat the name that now has its own line", () => {
    const line = itemOptionLine({ mode: "name", text: "Chef Nariman", font: null, color: "white" });
    expect(line).not.toContain("Chef Nariman");
    expect(line).toContain("اكتب اسمك عليه");
    expect(line).toContain("اللون");
  });
});
