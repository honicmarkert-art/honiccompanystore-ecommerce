-- Orders that customers make on their own phone inside the shop (QR code in the store -> /store on the website).
-- Each one is an online order handled at the desk (desk_orders, take_now) with a short number for the day: C-1, C-2 ...
--   paid by phone  -> the payment webhook marks it paid; desk_order_paid makes it a shop sale (paid_via 'phone')
--   paid at counter -> the counter opens it (/counter?order=ID) and desk_sale sells it, as for any online order
-- Safe to run twice. Run BEFORE deploying the shop and the admin that use it.

create table if not exists public.store_orders (
  order_id uuid primary key references public.orders(id) on delete cascade,
  day date not null,                 -- Tanzania date; numbers start again at 1 every day
  no integer not null,
  name text not null default '',
  created_at timestamptz not null default now(),
  handed_at timestamptz,             -- paid by phone: goods given at the counter
  handed_by uuid,
  removed_at timestamptz,            -- taken off the counter list (left without paying)
  removed_by uuid,
  unique (day, no)
);
-- items the customer asked for that the website does not list (read from their list by AI, or typed): the counter prices or removes them
alter table public.store_orders add column if not exists requests jsonb not null default '[]'::jsonb; -- [{text, quantity}]
create index if not exists store_orders_day on public.store_orders (day);
alter table public.store_orders enable row level security;
revoke all on public.store_orders from anon, authenticated;

-- A new in-store order. Items carry the prices the shop checked on the server; requests have no price yet.
-- Sending the same id twice returns the first.
drop function if exists public.store_order(uuid, jsonb, text);
create or replace function public.store_order(p_order uuid, p_items jsonb, p_name text, p_requests jsonb default '[]'::jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_total numeric;
  v_day date := (now() at time zone 'Africa/Dar_es_Salaam')::date;
  v_no integer;
  v_ref text;
  v_name text := left(coalesce(trim(p_name), ''), 60);
  v_contact jsonb := jsonb_build_object('fullName', coalesce(nullif(left(coalesce(trim(p_name), ''), 60), ''), 'Shop customer'), 'phone', '');
begin
  if exists (select 1 from store_orders where order_id = p_order) then
    return (select jsonb_build_object('no', s.no, 'reference', o.reference_id, 'total', o.total_amount)
            from store_orders s join orders o on o.id = s.order_id where s.order_id = p_order);
  end if;
  select sum((x->>'quantity')::integer * (x->>'price')::numeric) into v_total from jsonb_array_elements(p_items) x;
  v_total := coalesce(v_total, 0);
  if v_total <= 0 and jsonb_array_length(coalesce(p_requests, '[]'::jsonb)) = 0 then raise exception 'Add a product first'; end if;

  perform pg_advisory_xact_lock(hashtext('store_order')); -- one at a time, so two customers never get the same number
  select coalesce(max(no), 0) + 1 into v_no from store_orders where day = v_day;

  perform set_config('honic.desk', 'on', true);
  insert into orders (id, order_number, reference_id, pickup_id, shipping_address, billing_address, delivery_option, total_amount, currency, payment_method, payment_status, status)
    values (p_order, 'ORD-' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint, replace(gen_random_uuid()::text, '-', ''),
      to_char(now() at time zone 'Africa/Dar_es_Salaam', 'YYYYMMDDHH24MISS') || left(md5(p_order::text), 8), v_contact, v_contact, 'pickup', v_total, 'TZS', 'snippe', 'pending', 'pending')
    returning reference_id into v_ref;
  if jsonb_array_length(p_items) > 0 then perform desk_order_items(p_order, p_items); end if;
  insert into desk_orders values (p_order, null, true);
  insert into store_orders (order_id, day, no, name, requests) values (p_order, v_day, v_no, v_name, coalesce(p_requests, '[]'::jsonb));
  perform set_config('honic.desk', '', true);
  return jsonb_build_object('no', v_no, 'reference', v_ref, 'total', v_total);
end $$;

-- Pay an in-store order by phone: saves the number that gets the request and opens the order again for 15 minutes.
-- An earlier request to another number, or one that ended, is not reused ('failed' makes the shop send a new one).
create or replace function public.store_order_phone(p_reference text, p_phone text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare o orders%rowtype;
begin
  select o2.* into o from orders o2 join store_orders s on s.order_id = o2.id
    where o2.reference_id = p_reference and s.removed_at is null for update of o2;
  if not found then raise exception 'This order is no longer open. Ask at the counter.'; end if;
  if o.payment_status = 'paid' then raise exception 'This order is already paid.'; end if;
  if exists (select 1 from store_orders where order_id = o.id and jsonb_array_length(requests) > 0) then raise exception 'Some items need a price from the counter first. Please go to the counter.'; end if;
  if o.total_amount < 500 then raise exception 'Phone payments start at TSh 500. Please pay at the counter.'; end if;
  perform set_config('honic.desk', 'on', true);
  update orders set
    billing_address = coalesce(billing_address, '{}'::jsonb) || jsonb_build_object('phone', p_phone),
    payment_status = case when o.clickpesa_transaction_id is null then 'pending'
      when o.payment_status = 'pending' and o.status = 'pending' and o.billing_address->>'phone' is not distinct from p_phone then 'pending' else 'failed' end,
    payment_method = 'snippe', status = 'pending', failure_reason = null, created_at = now(), updated_at = now()
    where id = o.id;
  perform set_config('honic.desk', '', true);
  return jsonb_build_object('total', o.total_amount);
end $$;

revoke all on function public.store_order(uuid, jsonb, text, jsonb), public.store_order_phone(text, text) from public, anon, authenticated;
grant execute on function public.store_order(uuid, jsonb, text, jsonb), public.store_order_phone(text, text) to service_role;
