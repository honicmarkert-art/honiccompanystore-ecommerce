-- Online orders paid at the shop desk, and phone payment requests from the counter.
-- Safe to run twice. Run BEFORE deploying the admin that uses it.

alter table public.shop_sales add column if not exists order_id uuid references public.orders(id) on delete set null; -- the online order this sale paid for
create unique index if not exists shop_sales_order on public.shop_sales (order_id) where voided_at is null;
alter table public.shop_sales drop constraint if exists shop_sales_paid_via_check;
alter table public.shop_sales add constraint shop_sales_paid_via_check check (paid_via in ('cash', 'mobile_money', 'bank', 'phone')); -- phone = request approved on the customer's phone (Snippe)

-- orders handled at the desk (server only)
create table if not exists public.desk_orders (
  order_id uuid primary key references public.orders(id) on delete cascade,
  by_user uuid,
  take_now boolean not null                              -- the customer leaves with the goods
);
alter table public.desk_orders enable row level security;
revoke all on public.desk_orders from anon, authenticated;

-- totals and addresses of an order can't change, except at the desk (functions below)
do $$
declare d text := pg_get_functiondef('public.validate_order_immutability()'::regprocedure);
begin
  if position('honic.desk' in d) = 0 then
    execute regexp_replace(d, '\mBEGIN\M', E'BEGIN\n  if coalesce(current_setting(''honic.desk'', true), '''') = ''on'' then return new; end if; -- shop desk');
  end if;
end $$;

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
  desk boolean := coalesce(current_setting('honic.desk', true), '') = 'on'; -- an online order being paid at the desk: whatever was ordered may be sold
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
    if not desk and p.supplier_id is not null and not (p.supplier_id = any (p_own)) then raise exception '% belongs to another seller', p.name; end if;
    if not desk and coalesce(p.import_china, false) then raise exception '% is ordered from China, not sold from the shelf', p.name; end if;

    v := null;
    if it.variant_id is not null then
      select * into v from product_variants where id = it.variant_id and product_id = it.product_id for update;
      if not found then raise exception 'An option of % no longer exists', p.name; end if;
      have := coalesce(v.stock_quantity, 0);
    else
      if exists (select 1 from product_variants where product_id = it.product_id) then raise exception 'Choose an option for %', p.name; end if;
      have := coalesce(p.stock_quantity, 0);
    end if;

    if have < it.quantity and not p_allow_short and not coalesce(p.import_china, false) then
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

create or replace function public.desk_order_items(p_order uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from order_items where order_id = p_order;
  insert into order_items (order_id, product_id, variant_id, product_name, variant_name, quantity, price, total_price)
    select p_order, p.id, v.id, p.name, v.variant_name, (x->>'quantity')::integer, (x->>'price')::numeric, (x->>'quantity')::integer * (x->>'price')::numeric
    from jsonb_array_elements(p_items) x join products p on p.id = (x->>'product_id')::bigint
    left join product_variants v on v.id = (x->>'variant_id')::bigint and v.product_id = p.id;
  get diagnostics n = row_count;
  if n = 0 or n <> jsonb_array_length(p_items) then raise exception 'A product in this order no longer exists'; end if;
end $$;

-- An online order paid at the desk (cash, mobile money or bank): sells it, updates the order to what was really sold, marks it paid.
create or replace function public.desk_sale(p_id uuid, p_order uuid, p_items jsonb, p_extra numeric, p_take_now boolean, p_paid_via text, p_allow_short boolean, p_own uuid[], p_by uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; r jsonb; v_total numeric;
begin
  select * into o from orders where id = p_order for update;
  if not found then raise exception 'Order not found'; end if;
  if exists (select 1 from shop_sales where id = p_id) then return shop_sale(p_id, p_items, p_paid_via, p_allow_short, p_own, p_by); end if; -- sent twice
  if o.payment_status = 'paid' then raise exception 'This order is already paid'; end if;
  perform set_config('honic.desk', 'on', true);
  r := shop_sale(p_id, p_items, p_paid_via, p_allow_short, p_own, p_by);
  v_total := (r->>'total')::numeric + p_extra;
  if v_total < 0 then raise exception 'The total is below zero'; end if;
  update shop_sales set total = v_total, order_id = p_order where id = p_id;
  perform desk_order_items(p_order, p_items);
  insert into desk_orders values (p_order, p_by, p_take_now) on conflict (order_id) do update set by_user = excluded.by_user, take_now = excluded.take_now;
  update orders set total_amount = v_total, payment_status = 'paid', payment_method = 'shop_' || p_paid_via, payment_timestamp = now(), failure_reason = null,
    status = 'pending', delivery_option = case when p_take_now then 'pickup' else delivery_option end, updated_at = now() where id = p_order;
  perform set_config('honic.desk', '', true);
  return r || jsonb_build_object('total', v_total);
end $$;

-- Phone payment: an order waiting for the customer to approve the request. A new id makes a new order; an unpaid order is updated.
create or replace function public.desk_order(p_order uuid, p_items jsonb, p_extra numeric, p_name text, p_phone text, p_take_now boolean, p_by uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o orders%rowtype; v_total numeric; v_contact jsonb := jsonb_build_object('fullName', coalesce(nullif(p_name, ''), 'Shop customer'), 'phone', p_phone);
begin
  select sum((x->>'quantity')::integer * (x->>'price')::numeric) + p_extra into v_total from jsonb_array_elements(p_items) x;
  if coalesce(v_total, 0) < 500 then raise exception 'Phone payments start at TSh 500'; end if;
  perform set_config('honic.desk', 'on', true);
  select * into o from orders where id = p_order for update;
  if not found then
    insert into orders (id, order_number, reference_id, pickup_id, shipping_address, billing_address, delivery_option, total_amount, currency, payment_method, payment_status, status)
      values (p_order, 'ORD-' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint, replace(gen_random_uuid()::text, '-', ''),
        to_char(now() at time zone 'Africa/Dar_es_Salaam', 'YYYYMMDDHH24MISS') || left(md5(p_order::text), 8), v_contact, v_contact, 'pickup', v_total, 'TZS', 'snippe', 'pending', 'pending')
      returning * into o;
  else
    if o.payment_status = 'paid' then raise exception 'This order is already paid'; end if;
    update orders set total_amount = v_total, billing_address = coalesce(billing_address, shipping_address, '{}') || jsonb_build_object('phone', p_phone),
      -- an earlier request for another amount, or one that ended, is not reused ('failed' makes the shop send a new one)
      payment_status = case when o.clickpesa_transaction_id is null then 'pending'
        when o.payment_status = 'pending' and o.status = 'pending' and o.total_amount = v_total and o.billing_address->>'phone' is not distinct from p_phone then 'pending' else 'failed' end,
      payment_method = 'snippe', status = 'pending', failure_reason = null, created_at = now(), -- the 15 minutes to pay start again
      delivery_option = case when p_take_now then 'pickup' else delivery_option end, updated_at = now() where id = p_order;
  end if;
  perform desk_order_items(p_order, p_items);
  insert into desk_orders values (p_order, p_by, p_take_now) on conflict (order_id) do update set by_user = excluded.by_user, take_now = excluded.take_now;
  perform set_config('honic.desk', '', true);
  return jsonb_build_object('reference', o.reference_id, 'total', v_total);
end $$;

-- A desk order was paid (by the desk or by the payment webhook): it is in the day's shop sales, and done when the customer took the goods.
create or replace function public.desk_order_paid() returns trigger
language plpgsql security definer set search_path = public as $$
declare d desk_orders%rowtype; v_id uuid;
begin
  select * into d from desk_orders where order_id = new.id;
  if not found or new.status = 'cancelled' then return null; end if;
  if not exists (select 1 from shop_sales where order_id = new.id and voided_at is null) then -- phone payment (the webhook takes the stock)
    perform pg_advisory_xact_lock(hashtext('shop_sale'));
    insert into shop_sales (id, sale_no, total, paid_via, sold_by, order_id)
      values (gen_random_uuid(), (select coalesce(max(sale_no), 0) + 1 from shop_sales), new.total_amount, 'phone', d.by_user, new.id) returning id into v_id;
    insert into shop_sale_items (sale_id, product_id, variant_id, product_name, variant_name, quantity, list_price, price, stock_taken)
      select v_id, product_id, variant_id, product_name, variant_name, quantity, price, price, quantity from order_items where order_id = new.id;
  end if;
  if d.take_now then
    insert into confirmed_orders (order_id, order_number, reference_id, pickup_id, user_id, shipping_address, billing_address, delivery_option, total_amount, payment_method, payment_status, status, confirmed_by, confirmed_at)
      values (new.id, new.order_number, new.reference_id, new.pickup_id, new.user_id, new.shipping_address, new.billing_address, 'pickup', new.total_amount, new.payment_method, 'paid', 'picked_up', d.by_user, now()) returning id into v_id;
    insert into confirmed_order_items (confirmed_order_id, product_id, variant_id, product_name, variant_name, quantity, price, total_price, status)
      select v_id, product_id, variant_id, product_name, variant_name, quantity, price, total_price, 'picked_up' from order_items where order_id = new.id;
    update orders set status = 'picked_up', confirmation_status = 'confirmed' where id = new.id;
  end if;
  return null;
exception when others then
  raise warning 'desk_order_paid %: %', new.id, sqlerrm; -- never stops a payment: the order stays in "To confirm"
  return null;
end $$;
drop trigger if exists desk_order_paid on public.orders;
create trigger desk_order_paid after update of payment_status on public.orders
  for each row when (new.payment_status = 'paid' and old.payment_status is distinct from 'paid') execute function public.desk_order_paid();

-- Cancel a sale: the pieces it took go back to stock, and its online order is cancelled too. False when it was already cancelled.
create or replace function public.shop_sale_void(p_id uuid, p_reason text, p_by uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare it record; s shop_sales%rowtype; o orders%rowtype;
begin
  select * into o from orders where id = (select order_id from shop_sales where id = p_id) for update;
  if o.status = 'cancelled' then raise exception 'Order % is already cancelled. Its refund is recorded on the order.', o.order_number; end if;
  update shop_sales set voided_at = now(), voided_by = p_by, void_reason = p_reason
    where id = p_id and voided_at is null returning * into s;
  if s.id is null then return false; end if;
  for it in select * from shop_sale_items where sale_id = p_id and stock_taken > 0 and product_id is not null order by product_id, variant_id loop
    -- an option deleted since the sale has no stock to go back to
    continue when it.variant_name is not null and it.variant_id is null;
    perform shop_stock_change(it.product_id, it.variant_id, it.stock_taken, 'return', 'S-' || s.sale_no, 'Shop sale cancelled', null, p_by);
  end loop;
  if o.id is not null then
    delete from confirmed_orders where order_id = o.id;
    delete from desk_orders where order_id = o.id;
    if s.paid_via = 'phone' then -- paid through Snippe: a refund must be sent and recorded on the order
      update orders set status = 'cancelled', failure_reason = p_reason, refund_status = 'due', refund_amount = total_amount, updated_at = now() where id = o.id;
    else -- money handed back at the desk
      update orders set status = 'cancelled', failure_reason = p_reason, payment_status = 'failed', payment_timestamp = null, updated_at = now() where id = o.id;
    end if;
  end if;
  return true;
end $$;

revoke all on function public.desk_order_items(uuid, jsonb), public.desk_order_paid(), public.shop_sale(uuid, jsonb, text, boolean, uuid[], uuid), public.shop_sale_void(uuid, text, uuid),
  public.desk_sale(uuid, uuid, jsonb, numeric, boolean, text, boolean, uuid[], uuid), public.desk_order(uuid, jsonb, numeric, text, text, boolean, uuid) from public, anon, authenticated;
grant execute on function public.shop_sale(uuid, jsonb, text, boolean, uuid[], uuid), public.shop_sale_void(uuid, text, uuid),
  public.desk_sale(uuid, uuid, jsonb, numeric, boolean, text, boolean, uuid[], uuid), public.desk_order(uuid, jsonb, numeric, text, text, boolean, uuid) to service_role;
