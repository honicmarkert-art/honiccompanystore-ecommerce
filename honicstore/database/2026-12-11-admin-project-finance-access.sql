-- Project finance Overview and Invoices: owners always; a staff account only when an owner ticks it (Admin team).
-- Spending is open to every admin account (staff see only the costs they recorded).
alter table public.admin_roles add column if not exists can_project_finance boolean not null default false;
