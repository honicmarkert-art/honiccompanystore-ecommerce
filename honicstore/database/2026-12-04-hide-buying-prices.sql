-- Run AFTER 2026-12-04-product-costs.sql and after the new admin is live.
-- Buying prices were copied to the private product_costs table; take them off the public products table.
insert into public.product_costs (product_id, buying, estimated)
  select id, cost_price, coalesce(cost_estimated, false) from public.products where cost_price is not null
  on conflict (product_id) do nothing;
update public.products set cost_price = null, cost_estimated = false where cost_price is not null or cost_estimated;
