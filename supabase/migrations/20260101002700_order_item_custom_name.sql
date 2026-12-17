-- 20260101002700_order_item_custom_name.sql
-- 1) order_items.custom_name: the name printed on the piece for the modes that have no `text` field
--    (mode = 'design', and couples items whose names live in `pieces`). Additive and nullable: no
--    existing row is touched and the mode/`text` constraints stay exactly as they are.
-- 2) public.admin_update_order(): the one governed path for an admin to edit an order and re-price it.
--    It checks public.is_admin() itself, recomputes subtotal/shipping/total from the lines, and keeps the
--    deposit state, method, proof and percent untouched (only deposit_amount follows the new total).
--    Every other UPDATE on a deposit order keeps being rejected by guard_order_deposit: the trigger only
--    opens for this function, through a transaction-local flag, and only for an admin.

begin;
set local lock_timeout = '5s';

alter table public.order_items
  add column if not exists custom_name text
    check (custom_name is null or char_length(custom_name) between 1 and 40);

-- Same guard as before, plus one narrow exception: inside admin_update_order (transaction-local flag
-- 'app.order_reprice') an admin may change the totals, and the deposit amount follows the new total.
create or replace function public.guard_order_deposit() returns trigger language plpgsql set search_path = '' as $$
declare
  v_reprice boolean := coalesce(current_setting('app.order_reprice', true), '') = 'on';
begin
  if old.deposit_status is not null then
    if new.deposit_status is null or new.payment_proof_path is distinct from old.payment_proof_path
       or new.deposit_method is distinct from old.deposit_method
       or new.deposit_percent is distinct from old.deposit_percent then
      raise exception 'deposit details cannot be removed or changed';
    end if;
    if new.total <> old.total or new.deposit_amount <> old.deposit_amount then
      if not v_reprice or not public.is_admin() then
        raise exception 'deposit details cannot be removed or changed';
      end if;
    end if;
    if new.deposit_status = 'confirmed' and old.deposit_status <> 'confirmed' then
      if not public.is_admin() or old.deposit_status <> 'submitted' or new.payment_proof_path is null then
        raise exception 'only an admin can verify a submitted deposit';
      end if;
      new.deposit_confirmed_at := now();
      new.deposit_confirmed_by := auth.uid();
    elsif old.deposit_status = 'confirmed' then
      if new.deposit_status <> 'confirmed' then raise exception 'confirmed deposit cannot be reverted'; end if;
      new.deposit_confirmed_at := old.deposit_confirmed_at;
      new.deposit_confirmed_by := old.deposit_confirmed_by;
    end if;
    if new.status in ('prepared','shipped','delivered','returned') and new.deposit_status <> 'confirmed' then
      raise exception 'verify deposit before fulfilling order';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.admin_update_order(p_order jsonb, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := nullif(p_order ->> 'id', '')::uuid;
  v_items jsonb := coalesce(p_items, '[]'::jsonb);
  v_rate numeric;
  v_shipping numeric;
  v_subtotal numeric;
  v_total numeric;
  v_row public.orders;
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  if v_id is null then raise exception 'order id is required'; end if;

  select * into v_row from public.orders where id = v_id for update;
  if not found then raise exception 'order not found'; end if;

  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'order needs at least one item';
  end if;

  -- every line must be a line of this order
  if exists (
    select 1 from jsonb_array_elements(v_items) i
    where not exists (
      select 1 from public.order_items oi
      where oi.id = nullif(i ->> 'id', '')::uuid and oi.order_id = v_id
    )
  ) then raise exception 'item does not belong to the order'; end if;

  if exists (
    select 1 from jsonb_array_elements(v_items) i
    where (i ->> 'qty')::integer not between 1 and 50 or (i ->> 'unit_price')::numeric < 0
  ) then raise exception 'invalid quantity or price'; end if;

  -- the name printed on the piece: required and 1..18 for «اكتب اسمك عليه», optional and <= 40 otherwise
  if exists (
    select 1 from jsonb_array_elements(v_items) i
    join public.order_items oi on oi.id = nullif(i ->> 'id', '')::uuid
    where (
      oi.mode = 'name' and coalesce(jsonb_array_length(oi.pieces), 0) = 0
      and char_length(btrim(coalesce(i ->> 'name', ''))) not between 1 and 18
    ) or (
      not (oi.mode = 'name' and coalesce(jsonb_array_length(oi.pieces), 0) = 0)
      and char_length(btrim(coalesce(i ->> 'name', ''))) > 40
    )
  ) then raise exception 'invalid name on piece'; end if;

  if (p_order ->> 'customer_name') is null or char_length(btrim(p_order ->> 'customer_name')) not between 2 and 120
     or (p_order ->> 'phone') !~ '^01[0125][0-9]{8}$'
     or char_length(btrim(coalesce(p_order ->> 'area', ''))) not between 1 and 120
     or char_length(btrim(coalesce(p_order ->> 'address', ''))) not between 3 and 500
     or char_length(coalesce(p_order ->> 'notes', '')) > 1000
  then raise exception 'invalid customer details'; end if;

  select fee into v_rate from public.shipping_rates where governorate = p_order ->> 'governorate';
  if v_rate is null then raise exception 'shipping fee is not set for this governorate'; end if;
  v_shipping := coalesce(nullif(p_order ->> 'shipping', '')::numeric, v_rate);
  if v_shipping < 0 then raise exception 'shipping cannot be negative'; end if;

  v_subtotal := coalesce((
    select sum((i ->> 'unit_price')::numeric * (i ->> 'qty')::integer)
    from jsonb_array_elements(v_items) i
  ), 0);
  v_total := v_subtotal + v_shipping;

  -- the flag guard_order_deposit looks for; it lasts for this transaction only
  perform set_config('app.order_reprice', 'on', true);

  update public.orders set
    customer_name = btrim(p_order ->> 'customer_name'),
    phone = btrim(p_order ->> 'phone'),
    governorate = p_order ->> 'governorate',
    area = btrim(p_order ->> 'area'),
    address = btrim(p_order ->> 'address'),
    notes = nullif(btrim(coalesce(p_order ->> 'notes', '')), ''),
    subtotal = v_subtotal,
    shipping = v_shipping,
    total = v_total,
    deposit_amount = case
      when deposit_status is null then 0
      else round(v_total * (deposit_percent::numeric / 100.0), 2)
    end
  where id = v_id;

  update public.order_items oi set
    qty = (i ->> 'qty')::integer,
    unit_price = (i ->> 'unit_price')::numeric,
    -- «اكتب اسمك عليه» keeps the name in `text` (the mode constraint requires it);
    -- every other mode keeps it in custom_name. Couples names stay on their pieces.
    text = case
      when oi.mode = 'name' and coalesce(jsonb_array_length(oi.pieces), 0) = 0 and (i ? 'name')
        then nullif(btrim(coalesce(i ->> 'name', '')), '')
      else oi.text
    end,
    custom_name = case
      when (oi.mode <> 'name' or coalesce(jsonb_array_length(oi.pieces), 0) > 0) and (i ? 'name')
        then nullif(btrim(coalesce(i ->> 'name', '')), '')
      else oi.custom_name
    end
  from jsonb_array_elements(v_items) i
  where oi.id = nullif(i ->> 'id', '')::uuid and oi.order_id = v_id;

  return jsonb_build_object('subtotal', v_subtotal, 'shipping', v_shipping, 'total', v_total);
end;
$$;

revoke all on function public.admin_update_order(jsonb, jsonb) from public, anon;
grant execute on function public.admin_update_order(jsonb, jsonb) to authenticated;

commit;
