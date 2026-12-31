import { type Ask, json, url } from "./model";
export function snippets(request: Ask) {
  const body = json(request);
  return {
    curl:
      "curl " +
      url +
      " -H \"Authorization: Bearer $TELEGRAPH_API_KEY\" -H 'Content-Type: application/json' -d '" +
      body.replaceAll("'", "'\\''") +
      "'",
    TypeScript: `// Node.js ESM (top-level await)
const res = await fetch("${url}", {
  method: "POST",
  headers: {
    Authorization: "Bearer " + process.env.TELEGRAPH_API_KEY,
    "Content-Type": "application/json",
  },
  body: JSON.stringify(${body}),
});
if (!res.ok) throw new Error("Telegraph returned " + res.status);
const { result, receipt } = await res.json();
console.log(result.result, result.miner_name, result.cost_usd, result.signal_hash, receipt);`,
    MCP: mcpConfig,
    args: json("query" in request ? { question: request.query } : request),
  };
}

export const mcpConfig = json({
  mcpServers: {
    telegraph: {
      command: "npx",
      args: ["-y", "@telegraphprotocol/telegraph-protocol-mcp@latest"],
      env: { TELEGRAPH_API_KEY: "anjoman_your_key_here" },
    },
  },
});
