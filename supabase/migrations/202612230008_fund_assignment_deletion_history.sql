CREATE TABLE IF NOT EXISTS public.fund_assignment_deletion_history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL,
 original_assignment_id uuid NOT NULL,
 assignment_snapshot jsonb NOT NULL,
 removed_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
 removed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fund_assignment_deletion_history_org_removed_idx
 ON public.fund_assignment_deletion_history(org_id,removed_at DESC);
ALTER TABLE public.fund_assignment_deletion_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins can view fund assignment deletion history" ON public.fund_assignment_deletion_history;
CREATE POLICY "Admins can view fund assignment deletion history"
 ON public.fund_assignment_deletion_history FOR SELECT TO authenticated
 USING (EXISTS (
  SELECT 1 FROM public.org_memberships m
  WHERE m.org_id=fund_assignment_deletion_history.org_id
   AND m.user_id=auth.uid() AND m.active=true AND m.role='admin'
 ));
GRANT SELECT ON public.fund_assignment_deletion_history TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.fund_assignment_deletion_history TO service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.fund_assignments TO service_role;
