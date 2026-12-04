-- Product costs: buying price and transport of every product, kept private.
-- products is readable by everyone (the website needs it), so buying prices must not live there.
-- Safe to run twice. Run BEFORE deploying the admin that uses it; then run 2026-12-04-hide-buying-prices.sql.

create table if not exists public.product_costs (
  product_id bigint primary key references public.products(id) on delete cascade,
  buying numeric(14,2) check (buying >= 0),              -- paid to the supplier, per piece
  estimated boolean not null default false,              -- worked out from the supplier price: check it
  transport numeric(14,2) not null default 0,            -- per piece, worked out from the transport payments below
  updated_at timestamptz not null default now()
);
insert into public.product_costs (product_id, buying, estimated)
  select id, cost_price, coalesce(cost_estimated, false) from public.products where cost_price is not null
  on conflict (product_id) do nothing;

-- which products a transport payment (shop_expenses, category stock_transport) was for
create table if not exists public.shop_transport_items (
  id bigint generated always as identity primary key,
  expense_id uuid not null references public.shop_expenses(id) on delete cascade,
  product_id bigint not null references public.products(id) on delete cascade,
  quantity integer not null check (quantity > 0),
  amount numeric(14,2) not null check (amount >= 0),     -- this product's share of the payment
  adds boolean not null default false,                   -- another payment for the same delivery
  unique (expense_id, product_id)
);
create index if not exists shop_transport_items_product on public.shop_transport_items (product_id);

-- buying price of each online order line when it was sold (order_items is readable by the customer)
create table if not exists public.order_item_costs (
  order_item_id uuid primary key references public.order_items(id) on delete cascade,
  unit_cost numeric(14,2) not null
);

-- server only (service role): no policies on purpose
alter table public.product_costs enable row level security;
alter table public.shop_transport_items enable row level security;
alter table public.order_item_costs enable row level security;
revoke all on public.product_costs, public.shop_transport_items, public.order_item_costs from anon, authenticated;

alter table public.shop_expenses drop constraint if exists shop_expenses_category_check;
alter table public.shop_expenses add constraint shop_expenses_category_check check (category in
  ('stock', 'stock_transport', 'china_freight', 'delivery', 'packaging', 'ads', 'payment_fees', 'salaries', 'rent', 'utilities', 'other'));

-- what one piece cost, brought to the shop; null while the buying price is unknown
create or replace function public.product_unit_cost(p_id bigint) returns numeric
language sql stable security definer set search_path = public as $$
  select buying + transport from product_costs where product_id = p_id
$$;

-- every sale remembers the cost at that moment. Never stops an order.
create or replace function public.order_item_keep_cost() returns trigger
language plpgsql security definer set search_path = public as $$
declare c numeric;
begin
  c := product_unit_cost(new.product_id);
  if c is not null then insert into order_item_costs values (new.id, c) on conflict do nothing; end if;
  return null;
exception when others then return null;
end $$;
drop trigger if exists order_item_snapshot_cost on public.order_items;
drop trigger if exists order_item_keep_cost on public.order_items;
create trigger order_item_keep_cost after insert on public.order_items for each row execute function public.order_item_keep_cost();

create or replace function public.shop_sale_item_cost() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.unit_cost := product_unit_cost(new.product_id);
  return new;
end $$;
drop trigger if exists shop_sale_item_cost on public.shop_sale_items;
create trigger shop_sale_item_cost before insert on public.shop_sale_items for each row execute function public.shop_sale_item_cost();

-- transport per piece = the latest delivery, plus later payments for that same delivery
create or replace function public.product_transport_refresh(p_expense uuid) returns void
language sql security definer set search_path = public as $$
  insert into product_costs (product_id, transport)
  select t.product_id, coalesce(sum(l.unit), 0)
  from (select product_id from shop_transport_items where expense_id = p_expense) t
  left join (
    select i.product_id, i.amount / i.quantity as unit,
      count(*) filter (where not i.adds) over (partition by i.product_id order by e.spent_on desc, e.created_at desc, e.id rows unbounded preceding)
        - (not i.adds)::int as newer_deliveries
    from shop_transport_items i join shop_expenses e on e.id = i.expense_id
    where e.voided_at is null
  ) l on l.product_id = t.product_id and l.newer_deliveries = 0
  group by t.product_id
  on conflict (product_id) do update set transport = excluded.transport, updated_at = now()
$$;

-- one transport payment shared over products: all saved or nothing. Same id twice = saved once.
create or replace function public.shop_transport_add(p_id uuid, p_spent_on date, p_amount numeric, p_paid_via text, p_supplier text, p_note text, p_adds boolean, p_items jsonb, p_by uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into shop_expenses (id, spent_on, category, amount, paid_via, supplier, note, created_by)
    values (p_id, p_spent_on, 'stock_transport', p_amount, p_paid_via, p_supplier, p_note, p_by) on conflict (id) do nothing;
  if not found then return; end if;
  insert into shop_transport_items (expense_id, product_id, quantity, amount, adds)
    select p_id, (x->>'product_id')::bigint, (x->>'quantity')::integer, (x->>'amount')::numeric, p_adds from jsonb_array_elements(p_items) x;
  if (select sum(amount) from shop_transport_items where expense_id = p_id) is distinct from p_amount then
    raise exception 'The shares do not add up to the payment';
  end if;
  perform product_transport_refresh(p_id);
end $$;

-- a cancelled payment no longer counts in the product's cost
create or replace function public.shop_transport_voided() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform product_transport_refresh(new.id);
  return null;
end $$;
drop trigger if exists shop_transport_voided on public.shop_expenses;
create trigger shop_transport_voided after update of voided_at on public.shop_expenses
  for each row when (new.category = 'stock_transport') execute function public.shop_transport_voided();

revoke all on function public.product_unit_cost(bigint), public.order_item_keep_cost(), public.shop_sale_item_cost(), public.product_transport_refresh(uuid),
  public.shop_transport_add(uuid, date, numeric, text, text, text, boolean, jsonb, uuid), public.shop_transport_voided() from public, anon, authenticated;
grant execute on function public.shop_transport_add(uuid, date, numeric, text, text, text, boolean, jsonb, uuid) to service_role;
