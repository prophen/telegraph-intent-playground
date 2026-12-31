import "server-only";
import { unavailable, type Detail, type Item } from "./model";
const base = "https://devnode.telegraphprotocol.com/engine/v1/";
export class Problem extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
export function send(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
export async function route(fn: () => Promise<unknown>) {
  try {
    return send(await fn());
  } catch (e) {
    return e instanceof Problem
      ? send({ error: e.message }, e.status)
      : send({ error: "Service unavailable. Check your connection." }, 502);
  }
}
async function get(path: string, cache = true) {
  const res = await fetch(base + path, {
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    ...(cache ? { next: { revalidate: 60 } } : { cache: "no-store" as const }),
  });
  if (!res.ok)
    throw new Problem(
      res.status === 404 ? "Record not found" : "Public node unavailable",
      res.status,
    );
  return res.json();
}
export async function catalog(): Promise<{ intents: Item[] }> {
  const data = await get("intents");
  if (!Array.isArray(data.intents)) throw new Problem("Invalid catalog", 502);
  return data;
}
export async function detail(id: string, live = false): Promise<Detail> {
  const item = (await catalog()).intents.find((i) => i.intent_id === id);
  if (!item) throw new Problem("Unknown Intent", 404);
  const reason = unavailable(item);
  if (live && reason) throw new Problem(reason);
  const d: Detail = await get("intents/" + encodeURIComponent(id));
  if (live && d.miner_count === 0)
    throw new Problem("No miners available for this Intent.");
  return {
    ...d,
    miners:
      d.miners?.slice(0, 100).map(({ name, id, slug, compatible }) => ({
        name,
        id,
        slug,
        compatible,
      })) ?? [],
  };
}
export function signal(hash: string) {
  if (!/^0x[a-f0-9]{64}$/i.test(hash)) throw new Problem("Invalid signal hash");
  return get("signal/" + encodeURIComponent(hash), false);
}
