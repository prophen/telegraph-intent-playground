import "server-only";
import { z } from "zod";
import {
  problemWith,
  normalize,
  maskPayers,
  sample,
  url,
  validKey,
  validate,
  type Ask,
} from "./model";
import { Problem, detail } from "./public";
import { sharedKey, reserve, visitorEnabled } from "./limits";
const bodySchema = z.strictObject({
  execution: z.enum(["mock", "visitor", "shared"]),
  request: z.union([
    z.strictObject({
      query: z
        .string()
        .max(2000)
        .refine((s) => !!s.trim()),
    }),
    z.strictObject({
      intent: z.string().min(1),
      params: z.record(z.string(), z.unknown()),
    }),
  ]),
});
async function read(req: Request) {
  const reader = req.body?.getReader(),
    limit = 32768;
  if (!reader) throw new Problem("Missing JSON");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      void reader.cancel();
      throw new Problem("Body exceeds 32 KiB", 413);
    }
    chunks.push(value);
  }
  try {
    const raw = JSON.parse(Buffer.concat(chunks).toString());
    const issue = problemWith(raw?.request);
    if (issue) throw new Problem(issue);
    return bodySchema.parse(raw);
  } catch (error) {
    if (error instanceof Problem) throw error;
    throw new Problem("Invalid request. Check field lengths and types.");
  }
}
const timeout =
  "Timed out. This request may still be billed. Do not resend immediately.";
const errors: Record<number, string> = {
  400: "Check parameters, input schema and test USDC balance.",
  401: "Key not recognized, revoked or expired.",
  402: "Payment required. Check test USDC funding.",
  403: "Access or content not allowed.",
  404: "Upstream request not found.",
  409: "Duplicate or conflicting request.",
  429: "Rate or concurrency limit reached.",
  503: "Routing or compatible miner unavailable. Check billing before resending.",
  504: timeout,
};
export async function live(request: Ask, key: string) {
  const signal = AbortSignal.timeout(110000);
  try {
    const response = await fetch(url, {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal,
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
    });
    if (!response.ok)
      throw new Problem(
        errors[response.status] ?? "Unexpected backend error.",
        response.status >= 400 ? response.status : 502,
      );
    const clean = JSON.stringify(await response.json())
      .replaceAll(JSON.stringify(key).slice(1, -1), "[redacted]")
      .replace(/(?:anjoman|tgk)_[^"\s]+/gi, "[redacted]");
    const data = JSON.parse(clean);
    if (
      !data ||
      typeof data.result !== "object" ||
      !data.result ||
      Array.isArray(data.result)
    )
      throw Error();
    return data;
  } catch (e) {
    if (e instanceof Problem) throw e;
    if (signal.aborted || (e instanceof Error && e.name === "TimeoutError"))
      throw new Problem(timeout, 504);
    throw new Problem(
      "Backend unreachable or invalid JSON. Billing may have occurred; do not retry immediately.",
      502,
    );
  }
}
export async function ask(req: Request) {
  const origin = req.headers.get("origin"),
    target = new URL(req.url);
  const expected =
    target.protocol + "//" + (req.headers.get("host") ?? target.host);
  if (!origin || (origin !== expected && origin !== process.env.APP_ORIGIN))
    throw new Problem("Same origin required", 403);
  if (
    req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !==
    "application/json"
  )
    throw new Problem("JSON required", 415);
  const { execution: mode, request } = await read(req);
  const key =
    mode === "visitor"
      ? (req.headers.get("x-visitor-telegraph-key")?.trim() ?? "")
      : mode === "shared"
        ? sharedKey()
        : "";
  if (mode === "visitor") {
    if (!visitorEnabled()) throw new Problem("Visitor mode disabled", 503);
    if (
      !origin.startsWith("https://") &&
      !["localhost", "127.0.0.1", "[::1]"].includes(new URL(origin).hostname)
    )
      throw new Problem("HTTPS required", 403);
    if (!validKey(key)) throw new Problem("Enter a valid Anjoman key", 401);
  }
  if (mode === "shared" && !key)
    throw new Problem("Shared demo not configured", 503);
  if ("intent" in request) {
    if (Buffer.byteLength(JSON.stringify(request.params)) > 16384)
      throw new Problem("Parameters exceed 16 KiB");
    const d = await detail(request.intent, mode !== "mock");
    if (!d.request?.params)
      throw new Problem("No input schema. Use plain language.");
    const error = validate(d.request.params, request.params);
    if (error) throw new Problem(error);
  }
  const quota = mode === "mock" ? null : await reserve(req, mode === "shared");
  try {
    const start = Date.now();
    const response =
      mode === "mock" ? sample(request) : await live(request, key);
    const payload = { request, upstream: response };
    const safe = mode === "shared" ? maskPayers(payload) : payload;
    return {
      mode,
      ...safe,
      data: normalize(safe.upstream),
      roundTripMs: Date.now() - start,
      remaining: mode === "shared" ? quota?.remaining : undefined,
    };
  } finally {
    await quota?.release();
  }
}
