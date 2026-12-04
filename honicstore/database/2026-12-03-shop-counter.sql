-- Shop counter: sales made in the physical shop, taken from the same stock the website sells from.
-- Additive: creates new tables and functions only. Run BEFORE deploying the admin that uses them.

create table if not exists public.shop_sales (
  id uuid primary key,                                   -- made by the till, so a retry never sells twice
  sale_no bigint not null unique,                        -- S-1, S-2… without gaps
  total numeric not null check (total >= 0),
  paid_via text not null check (paid_via in ('cash', 'mobile_money', 'bank')),
  sold_by uuid,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text
);
create index if not exists shop_sales_created_at on public.shop_sales (created_at desc);

create table if not exists public.shop_sale_items (
  id bigint generated always as identity primary key,
  sale_id uuid not null references public.shop_sales(id) on delete cascade,
  product_id bigint references public.products(id) on delete set null,
  variant_id bigint references public.product_variants(id) on delete set null,
  product_name text not null,
  variant_name text,
  quantity integer not null check (quantity > 0),
  list_price numeric not null,                           -- shop price at the time
  price numeric not null check (price >= 0),             -- price really charged
  unit_cost numeric,
  stock_taken integer not null                           -- less than quantity when the count was too low
);
create index if not exists shop_sale_items_sale on public.shop_sale_items (sale_id);

-- end of day: cash counted in the drawer against the cash sales
create table if not exists public.shop_cash_counts (
  day date primary key,                                  -- Tanzania date
  expected numeric not null,
  counted numeric not null check (counted >= 0),
  note text,
  counted_by uuid,
  updated_at timestamptz not null default now()
);

-- server only (service role): no policies on purpose
alter table public.shop_sales enable row level security;
alter table public.shop_sale_items enable row level security;
alter table public.shop_cash_counts enable row level security;
revoke all on public.shop_sales, public.shop_sale_items, public.shop_cash_counts from anon, authenticated;

-- One sale: saves it and takes the stock together, or does nothing at all.
create or replace function public.shop_sale(p_id uuid, p_items jsonb, p_paid_via text, p_allow_short boolean, p_own uuid[], p_by uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_no bigint;
  v_total numeric;
  it record;
  p public.products%rowtype;
  v public.product_variants%rowtype;
  have integer;
  taken integer;
  sold_out bigint[] := '{}';
begin
  select sum((x->>'quantity')::integer * (x->>'price')::numeric) into v_total from jsonb_array_elements(p_items) x;
  if v_total is null then raise exception 'Add a product first'; end if;

  perform pg_advisory_xact_lock(hashtext('shop_sale')); -- one sale at a time, so numbers have no gaps
  if exists (select 1 from shop_sales where id = p_id) then -- same sale sent twice: already saved
    return (select jsonb_build_object('sale_no', sale_no, 'total', total, 'sold_out', '[]'::jsonb) from shop_sales where id = p_id);
  end if;

  insert into shop_sales (id, sale_no, total, paid_via, sold_by)
    values (p_id, (select coalesce(max(sale_no), 0) + 1 from shop_sales), v_total, p_paid_via, p_by) returning sale_no into v_no;

  perform set_config('honic.stock_reason', 'sale', true);
  perform set_config('honic.stock_ref', 'S-' || v_no, true);
  perform set_config('honic.stock_note', '', true);
  perform set_config('honic.stock_cost', '', true);
  perform set_config('honic.stock_by', coalesce(p_by::text, ''), true);

  for it in select (x->>'product_id')::bigint as product_id, (x->>'variant_id')::bigint as variant_id, (x->>'quantity')::integer as quantity, (x->>'price')::numeric as price
            from jsonb_array_elements(p_items) x order by 1, 2 loop
    select * into p from products where id = it.product_id for update;
    if not found then raise exception 'A product in this sale no longer exists'; end if;
    if p.supplier_id is not null and not (p.supplier_id = any (p_own)) then raise exception '% belongs to another seller', p.name; end if;
    if coalesce(p.import_china, false) then raise exception '% is ordered from China, not sold from the shelf', p.name; end if;

    v := null;
    if it.variant_id is not null then
      select * into v from product_variants where id = it.variant_id and product_id = it.product_id for update;
      if not found then raise exception 'An option of % no longer exists', p.name; end if;
      have := coalesce(v.stock_quantity, 0);
    else
      if exists (select 1 from product_variants where product_id = it.product_id) then raise exception 'Choose an option for %', p.name; end if;
      have := coalesce(p.stock_quantity, 0);
    end if;

    if have < it.quantity and not p_allow_short then
      raise exception 'Only % of % in stock', greatest(have, 0), p.name using hint = 'SHORT';
    end if;
    taken := least(greatest(have, 0), it.quantity);

    if it.variant_id is not null then
      update product_variants set stock_quantity = have - taken, in_stock = have - taken > 0 where id = it.variant_id and taken > 0;
      update products set stock_quantity = t.n, in_stock = t.n > 0
        from (select coalesce(sum(stock_quantity), 0) as n from product_variants where product_id = it.product_id) t
        where id = it.product_id and taken > 0;
    else
      update products set stock_quantity = have - taken, in_stock = have - taken > 0 where id = it.product_id and taken > 0;
    end if;
    if taken > 0 and have - taken <= 0 then sold_out := sold_out || it.product_id; end if;

    insert into shop_sale_items (sale_id, product_id, variant_id, product_name, variant_name, quantity, list_price, price, unit_cost, stock_taken)
    values (p_id, p.id, it.variant_id, p.name, v.variant_name, it.quantity, coalesce(v.price, p.price), it.price, coalesce(v.cost_price, p.cost_price), taken);
  end loop;

  return jsonb_build_object('sale_no', v_no, 'total', v_total, 'sold_out', to_jsonb(sold_out));
end $$;

-- Cancel a sale: the pieces it took go back to stock. False when it was already cancelled.
create or replace function public.shop_sale_void(p_id uuid, p_reason text, p_by uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare it record; v_no bigint;
begin
  update shop_sales set voided_at = now(), voided_by = p_by, void_reason = p_reason
    where id = p_id and voided_at is null returning sale_no into v_no;
  if v_no is null then return false; end if;
  for it in select * from shop_sale_items where sale_id = p_id and stock_taken > 0 and product_id is not null order by product_id, variant_id loop
    -- an option deleted since the sale has no stock to go back to
    continue when it.variant_name is not null and it.variant_id is null;
    perform shop_stock_change(it.product_id, it.variant_id, it.stock_taken, 'return', 'S-' || v_no, 'Shop sale cancelled', null, p_by);
  end loop;
  return true;
end $$;

revoke all on function public.shop_sale(uuid, jsonb, text, boolean, uuid[], uuid) from public, anon, authenticated;
revoke all on function public.shop_sale_void(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.shop_sale(uuid, jsonb, text, boolean, uuid[], uuid) to service_role;
grant execute on function public.shop_sale_void(uuid, text, uuid) to service_role;
