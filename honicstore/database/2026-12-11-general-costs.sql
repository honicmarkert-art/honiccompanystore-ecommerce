-- Project finance: costs that are not for one project ("Other": office, transport, tools...).
-- Such a cost has no project_id. A cost for a project still needs its project; people paid still need a payee.
alter table public.project_costs alter column project_id drop not null;
create index if not exists project_costs_general_idx on public.project_costs (spent_on) where project_id is null;
