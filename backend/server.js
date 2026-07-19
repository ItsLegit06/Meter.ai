import "dotenv/config";
import express from "express";
import cors from "cors";
import { nanoid } from "nanoid";
import { pool, initSchema, computeCostCents } from "./db.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const PORT = process.env.PORT || 4000;

async function requireApiKey(req, res, next) {
  const key = req.header("x-api-key");
  if (!key) return res.status(401).json({ error: "missing x-api-key header" });
  const { rows } = await pool.query("SELECT * FROM companies WHERE api_key = $1", [key]);
  if (!rows[0]) return res.status(401).json({ error: "invalid api key" });
  req.company = rows[0];
  next();
}

app.post("/v1/companies", async (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: "name required" });
  const id = nanoid();
  const apiKey = "mtr_" + nanoid(32);
  await pool.query("INSERT INTO companies (id, name, api_key) VALUES ($1,$2,$3)", [id, name, apiKey]);
  res.json({ id, name, api_key: apiKey });
});

app.post("/v1/usage", requireApiKey, async (req, res) => {
  const {
    end_customer_id,
    end_customer_name,
    feature,
    provider = "anthropic",
    model,
    input_tokens = 0,
    output_tokens = 0,
    metadata,
  } = req.body;

  if (!end_customer_id || !model) {
    return res.status(400).json({ error: "end_customer_id and model are required" });
  }

  let { rows } = await pool.query(
    "SELECT * FROM end_customers WHERE company_id = $1 AND external_id = $2",
    [req.company.id, end_customer_id]
  );
  let customer = rows[0];

  if (!customer) {
    const id = nanoid();
    await pool.query(
      "INSERT INTO end_customers (id, company_id, external_id, name) VALUES ($1,$2,$3,$4)",
      [id, req.company.id, end_customer_id, end_customer_name || end_customer_id]
    );
    customer = { id };
  }

  const costCents = computeCostCents(model, input_tokens, output_tokens);
  const eventId = nanoid();

  await pool.query(
    `INSERT INTO usage_events
     (id, company_id, end_customer_id, feature, provider, model, input_tokens, output_tokens, cost_cents, metadata)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [
      eventId,
      req.company.id,
      customer.id,
      feature || null,
      provider,
      model,
      input_tokens,
      output_tokens,
      costCents,
      metadata ? JSON.stringify(metadata) : null,
    ]
  );

  res.json({ id: eventId, cost_cents: Math.round(costCents * 100) / 100 });
});

app.post("/v1/customers/:external_id/plan", requireApiKey, async (req, res) => {
  const { plan_price_cents, name } = req.body;
  const { external_id } = req.params;

  const { rows } = await pool.query(
    "SELECT * FROM end_customers WHERE company_id = $1 AND external_id = $2",
    [req.company.id, external_id]
  );

  if (!rows[0]) {
    const id = nanoid();
    await pool.query(
      "INSERT INTO end_customers (id, company_id, external_id, name, plan_price_cents) VALUES ($1,$2,$3,$4,$5)",
      [id, req.company.id, external_id, name || external_id, plan_price_cents || 0]
    );
  } else {
    await pool.query(
      "UPDATE end_customers SET plan_price_cents = $1, name = COALESCE($2, name) WHERE id = $3",
      [plan_price_cents || 0, name, rows[0].id]
    );
  }
  res.json({ ok: true });
});

app.get("/v1/dashboard/summary", requireApiKey, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT
      c.id, c.external_id, c.name, c.plan_price_cents,
      COALESCE(SUM(u.cost_cents), 0) as total_cost_cents,
      COALESCE(SUM(u.input_tokens), 0) as total_input_tokens,
      COALESCE(SUM(u.output_tokens), 0) as total_output_tokens,
      COUNT(u.id) as event_count
     FROM end_customers c
     LEFT JOIN usage_events u ON u.end_customer_id = c.id
     WHERE c.company_id = $1
     GROUP BY c.id
     ORDER BY total_cost_cents DESC`,
    [req.company.id]
  );

  const summary = rows.map((r) => ({
    customer_id: r.external_id,
    name: r.name,
    plan_price_cents: r.plan_price_cents,
    cost_cents: Math.round(r.total_cost_cents * 100) / 100,
    margin_cents: Math.round((r.plan_price_cents - r.total_cost_cents) * 100) / 100,
    margin_pct:
      r.plan_price_cents > 0
        ? Math.round(((r.plan_price_cents - r.total_cost_cents) / r.plan_price_cents) * 1000) / 10
        : null,
    input_tokens: Number(r.total_input_tokens),
    output_tokens: Number(r.total_output_tokens),
    events: Number(r.event_count),
  }));

  const totals = summary.reduce(
    (acc, r) => {
      acc.revenue_cents += r.plan_price_cents || 0;
      acc.cost_cents += r.cost_cents || 0;
      return acc;
    },
    { revenue_cents: 0, cost_cents: 0 }
  );
  totals.margin_cents = Math.round((totals.revenue_cents - totals.cost_cents) * 100) / 100;

  res.json({ company: req.company.name, customers: summary, totals });
});

