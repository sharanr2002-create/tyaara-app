ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS vendor_id uuid NULL REFERENCES public.vendors(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS transactions_org_vendor_date_idx ON public.transactions(org_id,vendor_id,transaction_date);

-- TYAARA Fund Assignments: append-only assignment records, editable by admins.
CREATE TABLE IF NOT EXISTS public.fund_assignments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL,
 assignee_type text NOT NULL CHECK (assignee_type IN ('worker','vendor')),
 worker_id uuid NULL REFERENCES public.workers(id) ON DELETE RESTRICT,
 vendor_id uuid NULL REFERENCES public.vendors(id) ON DELETE RESTRICT,
 assignment_date date NOT NULL DEFAULT CURRENT_DATE,
 amount numeric(14,2) NOT NULL CHECK (amount > 0),
 event_id uuid NULL REFERENCES public.events(id) ON DELETE SET NULL,
 created_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT fund_assignments_exactly_one_party CHECK (
  (assignee_type='worker' AND worker_id IS NOT NULL AND vendor_id IS NULL) OR
  (assignee_type='vendor' AND vendor_id IS NOT NULL AND worker_id IS NULL)
 )
);
CREATE INDEX IF NOT EXISTS fund_assignments_org_date_idx ON public.fund_assignments(org_id,assignment_date DESC,created_at DESC);
CREATE INDEX IF NOT EXISTS fund_assignments_worker_idx ON public.fund_assignments(org_id,worker_id);
CREATE INDEX IF NOT EXISTS fund_assignments_vendor_idx ON public.fund_assignments(org_id,vendor_id);
ALTER TABLE public.fund_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins can view fund assignments" ON public.fund_assignments;
CREATE POLICY "Admins can view fund assignments" ON public.fund_assignments FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.org_memberships m WHERE m.org_id=fund_assignments.org_id AND m.user_id=auth.uid() AND m.active=true AND m.role='admin'));
DROP POLICY IF EXISTS "Admins can insert fund assignments" ON public.fund_assignments;
CREATE POLICY "Admins can insert fund assignments" ON public.fund_assignments FOR INSERT TO authenticated WITH CHECK (EXISTS (SELECT 1 FROM public.org_memberships m WHERE m.org_id=fund_assignments.org_id AND m.user_id=auth.uid() AND m.active=true AND m.role='admin'));
DROP POLICY IF EXISTS "Admins can update fund assignments" ON public.fund_assignments;
CREATE POLICY "Admins can update fund assignments" ON public.fund_assignments FOR UPDATE TO authenticated USING (EXISTS (SELECT 1 FROM public.org_memberships m WHERE m.org_id=fund_assignments.org_id AND m.user_id=auth.uid() AND m.active=true AND m.role='admin')) WITH CHECK (EXISTS (SELECT 1 FROM public.org_memberships m WHERE m.org_id=fund_assignments.org_id AND m.user_id=auth.uid() AND m.active=true AND m.role='admin'));
DROP POLICY IF EXISTS "Admins can delete fund assignments" ON public.fund_assignments;
CREATE POLICY "Admins can delete fund assignments" ON public.fund_assignments FOR DELETE TO authenticated USING (EXISTS (SELECT 1 FROM public.org_memberships m WHERE m.org_id=fund_assignments.org_id AND m.user_id=auth.uid() AND m.active=true AND m.role='admin'));
GRANT SELECT,INSERT,UPDATE,DELETE ON public.fund_assignments TO authenticated;

CREATE OR REPLACE FUNCTION public.tyaara_validate_fund_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
BEGIN
 IF NEW.assignee_type='worker' AND NOT EXISTS (SELECT 1 FROM public.workers w WHERE w.id=NEW.worker_id AND w.org_id=NEW.org_id) THEN
  RAISE EXCEPTION 'Selected worker does not belong to this organization.';
 END IF;
 IF NEW.assignee_type='vendor' AND NOT EXISTS (SELECT 1 FROM public.vendors v WHERE v.id=NEW.vendor_id AND v.org_id=NEW.org_id) THEN
  RAISE EXCEPTION 'Selected vendor does not belong to this organization.';
 END IF;
 IF NEW.event_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.events e WHERE e.id=NEW.event_id AND e.org_id=NEW.org_id) THEN
  RAISE EXCEPTION 'Selected event does not belong to this organization.';
 END IF;
 NEW.updated_at=now();
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS tyaara_validate_fund_assignment ON public.fund_assignments;
CREATE TRIGGER tyaara_validate_fund_assignment BEFORE INSERT OR UPDATE ON public.fund_assignments FOR EACH ROW EXECUTE FUNCTION public.tyaara_validate_fund_assignment();

-- Preserve existing worker allocations as their first ledger entry.
INSERT INTO public.fund_assignments(org_id,assignee_type,worker_id,assignment_date,amount,created_by)
SELECT f.org_id,'worker',f.worker_id,COALESCE(f.assignment_date,CURRENT_DATE),f.allocated_amount,f.created_by
FROM public.worker_fund_allocations f
WHERE f.allocated_amount>0
AND NOT EXISTS (
 SELECT 1 FROM public.fund_assignments a
 WHERE a.org_id=f.org_id AND a.worker_id=f.worker_id
);
