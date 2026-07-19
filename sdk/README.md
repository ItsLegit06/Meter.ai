# @meterai/sdk

Drop-in usage metering for AI SaaS products. Wrap your existing Claude/OpenAI
calls, tag them with an end-customer id, and get per-customer cost + margin
automatically — no separate pricing math, no spreadsheet.

## Install

```bash
npm install @meterai/sdk
```

(Not published yet — for now just copy `index.js` into your project or
`npm link` it from this folder.)

## Quick start

```js
import { MeterAI } from "@meterai/sdk";
import Anthropic from "@anthropic-ai/sdk";

const meter = new MeterAI({
  apiKey: process.env.METERAI_API_KEY,
  baseUrl: "http://localhost:4000", // your MeterAI backend
});

const anthropic = new Anthropic();

const response = await meter.track(
  { customerId: "acme-corp", feature: "summarize" },
  () =>
    anthropic.messages.create({
      model: "claude-sonnet-5",
      max_tokens: 1000,
      messages: [{ role: "user", content: "Summarize this contract..." }],
    })
);
```

That single `meter.track()` call:
1. Runs your normal API call, unmodified.
2. Reads the token usage off the response.
3. Reports it to your MeterAI dashboard, tagged to `acme-corp` / `summarize`.
4. Returns the original response — nothing about your app's behavior changes.

## Setting what you charge

So the dashboard can show margin, tell it what each customer pays you:

```js
await meter.setPlanPrice("acme-corp", 4900, { name: "Acme Corp" }); // $49.00/mo
```

## Manual reporting

If you're streaming, or already have token counts from elsewhere:

```js
await meter.report({
  customerId: "acme-corp",
  feature: "summarize",
  provider: "anthropic",
  model: "claude-sonnet-5",
  inputTokens: 1200,
  outputTokens: 340,
});
```

## Design notes

- Reporting is fire-and-forget — a MeterAI outage never breaks your product.
- Works with any model shape via manual `report()`; auto-detection covers
  standard Anthropic Messages and OpenAI Chat Completions responses.
- No SDK dependency lock-in: this wraps your existing client calls, it
  doesn't replace them.
