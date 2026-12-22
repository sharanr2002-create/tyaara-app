-- TYAARA WhatsApp Business API recipient consent.
-- Apply this migration in the Supabase SQL Editor before enabling API sending.
alter table public.whatsapp_report_recipients
  add column if not exists whatsapp_opt_in boolean not null default false,
  add column if not exists whatsapp_opt_in_at timestamptz;

comment on column public.whatsapp_report_recipients.whatsapp_opt_in
  is 'Admin-confirmed evidence that this recipient agreed to receive WhatsApp reports.';
