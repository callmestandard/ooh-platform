# Legacy database scripts

These are the database scripts from before changes were numbered in
`supabase/migrations/`. **All of them were applied to the live database long
ago. Do not run them again.**

They are kept because they are the only record of how the original tables were
created. The numbered migrations (`001` onwards) build on top of them, so you
would need these to rebuild the database from scratch:

1. `supabase-full-setup.sql` creates the core tables (`profiles`, `boards`,
   `campaigns`, `bookings`, `invoices`, `messages`, `compliance_checks`,
   `creative_uploads`, `tracking_links`, `tracking_events` and others).
2. `supabase-profile-trigger.sql` and `supabase-also-setup-trigger.sql` create a
   profile row for every new sign-up.
3. The `supabase-add-*.sql` and `supabase-*-bookings.sql` / `supabase-invoice-*.sql`
   files each add one feature's tables or columns (activity log, notifications,
   tracking, ARCON, branding, rate cards and so on).
4. Then every file in `supabase/migrations/`, in number order.

New database changes go in `supabase/migrations/` with the next number, never
here.

One-off scripts (demo data, data wipes, single-account fixes) were removed on
2026-12-12 because running one by mistake could damage live data. They remain
in the git history if ever needed.
