-- 2026-12-08 Supabase advisor clean-up (safety + speed warnings). Same behaviour, fewer warnings.
-- Undo: database/backups/2026-12-08-before-advisor-cleanup.sql (git-ignored); functions: alter function ... reset search_path.

-- 1. Fixed search_path on every app function (stops a function picking up a look-alike object from another
--    schema). public + extensions = what they resolve today.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('alter function %s set search_path = public, extensions', f.sig);
  end loop;
end $$;

-- 2. Trigger-only SECURITY DEFINER functions: nobody needs to call them through the API (triggers still fire).
revoke execute on function public.add_confirmed_order_status_to_history() from public, anon, authenticated;
revoke execute on function public.handle_auth_user_email_changed() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.update_products_visibility_on_supplier_status() from public, anon, authenticated;
revoke execute on function public.update_supplier_plan_after_payment() from public, anon, authenticated;

-- 3. Access rules: auth.uid()/auth.jwt()/auth.role() evaluated once per query instead of once per row.
do $$
declare p record; q text; c text; stmt text;
begin
  for p in select * from pg_policies where schemaname = 'public' loop
    q := regexp_replace(p.qual, '(?<!SELECT )auth\.(uid|jwt|role)\(\)', '(select auth.\1())', 'g');
    c := regexp_replace(p.with_check, '(?<!SELECT )auth\.(uid|jwt|role)\(\)', '(select auth.\1())', 'g');
    if q is distinct from p.qual or c is distinct from p.with_check then
      stmt := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
      if q is not null then stmt := stmt || ' using (' || q || ')'; end if;
      if c is not null then stmt := stmt || ' with check (' || c || ')'; end if;
      execute stmt;
    end if;
  end loop;
end $$;

-- 4. Exact duplicate rules (same table, action, roles and condition): keep one of each
drop policy if exists "Users can view own orders" on public.orders;
drop policy if exists "Users can view their own orders" on public.orders;
drop policy if exists "product_variants_select_all_users" on public.product_variants;
drop policy if exists "Users can insert their own profile" on public.profiles;
drop policy if exists "Users can view own profile" on public.profiles;
drop policy if exists "Users can view their own profile" on public.profiles;
drop policy if exists "Users can update their own profile" on public.profiles;

-- 5. Duplicate indexes (identical columns)
drop index if exists public.advertisements_placement_idx;
drop index if exists public.idx_confirmed_order_items_order;
alter table public.cart_items drop constraint if exists cart_items_user_product_variant_unique; -- cart_items_unique stays

-- 6. Indexes for foreign keys (faster joins and deletes)
create index if not exists idx_confirmed_orders_confirmed_by on public.confirmed_orders (confirmed_by);
create index if not exists idx_order_items_variant_id on public.order_items (variant_id);
create index if not exists idx_order_status_history_order_id on public.order_status_history (order_id);
create index if not exists idx_review_requests_product_id on public.review_requests (product_id);
create index if not exists idx_reviews_user_id on public.reviews (user_id);
create index if not exists idx_shop_expenses_product_id on public.shop_expenses (product_id);
create index if not exists idx_shop_expenses_variant_id on public.shop_expenses (variant_id);
create index if not exists idx_shop_sale_items_product_id on public.shop_sale_items (product_id);
create index if not exists idx_shop_sale_items_variant_id on public.shop_sale_items (variant_id);
