import { Tabs } from "./Tabs";
import { useEffect, useState } from "react";
import { Copy } from "lucide-react";
import {
  type Ask,
  type Detail,
  type Run,
  object,
  json,
  keyPattern,
  maskPayers,
} from "@/lib/model";
import { snippets, mcpConfig } from "@/lib/snippets";
type CodeProps = { text: string; disabled?: boolean };
export function Code(props: CodeProps) {
  return <Copyable key={props.text} {...props} />;
}
function Copyable({ text, disabled }: CodeProps) {
  const [label, set] = useState("Copy");
  return (
    <div className="code">
      <button
        disabled={disabled}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            set("Copied");
          } catch {
            set("Select manually");
          }
          setTimeout(() => set("Copy"), 2000);
        }}
      >
        <Copy size={13} /> <span aria-live="polite">{label}</span>
      </button>
      <pre>{text}</pre>
    </div>
  );
}
function value(v: unknown): React.ReactNode {
  if (v === undefined) return "Not returned";
  if (v === null) return "No value";
  if (Array.isArray(v))
    return v.length ? (
      <ul>
        {v.map((x, i) => (
          <li key={i}>{value(x)}</li>
        ))}
      </ul>
    ) : (
      "[]"
    );
  return typeof v === "object" ? <pre>{json(v)}</pre> : String(v);
}
function rows(data: Record<string, unknown>) {
  return (
    <dl>
      {Object.entries(data).map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{value(v)}</dd>
        </div>
      ))}
    </dl>
  );
}
function Answer({ run, view }: { run: Run; view: () => void }) {
  const { answer, node } = run.data;
  const [detail, set] = useState<Detail>();
  useEffect(() => {
    if (typeof node.intent !== "string" || node.intent.startsWith("MOCK_"))
      return;
    const ctrl = new AbortController();
    fetch("/api/intents/" + encodeURIComponent(node.intent), {
      signal: ctrl.signal,
    })
      .then((r) => r.json())
      .then(set)
      .catch(() => {});
    return () => ctrl.abort();
  }, [node.intent]);
  const fields =
    detail?.intent_id === node.intent ? detail?.response?.fields : undefined;
  const keys = new Set([
    ...(fields?.map((f) => f.name) ?? []),
    ...Object.keys(object(answer)),
  ]);
  return (
    <>
      <div className="flex justify-between gap-2">
        <b>{value(node.intent)}</b>
        <small>{value(object(node.fulfillment).status)}</small>
      </div>
      {node.result_shape === "raw" ? (
        <>
          <p>Raw result · {value(node.shape_error)}</p>
          <pre>{json(answer)}</pre>
        </>
      ) : keys.size &&
        answer &&
        typeof answer === "object" &&
        !Array.isArray(answer) ? (
        [...keys].map((k) => (
          <div className="metric" key={k}>
            <span>
              {k === "temperature_c" ? "Temperature" : k}{" "}
              {Object.hasOwn(object(node.field_status), k) &&
                value(object(node.field_status)[k])}
            </span>
            <div
              className={
                keys.size === 1 && typeof object(answer)[k] === "number"
                  ? "hero"
                  : ""
              }
            >
              {value(
                Object.hasOwn(object(answer), k)
                  ? object(answer)[k]
                  : undefined,
              )}{" "}
              {k === "temperature_c"
                ? "°C"
                : fields?.find((f) => f.name === k)?.unit}
            </div>
          </div>
        ))
      ) : (
        value(answer)
      )}
      <div className="perforation" />
      {rows({
        "Serving miner": node.miner_name,
        "Round trip": run.roundTripMs + " ms",
        "Miner execution":
          node.duration_ms != null ? node.duration_ms + " ms" : undefined,
        "Cost (USD)": node.cost_usd,
      })}
      {node.warnings != null && value(node.warnings)}
      {node.field_status != null && (
        <details>
          <summary>Field status</summary>
          {value(node.field_status)}
        </details>
      )}
      <button className="view" onClick={view}>
        View receipt
      </button>
    </>
  );
}
function amount(x: unknown) {
  return (typeof x === "string" || typeof x === "number") && Number.isFinite(+x)
    ? +x / 1000000 + " test USDC"
    : undefined;
}
function Receipt({
  run,
  expanded,
  onExpand,
  originalOpen,
  setOriginalOpen,
}: {
  run: Run;
  expanded: boolean;
  onExpand: (open: boolean) => void;
  originalOpen?: boolean;
  setOriginalOpen: (open: boolean) => void;
}) {
  const { node, signal, receipt } = run.data,
    p = object(receipt),
    f = object(node.fulfillment);
  const [record, set] = useState<unknown>();
  const hash = String(signal);
  const showOriginal = originalOpen ?? !p.receipt_hash;
  const displayedReceipt =
    run.mode === "shared" && p.payer ? { ...p, payer: "Masked" } : receipt;
  return (
    <>
      {rows({
        "Serving miner": node.miner_name,
        "Miner ID": node.miner_id,
        "Matched Intent": node.intent,
        "Cost (USD)": node.cost_usd,
        "Round trip": run.roundTripMs + " ms",
        "Miner execution":
          node.duration_ms != null ? node.duration_ms + " ms" : undefined,
      })}
      <div className="perforation" />
      <h3>Signal hash</h3>
      {signal ? <Code text={hash} /> : "Not returned"}
      <button
        disabled={run.mode === "mock" || !/^0x[a-f0-9]{64}$/i.test(hash)}
        onClick={async () => {
          set("Looking up…");
          try {
            const shared = run.mode === "shared";
            const response = await fetch("/api/signals/" + hash, {
              headers: shared ? { "X-Shared-Run": "true" } : {},
            });
            const record = await response.json();
            set(shared ? maskPayers(record) : record);
          } catch {
            set("Lookup failed");
          }
        }}
      >
        Look up signal
      </button>
      {run.mode === "mock" && <p>Sample signals have no public record.</p>}
      {record !== undefined && (
        <>
          {object(object(record).verification).verified === true && (
            <p>Node reports a verified payload, not proof of the answer.</p>
          )}
          {value(record)}
        </>
      )}
      <details open={expanded} onToggle={(e) => onExpand(e.currentTarget.open)}>
        <summary>Route and payment details</summary>
        {rows({ Endpoint: node.endpoint, Routing: node.reasoning })}
        <h3>Payment receipt</h3>
        {rows({
          "Receipt hash": p.receipt_hash,
          Rail: p.rail,
          Amount: amount(p.amount_uusdc),
          Settlement: p.settlement,
          Chain: p.chain,
          Epoch: p.epoch_id,
          Payer: p.payer && run.mode === "shared" ? "Masked" : p.payer,
        })}
        {receipt != null && (
          <details open={showOriginal}>
            <summary
              onClick={(event) => {
                event.preventDefault();
                setOriginalOpen(!showOriginal);
              }}
            >
              Original receipt
            </summary>
            <pre>{json(displayedReceipt)}</pre>
          </details>
        )}
        <h3>Payments</h3>
        {Array.isArray(f.payments)
          ? f.payments.map((x, i) => (
              <div key={i}>
                {rows({ ...object(x), Amount: amount(object(x).amount_uusdc) })}
              </div>
            ))
          : "Not returned"}
        <h3>Field provenance</h3>
        <table>
          <thead>
            <tr>
              <th>Field</th>
              <th>Miner</th>
              <th>Intent</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(object(f.provenance)).map(([k, v]) => (
              <tr key={k}>
                <td>{k}</td>
                <td>{value(object(v).miner)}</td>
                <td>{value(object(v).intent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!f.provenance && "Not returned"}
      </details>
    </>
  );
}
export function Explorer({
  busy,
  past,
  setPast,
  draftError,
  run,
  request,
  tab,
  setTab,
}: {
  busy: boolean;
  past: boolean;
  setPast: (value: boolean) => void;
  draftError?: string;
  run?: Run;
  request: Ask;
  tab: string;
  setTab: (s: string) => void;
}) {
  const [lang, setLang] = useState<"curl" | "TypeScript" | "MCP">("curl"),
    [expanded, setExpanded] = useState(false),
    [originalOpen, setOriginalOpen] = useState<boolean>();
  const source = past && run ? run.request : request;
  const issue = past && run ? undefined : draftError;
  const code = issue || keyPattern.test(json(source)) ? null : snippets(source);
  return (
    <div id="explorer">
      {run && (
        <div className="flex justify-between">
          <strong>Run {run.index}</strong>
          <small>
            {run.mode === "mock"
              ? "Mock"
              : run.mode === "visitor"
                ? "Live: your key"
                : "Live: shared demo key"}
          </small>
        </div>
      )}
      {run?.remaining != null && <p>{run.remaining} shared requests left</p>}
      <Tabs
        name="Result"
        current={tab}
        options={["Answer", "Receipt", "Code", "Raw JSON"]}
        choose={setTab}
      >
        {tab === "Code" ? (
          <>
            {run && (
              <label>
                <input
                  type="checkbox"
                  checked={past}
                  onChange={(e) => setPast(e.target.checked)}
                />{" "}
                Use displayed run instead of form ·{" "}
                {past
                  ? "Submitted request (run " + run.index + ")"
                  : "Current draft"}
              </label>
            )}
            <Tabs
              name="Language"
              current={lang}
              options={["curl", "TypeScript", "MCP"] as const}
              choose={setLang}
            >
              <p>Live examples use test USDC.</p>
              {lang === "MCP" && (
                <>
                  <h3>MCP server configuration</h3>
                  <Code text={mcpConfig} />
                </>
              )}
              {!code ? (
                (issue ?? "Remove keys first.")
              ) : (
                <>
                  {lang === "TypeScript" && (
                    <p>Use Node.js in ESM mode for top-level await.</p>
                  )}
                  {lang !== "MCP" && <Code text={code[lang]} />}
                  {lang === "MCP" && (
                    <>
                      <h3>telegraph_ask arguments</h3>
                      <Code text={code.args} />
                    </>
                  )}
                </>
              )}
            </Tabs>
          </>
        ) : !run ? (
          busy ? null : (
            <div className="empty">
              <h3>Run a request to see the answer.</h3>
            </div>
          )
        ) : tab === "Receipt" ? (
          <Receipt
            key={run.index}
            run={run}
            expanded={expanded}
            onExpand={setExpanded}
            originalOpen={originalOpen}
            setOriginalOpen={setOriginalOpen}
          />
        ) : tab === "Answer" ? (
          <>
            {run.mode === "mock" && (
              <p>Fixed sample output — not computed from your input.</p>
            )}
            <p className="submitted">
              Submitted:{" "}
              {"intent" in run.request
                ? JSON.stringify(run.request.params)
                : run.request.query}
            </p>
            <Answer
              key={run.index}
              run={run}
              view={() => {
                setTab("Receipt");
                requestAnimationFrame(() =>
                  document
                    .querySelector<HTMLElement>(
                      '#explorer [role="tab"][aria-selected="true"]',
                    )
                    ?.focus(),
                );
              }}
            />
          </>
        ) : (
          <Code text={json(run.upstream)} />
        )}
      </Tabs>
    </div>
  );
}
