# MeterAI — usage-based billing infra for AI SaaS

Every AI startup calling Claude/OpenAI on behalf of its customers has the
same blind spot: no clean way to know "customer X cost us $0.40 in tokens
this month and pays us $30" until margin is already blown. MeterAI fixes
that with three pieces:

- **`sdk/`** — a drop-in JS wrapper (`meter.track(...)`) around your existing
  Anthropic/OpenAI calls. Tags every call with an end-customer id and
  feature name, reads off the token usage, reports it — fire and forget.
- **`backend/`** — Express + SQLite API that stores usage events, computes
  cost from token counts using known per-model pricing, and serves a
  per-customer margin summary. Also has a minimal Stripe invoice endpoint.
- **`dashboard/`** — a single static `index.html`, no build step. Paste in
  your API key, see cost/margin per customer live.

This is intentionally the smallest version of the product that's still
useful: track tokens → show margin → bill for it. No metering platform,
no multi-provider SDK abstraction, no auth system beyond one API key per
company.

## Run it locally

```bash
cd backend
cp .env.example .env      # optional: add STRIPE_SECRET_KEY if you want invoicing
npm install
npm start                 # -> http://localhost:4000
```

Then open `dashboard/index.html` directly in a browser (no server needed —
it's a static file that talks to your backend via fetch). On first load
it'll ask for your backend URL and API key.

To get an API key, create a company:

```bash
curl -X POST http://localhost:4000/v1/companies \
  -H "Content-Type: application/json" \
  -d '{"name":"Your Company"}'
```

That returns `{ id, name, api_key }` — paste the `api_key` into the
dashboard.

## Wire up the SDK

```js
import { MeterAI } from "../sdk/index.js";
import Anthropic from "@anthropic-ai/sdk";

const meter = new MeterAI({ apiKey: "mtr_...", baseUrl: "http://localhost:4000" });
const anthropic = new Anthropic();

const response = await meter.track(
  { customerId: "acme-corp", feature: "summarize" },
  () => anthropic.messages.create({
    model: "claude-sonnet-5",
    max_tokens: 1000,
    messages: [{ role: "user", content: "..." }],
  })
);
```

Set what you charge each customer so the dashboard can compute margin:

```js
await meter.setPlanPrice("acme-corp", 4900, { name: "Acme Corp" }); // $49/mo
```

Refresh the dashboard and you'll see cost, margin, and margin % per
customer, updating as usage comes in.

## What's deliberately NOT here yet (v2 territory)

- Multi-tenant auth beyond a single API key (no user accounts/roles)
- Real Stripe metered billing (current invoice endpoint is a flat charge,
  not a usage-based Stripe Price/metered subscription)
- Streaming response token extraction (works today via `meter.report()`
  manually; auto-detection only covers non-streaming responses)
- Historical trend charts, alerting on margin drops, CSV export
- Python SDK (JS only for now)

## Suggested next move

Wire this into PropEngine itself first — it's both your own margin
visibility tool and your dogfood proof for the first outside pitch.
Then take it to 20-30 indie AI founders on Indie Hackers/Twitter who are
already complaining publicly about not knowing their per-customer costs.
