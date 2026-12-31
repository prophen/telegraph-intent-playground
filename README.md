# Telegraph Intent Playground & Receipt Explorer

Browse the live Telegraph Protocol testnet catalog, try a sample, then inspect the answer, serving miner, timing, payments and copyable Anjoman code. No account or database setup required.

[Telegraph and Anjoman docs](https://anjoman.ai/docs) · [Intent schema](https://anjoman.ai/docs/using/intent-schema) · [Engine ask](https://anjoman.ai/docs/using/engine-ask)

## Run locally

Use Node.js 22.13+ (tested with 22.24) and npm. In the unpacked project:

```sh
npm ci
cp .env.example .env.local  # optional, only for a new setup
npm run dev
```

Open [localhost:3000](http://localhost:3000). **Mock mode is the default** with no environment variables. Set `MOCK_ONLY=true` to disable both live modes, including visitor keys. Internet access is needed for public catalog and schema reads. If the catalog fails, use Plain language in mock mode or choose Retry to reload the catalog. Mock structured requests validate against the live schema but send no ask and incur no charge. Sample outputs are fixed illustrations, not inferences about your input.

1. Open [the weather example](http://localhost:3000/?intent=WEATHER_CHECK_TEMPERATURE), then **Run mock request**. Or open **Starter examples** and choose **Run mock**. Loading an example never executes it.
2. Open **View receipt**. Mock signals are deliberately not searchable. Select another Intent or change the location: the last result stays attached to its request.
3. Open **Code**. Toggle **Use displayed run** to compare a saved request to the current draft. Comparing runs keeps the selected snippet language and payment panel state. History stores the last ten successful runs in this tab’s React state. Clear it or reload to discard it.
4. Search and combine filters in Catalog. The address retains the Intent ID and catalog filter/sort choices. Matching public catalog search terms are kept in browser history state, never the URL. Reload restores them; unmatched and key-like searches are not saved. Back/Forward restore each selection’s search. Returning to Browse clears the active request. Drafts remain in memory only until reload. Reset to starter values discards that Intent’s edits after confirmation. Unavailable Intents are browsable; live structured runs require an active Intent, miners and an input schema. Plain language sends a question independently of selection.

## Live testnet use

**Questions and results can appear in public signals.** Never send personal data, private code, passwords or API keys as inputs. Live requests use test USDC; there is no free API-key trial. Anjoman may reserve 0.26 test USDC and typically bills about 0.01 per contributing miner; several can answer. This is an estimate, not a cap or a quote. Closing the tab does not cancel billing.

Sign in to Anjoman, [claim test USDC](https://anjoman.ai/dashboard/faucet), confirm your account balance, then [create an expiring API key](https://anjoman.ai/dashboard/api-keys). See [key instructions](https://anjoman.ai/docs/using/api-keys). Choose **My API key**, enter the key and check the preview before deliberately running live. Both `anjoman_` and legacy `tgk_` prefixes work. Clear the key when finished. A failed run is never retried or replaced by sample data. Check billing before resending a timed-out request.

## Data flow

Next.js App Router (strict TypeScript, React, Tailwind) → Node route handlers (Zod, server-only configuration) → fixed upstream URLs. The browser calls same-origin routes, never the miner. Unknown response fields remain available in Raw JSON. No accounts, wallet signing, direct payments or streaming.

| App route | Upstream | Authentication |
|---|---|---|
| GET /api/config | Local shared and visitor capability flags only | None |
| GET /api/intents | https://devnode.telegraphprotocol.com/engine/v1/intents | None |
| GET /api/intents/:id | https://devnode.telegraphprotocol.com/engine/v1/intents/:id | None; catalog allowlist, first 100 trimmed miners |
| GET /api/signals/:hash | https://devnode.telegraphprotocol.com/engine/v1/signal/:hash | None; 0x + 64 hex characters |
| POST /api/ask | https://backend.telegraphprotocol.com/engine/ask | Server attaches exactly one Bearer key on live asks; no upstream POST in mock |

The public node is not the API-key backend. **Never send an Anjoman key to devnode.** Only public catalog and detail fetches are cached (about 60 seconds). Other data uses no-store. Internally POST JSON with `execution` (mock, visitor, shared) and `request` (either intent + params or query). Visitor credentials travel separately in X-Visitor-Telegraph-Key. HTTPS is required except on loopback. No visitor-to-shared fallback. The visitor key exists in browser memory, not history, snippets, URLs or persistent storage. Never log request bodies, credentials or raw responses in hosting or monitoring tools.

The server checks origin and JSON media type, rejects bodies above 32 KiB, params above 16 KiB, strings over 2,000 characters, lists over 100 items, unknown fields and key-like inputs. It validates documented inputs and a safe subset of schema patterns; unsupported patterns are left to Telegraph. Same-origin checks are not authentication.

### Reading a receipt

- The backend’s `result.result` contains the answer. The **serving miner** may be a fallback, not the highest-ranked miner. Look for fulfillment status, warnings, field status and provenance before interpreting partial or raw output.
- `result.duration_ms` measures miner execution. Round trip measures server time around the ask including upstream routing and shaping, not browser latency. `cost_usd` is reported cost, not the catalog's per-call metadata.
- `result.signal_hash` identifies a public signal. Lookup does not repeat the ask. A node-reported verified payload is not proof that an answer is true.
- The outer `receipt` may include receipt hash, payment rail, payer, amount, epoch, chain and settlement. Shared responses mask payer fields before leaving the server and again before browser history, including Raw JSON, copied JSON and shared signal lookups. Divide `amount_uusdc` by 1,000,000 for test USDC. Inspect individual payments separately from the total. See [escrow](https://anjoman.ai/docs/using/escrow-inference).

## Reproduce a call outside the playground

These examples use the **live** API and can bill an account. Supply TELEGRAPH_API_KEY privately in your runtime, never in source.

```sh
curl https://backend.telegraphprotocol.com/engine/ask \
  -H "Authorization: Bearer $TELEGRAPH_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"intent":"WEATHER_CHECK_TEMPERATURE","params":{"location":"Sacramento"}}'
```

```ts
const res = await fetch("https://backend.telegraphprotocol.com/engine/ask", {
  method: "POST",
  headers: { Authorization: "Bearer " + process.env.TELEGRAPH_API_KEY, "Content-Type": "application/json" },
  body: JSON.stringify({ query: "What is the temperature in Sacramento?" })
});
if (!res.ok) throw new Error("Telegraph returned " + res.status);
const { result, receipt } = await res.json();
console.log(result.result, result.miner_name, result.cost_usd, result.signal_hash, receipt);
```

[Official MCP configuration](https://anjoman.ai/docs/using/mcp-server) for a trusted local client:

```json
{
  "mcpServers": {
    "telegraph": {
      "command": "npx",
      "args": ["-y", "@telegraphprotocol/telegraph-protocol-mcp@latest"],
      "env": { "TELEGRAPH_API_KEY": "anjoman_your_key_here" }
    }
  }
}
```

Use `telegraph_ask` with `{"question":"What is the temperature in Sacramento?"}` (not query), or `{"intent":"WEATHER_CHECK_TEMPERATURE","params":{"location":"Sacramento"}}`. Keep real client configuration out of version control.

## Limits and Vercel setup

1. For an authorized deployment, import the project as Next.js, choose Node 22.13+ or 24 with Fluid Compute, and use npm ci / npm run build. The ask route sets maxDuration to 120 seconds, within the [documented Fluid Compute Hobby limit of 300 seconds](https://vercel.com/docs/functions/configuring-functions/duration). Confirm actual project settings. Its upstream timeout is 110 seconds; lower both together for shorter hosting limits, leaving time for validation and quota cleanup.
2. Mock mode needs no credentials. Production visitor mode is off until Redis or a verified platform limit is configured. Keep SHARED_DEMO_ENABLED=false and TELEGRAPH_API_KEY unset so everyone uses their own key. For fleet-wide limits set a private random RATE_LIMIT_SALT and one complete HTTPS Upstash REST pair: UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN or [Vercel Marketplace](https://upstash.com/docs/redis/howto/vercelintegration) KV_REST_API_URL + KV_REST_API_TOKEN. Use the write token, not the read-only token or a Redis connection string. The first valid pair wins; credentials never mix. Incomplete or invalid REST settings without a valid pair block live asks. A failed reservation never retries another pair or falls back to local limits. Never use NEXT_PUBLIC_ for secrets. If a trusted reverse proxy rewrites Host, optionally pin APP_ORIGIN to the exact external origin, including scheme and port, without a trailing slash.
3. For shared mode, configure all three Redis settings, a dedicated low-balance expiring TELEGRAPH_API_KEY and SHARED_DEMO_ENABLED=true in production only. Keys do not provide per-key spending caps. Disable with SHARED_DEMO_ENABLED=false and redeploy. Keep previews disabled unless independently configured. Missing Redis disables production shared mode; failed reservations block dispatch.
4. After deployment, check /api/config, public browsing and mock examples without running paid requests. Use isolated fixtures for spending-control tests.

| Bucket | Default |
|---|---|
| Shared per IP | 3/minute, 10/UTC day, 1 in flight |
| Shared global | 50/UTC day, 3 in flight |
| Visitor per IP | 10/minute, separate from shared |
| Mock | No paid quota |

The environment example lists configurable count caps. Atomic Redis reservations count attempts before dispatch, including timeouts. Concurrency slots expire if cleanup fails. IPs from Vercel’s trusted forwarding header are HMAC-hashed; outside Vercel, callers share one local bucket. Development without Redis uses process memory. When explicitly enabled, production without Redis also uses an atomic Node SQLite counter in temporary storage for visitors only (hashed ID, minute, count; no user content). This is **per instance**, resets with temporary storage, and cannot enforce a fleet-wide cap. Use Redis before opening traffic across replicas. If temporary storage is unavailable, visitor requests fail closed. Node 22 may print an experimental SQLite warning.

### Redis-free production prerequisite

Leave VISITOR_PLATFORM_LIMIT_CONFIRMED=false unless the hosting platform independently enforces **at most 10 visitor POSTs per client IP per minute across all replicas**. No such rule has been verified here. Without Redis this flag gates visitor execution only; shared mode remains disabled. A local scratch counter is not a substitute for this prerequisite.

Before any authorized launch, configure a trusted platform rate-limit rule for POST /api/ask carrying X-Visitor-Telegraph-Key (exclude mock requests; requests without a visitor key cannot dispatch visitor asks). Key it by the platform’s trusted source IP, not a user header. Return HTTP 429 on excess. Verify against a synthetic backend across replicas: ten dispatches per IP in one minute, eleventh blocked, next minute accepted, independent IP unaffected, mock still available. If the platform cannot enforce that policy, use Redis instead. Only after verification set VISITOR_PLATFORM_LIMIT_CONFIRMED=true in that environment; revoke it before changing the rule. It is an operator assertion, not automatic platform detection.

## Verification

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run e2e
npm start
```

Playwright starts the built app on port 3100; set CHROME_PATH to use an existing Chromium binary. Tests intercept HTTP or replace fetch. They do not spend test USDC. Public catalog, starter details, unknown-ID rejection and a documented public signal were checked against the public node. Mock runs were exercised locally. Live funded asks, actual backend receipt shape, hosted Redis, multi-instance behavior and a Vercel deployment are unverified.
