-- WhatsApp inbox: keep the text of every message (in and out) and a per-customer conversation summary.
-- whatsapp_messages already logs what we send; it now also stores incoming messages (direction 'in').
-- RLS stays on with no policies: only the service role (shop webhook, admin API) reads or writes.

alter table public.whatsapp_messages
  add column if not exists direction text not null default 'out',
  add column if not exists body text,
  add column if not exists media_type text,
  add column if not exists media_id text,
  add column if not exists media_mime text,
  add column if not exists media_name text,
  add column if not exists sent_by uuid,
  add column if not exists read_at timestamptz;

do $$ begin
  alter table public.whatsapp_messages add constraint whatsapp_messages_direction check (direction in ('in', 'out'));
exception when duplicate_object then null; end $$;

alter table public.whatsapp_contacts
  add column if not exists last_message_at timestamptz,
  add column if not exists last_message text,
  add column if not exists unread integer not null default 0;

create index if not exists whatsapp_contacts_last_message on public.whatsapp_contacts (last_message_at desc nulls last);
create index if not exists whatsapp_messages_unread on public.whatsapp_messages (phone) where direction = 'in' and read_at is null;

-- every logged message updates the conversation list (works for both apps, no race on the counter)
create or replace function public.whatsapp_message_touch_contact() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  preview text := left(coalesce(
    nullif(new.body, ''),
    case when new.media_type is not null then '[' || new.media_type || ']'
         when new.template is not null then '[' || replace(new.template, 'honic_', '') || ']'
         else '' end), 200);
begin
  if new.status = 'failed' then return new; end if; -- a message that never left is not part of the chat
  insert into public.whatsapp_contacts (phone, source, last_message_at, last_message, unread)
  values (new.phone, 'whatsapp', new.created_at, preview, case when new.direction = 'in' then 1 else 0 end)
  on conflict (phone) do update set
    last_message_at = excluded.last_message_at,
    last_message = excluded.last_message,
    unread = case when new.direction = 'in' then public.whatsapp_contacts.unread + 1 else public.whatsapp_contacts.unread end;
  return new;
end $$;

revoke all on function public.whatsapp_message_touch_contact() from public, anon, authenticated;

drop trigger if exists whatsapp_message_touch_contact on public.whatsapp_messages;
create trigger whatsapp_message_touch_contact after insert on public.whatsapp_messages
  for each row execute function public.whatsapp_message_touch_contact();
