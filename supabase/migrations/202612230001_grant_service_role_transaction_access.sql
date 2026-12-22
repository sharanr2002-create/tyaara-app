-- Allow the trusted admin-edit-transaction Edge Function (service_role)
-- to update transaction rows after it has independently verified the admin.
-- Do not grant these privileges to anon or authenticated browser roles.

GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.transactions TO service_role;

-- Keep the table protected by its existing RLS policies for browser roles.
-- service_role is used only inside the server-side Edge Function.
