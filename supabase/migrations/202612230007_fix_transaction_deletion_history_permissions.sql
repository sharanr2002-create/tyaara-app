-- Repair permissions for the admin-only transaction deletion archive.
-- The admin-edit-transaction Edge Function uses the Supabase service_role
-- after independently verifying the signed-in admin and entered credentials.

grant usage on schema public to service_role, authenticated;
grant select, insert, update, delete on table public.transaction_deletion_history to service_role;
grant select on table public.transaction_deletion_history to authenticated;

alter table public.transaction_deletion_history enable row level security;

drop policy if exists "Admins can view transaction deletion history"
  on public.transaction_deletion_history;

create policy "Admins can view transaction deletion history"
  on public.transaction_deletion_history
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.org_memberships m
      where m.org_id = transaction_deletion_history.org_id
        and m.user_id = auth.uid()
        and m.active = true
        and m.role = 'admin'
    )
  );

-- No authenticated INSERT/UPDATE/DELETE policy is created intentionally.
-- Only the verified Edge Function's service_role can write the archive.
