# Banwao

Custom orders with one link, for people who make things to order: home bakers, resin artists,
name-plate makers, hamper and bouquet makers, portrait artists and more.

- Customers pick a product or ask for something custom, choose a date the maker can make, and
  check the exact text to print before sending.
- Each order gets a private page where the customer pays the advance by UPI, sends the UTR, and
  approves the design. Every approval is saved with the date and time.
- The maker sees every order on one board, confirms payments after checking their bank, sends
  designs, and closes busy days on a calendar.
- English, Hindi and Gujarati. Works on small phones and slow networks.

Live: https://banwao.vercel.app · Demo: https://banwao.vercel.app/demo

## How it is built

- `public/`: plain HTML, CSS and JavaScript modules. No build step.
- `api/index.js`: one Vercel function that serves the whole API (`lib/router.js`).
- `lib/`: database (Neon over HTTPS with `fetch`), auth (scrypt, HttpOnly cookies, recovery codes),
  rate limits, dates, orders, the demo seed and the QR code drawer.
- `db/migrations/`: plain SQL, applied in name order by `scripts/migrate.mjs`.

## Environment

| Name | What |
| --- | --- |
| `DATABASE_URL` | Connection string of the `banwao_app` role (least privilege, see `001_init.sql`). |
| `IP_SALT` | Random string used to hash IP addresses for rate limits. |
| `CRON_SECRET` | Bearer token for `/api/cron/daily`. |
| `GEMINI_API_KEY` | Optional. Turns on "Paste a chat". Without it the app says auto-fill is off. |

## Database

```sh
OWNER_DATABASE_URL=postgresql://... node scripts/migrate.mjs
```

Create the app role once, before the first migration:

```sql
create role banwao_app login password '<long random password>';
grant connect on database neondb to banwao_app;
grant usage on schema public to banwao_app;
```
