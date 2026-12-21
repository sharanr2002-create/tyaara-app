# TYAARA cloud PWA — integration build

This is a responsive browser app shell connected to the Supabase project configured in `app.js`. It is designed for iPhone, Android, tablets and laptop browsers. It uses Supabase Auth, Postgres tables and private Storage; Row Level Security remains the enforcement layer.

## Before real use

1. Confirm the SQL foundation from the earlier setup kit was run successfully and the private `tyaara-receipts` bucket exists.
2. The admin user must have an active row in `public.org_memberships` with `role='admin'` and the correct `user_id` and `org_id`.
3. Open `index.html` through an HTTPS static host (not the iPhone Files preview) for installation and service-worker support. The project URL and publishable key are already configured in `app.js`.
4. Deploy the Edge Function at `supabase/functions/login-with-username-/index.ts` in Supabase Dashboard. Its exact function name is `login-with-username-` (including the final hyphen); set **Verify JWT** to OFF. The project config also records this setting. GitHub Pages does not deploy Edge Functions automatically.\n5. Sign in using the membership User ID (for example `OWNER001`) and the same password as its linked Supabase Auth account.
6. In Employees, create each employee in Supabase Authentication → Users, then add their Auth UID, unique Login User ID (for example `STAFF001`) and display name in TYAARA. Set their per-section permission.

## Security notes

- The publishable key is intended for browser use. Do not add a secret/service-role key to this app.
- All database access depends on RLS policies. Do not disable RLS.
- Employees can submit pending transactions; only admins can approve/reject under the provided SQL policies.
- Admin-created employee Auth users are currently provisioned through the Supabase dashboard. Do not use the browser app to create users with a privileged key.
- This is an integration build, not a completed security audit. Test with separate admin and employee accounts, confirm that each permission level behaves correctly, test receipt access and backup/export procedures before entering actual business financial records.
- Supabase free projects have service and storage limits and may pause after inactivity. Keep independent exports/backups; free tier is not a backup plan.

## Known scope of this build

Includes User ID/password login through the `login-with-username-` Edge Function, cloud reads/writes for events/vendors/workers/transactions, pending submission, admin approvals, receipt uploads, basic financial totals/CSV export, employee membership creation and permission editing. It does not yet include automated invitations, detailed vendor/worker ledger settlements, payroll advances, per-event employee assignment, advanced analytics, or an independently audited deployment pipeline.