app.get("/v1/dashboard/by-feature", requireApiKey, async (req, res) => {
  const { rows } = await pool.query(
    `SELECT feature, COUNT(*) as events, SUM(cost_cents) as cost_cents,
            SUM(input_tokens) as input_tokens, SUM(output_tokens) as output_tokens
     FROM usage_events
     WHERE company_id = $1
     GROUP BY feature
     ORDER BY cost_cents DESC`,
    [req.company.id]
  );
  res.json(
    rows.map((r) => ({
      feature: r.feature || "(untagged)",
      events: Number(r.events),
      cost_cents: Math.round(r.cost_cents * 100) / 100,
      input_tokens: Number(r.input_tokens),
      output_tokens: Number(r.output_tokens),
    }))
  );
});

app.get("/v1/usage", requireApiKey, async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 50, 500);
  const { rows } = await pool.query(
    `SELECT u.*, c.external_id as customer_external_id, c.name as customer_name
     FROM usage_events u
     JOIN end_customers c ON c.id = u.end_customer_id
     WHERE u.company_id = $1
     ORDER BY u.created_at DESC
     LIMIT $2`,
    [req.company.id, limit]
  );
  res.json(rows);
});

app.post("/v1/customers/:external_id/invoice", requireApiKey, async (req, res) => {
  if (!process.env.STRIPE_SECRET_KEY) {
    return res.status(400).json({ error: "STRIPE_SECRET_KEY not configured on server" });
  }
  const { external_id } = req.params;
  const { stripe_customer_id, markup_pct = 0 } = req.body;

  const { rows } = await pool.query(
    "SELECT * FROM end_customers WHERE company_id = $1 AND external_id = $2",
    [req.company.id, external_id]
  );
  const customer = rows[0];
  if (!customer) return res.status(404).json({ error: "unknown customer" });

  const { rows: sumRows } = await pool.query(
    "SELECT COALESCE(SUM(cost_cents),0) as total FROM usage_events WHERE end_customer_id = $1",
    [customer.id]
  );
  const total = Number(sumRows[0].total);
  if (total <= 0) return res.status(400).json({ error: "no usage to bill" });

  const billedCents = Math.round(total * (1 + markup_pct / 100));

  const { default: Stripe } = await import("stripe");
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

  try {
    await stripe.invoiceItems.create({
      customer: stripe_customer_id,
      amount: billedCents,
      currency: "usd",
      description: `AI usage charges — ${customer.name || external_id}`,
    });
    const invoice = await stripe.invoices.create({
      customer: stripe_customer_id,
      auto_advance: false,
      collection_method: "send_invoice",
      days_until_due: 14,
    });
    await stripe.invoices.finalizeInvoice(invoice.id);
    res.json({
      invoice_id: invoice.id,
      billed_cents: billedCents,
      hosted_invoice_url: invoice.hosted_invoice_url,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/health", (req, res) => res.json({ ok: true }));

initSchema()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`MeterAI backend listening on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Failed to initialize database schema:", err);
    process.exit(1);
  });
