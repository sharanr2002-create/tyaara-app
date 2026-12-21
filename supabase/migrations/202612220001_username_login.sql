-- TYAARA username login preparation.
-- Run this in Supabase SQL Editor after checking the username is unused.
CREATE UNIQUE INDEX IF NOT EXISTS org_memberships_username_lower_unique
ON public.org_memberships (lower(username))
WHERE username IS NOT NULL;

UPDATE public.org_memberships
SET username = 'OWNER001',
    display_name = 'TYAARA Owner'
WHERE org_id = 'c8ab8625-bb3a-461a-ae3c-ea66caf85293'
  AND user_id = '40f268fb-8f63-4b91-bff8-137443790a92'
  AND role = 'admin';

-- Confirm exactly one active owner login ID exists.
SELECT username, display_name, role, active
FROM public.org_memberships
WHERE username = 'OWNER001';
