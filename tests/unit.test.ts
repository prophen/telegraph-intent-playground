import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import ts from "typescript";
import { ask, live } from "../lib/ask";
import { detail, signal } from "../lib/public";
import { normalize, starters, url, validate, validKey } from "../lib/model";
import { reserve, sharedKey, visitorEnabled } from "../lib/limits";
import { snippets } from "../lib/snippets";
vi.mock("server-only", () => ({}));
const fake = vi.fn();
const key = "tgk_" + "sentinel";
const body = { query: "hello" };
function post(
  request: unknown = body,
  execution = "mock",
  extra: Record<string, string> = {},
) {
  return new Request("http://localhost/api/ask", {
    method: "POST",
    headers: {
      origin: "http://localhost",
      "content-type": "application/json",
      ...extra,
    },
    body: JSON.stringify({ request, execution }),
  });
}
beforeEach(() => {
  vi.stubGlobal("fetch", fake);
  vi.stubEnv("MOCK_ONLY", "");
  vi.stubEnv("TELEGRAPH_API_KEY", key);
  vi.stubEnv("SHARED_DEMO_ENABLED", "true");
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("VISITOR_PLATFORM_LIMIT_CONFIRMED", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("KV_REST_API_URL", "");
  vi.stubEnv("KV_REST_API_TOKEN", "");
  vi.stubEnv("RATE_LIMIT_SALT", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fake.mockReset();
});
describe("public schemas", () => {
  it("matches case-insensitive full identifiers", () => {
    const f = [
      {
        name: "cve_id",
        type: "string",
        pattern: "(?i)CVE-\\d{4}-\\d{4,}",
        required: true,
      },
    ];
    expect(validate(f, { cve_id: "cve-2024-3094" })).toBeUndefined();
    for (const v of ["", "CVE-2024-3094x", "CVE-2024-3"])
      expect(validate(f, { cve_id: v })).toBeTruthy();
  });
  it("refuses names absent from catalog", async () => {
    fake.mockResolvedValueOnce(Response.json({ intents: [] }));
    await expect(detail("missing")).rejects.toMatchObject({ status: 404 });
    expect(fake).toHaveBeenCalledTimes(1);
  });
  it("rejects mock hashes", async () => {
    await expect(async () =>
      signal("MOCK-SIGNAL-NOT-VERIFIABLE"),
    ).rejects.toThrow();
    expect(fake).not.toHaveBeenCalled();
  });
  it.each(starters)("keeps $id public reads credential-free", async (s) => {
    fake
      .mockResolvedValueOnce(Response.json({ intents: [{ intent_id: s.id }] }))
      .mockResolvedValueOnce(
        Response.json({
          intent_id: s.id,
          request: {
            params: [
              {
                name: Object.keys(s.params)[0],
                type: "string",
                required: true,
              },
            ],
          },
        }),
      );
    const request = { intent: s.id, params: s.params };
    const result = await ask(post(request));
    expect(result.data.answer).toEqual(s.sample);
    expect(result.request).toEqual(request);
    expect(fake).toHaveBeenCalledTimes(2);
    for (const [path, opts] of fake.mock.calls) {
      expect(path).toMatch(/^https:\/\/devnode.telegraphprotocol.com\//);
      expect(opts.headers).toBeUndefined();
    }
  });
});
describe("ask", () => {
  it("routes to backend once, redacts all echoes and preserves nesting", async () => {
    const visitor = "anjoman_" + "visitor";
    const reply = {
      result: {
        miner_name: "Test",
        result: { a: null },
        cost_usd: 0.01,
        signal_hash: "hash",
        fulfillment: { status: "partial" },
        note: visitor,
      },
      receipt: { rail: "escrow" },
    };
    fake.mockResolvedValueOnce(Response.json(reply));
    const result = await ask(
      post(body, "visitor", { "X-Visitor-Telegraph-Key": visitor }),
    );
    expect(fake).toHaveBeenCalledExactlyOnceWith(
      url,
      expect.objectContaining({
        method: "POST",
        redirect: "error",
        body: JSON.stringify(body),
        headers: {
          Authorization: "Bearer " + visitor,
          "Content-Type": "application/json",
        },
      }),
    );
    expect(JSON.stringify(result)).not.toContain(visitor);
    expect(result.data).toMatchObject({
      miner: "Test",
      cost: 0.01,
      signal: "hash",
      answer: { a: null },
      receipt: reply.receipt,
    });
    expect(
      normalize({ result: { result_shape: "raw", result: "text" } }).answer,
    ).toBe("text");
    expect(normalize({}).receipt).toBeUndefined();
  });
  it("fails closed on bad key, unsafe body and cross-origin POST", async () => {
    expect(validKey(key)).toBe(true);
    expect(validKey("anjoman_bad\nkey")).toBe(false);
    for (const input of [
      post(body, "visitor"),
      post({ query: key }),
      post({ ...body, params: {} }),
      post({ query: "x".repeat(2001) }),
      post({ query: "x".repeat(32769) }),
      post(body, "mock", { origin: "http://elsewhere" }),
      post(body, "shared", { "content-type": "text/plain" }),
      post({ intent: "a", params: { q: Array(101).fill(0) } }),
    ])
      await expect(ask(input)).rejects.toThrow();
    expect(fake).not.toHaveBeenCalled();
  });
  it("never charges for mock", async () => {
    expect((await ask(post())).mode).toBe("mock");
    expect(fake).not.toHaveBeenCalled();
  });
  it.each([400, 401, 402, 403, 404, 409, 429, 503, 504])(
    "no retries or leaked errors for %i",
    async (status) => {
      fake.mockResolvedValueOnce(new Response(key, { status }));
      await expect(live(body, key)).rejects.toMatchObject({
        status,
        message: expect.not.stringContaining(key),
      });
      expect(fake).toHaveBeenCalledTimes(1);
    },
  );
  it("handles timeout and non-JSON", async () => {
    fake
      .mockRejectedValueOnce(new DOMException("late", "TimeoutError"))
      .mockResolvedValueOnce(new Response("bad"));
    await expect(live(body, key)).rejects.toThrow(/billed/);
    await expect(live(body, key)).rejects.toThrow(/JSON/);
  });
});
it("protects shared quota and concurrency before fetch", async () => {
  vi.stubEnv("SHARED_LIMIT_GLOBAL_DAY", "2");
  const first = await reserve(post(), true);
  await expect(ask(post(body, "shared"))).rejects.toMatchObject({
    status: 429,
  });
  await first.release();
  fake.mockRejectedValueOnce(new DOMException("late", "TimeoutError"));
  await expect(ask(post(body, "shared"))).rejects.toMatchObject({
    status: 504,
  });
  await expect(ask(post(body, "shared"))).rejects.toMatchObject({
    status: 429,
  });
  expect(fake).toHaveBeenCalledTimes(1);
});
it("requires working Redis in production", async () => {
  vi.stubEnv("VERCEL", "1");
  expect(sharedKey()).toBe("");
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://test.upstash.io");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "placeholder");
  vi.stubEnv("RATE_LIMIT_SALT", "test");
  fake.mockRejectedValueOnce(Error());
  await expect(ask(post(body, "shared"))).rejects.toMatchObject({
    status: 503,
  });
  expect(fake).toHaveBeenCalledTimes(1);
});
it("preserves POSIX, TS and MCP request strings", () => {
  const request = { query: 'O\'Brien "line"\n$HOME \u2603' };
  const code = snippets(request);
  const printed = execFileSync("sh", [
    "-c",
    "curl() { printf '%s' \"$7\"; }; " + code.curl,
  ]).toString();
  expect(JSON.parse(printed)).toEqual(request);
  expect(
    ts.transpileModule(code.TypeScript, {
      reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.ESNext },
    }).diagnostics,
  ).toEqual([]);
  expect(JSON.parse(code.MCP).mcpServers.telegraph.env.TELEGRAPH_API_KEY).toBe(
    "anjoman_your_key_here",
  );
  expect(JSON.parse(code.args)).toEqual({ question: request.query });
});
it("throttles the eleventh visitor on Vercel without Redis; mock remains usable", async () => {
  vi.stubEnv("VERCEL", "1");
  await expect(
    ask(post(body, "visitor", { "x-visitor-telegraph-key": key })),
  ).rejects.toMatchObject({ status: 503 });
  expect(fake).not.toHaveBeenCalled();
  vi.stubEnv("VISITOR_PLATFORM_LIMIT_CONFIRMED", "true");
  vi.stubEnv("RATE_LIMIT_SALT", crypto.randomUUID());
  vi.spyOn(Date, "now").mockReturnValue(1800000000000);
  try {
    const headers = {
      "x-vercel-forwarded-for": "192.0.2.1",
      "x-visitor-telegraph-key": key,
    };
    fake.mockImplementation(async () =>
      Response.json({ result: { result: "ok" } }),
    );
    for (let i = 0; i < 10; i++) await ask(post(body, "visitor", headers));
    await expect(ask(post(body, "visitor", headers))).rejects.toMatchObject({
      status: 429,
    });
    expect((await ask(post())).mode).toBe("mock");
    expect(fake).toHaveBeenCalledTimes(10);
  } finally {
    vi.restoreAllMocks();
  }
});
it.each([
  ["active", 0],
  ["registered", 22],
] as const)(
  "blocks %s / %i miners before Redis reservation in both live modes",
  async (state, count) => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://test.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "placeholder");
    vi.stubEnv("RATE_LIMIT_SALT", "test");
    const request = { intent: starters[0].id, params: starters[0].params };
    const item = {
      intent_id: request.intent,
      miner_count: count,
      lifecycle_state: state,
    };
    fake.mockImplementation(async (path: string) =>
      Response.json(
        path.endsWith("/intents")
          ? { intents: [item] }
          : {
              ...item,
              request: { params: [{ name: "location", type: "string" }] },
            },
      ),
    );
    for (const mode of ["shared", "visitor"])
      await expect(
        ask(post(request, mode, { "X-Visitor-Telegraph-Key": key })),
      ).rejects.toMatchObject({ status: 400 });
    expect((await ask(post(request))).mode).toBe("mock");
    expect(
      fake.mock.calls.every(([path]) =>
        path.startsWith("https://devnode.telegraphprotocol.com/"),
      ),
    ).toBe(true);
  },
);
it("locks the private preview to mock even with keys", async () => {
  vi.stubEnv("MOCK_ONLY", "true");
  for (const mode of ["shared", "visitor"])
    await expect(
      ask(post(body, mode, { "x-visitor-telegraph-key": key })),
    ).rejects.toMatchObject({ status: 503 });
  await expect(ask(post())).resolves.toMatchObject({ mode: "mock" });
  expect(fake).not.toHaveBeenCalled();
});

it("masks shared payer in serialized ask and signal routes, preserving visitor data", async () => {
  const { POST } = await import("../app/api/ask/route");
  const { GET } = await import("../app/api/signals/[hash]/route");
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://test.upstash.io");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "placeholder");
  vi.stubEnv("RATE_LIMIT_SALT", "test");
  const payer = "synthetic-shared-identity";
  const reply = {
    result: {
      result: { text: "paid by " + payer },
      fulfillment: {
        payments: [{ payer_address: "nested-private", amount: 42 }],
      },
    },
    receipt: { payer, receipt_hash: "receipt-public" },
    extras: [{ Payer: { id: "other-private" } }],
  };
  fake.mockImplementation(async (url: string) =>
    Response.json(url.includes("upstash.io") ? { result: 1 } : reply),
  );
  const response = await POST(post({ query: "echo " + payer }, "shared"));
  expect(response.status).toBe(200);
  const data = await response.json();
  expect(JSON.stringify(data)).not.toMatch(
    /synthetic-shared-identity|nested-private|other-private/,
  );
  expect(data.upstream.receipt).toEqual({
    payer: "Masked",
    receipt_hash: "receipt-public",
  });
  expect(data.data.receipt).toEqual(data.upstream.receipt);
  expect(data.data.node.fulfillment.payments[0]).toEqual({
    payer_address: "Masked",
    amount: 42,
  });
  const record = await GET(
    new Request("http://localhost/api/signals/test", {
      headers: { "X-Shared-Run": "true" },
    }),
    { params: Promise.resolve({ hash: "0x" + "1".repeat(64) }) },
  );
  expect(record.status).toBe(200);
  expect(await record.text()).not.toMatch(
    /synthetic-shared-identity|nested-private|other-private/,
  );
  const visitor = await POST(
    post(body, "visitor", { "x-visitor-telegraph-key": key }),
  );
  expect((await visitor.json()).upstream).toEqual(reply);
});

describe("Marketplace Redis", () => {
  const marketplace = "https://market.upstash.io/";
  const direct = "https://direct.upstash.io";
  const visitor = () =>
    ask(post(body, "visitor", { "x-visitor-telegraph-key": key }));
  beforeEach(() => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("SHARED_DEMO_ENABLED", "false");
    vi.stubEnv("KV_REST_API_URL", marketplace);
    vi.stubEnv("KV_REST_API_TOKEN", "market");
    vi.stubEnv("RATE_LIMIT_SALT", "test");
  });

  it.each([
    ["", "", marketplace, "market"],
    [direct, "", marketplace, "market"],
    ["", "direct", marketplace, "market"],
    [direct, "direct", direct, "direct"],
  ])(
    "selects a complete pair with direct URL '%s' and token '%s'",
    async (url, token, endpoint, expected) => {
      vi.stubEnv("UPSTASH_REDIS_REST_URL", url);
      vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", token);
      expect(visitorEnabled()).toBe(true);
      expect(sharedKey()).toBe("");
      fake.mockResolvedValueOnce(Response.json({ result: 9 }));
      await expect(reserve(post(), false)).resolves.toMatchObject({
        remaining: 9,
      });
      expect(fake).toHaveBeenCalledWith(
        endpoint,
        expect.objectContaining({
          redirect: "error",
          headers: expect.objectContaining({
            Authorization: "Bearer " + expected,
          }),
        }),
      );
    },
  );

  it.each([
    ["KV_REST_API_URL", "", "UPSTASH_REDIS_REST_URL", direct],
    ["KV_REST_API_TOKEN", "", "UPSTASH_REDIS_REST_TOKEN", "direct"],
    ["KV_REST_API_TOKEN", "", "KV_REST_API_READ_ONLY_TOKEN", "readonly"],
    ["RATE_LIMIT_SALT", " "],
    ["KV_REST_API_URL", "http://market.upstash.io"],
    ["KV_REST_API_URL", "https://market.upstash.io.example.org"],
    ["KV_REST_API_URL", "https://market.upstash.io@other.example"],
    ["KV_REST_API_URL", "https://market.upstash.io/path"],
  ])(
    "rejects invalid %s '%s' even with %s",
    async (...[name, value, extra, other]) => {
      vi.stubEnv(name, value);
      if (extra) vi.stubEnv(extra, other);
      vi.stubEnv("VISITOR_PLATFORM_LIMIT_CONFIRMED", "true");
      expect(visitorEnabled()).toBe(false);
      await expect(visitor()).rejects.toMatchObject({ status: 503 });
      await expect(reserve(post(), false)).rejects.toMatchObject({
        status: 503,
      });
      expect(fake).not.toHaveBeenCalled();
    },
  );

  it("dispatches ten visitor asks, blocks the eleventh and leaves Mock available", async () => {
    for (let result = 9; result >= 0; result--) {
      fake
        .mockResolvedValueOnce(Response.json({ result }))
        .mockResolvedValueOnce(Response.json({ result: { result: "ok" } }));
      await expect(visitor()).resolves.toMatchObject({ mode: "visitor" });
    }
    fake.mockResolvedValueOnce(Response.json({ result: -1 }));
    await expect(visitor()).rejects.toMatchObject({ status: 429 });
    await expect(ask(post())).resolves.toMatchObject({ mode: "mock" });
    expect(fake).toHaveBeenCalledTimes(21);
  });

  it("keeps shared quota independent of the visitor ceiling", async () => {
    vi.stubEnv("SHARED_DEMO_ENABLED", "true");
    vi.stubEnv("SHARED_LIMIT_PER_IP_MINUTE", "15");
    vi.stubEnv("SHARED_LIMIT_PER_IP_DAY", "20");
    vi.stubEnv("SHARED_LIMIT_GLOBAL_DAY", "50");
    fake
      .mockResolvedValueOnce(Response.json({ result: 14 }))
      .mockResolvedValueOnce(Response.json({ result: 1 }));
    const quota = await reserve(post(), true);
    expect(quota.remaining).toBe(14);
    await quota.release();
    expect(fake).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["network failure", undefined, 503],
    ["HTTP error", Response.json({ result: 9 }, { status: 500 }), 503],
    ["Redis error", Response.json({ error: "failed" }), 503],
    ["invalid count", Response.json({ result: 0.5 }), 503],
    ["remainder 10", Response.json({ result: 10 }), 503],
    ["remainder -2", Response.json({ result: -2 }), 503],
    ["quota exhausted", Response.json({ result: -1 }), 429],
  ] as const)("blocks visitor dispatch on %s", async (_, response, status) => {
    vi.stubEnv("VISITOR_PLATFORM_LIMIT_CONFIRMED", "true");
    if (response) fake.mockResolvedValueOnce(response);
    else fake.mockRejectedValueOnce(Error());
    await expect(visitor()).rejects.toMatchObject({ status });
    expect(fake).toHaveBeenCalledTimes(1);
    expect(fake.mock.calls[0][0]).toBe(marketplace);
  });
});
