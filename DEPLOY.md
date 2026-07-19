# Deploying MeterAI for a VC demo

This version replaces SQLite with Postgres so your data survives redeploys,
and includes a seed script that builds a believable demo story (4 customers,
one of them visibly losing you money — that's the moment that sells it).

I tested this exact code end-to-end against a real Postgres instance before
handing it to you, so the steps below should just work.

## 1. Deploy the backend to Railway (~10 min)

1. Go to railway.app, sign up / log in with GitHub.
2. Push this `backend/` folder to a GitHub repo (or the whole `meterai-deploy`
   folder — either works, just point Railway at `backend/` as the root if
   you push the whole thing).
3. In Railway: **New Project → Deploy from GitHub repo** → pick your repo.
4. **New → Database → Add PostgreSQL** in the same project. Railway
   auto-generates a `DATABASE_URL` and injects it into your backend service
   automatically if they're in the same project — you shouldn't need to
   copy/paste it yourself.
5. In your backend service's **Variables** tab, confirm `DATABASE_URL` is
   set (it should be, automatically). Add `STRIPE_SECRET_KEY` only if you
   want the invoice endpoint working — skip it for the demo, it's optional.
6. Deploy. Railway will run `npm start`, which runs `server.js`, which
   creates the database tables itself on first boot (`initSchema()` — no
   manual migration step needed).
7. Once deployed, Railway gives you a public URL like
   `https://meterai-backend-production.up.railway.app`. Test it:
   ```
   curl https://your-url.up.railway.app/health
   ```
   Should return `{"ok":true}`.

Render.com works the same way if you'd rather use that — New Web Service +
New PostgreSQL, same idea, slightly different UI.

## 2. Seed the demo data

From your machine, with Node installed:

```bash
cd backend
npm install
BASE_URL=https://your-url.up.railway.app node seed-demo.js
```

This creates a company called "PropEngine" and seeds four customers:

| Customer | Plan price | Story |
|---|---|---|
| Northwind Legal Services | $299/mo | Healthy, ~99% margin |
| Bluepeak Customer Support | $99/mo | Heavy chat usage, still ~92% margin |
| Atlas Recruiting | $49/mo | **Losing money — margin is -128%** |
| Coral Analytics | $149/mo | New, light usage so far |

The script prints an API key at the end — save it, that's what you paste
into the dashboard.

Atlas Recruiting is the deliberate demo hook: point at it and say "this
customer is costing us more than they pay us, and until this dashboard
existed we wouldn't have known." That's the whole pitch in one row.

## 3. Host the dashboard

`dashboard/index.html` is a single static file with no build step. Easiest
options:
- Drag it into a Vercel or Netlify deploy (both let you drop a folder and
  get a URL in under a minute)
- Or just email it to yourself and open it locally — it works fine as a
  local file too, it's just nicer to have a real URL for a VC to click.

Open it, enter:
- Backend URL: your Railway URL from step 1
- API key: from step 2

Hit connect. You should see all four customers with cost, margin, and
margin %, including Atlas in red.

## 4. Before you actually show anyone

- Double check the numbers refresh — hit Refresh in the dashboard after
  seeding, don't demo on a stale load.
- Have the API key saved somewhere so you're not scrambling for it live.
- Consider running the seed script again if you want to reset to a clean
  demo state before a specific meeting (it just adds more usage on top,
  so for a truly clean reset, drop and recreate the Postgres database
  first, or add a new company for a fresh demo each time).

## What this still doesn't do (say so if asked, don't dodge it)

- No real user auth beyond the single API key
- Streaming responses aren't auto-captured — this seed data simulates
  non-streaming calls, which is realistic for now but worth flagging as a
  known gap if a technical VC asks
- Stripe invoicing is a flat charge, not true metered billing
