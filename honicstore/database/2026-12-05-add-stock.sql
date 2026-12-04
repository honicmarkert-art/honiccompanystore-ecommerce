-- Add stock: one step saves the payment, adds the pieces and works out the average buying price.
-- Safe to run twice. Run BEFORE deploying the admin that uses it.

-- the buying price before and after this purchase, so cancelling it can put the old one back
alter table public.shop_expenses add column if not exists buying_before numeric(14,2);
alter table public.shop_expenses add column if not exists estimated_before boolean;
alter table public.shop_expenses add column if not exists buying_after numeric(14,2);

-- Returns the stock after. Same id twice = saved once.
create or replace function public.shop_stock_buy(p_id uuid, p_spent_on date, p_amount numeric, p_paid_via text, p_supplier text, p_note text, p_receipt text,
  p_product bigint, p_variant bigint, p_quantity integer, p_by uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare had integer; c product_costs%rowtype; v_new numeric(14,2);
begin
  select greatest(0, coalesce(stock_quantity, 0)) into had from products where id = p_product for update;
  if not found then raise exception 'Product not found'; end if;
  if exists (select 1 from product_variants where product_id = p_product) then
    if not exists (select 1 from product_variants where product_id = p_product and id = p_variant) then raise exception 'Choose the option that was bought'; end if;
    select coalesce(sum(greatest(0, coalesce(stock_quantity, 0))), 0) into had from product_variants where product_id = p_product;
  end if;

  select * into c from product_costs where product_id = p_product for update;
  -- an unknown or estimated price is replaced by the real one; otherwise the average of the pieces left and the new ones
  v_new := case when c.buying is null or c.estimated or had = 0 then p_amount / p_quantity
    else (had * c.buying + p_amount) / (had + p_quantity) end;

  insert into shop_expenses (id, spent_on, category, amount, paid_via, supplier, note, receipt_url, product_id, variant_id, quantity, created_by, buying_before, estimated_before, buying_after)
    values (p_id, p_spent_on, 'stock', p_amount, p_paid_via, p_supplier, p_note, p_receipt, p_product, p_variant, p_quantity, p_by, c.buying, coalesce(c.estimated, false), v_new)
    on conflict (id) do nothing;
  if not found then return had; end if;

  insert into product_costs (product_id, buying, estimated) values (p_product, v_new, false)
    on conflict (product_id) do update set buying = excluded.buying, estimated = false, updated_at = now();
  return shop_stock_change(p_product, p_variant, p_quantity, 'purchase', 'EXP-' || left(p_id::text, 8), coalesce(p_supplier, p_note), round(p_amount / p_quantity, 2), p_by);
end $$;

-- Cancel an expense. Stock bought with it is taken back, and so is its buying price.
-- 'gone' = already cancelled; 'check' = part of it was sold or changed since: check stock and buying price; 'ok' = all undone.
create or replace function public.shop_expense_void(p_id uuid, p_reason text, p_by uuid)
returns text language plpgsql security definer set search_path = public as $$
declare e shop_expenses%rowtype; have integer; result text := 'ok';
begin
  update shop_expenses set voided_at = now(), voided_by = p_by, void_reason = p_reason where id = p_id and voided_at is null returning * into e;
  if e.id is null then return 'gone'; end if;
  if e.category <> 'stock' or e.product_id is null or e.quantity is null then return 'ok'; end if;

  perform 1 from products where id = e.product_id for update;
  if e.variant_id is not null then select greatest(0, coalesce(stock_quantity, 0)) into have from product_variants where id = e.variant_id;
  elsif exists (select 1 from product_variants where product_id = e.product_id) then have := 0; -- its option was deleted
  else select greatest(0, coalesce(stock_quantity, 0)) into have from products where id = e.product_id; end if;
  if coalesce(have, 0) < e.quantity then result := 'check'; end if;
  if coalesce(have, 0) > 0 then
    perform shop_stock_change(e.product_id, e.variant_id, -least(have, e.quantity), 'adjustment', 'EXP-' || left(p_id::text, 8), 'Purchase cancelled', null, p_by);
  end if;

  update product_costs set buying = e.buying_before, estimated = coalesce(e.estimated_before, false), updated_at = now()
    where product_id = e.product_id and buying = e.buying_after;
  if not found then result := 'check'; end if;
  return result;
end $$;

revoke all on function public.shop_stock_buy(uuid, date, numeric, text, text, text, text, bigint, bigint, integer, uuid), public.shop_expense_void(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.shop_stock_buy(uuid, date, numeric, text, text, text, text, bigint, bigint, integer, uuid), public.shop_expense_void(uuid, text, uuid) to service_role;
