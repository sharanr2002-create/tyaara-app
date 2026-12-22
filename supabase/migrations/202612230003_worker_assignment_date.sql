ALTER TABLE public.worker_fund_allocations ADD COLUMN IF NOT EXISTS assignment_date date NOT NULL DEFAULT CURRENT_DATE;
