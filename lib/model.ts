export type Item = {
  intent_id: string;
  description: string;
  miner_count: number;
  lifecycle_state: string;
  lifecycle_reasons?: string[];
  class: string;
  family: string;
};
export function unavailable(item?: Item) {
  if (!item) return "Intent unavailable in the catalog.";
  if (item.lifecycle_state !== "active")
    return "Live structured requests require an active Intent.";
  if (!(item.miner_count > 0)) return "No miners available for this Intent.";
}
export type Field = {
  name: string;
  type: string;
  description?: string;
  allowed?: unknown[];
  required?: boolean;
  pattern?: string;
  min?: number;
  max?: number;
  unit?: string;
  default?: unknown;
  range?: unknown;
};
export type Detail = {
  intent_id: string;
  request?: { params: Field[] };
  response?: { fields: Field[] };
  miners: { id: string; name: string; slug: string; compatible: boolean }[];
  miner_count: number;
};
export type Ask =
  { query: string } | { intent: string; params: Record<string, unknown> };
export type Mode = "shared" | "visitor" | "mock";
export const url = "https://backend.telegraphprotocol.com/engine/ask";
export const starters = [
  {
    id: "WEATHER_CHECK_TEMPERATURE",
    title: "Check the temperature",
    params: { location: "Sacramento" },
    sample: { temperature_c: 23 },
  },
  {
    id: "ACADEMIC_SEARCH_GENERAL",
    title: "Search scholarly papers",
    params: { query: "CRISPR gene editing" },
    sample: {
      answer: "Sample literature search",
      paper_titles: ["Gene editing: a sample review"],
      dois: [],
      total_matches: 1,
      brief: "Illustrative match",
    },
  },
  {
    id: "CODE_REVIEW_GENERAL",
    title: "Review code",
    params: { code: "function first(xs) { return xs.sort()[0]; }" },
    sample: {
      verdict: "Request changes",
      findings: ["sort() mutates the input array."],
      summary: "Sort a copy instead.",
    },
  },
  {
    id: "VULNERABILITY_TRIAGE_GENERAL",
    title: "Look up a CVE's severity score",
    params: { cve_id: "CVE-2024-3094" },
    sample: { cvss_base_score: 10 },
  },
];
export const keyPattern = /(?:anjoman|tgk)_/i;
export const validKey = (s: string) => /^(anjoman_|tgk_)[!-~]{1,500}$/.test(s);
export const json = (v: unknown) => JSON.stringify(v, null, 2);
export function object(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}
export function validate(fields: Field[], params: Record<string, unknown>) {
  if (Object.keys(params).some((k) => !fields.some((f) => f.name === k)))
    return "Unknown parameter";
  for (const f of fields) {
    const v = Object.hasOwn(params, f.name) ? params[f.name] : undefined;
    if (v === undefined || (typeof v === "string" && !v.trim())) {
      if (f.required) return f.name + " is required";
      continue;
    }
    if (f.allowed?.length && !f.allowed.includes(v))
      return "Choose an allowed value for " + f.name;
    if (["integer", "number"].includes(f.type)) {
      if (
        typeof v !== "number" ||
        !Number.isFinite(v) ||
        (f.type === "integer" && !Number.isInteger(v)) ||
        (f.min != null && v < f.min) ||
        (f.max != null && v > f.max)
      )
        return "Check the number and bounds for " + f.name;
    } else if (f.type === "bool" || f.type === "boolean") {
      if (typeof v !== "boolean") return "Choose true or false for " + f.name;
    } else if (f.type === "list") {
      if (!Array.isArray(v)) return "Enter a list for " + f.name;
    } else if (typeof v !== "string" && f.type !== "enum")
      return "Expected text for " + f.name;
    if (typeof v === "string" && f.pattern) {
      const p = f.pattern.replace(/^\(\?i\)/, "");
      // Only simple literals and bounded digit classes are safe to run locally.
      if (
        p.length <= 200 &&
        (p.match(/,}/g)?.length ?? 0) <= 1 &&
        (/^[\w ^$-]*(?:\\d\{\d{1,3},?\}[\w ^$-]*)+$/.test(p) ||
          /^[\w ^$-]+$/.test(p))
      ) {
        if (!new RegExp("^(?:" + p + ")$", p === f.pattern ? "" : "i").test(v))
          return f.name === "cve_id"
            ? "Enter a CVE identifier such as CVE-2024-3094."
            : "Check the format of " + f.name + " against the input schema.";
      }
    }
  }
}
export function maskPayers<T>(payload: T): T {
  const payerField = /^payer/i;
  const identifiers = new Set<string>();
  JSON.stringify(payload, (field, value) => {
    if (
      payerField.test(field) &&
      typeof value === "string" &&
      value &&
      value !== "Masked"
    )
      identifiers.add(value);
    return value;
  });
  return JSON.parse(
    JSON.stringify(payload, (field, value) => {
      if (payerField.test(field) && value != null) return "Masked";
      if (typeof value !== "string") return value;
      if (identifiers.has(value)) return "Masked";
      for (const id of identifiers) {
        if (id.length >= 8) value = value.replaceAll(id, "Masked");
      }
      return value;
    }),
  );
}
export function normalize(upstream: unknown) {
  const outer = object(upstream),
    node = object(outer.result);
  return {
    answer: node.result,
    miner: node.miner_name,
    cost: node.cost_usd,
    signal: node.signal_hash,
    receipt: outer.receipt,
    node,
  };
}
export type Run = {
  index?: number;
  mode: Mode;
  request: Ask;
  upstream: unknown;
  roundTripMs: number;
  remaining?: number;
  data: ReturnType<typeof normalize>;
};
export function sample(request: Ask) {
  const intent = "intent" in request ? request.intent : "MOCK_PLAIN_LANGUAGE";
  const receipt_hash = "MOCK-RECEIPT";
  return {
    result: {
      intent,
      input: "params" in request ? request.params : request.query,
      miner_name: "Sample miner",
      miner_id: "MOCK-01",
      endpoint: "/sample",
      reasoning: "Illustrative routing only",
      result_shape: "intent",
      result: starters.find((s) => s.id === intent)?.sample ?? {
        answer: "Sample only — run live for a real answer.",
      },
      cost_usd: 0,
      duration_ms: 0,
      signal_hash: "MOCK-SIGNAL-NOT-VERIFIABLE",
      fulfillment: {
        status: "complete",
        payments: [{ miner: "MOCK-01", intent, amount_uusdc: 0, receipt_hash }],
      },
    },
    receipt: {
      receipt_hash,
      rail: "sample",
      amount_uusdc: "0",
      settlement: "none",
      chain: "testnet sample",
      epoch_id: 0,
    },
  };
}

function exceeds(v: unknown, depth = 0): boolean {
  if (depth > 16) return true;
  if (typeof v === "string") return v.length > 2000;
  if (Array.isArray(v) && v.length > 100) return true;
  return (
    !!v &&
    typeof v === "object" &&
    Object.values(v).some((x) => exceeds(x, depth + 1))
  );
}

export function problemWith(body: unknown) {
  if (exceeds(body))
    return "Limit text to 2,000 characters and lists to 100 items.";
  const { query, params } = object(body);
  if (typeof query === "string" && !query.trim())
    return "Enter a question, not just spaces.";
  if (keyPattern.test(JSON.stringify(body)))
    return "Remove API keys before submitting.";
  if (params && new TextEncoder().encode(JSON.stringify(params)).length > 16384)
    return "Parameters exceed 16 KiB.";
}
