-- Admin-controlled worker cash advances and transaction linkage.
alter table public.transactions
  add column if not exists worker_id uuid null references public.workers(id) on delete set null;

create index if not exists transactions_org_worker_date_idx
  on public.transactions (org_id, worker_id, transaction_date);

create table if not exists public.worker_fund_allocations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  worker_id uuid not null references public.workers(id) on delete cascade,
  allocated_amount numeric(14,2) not null default 0 check (allocated_amount >= 0),
  created_by uuid null references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint worker_fund_allocations_org_worker_unique unique (org_id, worker_id)
);

create index if not exists worker_fund_allocations_org_idx
  on public.worker_fund_allocations (org_id);

alter table public.worker_fund_allocations enable row level security;

drop policy if exists "Admins can view worker fund allocations" on public.worker_fund_allocations;
create policy "Admins can view worker fund allocations"
on public.worker_fund_allocations for select to authenticated
using (exists (
  select 1 from public.org_memberships m
  where m.org_id = worker_fund_allocations.org_id
    and m.user_id = auth.uid() and m.active = true and m.role = 'admin'
));

drop policy if exists "Admins can insert worker fund allocations" on public.worker_fund_allocations;
create policy "Admins can insert worker fund allocations"
on public.worker_fund_allocations for insert to authenticated
with check (exists (
  select 1 from public.org_memberships m
  where m.org_id = worker_fund_allocations.org_id
    and m.user_id = auth.uid() and m.active = true and m.role = 'admin'
));

drop policy if exists "Admins can update worker fund allocations" on public.worker_fund_allocations;
create policy "Admins can update worker fund allocations"
on public.worker_fund_allocations for update to authenticated
using (exists (
  select 1 from public.org_memberships m
  where m.org_id = worker_fund_allocations.org_id
    and m.user_id = auth.uid() and m.active = true and m.role = 'admin'
))
with check (exists (
  select 1 from public.org_memberships m
  where m.org_id = worker_fund_allocations.org_id
    and m.user_id = auth.uid() and m.active = true and m.role = 'admin'
));

drop policy if exists "Admins can delete worker fund allocations" on public.worker_fund_allocations;
create policy "Admins can delete worker fund allocations"
on public.worker_fund_allocations for delete to authenticated
using (exists (
  select 1 from public.org_memberships m
  where m.org_id = worker_fund_allocations.org_id
    and m.user_id = auth.uid() and m.active = true and m.role = 'admin'
));

grant select, insert, update, delete on public.worker_fund_allocations to authenticated;

create or replace function public.tyaara_validate_worker_fund_org()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.workers w
    where w.id = new.worker_id and w.org_id = new.org_id
  ) then
    raise exception 'Selected worker does not belong to this organization.';
  end if;
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists tyaara_validate_worker_fund_org on public.worker_fund_allocations;
create trigger tyaara_validate_worker_fund_org
before insert or update of worker_id, org_id, allocated_amount on public.worker_fund_allocations
for each row execute function public.tyaara_validate_worker_fund_org();

create or replace function public.tyaara_validate_transaction_worker_org()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.worker_id is not null and not exists (
    select 1 from public.workers w
    where w.id = new.worker_id and w.org_id = new.org_id
  ) then
    raise exception 'Selected worker does not belong to this organization.';
  end if;
  return new;
end;
$$;

drop trigger if exists tyaara_validate_transaction_worker_org on public.transactions;
create trigger tyaara_validate_transaction_worker_org
before insert or update of worker_id, org_id on public.transactions
for each row execute function public.tyaara_validate_transaction_worker_org();
