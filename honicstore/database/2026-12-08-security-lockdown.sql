-- 2026-12-08 security lock-down (Supabase advisor review)
--
-- 1. Orders: customers could change their own order (payment status, order status) and insert orders /
--    order items straight through the public API. Checkout, payments and "add a note" all run on the
--    server with the service key, so customers now only READ their orders.
-- 2. Profiles: customers could set supplier / verified / plan / payment fields on their own profile
--    (a free premium supplier plan). Every route that sets those uses the service key, so a trigger now
--    refuses those fields for customer (authenticated/anon) requests. Name, phone, company details,
--    wishlist etc. stay editable.
-- 3. Storage: any signed-in account could upload, replace or delete files in product-images,
--    product-models, product-videos and category-images. All uploads/deletes run on the server with the
--    service key (after ownership checks), so those "authenticated" write rules are removed. Public read
--    stays.
--
-- Undo: database/backups/2026-12-08-policies-before-security-fix.sql (git-ignored) has every policy as it
-- was; drop trigger guard_profile_client_writes on public.profiles.

-- 1. Orders and order items: read-only for customers
drop policy if exists "Users can insert their own orders" on public.orders;
drop policy if exists "Users can insert own orders" on public.orders;
drop policy if exists "Users can update own orders" on public.orders;
drop policy if exists "Users can update their own orders" on public.orders;
drop policy if exists "Users can insert own order items" on public.order_items;

-- 2. Profiles: protected fields only change through the server (service key) or trusted database code
create or replace function public.guard_profile_client_writes()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- service key, dashboard and SECURITY DEFINER functions run as other roles: trusted
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- a customer-created row starts as a plain customer, whatever was sent
    new.is_admin := false;
    new.is_supplier := false;
    new.is_verified := false;
    new.is_active := true;
    new.supplier_plan_id := null;
    new.pending_plan_id := null;
    new.pending_premium_plan_id := null;
    new.payment_status := 'pending';
    new.payment_amount := null;
    new.payment_reference_id := null;
    new.clickpesa_transaction_id := null;
    new.payment_timestamp := null;
    new.payment_expires_at := null;
    new.payment_failure_reason := null;
    new.supplier_rating := null;
    new.supplier_review_count := 0;
    new.supplier_id := null;
    new.user_id := null;
    new.registration_type := null;
    return new;
  end if;

  if (new.is_admin, new.is_supplier, new.is_verified, new.is_active,
      new.supplier_plan_id, new.pending_plan_id, new.pending_premium_plan_id,
      new.payment_status, new.payment_amount, new.payment_currency, new.payment_method,
      new.payment_reference_id, new.clickpesa_transaction_id, new.payment_timestamp,
      new.payment_expires_at, new.payment_failure_reason, new.payment_created_at, new.payment_updated_at,
      new.supplier_rating, new.supplier_review_count, new.supplier_id, new.user_id, new.registration_type, new.email)
     is distinct from
     (old.is_admin, old.is_supplier, old.is_verified, old.is_active,
      old.supplier_plan_id, old.pending_plan_id, old.pending_premium_plan_id,
      old.payment_status, old.payment_amount, old.payment_currency, old.payment_method,
      old.payment_reference_id, old.clickpesa_transaction_id, old.payment_timestamp,
      old.payment_expires_at, old.payment_failure_reason, old.payment_created_at, old.payment_updated_at,
      old.supplier_rating, old.supplier_review_count, old.supplier_id, old.user_id, old.registration_type, old.email)
  then
    raise exception 'These account fields can only be changed by Honic' using errcode = '42501';
  end if;
  return new;
end
$$;

drop trigger if exists guard_profile_client_writes on public.profiles;
create trigger guard_profile_client_writes
  before insert or update on public.profiles
  for each row execute function public.guard_profile_client_writes();

-- 3. Storage: no customer writes to the shop's image/video buckets
drop policy if exists "Authenticated upload 16wiy3a_0" on storage.objects;
drop policy if exists "Authenticated Update 16wiy3a_0" on storage.objects;
drop policy if exists "Authenticated Delete 16wiy3a_0" on storage.objects;
drop policy if exists "Authenticated upload 18tuwi0_0" on storage.objects;
drop policy if exists "Authenticated Update 18tuwi0_0" on storage.objects;
drop policy if exists "Authenticated Delete 18tuwi0_0" on storage.objects;
drop policy if exists "Authenticated upload 1czyqk6_0" on storage.objects;
drop policy if exists "Authenticated Update 1czyqk6_0" on storage.objects;
drop policy if exists "Authenticated Delete 1czyqk6_0" on storage.objects;
drop policy if exists "Authenticated upload to4yzr_0" on storage.objects;
drop policy if exists "Authenticated Update to4yzr_0" on storage.objects;
drop policy if exists "Authenticated Delete to4yzr_0" on storage.objects;
