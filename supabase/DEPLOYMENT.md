# FindIt Supabase deployment notes

Apply the database changes only after reviewing the feature branch.

## Database migrations

Run these files in Supabase Dashboard → SQL Editor, in this exact order:

1. `migrations/202611300001_findit_features.sql`
2. `migrations/202611300002_claim_messages.sql`
3. `migrations/202611300003_public_photos_and_account_cleanup.sql`

Each file is wrapped in a transaction. If one fails, do not continue to the next file; fix the reported issue first.

The `item-photos` Storage bucket must remain **private**. The SQL policies allow public access only to photos referenced by found-item reports. Lost-report photos remain private.

## Account deletion Edge Function

The permanent account deletion button calls the `delete-account` Edge Function. Deploy it after the migrations:

```bash
supabase login
supabase link --project-ref rmhoqygquthzwfrdrhcj
supabase functions deploy delete-account --project-ref rmhoqygquthzwfrdrhcj
```

The function uses the server-side `SUPABASE_SERVICE_ROLE_KEY`. Keep this key in Supabase Edge Function secrets only; never add it to `supabase-config.js`, browser JavaScript, or Netlify environment variables used by the static frontend. Supabase normally provides the project URL and API keys to Edge Functions automatically. If the service-role secret is not present in the function environment, add it through the Supabase Dashboard's Edge Function secrets settings.

## Assigning staff roles

A person must first create a normal FindIt account. Then an administrator can look up the account UUID:

```sql
select id, email from auth.users order by created_at desc;
```

Assign the Security Post role using that account UUID:

```sql
insert into public.user_roles (user_id, role)
values ('USER-UUID-HERE', 'security');
```

Use `admin` instead of `security` for an administrator. Do not expose role assignment through public signup or the frontend.

## Before public launch

- Re-enable email confirmation and configure a reliable SMTP provider in Supabase Auth.
- Test anonymous browsing, lost-report privacy, claims, both handover routes, recovery reversal, and account deletion using separate test accounts.
- Confirm that a Security Post account can record receipt only after the item has physically arrived, then mark collection only after an in-person handover.
- Deploy the updated static site to the existing Netlify site only after the database and Edge Function are ready.
