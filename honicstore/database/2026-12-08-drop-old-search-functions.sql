-- 2026-12-08: remove the old search functions. All five were broken (product ids became bigint) and unused;
-- the shop searches with search_products_v2. Code kept in database/backups/2026-12-08-old-search-functions.sql.
drop function if exists public.search_products(text, text, text);
drop function if exists public.search_products_advanced(text, text, integer, real);
drop function if exists public.search_products_fulltext(text, integer, integer, text, text, numeric, numeric, text, text);
drop function if exists public.search_products_fuzzy(text, integer, real);
drop function if exists public.search_products_fuzzy(text, real, integer, integer);
