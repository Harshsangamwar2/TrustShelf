# Deploying TrustShelf

Everything below is also how the live deployment was set up. Commands work in Windows PowerShell and macOS/Linux shells.
The previous static version stays in Git history under the tag `legacy-static-v3`.

## 1. Supabase (backend)

1. supabase.com → New project (free plan is fine, region ap-south-1 Mumbai).
2. **SQL Editor**: run, in this order, `supabase/migrations/0001_init.sql`, `0002_product_images.sql`, `0003_cron_auth.sql`, `0004_vapid_keys.sql`, then `supabase/storage.sql`.
3. **Edge Functions `signup` and `notify`**: deploy `supabase/functions/notify/` with JWT verification **off** (the function does its own checks).
   ```
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase functions deploy notify --no-verify-jwt
   npx supabase functions deploy signup --no-verify-jwt
   ```
4. **Schedule**: open `supabase/cron.sql`, replace `{{FUNCTION_URL}}` with `https://YOUR_PROJECT_REF.supabase.co/functions/v1/notify`, run it in the SQL Editor. It creates the cron secret inside the database and schedules 8 AM, 2 PM and 8 PM India time.
5. Sign-up does not use email: the `signup` function creates accounts that are already confirmed, then the app signs the person in. (This avoids Supabase's built-in mailer limits and the default Site URL of localhost.) Add your own SMTP and email confirmation later if you want verified addresses.
6. **Project Settings → API**: copy the Project URL and the anon (public) key. Never put the service_role key in the app.

No push keys or cron secret have to be created or pasted: the function creates the push signing keys on first use and the cron secret is generated inside the database.

## 2. Vercel (app)

1. Import the GitHub repo. Framework: Vite. Production branch: `main`.
2. Environment variables (Production and Preview): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
3. Deploy.

## 3. Verify on real devices (push cannot be checked anywhere else)

1. **Phone A, Chrome (owner).** Open the URL → Create account → "I own a shop". Settings → Team: note the join code. Add a product with expiry tomorrow and quantity 5 (alert level 10). Add a photo.
2. Settings → Notifications → **Turn on alerts** → Allow → **Send test notification**. Expect a notification within seconds and "Sent to 1 device".
3. **Device B (employee, another phone or browser).** Different email → "I work at a shop" → the join code. It must show the same products and no Add product, Team or Import. Turn on alerts and send a test.
4. **Device C (another shop).** Third email → "I own a shop" with a different name. It must see no products, alerts or team from the first shop.
5. **Scheduled delivery.** Close the app on A and B and run the check now (SQL in the README, "Running a check right now"). A and B each get the low-stock and expiring alerts once; running it again sends nothing; C gets nothing. After that 8 AM / 2 PM / 8 PM does this on its own.
6. **Install.** Android: Chrome ⋮ → Install app. iPhone/iPad (iOS 16.4+): Safari → Share → Add to Home Screen, open from the icon, then turn on alerts there.
7. **Camera.** Scan → allow the camera → scan a product QR label and a barcode.

## Security notes

- Row-level security decides who sees what; the app never sends a shop or user id for writes.
- Employees cannot edit products directly; stock changes go through a checked function and are audit-logged.
- Secrets live only inside Supabase (Vault) and Vercel environment variables. `.env` files are git-ignored.
