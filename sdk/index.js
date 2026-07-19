/**
 * MeterAI SDK
 *
 * Drop-in wrapper around Anthropic / OpenAI clients that tags every call
 * with an end-customer id + feature name, and reports token usage to your
 * MeterAI dashboard so you always know cost-per-customer and margin.
 *
 * Usage:
 *
 *   import { MeterAI } from "@meterai/sdk";
 *   import Anthropic from "@anthropic-ai/sdk";
 *
 *   const meter = new MeterAI({ apiKey: process.env.METERAI_API_KEY });
 *   const anthropic = new Anthropic();
 *
 *   const response = await meter.track(
 *     { customerId: "acme-corp", feature: "summarize" },
 *     () => anthropic.messages.create({
 *       model: "claude-sonnet-5",
 *       max_tokens: 1000,
 *       messages: [{ role: "user", content: "..." }],
 *     })
 *   );
 *
 * The SDK reads token counts off the standard Anthropic/OpenAI response
 * shape automatically. It never blocks or throws on reporting failure —
 * metering issues should never take down your product.
 */

const DEFAULT_BASE_URL = "https://api.meterai.dev";

export class MeterAI {
  /**
   * @param {Object} opts
   * @param {string} opts.apiKey - your MeterAI company API key
   * @param {string} [opts.baseUrl] - override the MeterAI API base URL (e.g. http://localhost:4000)
   * @param {boolean} [opts.debug] - log reporting activity to the console
   */
  constructor({ apiKey, baseUrl = DEFAULT_BASE_URL, debug = false }) {
    if (!apiKey) throw new Error("MeterAI: apiKey is required");
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.debug = debug;
  }

  /**
   * Wrap a single LLM call. Runs `fn`, extracts token usage from the
   * response, reports it to MeterAI, and returns the original response
   * untouched.
   *
   * @param {Object} ctx
   * @param {string} ctx.customerId - your own identifier for the end customer being billed
   * @param {string} [ctx.customerName] - human-readable name, shown in the dashboard
   * @param {string} [ctx.feature] - which feature/endpoint this call powers, e.g. "summarize"
   * @param {string} [ctx.provider] - "anthropic" | "openai" (default: inferred from response shape)
   * @param {Object} [ctx.metadata] - any extra JSON you want attached to the event
   * @param {Function} fn - async function that performs the actual API call and returns its response
   */
  async track(ctx, fn) {
    const { customerId, customerName, feature, provider, metadata } = ctx;
    if (!customerId) throw new Error("MeterAI.track: customerId is required");

    const response = await fn();
    const usage = extractUsage(response, provider);

    // fire-and-forget: never let metering block or break the caller's app
    this._report({
      end_customer_id: customerId,
      end_customer_name: customerName,
      feature,
      provider: usage.provider,
      model: usage.model,
      input_tokens: usage.inputTokens,
      output_tokens: usage.outputTokens,
      metadata,
    }).catch((err) => {
      if (this.debug) console.error("[MeterAI] failed to report usage:", err.message);
    });

    return response;
  }

  /**
   * Report a usage event manually, if you already have token counts
   * (e.g. from a streaming response you've accumulated yourself).
   */
  async report({ customerId, customerName, feature, provider, model, inputTokens, outputTokens, metadata }) {
    return this._report({
      end_customer_id: customerId,
      end_customer_name: customerName,
      feature,
      provider,
      model,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
      metadata,
    });
  }

  /** Set (or update) what you charge a given end customer, so the dashboard can show margin. */
  async setPlanPrice(customerId, priceCents, { name } = {}) {
    const res = await fetch(`${this.baseUrl}/v1/customers/${encodeURIComponent(customerId)}/plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": this.apiKey },
      body: JSON.stringify({ plan_price_cents: priceCents, name }),
    });
    if (!res.ok) throw new Error(`MeterAI setPlanPrice failed: ${res.status} ${await res.text()}`);
    return res.json();
  }

  async _report(payload) {
    const res = await fetch(`${this.baseUrl}/v1/usage`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": this.apiKey },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`MeterAI report failed: ${res.status} ${await res.text()}`);
    const json = await res.json();
    if (this.debug) console.log("[MeterAI] reported usage:", payload, "->", json);
    return json;
  }
}

/** Pulls model + token counts out of an Anthropic or OpenAI-shaped response. */
function extractUsage(response, providerHint) {
  // Anthropic Messages API shape: { model, usage: { input_tokens, output_tokens } }
  if (response?.usage?.input_tokens !== undefined) {
    return {
      provider: providerHint || "anthropic",
      model: response.model,
      inputTokens: response.usage.input_tokens || 0,
      outputTokens: response.usage.output_tokens || 0,
    };
  }
  // OpenAI Chat Completions shape: { model, usage: { prompt_tokens, completion_tokens } }
  if (response?.usage?.prompt_tokens !== undefined) {
    return {
      provider: providerHint || "openai",
      model: response.model,
      inputTokens: response.usage.prompt_tokens || 0,
      outputTokens: response.usage.completion_tokens || 0,
    };
  }
  throw new Error(
    "MeterAI: couldn't find token usage on the response. Pass provider/model/tokens manually via meter.report() for custom shapes."
  );
}
