-- Per-staff permission for the documents pages (invoices, quotations, delivery notes, technical reports,
-- agreements). Owners always have it; staff only when an owner switches it on (Admin team page).
alter table public.admin_roles add column if not exists can_documents boolean not null default false;

-- staff who were already working on documents keep that access
update public.admin_roles set can_documents = true where role = 'staff';
