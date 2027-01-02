import "server-only";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHmac, randomUUID } from "node:crypto";
import { validKey } from "./model";
import { Problem } from "./public";
const env = process.env;
type RedisConnection = { url: string; token: string };
function redisConfig() {
  const pairs = [
    [env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN],
    [env.KV_REST_API_URL, env.KV_REST_API_TOKEN],
  ];
  for (const [url, token] of pairs) {
    if (
      url &&
      /^https:\/\/[\w.-]+\.upstash\.io\/?$/.test(url) &&
      token?.trim() &&
      env.RATE_LIMIT_SALT?.trim()
    ) {
      return { url, token };
    }
  }
  // Only an absent configuration can use the non-Redis limits.
  return pairs.some(([url, token]) => url || token) ? null : undefined;
}
function local() {
  return !env.VERCEL && env.NODE_ENV !== "production";
}
export function visitorEnabled() {
  if (env.MOCK_ONLY === "true") return false;
  const config = redisConfig();
  return config !== undefined
    ? !!config
    : local() || env.VISITOR_PLATFORM_LIMIT_CONFIRMED === "true";
}
export function sharedKey() {
  if (env.MOCK_ONLY === "true") return "";
  const config = redisConfig();
  const key = env.TELEGRAPH_API_KEY?.trim() ?? "";
  return env.SHARED_DEMO_ENABLED === "true" &&
    validKey(key) &&
    (config !== undefined ? !!config : local())
    ? key
    : "";
}
function cap(value: string | undefined, fallback: number) {
  if (!value) return fallback;
  if (!Number.isSafeInteger(+value) || +value < 1)
    throw new Problem("Invalid quota configuration", 503);
  return +value;
}
const reserveScript = `
local left=1000000000
for i,key in ipairs(KEYS) do
 local rule=ARGV[i+2]
 local count
 if string.sub(rule,1,1)=='c' then
  redis.call('ZREMRANGEBYSCORE',key,'-inf',ARGV[1])
  count=redis.call('ZCARD',key)
 else
  count=tonumber(redis.call('GET',key) or '0')
 end
 local available=tonumber(string.sub(rule,2))-count
 if available<=0 then return -1 end
 if string.sub(rule,1,1)=='r' then left=math.min(left,available-1) end
end
for i,key in ipairs(KEYS) do
 if string.sub(ARGV[i+2],1,1)=='c' then
  redis.call('ZADD',key,tonumber(ARGV[1])+130000,ARGV[2])
  redis.call('EXPIRE',key,140)
 else
  redis.call('INCR',key)
  redis.call('EXPIRE',key,tonumber(ARGV[i+#KEYS+2]))
 end
end
return left`;
async function redis(
  connection: RedisConnection,
  command: (string | number)[],
) {
  try {
    const res = await fetch(connection.url, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
      headers: {
        Authorization: "Bearer " + connection.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
    });
    const data = await res.json();
    if (!res.ok || data.error || !Number.isSafeInteger(data.result))
      throw Error();
    return data.result as number;
  } catch {
    throw new Problem("Quota service unavailable. No ask sent.", 503);
  }
}
// Vercel scratch storage is instance-local. Redis is required for a fleet-wide limit.
async function visitorSlot(ip: string, minute: number) {
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(join(tmpdir(), "telegraph-visitor-v1.sqlite"));
    try {
      db.exec(
        "PRAGMA busy_timeout=1000; CREATE TABLE IF NOT EXISTS quota (id TEXT PRIMARY KEY, minute INTEGER, used INTEGER); CREATE TABLE IF NOT EXISTS salt (id INTEGER PRIMARY KEY, value TEXT);",
      );
      db.prepare("INSERT OR IGNORE INTO salt VALUES (1, ?)").run(randomUUID());
      const salt = db.prepare("SELECT value FROM salt WHERE id=1").get()?.value;
      if (typeof salt !== "string") throw Error();
      const hash = createHmac("sha256", env.RATE_LIMIT_SALT || salt)
        .update(ip)
        .digest("hex");
      db.prepare("DELETE FROM quota WHERE minute < ?").run(minute - 1);
      const row = db
        .prepare(
          "INSERT INTO quota VALUES (?, ?, 1) ON CONFLICT(id) DO UPDATE SET minute=excluded.minute, used=CASE WHEN quota.minute=excluded.minute THEN quota.used+1 ELSE 1 END WHERE quota.minute<excluded.minute OR (quota.minute=excluded.minute AND quota.used<10) RETURNING used",
        )
        .get(hash, minute);
      return !!row;
    } finally {
      db.close();
    }
  } catch {
    throw new Problem("Visitor limit service unavailable. No ask sent.", 503);
  }
}
const memory = new Map<string, { count: number; expiry: number }>();
const visitorLimit = 10;
export async function reserve(req: Request, shared: boolean) {
  const time = Date.now(),
    minute = Math.floor(time / 60000),
    day = Math.floor(time / 86400000);
  const ip = env.VERCEL
    ? (req.headers.get("x-vercel-forwarded-for")?.split(",")[0] ?? "unknown")
    : "local";
  const id = createHmac("sha256", env.RATE_LIMIT_SALT || "development")
    .update(ip)
    .digest("hex");
  const rules: [string, number, number][] = shared
    ? [
        [id + ":m" + minute, cap(env.SHARED_LIMIT_PER_IP_MINUTE, 3), 65],
        [id + ":d" + day, cap(env.SHARED_LIMIT_PER_IP_DAY, 10), 86405],
        ["day" + day, cap(env.SHARED_LIMIT_GLOBAL_DAY, 50), 86405],
        ["busy:" + id, 1, 0],
        ["busy", 3, 0],
      ]
    : [[id + ":visitor" + minute, visitorLimit, 65]];
  const blocked = new Problem(
    "Request or concurrency limit reached. Wait for quota to reset.",
    429,
  );
  const config = redisConfig();
  if (config === null) throw new Problem("Invalid quota configuration", 503);
  if (config) {
    const keys = rules.map(([key]) => "{playground}:" + key),
      token = randomUUID();
    const remaining = await redis(config, [
      "EVAL",
      reserveScript,
      keys.length,
      ...keys,
      time,
      token,
      ...rules.map(([, n, t]) => (t ? "r" : "c") + n),
      ...rules.map((r) => r[2]),
    ]);
    if (!shared && (remaining < -1 || remaining >= visitorLimit))
      throw new Problem("Quota service unavailable. No ask sent.", 503);
    if (remaining < 0) throw blocked;
    return {
      remaining,
      release: async () => {
        if (shared)
          await redis(config, [
            "EVAL",
            "for _,k in ipairs(KEYS) do redis.call('ZREM',k,ARGV[1]) end return 1",
            2,
            ...keys.slice(-2),
            token,
          ]).catch(() => {});
      },
    };
  }
  if (!local()) {
    if (shared) throw new Problem("Shared demo unavailable", 503);
    if (!visitorEnabled())
      throw new Problem(
        "Visitor mode requires a verified platform rate limit or Redis.",
        503,
      );
    if (!(await visitorSlot(ip, minute))) throw blocked;
    return { remaining: undefined, release: async () => {} };
  }
  for (const [key, value] of memory)
    if (value.expiry <= time) memory.delete(key);
  const slots = rules.map(([key, n, t]) => ({
    key,
    n,
    t,
    value: memory.get(key) ?? { count: 0, expiry: time + (t || 135) * 1000 },
  }));
  if (slots.some(({ n, value }) => value.count >= n)) throw blocked;
  for (const s of slots) {
    s.value.count++;
    memory.set(s.key, s.value);
  }
  return {
    remaining: Math.min(
      ...slots.filter((s) => s.t).map((s) => s.n - s.value.count),
    ),
    release: async () => {
      for (const s of slots) if (!s.t) s.value.count--;
    },
  };
}
