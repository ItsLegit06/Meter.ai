import pg from "pg";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set. Set it to your Postgres connection string.");
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes("localhost") ? false : { rejectUnauthorized: false },
});

export async function initSchema() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS companies (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      api_key TEXT UNIQUE NOT NULL,
      stripe_customer_id TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS end_customers (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      external_id TEXT NOT NULL,
      name TEXT,
      plan_price_cents INTEGER DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(company_id, external_id)
    );

    CREATE TABLE IF NOT EXISTS usage_events (
      id TEXT PRIMARY KEY,
      company_id TEXT NOT NULL REFERENCES companies(id),
      end_customer_id TEXT NOT NULL REFERENCES end_customers(id),
      feature TEXT,
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      input_tokens INTEGER DEFAULT 0,
      output_tokens INTEGER DEFAULT 0,
      cost_cents DOUBLE PRECISION NOT NULL,
      metadata TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_usage_company ON usage_events(company_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_usage_customer ON usage_events(end_customer_id, created_at);
  `);
}

// Known per-1M-token pricing (input/output, in cents) for common models.
export const MODEL_PRICING_CENTS_PER_MILLION = {
  "claude-opus-4-8": { input: 1500, output: 7500 },
  "claude-sonnet-5": { input: 300, output: 1500 },
  "claude-haiku-4-5-20251001": { input: 80, output: 400 },
  "gpt-4o": { input: 250, output: 1000 },
  "gpt-4o-mini": { input: 15, output: 60 },
  "o1": { input: 1500, output: 6000 },
  "default": { input: 300, output: 1500 },
};

export function computeCostCents(model, inputTokens, outputTokens) {
  const pricing = MODEL_PRICING_CENTS_PER_MILLION[model] || MODEL_PRICING_CENTS_PER_MILLION.default;
  const inputCost = (inputTokens / 1_000_000) * pricing.input;
  const outputCost = (outputTokens / 1_000_000) * pricing.output;
  return inputCost + outputCost;
}
