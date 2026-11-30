-- Fix: log_stock_change() read new.product_id on the products table (no such column) and failed.
-- Read the row as JSON instead, so the same function works on both tables.
create or replace function public.log_stock_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  delta integer := coalesce(new.stock_quantity, 0) - coalesce(old.stock_quantity, 0);
  r jsonb := to_jsonb(new);
  is_variant boolean := tg_table_name = 'product_variants';
begin
  if delta = 0 then return new; end if;
  insert into public.stock_movements (product_id, variant_id, change, stock_after, reason, ref, note, unit_cost, created_by)
  values (
    case when is_variant then (r->>'product_id')::bigint else (r->>'id')::bigint end,
    case when is_variant then (r->>'id')::bigint else null end,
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
