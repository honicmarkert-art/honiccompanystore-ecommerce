-- Ads in the shop: pop-up, announcement bar, in-feed cards, banners (managed in Admin -> Ads & banners).
alter table public.advertisements
  add column if not exists starts_at timestamptz,
  add column if not exists ends_at timestamptz,
  add column if not exists cta_label text,
  add column if not exists coupon_code text,
  add column if not exists view_count bigint not null default 0;
alter table public.advertisements alter column media_url drop not null; -- the announcement bar can be text only
update public.advertisements set click_count = 0 where click_count is null;

-- count a view or a click (called by the shop's server with the service role)
create or replace function public.ad_track(p_id integer, p_kind text) returns void
language sql security definer set search_path = public as $$
  update public.advertisements
     set view_count = view_count + case when p_kind = 'view' then 1 else 0 end,
         click_count = coalesce(click_count, 0) + case when p_kind = 'click' then 1 else 0 end
   where id = p_id;
$$;
revoke all on function public.ad_track(integer, text) from public, anon, authenticated;
grant execute on function public.ad_track(integer, text) to service_role;
