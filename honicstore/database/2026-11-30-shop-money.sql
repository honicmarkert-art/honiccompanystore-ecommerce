-- Shop money: buying prices, cost of each sale, shop expenses and a stock history.
-- Only the online shop (not Honic Projects or company documents). RLS on, no policies:
-- only the service role (admin API) reads or writes these.

-- 1. buying price (admin only, never shown in the shop)
alter table public.products
  add column if not exists cost_price numeric(14,2),
  add column if not exists cost_estimated boolean not null default false; -- true = worked out from the supplier price, check it
alter table public.product_variants
  add column if not exists cost_price numeric(14,2);

-- 2. each order line remembers the buying price at the moment of sale
alter table public.order_items add column if not exists unit_cost numeric(14,2);

create or replace function public.order_item_snapshot_cost() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.unit_cost is null then
    select coalesce(
      (select v.cost_price from public.product_variants v where v.id = new.variant_id),
      (select p.cost_price from public.products p where p.id = new.product_id)
    ) into new.unit_cost;
  end if;
  return new;
end $$;
revoke all on function public.order_item_snapshot_cost() from public, anon, authenticated;
drop trigger if exists order_item_snapshot_cost on public.order_items;
create trigger order_item_snapshot_cost before insert on public.order_items
  for each row execute function public.order_item_snapshot_cost();

-- 3. shop expenses
create table if not exists public.shop_expenses (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null,
  category text not null check (category in ('stock', 'china_freight', 'delivery', 'packaging', 'ads', 'payment_fees', 'salaries', 'rent', 'utilities', 'other')),
  amount numeric(14,2) not null check (amount > 0),
  paid_via text check (paid_via in ('cash', 'mobile_money', 'bank', 'card', 'other')),
  supplier text,
  note text,
  receipt_url text,
  product_id bigint references public.products(id) on delete set null, -- stock bought for this product
  variant_id bigint references public.product_variants(id) on delete set null,
  quantity integer check (quantity is null or quantity > 0),
  created_by uuid,
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid,
  void_reason text
);
alter table public.shop_expenses enable row level security;
create index if not exists shop_expenses_spent_on on public.shop_expenses (spent_on desc) where voided_at is null;

-- 4. stock history: every change of a product's / option's stock is written down
create table if not exists public.stock_movements (
  id bigserial primary key,
  product_id bigint not null,
  variant_id bigint,
  change integer not null,
  stock_after integer,
  reason text not null default 'change', -- purchase | adjustment | return | change (orders and edits)
  ref text,
  note text,
  unit_cost numeric(14,2),
  created_by uuid,
  created_at timestamptz not null default now()
);
alter table public.stock_movements enable row level security;
create index if not exists stock_movements_product on public.stock_movements (product_id, created_at desc);

create or replace function public.log_stock_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  delta integer := coalesce(new.stock_quantity, 0) - coalesce(old.stock_quantity, 0);
begin
  if delta = 0 then return new; end if;
  insert into public.stock_movements (product_id, variant_id, change, stock_after, reason, ref, note, unit_cost, created_by)
  values (
    case when tg_table_name = 'product_variants' then new.product_id else new.id end,
    case when tg_table_name = 'product_variants' then new.id else null end,
    delta, new.stock_quantity,
    coalesce(nullif(current_setting('honic.stock_reason', true), ''), 'change'),
    nullif(current_setting('honic.stock_ref', true), ''),
    nullif(current_setting('honic.stock_note', true), ''),
    nullif(current_setting('honic.stock_cost', true), '')::numeric,
    nullif(current_setting('honic.stock_by', true), '')::uuid
  );
  return new;
end $$;
revoke all on function public.log_stock_change() from public, anon, authenticated;
drop trigger if exists log_stock_change on public.products;
create trigger log_stock_change after update of stock_quantity on public.products
  for each row execute function public.log_stock_change();
drop trigger if exists log_stock_change on public.product_variants;
create trigger log_stock_change after update of stock_quantity on public.product_variants
  for each row execute function public.log_stock_change();

-- admin stock change with a reason (stock bought, counted, returned); the trigger above writes the history
create or replace function public.shop_stock_change(p_product bigint, p_variant bigint, p_change integer, p_reason text, p_ref text, p_note text, p_cost numeric, p_by uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare after_qty integer;
begin
  if p_reason not in ('purchase', 'adjustment', 'return') then raise exception 'bad reason'; end if;
  perform set_config('honic.stock_reason', p_reason, true);
  perform set_config('honic.stock_ref', coalesce(p_ref, ''), true);
  perform set_config('honic.stock_note', coalesce(left(p_note, 300), ''), true);
  perform set_config('honic.stock_cost', coalesce(p_cost::text, ''), true);
  perform set_config('honic.stock_by', coalesce(p_by::text, ''), true);
  if p_variant is not null then
    update public.product_variants set stock_quantity = greatest(0, coalesce(stock_quantity, 0) + p_change), in_stock = greatest(0, coalesce(stock_quantity, 0) + p_change) > 0
      where id = p_variant and product_id = p_product returning stock_quantity into after_qty;
    -- the product shows the total of its options
    update public.products set stock_quantity = (select coalesce(sum(stock_quantity), 0) from public.product_variants where product_id = p_product),
      in_stock = (select coalesce(sum(stock_quantity), 0) from public.product_variants where product_id = p_product) > 0
      where id = p_product;
  else
    update public.products set stock_quantity = greatest(0, coalesce(stock_quantity, 0) + p_change), in_stock = greatest(0, coalesce(stock_quantity, 0) + p_change) > 0
      where id = p_product returning stock_quantity into after_qty;
  end if;
  if after_qty is null then raise exception 'product not found'; end if;
  return after_qty;
end $$;
revoke all on function public.shop_stock_change(bigint, bigint, integer, text, text, text, numeric, uuid) from public, anon, authenticated;
grant execute on function public.shop_stock_change(bigint, bigint, integer, text, text, text, numeric, uuid) to service_role;
