-- TYAARA account types. Existing admin/employee role semantics and saved records remain unchanged.
alter table public.org_memberships
  add column if not exists account_type text not null default 'employee';

update public.org_memberships
set account_type = case when role = 'admin' then 'admin' else 'employee' end
where account_type is null or account_type = 'employee';

alter table public.org_memberships
  drop constraint if exists org_memberships_account_type_check;

alter table public.org_memberships
  add constraint org_memberships_account_type_check
  check (account_type in ('admin','employee','worker','vendor'));

update public.org_memberships
set account_type = 'admin'
where role = 'admin';

-- Existing RLS remains enabled; account creation is performed only by the
-- authenticated-admin Edge Function using the server-side service key.
