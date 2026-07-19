/**
 * Seeds a MeterAI company with a believable demo dataset:
 * a handful of customers with realistic names, a spread of
 * margins, and one customer that's visibly losing money —
 * the "aha, I didn't know this customer was unprofitable"
 * moment that actually sells the product in a demo.
 *
 * Usage:
 *   BASE_URL=https://your-backend.up.railway.app node seed-demo.js
 *
 * Prints the API key at the end — plug that into the dashboard.
 */

const BASE_URL = process.env.BASE_URL || "http://localhost:4000";

async function post(path, body, apiKey) {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(apiKey ? { "x-api-key": apiKey } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

async function main() {
  console.log(`Seeding demo data against ${BASE_URL}...`);

  const company = await post("/v1/companies", { name: "PropEngine" });
  const apiKey = company.api_key;
  console.log(`Created company "${company.name}" — API key: ${apiKey}`);

  // Each customer: [id, name, plan price in cents, usage events to log]
  const customers = [
    {
      id: "northwind-legal",
      name: "Northwind Legal Services",
      planCents: 29900, // $299/mo — healthy margin customer
      events: [
        { feature: "contract-review", provider: "anthropic", model: "claude-sonnet-5", input: 180000, output: 40000 },
        { feature: "contract-review", provider: "anthropic", model: "claude-sonnet-5", input: 165000, output: 38000 },
        { feature: "clause-extraction", provider: "anthropic", model: "claude-haiku-4-5-20251001", input: 90000, output: 15000 },
      ],
    },
    {
      id: "bluepeak-support",
      name: "Bluepeak Customer Support",
      planCents: 9900, // $99/mo — thin margin, heavy chat usage
      events: [
        { feature: "chat", provider: "anthropic", model: "claude-sonnet-5", input: 420000, output: 180000 },
        { feature: "chat", provider: "anthropic", model: "claude-sonnet-5", input: 390000, output: 165000 },
        { feature: "ticket-summary", provider: "openai", model: "gpt-4o", input: 60000, output: 20000 },
      ],
    },
    {
      id: "atlas-recruiting",
      name: "Atlas Recruiting",
      planCents: 4900, // $49/mo — the customer that's LOSING money, the demo hook
      events: [
        { feature: "resume-screening", provider: "anthropic", model: "claude-opus-4-8", input: 1400000, output: 240000 },
        { feature: "resume-screening", provider: "anthropic", model: "claude-opus-4-8", input: 1350000, output: 230000 },
        { feature: "resume-screening", provider: "anthropic", model: "claude-opus-4-8", input: 1300000, output: 210000 },
      ],
    },
    {
      id: "coral-analytics",
      name: "Coral Analytics",
      planCents: 14900, // $149/mo — new, light usage so far
      events: [
        { feature: "report-generation", provider: "anthropic", model: "claude-haiku-4-5-20251001", input: 40000, output: 12000 },
      ],
    },
  ];

  for (const c of customers) {
    for (const e of c.events) {
      await post(
        "/v1/usage",
        {
          end_customer_id: c.id,
          end_customer_name: c.name,
          feature: e.feature,
          provider: e.provider,
          model: e.model,
          input_tokens: e.input,
          output_tokens: e.output,
        },
        apiKey
      );
    }
    await post(`/v1/customers/${c.id}/plan`, { plan_price_cents: c.planCents, name: c.name }, apiKey);
    console.log(`  seeded ${c.name}`);
  }

  console.log("\nDone. Dashboard login:");
  console.log(`  Backend URL: ${BASE_URL}`);
  console.log(`  API key:     ${apiKey}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
