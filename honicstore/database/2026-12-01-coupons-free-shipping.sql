-- Coupons: free shipping (local delivery charge removed at checkout), on its own or with a discount.
alter table public.supplier_promotions add column if not exists free_shipping boolean not null default false;

-- a pure free-shipping coupon has no discount amount
alter table public.supplier_promotions drop constraint if exists supplier_promotions_discount_value_check;
alter table public.supplier_promotions add constraint supplier_promotions_discount_value_check
  check (discount_value > 0 or (free_shipping and discount_value >= 0));

-- Admin coupons were saved under the signed-in admin's account, so they never matched the products
-- (which belong to the official Honic store account). Move them to the Honic store account.
update public.supplier_promotions set supplier_id = 'feadf2ca-fddb-433c-98ca-95c0f8650596'
  where supplier_id in (select id from public.profiles where is_admin) and code not like 'OFR-%';
