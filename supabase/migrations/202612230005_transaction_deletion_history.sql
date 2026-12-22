CREATE TABLE IF NOT EXISTS public.transaction_deletion_history (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 org_id uuid NOT NULL,
 original_transaction_id uuid NOT NULL,
 transaction_snapshot jsonb NOT NULL,
 removed_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
 removed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS transaction_deletion_history_org_removed_idx
 ON public.transaction_deletion_history(org_id,removed_at DESC);
ALTER TABLE public.transaction_deletion_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admins can view transaction deletion history" ON public.transaction_deletion_history;
CREATE POLICY "Admins can view transaction deletion history"
 ON public.transaction_deletion_history FOR SELECT TO authenticated
 USING (EXISTS (
  SELECT 1 FROM public.org_memberships m
  WHERE m.org_id=transaction_deletion_history.org_id
   AND m.user_id=auth.uid() AND m.active=true AND m.role='admin'
 ));
GRANT SELECT ON public.transaction_deletion_history TO authenticated;
