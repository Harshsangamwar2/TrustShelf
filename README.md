# TrustShelf

Inventory, expiry and low-stock alerts for grocery shops. A shop has one **owner** and any number of **employees**. Everyone sees the same live inventory, and the right people are told, by phone notification and in an in-app inbox, when something is about to expire or running out.

- Installable web app (PWA) that works on Android, iPhone and desktop, in light and dark themes.
- Product photos, QR labels, barcode and QR scanning with the phone camera, recall warnings.
- Notifications three times a day: **8 AM, 2 PM and 8 PM India time**.

> Live app: https://trustshelf.vercel.app (see "Deployment" for how it is wired up)

---

## Contents

1. [How it works](#how-it-works)
2. [Roles](#roles)
3. [Notifications in detail](#notifications-in-detail)
4. [Product photos](#product-photos)
5. [Data model and security](#data-model-and-security)
6. [Project structure](#project-structure)
7. [Run it locally](#run-it-locally)
8. [Tests](#tests)
9. [Deployment](#deployment)
10. [Troubleshooting](#troubleshooting)
11. [Known limits](#known-limits)

---

## How it works

```
 Phone / browser (React PWA on Vercel)
        │  sign in, read and write inventory (row-level security decides what each person may see)
        ▼
 Supabase
   ├─ Auth ............ email + password accounts
   ├─ Postgres ........ businesses, profiles, products, scans, notifications, push subscriptions
   ├─ Storage ......... product photos (bucket "product-images")
   ├─ Edge Function ... "notify": creates alerts and sends the phone notifications
   └─ pg_cron ......... wakes the function at 8:00, 14:00 and 20:00 India time
                                   │
                                   ▼
                   Web Push service of the phone's browser (Google, Apple or Mozilla)
                                   │
                                   ▼
                          Notification on the phone
```

The app never decides who gets an alert. The database does, and it derives the shop from the signed-in account, never from anything the app sends.

## Roles

| | Owner | Employee |
|---|---|---|
| See all products, stock and expiry | yes | yes |
| Scan a code, open a product | yes | yes |
| Change stock (+ / −) | yes | yes (checked and logged by the server) |
| Add, edit, delete products and photos | yes | no |
| See and change the shop join code, see the team, remove members | yes | no |
| Import products from the old app | yes | no |
| Receive alerts for their own shop | yes | yes |
| See another shop's data or alerts | never | never |

**Creating accounts**

- *No login screen.* The first time a device opens the app it quietly creates its own private shop account in the background (the credentials stay in that browser). Clearing the browser data on that device loses access to that shop's data, so use the join code below to link a second device.
- *Starter data:* a new shop is filled with 40 sample grocery products (with pictures) so it is never empty. Edit or delete any of them from the product screen.
- *Owner:* open the app, type the shop name, tap Start. The app gives you a 10-character **join code** (Settings → Team).
- *Employee:* open the app, tap "Have a join code from a shop? Join it", enter the join code from the owner. A person belongs to exactly one shop.
- The owner can generate a new join code at any time (the old one stops working) and remove an employee.

## Notifications in detail

### What triggers an alert

Only two kinds of alert exist.

| Alert | When it is created | Example |
|---|---|---|
| **Expiring soon** | Product still in stock, expires within your "warn me before expiry" window (1 to 7 days, default 2) | "Expiring in 2 days: Real Mixed Fruit Juice 1L" |
| **Expires today** | Expiry date is today and stock is above 0 | "Expires today: Mother Dairy Curd 400g" |
| **Expired** | Expiry date has passed (up to 7 days ago) and stock is above 0 | "Expired: Amul Butter 500g" |
| **Low stock** | Quantity falls below the product's alert level (set per product; 0 turns it off). Quantity 0 reads "Out of stock" | "Low stock: Aashirvaad Atta 5kg" |

Products with no stock left are skipped for expiry alerts: there is nothing left to take off the shelf.

### Who receives them

- Every member of a shop (owner and employees) receives that shop's alerts.
- Nobody receives alerts from any other shop. This is enforced in the database, not in the app.
- Each person can switch expiry alerts and low-stock alerts on or off, and choose the expiry lead time, in **Settings → Notifications**. Those choices apply to that person only.

### When they arrive

A scheduled job runs **three times a day**:

| India time (IST) | UTC (what the scheduler uses) |
|---|---|
| 8:00 AM | 02:30 |
| 2:00 PM | 08:30 |
| 8:00 PM | 14:30 |

At each run the server (1) checks every product of every shop and creates any new alerts, (2) sends phone notifications for alerts that have not been delivered yet. The in-app inbox always shows the alert, even if a phone notification could not be delivered.

An item that becomes low at 9 AM therefore gets its alert at the 2 PM run. This is deliberate: three predictable check-ins per day instead of constant pings.

Shop time zones are respected when deciding what "today" means for expiry (default Asia/Kolkata).

### No duplicates, no spam

- Every alert has a unique key per person (for example `expiry_soon : <product> : <expiry date>`). The same alert is never created twice, so a run at 8 AM and another at 2 PM do not repeat yourself.
- Low-stock alerts are tied to an "episode": the counter goes up only when stock crosses from OK to low. You get one alert when it first runs low, and another only after it was restocked and ran low again.
- If one person would receive **more than 3** new alerts in a single run, they get **one summary notification** ("7 items need attention") instead of a burst. Tapping it opens the inbox.
- Alerts older than 90 days are removed.

### Turning notifications on (what the user sees)

1. Open **Alerts** or **Settings → Notifications**. A banner explains the benefit.
2. Tap **Turn on alerts**. The browser's permission prompt appears only now, after a tap, never on page load.
3. Tap **Send test notification**. The server sends a notification to **your own devices only** and reports how many devices received it.
4. If something is wrong the screen says what to do:
   - *Permission denied:* the app explains how to re-enable notifications for the site in the browser settings.
   - *Browser does not support push:* the in-app inbox still works.
   - *iPhone / iPad:* Apple only allows web push from an installed app. The app tells the user to use Share → Add to Home Screen, open TrustShelf from the icon, then turn alerts on (iOS 16.4 or newer).
   - *Server not reachable:* a clear message, and the inbox keeps working.

A person can have several devices. Each one is subscribed separately and gets the notification.

### Keeping the list of devices clean

- When a phone's push service answers "gone" (HTTP 404 or 410), that device is deleted immediately.
- Other failures are counted; after 5 failures in a row the device is deleted.
- A successful delivery resets the counter.
- If a phone is used by a different account later, the subscription moves to the new account (a phone never receives two accounts' alerts).
- Removing an employee deletes their devices and alerts for that shop.

### How the scheduled run is secured

The job calls the `notify` function with a long random secret. That secret is created **inside the database** (Supabase Vault) the first time the schedule is set up, and the function checks it by asking the database. It is never shown, never copied into Vercel or GitHub, and never lives in a file.

The Web Push signing keys (VAPID) are also created by the function on first use and stored encrypted in Vault. Only the public half is ever given out (the browser needs it to subscribe). The function accepts three actions:

| Action | Who may call it | What it does |
|---|---|---|
| `config` | anyone | returns the public push key |
| `test` | a signed-in user | sends a test notification to that user's own devices (one every 10 seconds at most) |
| `run` | the scheduler (secret) | creates alerts and delivers notifications |

### Running a check right now (without waiting for 8 / 2 / 8)

In the Supabase **SQL Editor**:

```sql
select net.http_post(
  url     := (select decrypted_secret from vault.decrypted_secrets where name = 'trustshelf_notify_url'),
  headers := jsonb_build_object('Content-Type', 'application/json',
             'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'trustshelf_cron_secret')),
  body    := '{"action":"run"}'::jsonb);

-- a moment later, see what the function answered:
select id, status_code, content from net._http_response order by id desc limit 3;
```

The answer shows how many alerts were created and delivered. Running it twice in a row sends nothing new the second time.

To see the schedule: `select jobname, schedule, active from cron.job;` and its history: `select * from cron.job_run_details order by start_time desc limit 10;`

### Changing the times

Edit the cron expression in `supabase/cron.sql` (it is in UTC) and run the file again. It is safe to re-run.

## Product photos

- The owner can take or choose a photo on the product form (on a phone this offers the camera). The app shrinks it to at most 640 px and about 60 KB before uploading.
- Photos appear next to each product in the inventory list and large on the product page. Products without a photo show a plain tile with their first letter.
- Files are stored in the public Storage bucket `product-images` under `<shop id>/<random id>.jpg`. Only the **owner of that shop** can upload, replace or delete files in that folder. Employees and other shops cannot.
- Only JPEG up to 1 MB is accepted by the bucket.

## Data model and security

| Table | Purpose |
|---|---|
| `businesses`, `business_secrets` | the shop and its join code (the code is kept in a separate table so employees can never read it) |
| `profiles` | one row per person: shop, role (`owner` / `employee`), display name |
| `products` | inventory; code `FS-XXXXXXXX` is generated by the database; `image_path` for the photo |
| `scans` | scan history (owners see all, employees their own) |
| `notification_prefs` | each person's alert switches |
| `push_subscriptions` | one row per subscribed device |
| `notifications` | the in-app inbox and the delivery queue |
| `audit_log` | who changed stock, recalls, members (owner only) |

- **Row-level security** is on for every table. A person only ever sees rows of their own shop.
- Business and user ids are filled in by database triggers from the signed-in account. The app cannot choose them.
- Employees cannot update `products` directly. Stock changes go through the `adjust_stock` function, which checks membership and writes the audit log.
- The QR code on a label contains only the product code (`FS-XXXXXXXX`), nothing else.
- The browser only ever holds the public (anon) key. Service credentials exist only inside Supabase.

SQL lives in `supabase/migrations/` (apply in order) and `supabase/storage.sql` (photo bucket rules):

| File | Adds |
|---|---|
| `0001_init.sql` | tables, security rules, functions, alert generation |
| `0002_product_images.sql` | `products.image_path` |
| `0003_cron_auth.sql` | check for the scheduler secret |
| `0004_vapid_keys.sql` | storage of the push signing keys |
| `storage.sql` | photo bucket and its rules |

## Project structure

```
src/                  React app (App.jsx screens, push.js, image.js, styles.css, data/api.js)
public/               service worker (push + offline shell), manifest, icons
supabase/
  migrations/         database schema (run in order)
  functions/notify/   edge function: index.ts + plan.js (pure delivery planning)
  cron.sql            the 3-times-a-day schedule
  storage.sql         photo bucket rules
  tests/              database tests (PGlite) and function tests (Deno)
scripts/              contrast check, UI smoke test
docs/                 CONTRACT.md (design notes), DEPLOY.md (set-up steps)
```

## Run it locally

Needs Node 20+.

```
npm install
cp .env.example .env      # PowerShell: Copy-Item .env.example .env
# fill VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
npm run dev
```

`VITE_VAPID_PUBLIC_KEY` is optional. When it is missing the app asks the server for the public push key at start-up.

Push notifications and the camera need HTTPS (or `localhost`).

## Tests

```
npm run test:db                                   # database: isolation, roles, alert rules, dedupe, photos
cd supabase/tests && node run-notify-e2e.mjs      # the notify function with a fake push service
node scripts/contrast.mjs                         # WCAG AA contrast in both themes
```

What the tests prove: a shop cannot see another shop's data; employees cannot do owner actions; alerts go to the right members only and are never duplicated; the summary rule, expiry window, time zones and preferences; dead devices are removed; messages are encrypted and signed the way push services require.

What they cannot prove: delivery to a real phone and the real camera. Those are checked by hand (see `docs/DEPLOY.md`, "Verify on real devices").

## Deployment

- **Frontend:** Vercel project `trustshelf`, built from the `main` branch (`npm run build`, output `dist`). Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
- **Backend:** Supabase project `TrustShelf` (region ap-south-1, Mumbai): the migrations above, the `notify` function (JWT check off, because it does its own checks), and the cron job.
- Step by step set-up for a fresh project: `docs/DEPLOY.md`.
- **Accounts:** there is no sign-in screen; each device creates its own account silently. The `signup` edge function creates already-confirmed accounts and the app then signs the person in, so sign-up never depends on email delivery. Emails are therefore not verified; add your own SMTP and switch to Supabase's email confirmation if you need verified addresses.
- The previous static version stays in Git history under the tag `legacy-static-v3`.

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| "Not connected to a backend" on the sign-in screen | the two `VITE_SUPABASE_*` variables are missing in Vercel; add them and redeploy |
| Sign-up says the server could not be reached | the `signup` function is not deployed, or the Supabase URL in Vercel is wrong |
| Test notification says "no device received" | this device is not subscribed: tap Turn on alerts first; on iPhone use the installed app |
| Permission prompt never appears | notifications were blocked for the site; re-enable them in the browser's site settings |
| No alerts at 8 / 2 / 8 | run the "Running a check right now" SQL, then look at `cron.job_run_details`; confirm the job is `active` |
| Owner cannot upload a photo | the file must be a photo under 25 MB; only owners can upload |
| Employee cannot see Add product | by design |

## Known limits

- Alerts are checked three times a day, not instantly.
- One person belongs to one shop.
- Push on iPhone works only from the installed (Home Screen) app.
- Photos are not resized again after upload; the app does the resizing before upload.


## Owner and Employee mode, alerts

- The **Owner | Employee** switch in the top bar changes what the screen allows. Owner mode: add, edit and delete products, QR labels, stock value and statistics, team and import. Employee mode: scan, search, view product details, change stock and read alerts. A phone that joined with a join code is always an Employee.
- A new shop opens with **10 alerts** (3 expired, 2 expiring soon, 3 low stock, 1 recall, 1 stock update). They are stored in the database, so they survive a refresh. Tap an alert to open the product, **Mark all read**, or **Clear all** (cleared alerts do not come back).
- Alerts update on their own: changing stock or a product refreshes expiry and low-stock alerts at once, stock changes create a "Stock updated" alert (one per product per hour), and marking a product as recalled alerts everyone in the shop. The 8 AM, 2 PM and 8 PM job still sends phone notifications.
- Product pictures are drawings that ship with the app. To use a real photo, open a product, tap Edit and upload one.
