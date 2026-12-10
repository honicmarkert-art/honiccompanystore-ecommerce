-- Project finance portal (admin, owners only).
-- 1) cost lines get the details of the money paid out: supplier, how it was paid, receipt photo, who was paid
alter table public.project_costs add column if not exists supplier text not null default '';
alter table public.project_costs add column if not exists paid_via text;
alter table public.project_costs add column if not exists receipt_url text;
alter table public.project_costs add column if not exists payee text not null default '';
alter table public.project_costs drop constraint if exists project_costs_paid_via_check;
alter table public.project_costs add constraint project_costs_paid_via_check check (paid_via is null or paid_via in ('cash', 'mobile_money', 'bank', 'card', 'other'));
-- 2) a cost type for people paid on a project (technicians, partners)
alter table public.project_costs drop constraint if exists project_costs_kind_check;
alter table public.project_costs add constraint project_costs_kind_check check (kind in ('component', 'prototype', 'service', 'people', 'other'));
alter table public.project_costs drop constraint if exists project_costs_people_payee_check;
alter table public.project_costs add constraint project_costs_people_payee_check check (kind <> 'people' or length(trim(payee)) > 0);

-- 3) budget per project and cost type
create table if not exists public.project_budgets (
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('component', 'prototype', 'service', 'people', 'other')),
  amount numeric not null check (amount >= 0),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (project_id, kind)
);
-- read and written by the admin server only (service key); no access for shop visitors
alter table public.project_budgets enable row level security;
revoke all on public.project_budgets from anon, authenticated;
