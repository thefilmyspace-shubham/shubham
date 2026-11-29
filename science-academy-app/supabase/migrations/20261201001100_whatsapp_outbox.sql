-- WhatsApp through the academy's own WhatsApp number (a small gateway program
-- on an always-on computer, logged in like WhatsApp Web). The app only puts
-- messages in this outbox; the gateway picks them up, sends them slowly and
-- reports back. Safe to run again.

alter table public.whatsapp_messages add column if not exists body text;
alter table public.whatsapp_messages add column if not exists dedupe_key text;
alter table public.whatsapp_messages add column if not exists send_after timestamptz not null default now();
alter table public.whatsapp_messages add column if not exists claimed_at timestamptz;
alter table public.whatsapp_messages add column if not exists sent_at timestamptz;

alter table public.whatsapp_messages drop constraint if exists whatsapp_messages_status_check;
alter table public.whatsapp_messages add constraint whatsapp_messages_status_check
  check (status in ('queued', 'sending', 'sent', 'failed', 'skipped', 'cancelled'));

-- The same message (same key) is only ever queued once.
create unique index if not exists whatsapp_messages_dedupe on public.whatsapp_messages (dedupe_key);
create index if not exists whatsapp_messages_queue on public.whatsapp_messages (status, send_after);

-- Small settings (on/off per message kind, the gateway's last check-in).
create table if not exists public.app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
notify pgrst, 'reload schema';
