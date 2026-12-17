-- 20260101002800_category_piece_noun.sql
-- The word printed on the receipt's name line («الاسم على المريلة: …») comes from the category, not from
-- code: a new category must not fall back to a generic word. categories.name_ar is plural («المريلات»),
-- so the singular noun lives in its own column and is filled from the admin category form.
-- Nullable: a category that has no noun prints «القطعة» until someone fills it.

begin;
set local lock_timeout = '5s';

alter table public.categories
  add column if not exists piece_noun_ar text
    check (piece_noun_ar is null or char_length(btrim(piece_noun_ar)) between 1 and 40);

-- the three categories that exist today
update public.categories set piece_noun_ar = 'المريلة' where slug = 'aprons' and piece_noun_ar is null;
update public.categories set piece_noun_ar = 'الفوطة' where slug = 'towels' and piece_noun_ar is null;
update public.categories set piece_noun_ar = 'الشنطة' where slug = 'bags' and piece_noun_ar is null;

commit;
