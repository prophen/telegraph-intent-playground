"use client";
import { useState, useEffect, useRef, useEffectEvent } from "react";
import { Tabs } from "./Tabs";

import {
  type Ask,
  type Mode,
  type Item,
  type Field,
  type Run,
  type Detail,
  keyPattern,
  maskPayers,
  problemWith,
  url,
  json,
  starters,
  unavailable,
  validate,
  validKey,
} from "@/lib/model";
import { Catalog, catalogState, Schemas } from "./Catalog";
import { Explorer, Code } from "./Explorer";
type Values = Record<string, string>;
function Editor({
  field: f,
  v,
  set,
}: {
  field: Field;
  v: string;
  set: (s: string) => void;
}) {
  const props = {
    "aria-label": f.name,
    "aria-describedby": "issue",
    value: v,
    required: !!f.required,
    onChange: (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) => set(e.target.value),
  };
  const choices =
    f.allowed ?? (f.type.startsWith("bool") ? [true, false] : null);
  return (
    <label>
      {f.name} {f.required ? "*" : ""}{" "}
      <span>
        {f.description} {f.unit}
      </span>
      {choices ? (
        <select {...props}>
          <option value="">Choose…</option>
          {choices.map((x) => (
            <option key={String(x)}>{String(x)}</option>
          ))}
        </select>
      ) : ["code", "query", "text", "list"].includes(f.name) ||
        f.type === "list" ? (
        <textarea {...props} rows={4} />
      ) : (
        <input
          {...props}
          type={
            f.type === "date"
              ? "date"
              : f.type === "datetime"
                ? "datetime-local"
                : ["integer", "number"].includes(f.type)
                  ? "number"
                  : "text"
          }
          min={f.min}
          max={f.max}
          step={f.type === "integer" ? 1 : "any"}
        />
      )}
    </label>
  );
}
function parse(f: Field, s: string) {
  if (f.type === "integer" || f.type === "number") return +s;
  if (f.type.startsWith("bool")) return s === "true";
  if (f.type === "list") {
    try {
      return JSON.parse(s);
    } catch {
      return s;
    }
  }
  return f.allowed?.find((v) => String(v) === s) ?? s;
}
async function api(path: string, init?: RequestInit) {
  const response = await fetch("/api/" + path, init);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data)
    throw Error(
      data?.error ?? "Request failed. If live, check billing before retrying.",
    );
  return data;
}
const labels = {
  mock: "Mock mode",
  shared: "Live: shared demo key",
  visitor: "Live: your key",
};

export default function Page() {
  const [hidden, setHidden] = useState(false);
  const [visitor, setVisitor] = useState(false),
    [cleared, setCleared] = useState(false),
    [useRun, setUseRun] = useState(false);
  const [items, setItems] = useState<Item[]>([]),
    [detail, setDetail] = useState<Detail>(),
    [catalogFailed, setCatalogFailed] = useState(false),
    [error, setError] = useState(""),
    [loading, load] = useState(true);
  const [mode, change] = useState<Mode>("mock"),
    [shared, enable] = useState(false),
    [key, setKey] = useState("");
  const [values, fill] = useState<Values>({}),
    [query, write] = useState(""),
    [plain, toggle] = useState(false);
  const [history, save] = useState<Run[]>([]),
    [run, show] = useState<Run>(),
    [tab, setTab] = useState("Answer"),
    [busy, setBusy] = useState(false),
    [elapsed, tick] = useState(0);
  const drafts = useRef(new Map<string, Values>());
  const [initial, setInitial] = useState<Values>({});
  const seq = useRef(0),
    counter = useRef(0);
  const [panel, open] = useState("Catalog"),
    [examples, expand] = useState(false);
  function navigate(next: string) {
    open(next);
    if (next === "Request" || matchMedia("(max-width:1199px)").matches)
      requestAnimationFrame(() => document.getElementById(next)?.focus());
  }
  function pick(id: string) {
    const url = new URL(location.href);
    url.searchParams.set("intent", id);
    const previous = catalogState();
    window.history.replaceState(
      { ...previous, catalogSearch: previous.selectedSearch },
      "",
    );
    window.history.pushState(
      {
        selectedPanel: "Request",
        catalogSearch: previous.catalogSearch,
        selectedSearch: previous.catalogSearch,
      },
      "",
      url,
    );
    navigate("Request");
    expand(false);
    void select(id);
  }
  function clearSelection() {
    ++seq.current;
    setDetail(undefined);
    toggle(false);
    load(false);
    setError("");
    open("Catalog");
  }
  function browse() {
    const url = new URL(location.href);
    url.searchParams.delete("intent");
    window.history.replaceState({ browsing: true }, "", url);
    clearSelection();
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>('input[type="search"]')?.focus(),
    );
  }
  const item = items.find((i) => i.intent_id === detail?.intent_id);
  const fields = detail?.request?.params;
  const reason =
    mode !== "mock" && !plain && !loading
      ? (unavailable(item) ??
        (detail?.miner_count === 0
          ? "No miners available for this Intent."
          : undefined))
      : undefined;
  const request: Ask = plain
    ? { query }
    : {
        intent: detail?.intent_id ?? "",
        params: Object.fromEntries(
          (fields ?? [])
            .filter((f) => values[f.name])
            .map((f) => [f.name, parse(f, values[f.name])]),
        ),
      };
  const matches = run?.mode === mode && json(run.request) === json(request);
  const draftError =
    problemWith(request) ??
    ("intent" in request
      ? !fields
        ? "Choose an Intent with a schema."
        : validate(fields, request.params)
      : undefined);
  async function select(id: string, list = items) {
    const n = ++seq.current;
    load(true);
    setError("");
    setDetail(undefined);
    try {
      if (!list.some((i) => i.intent_id === id))
        throw Error("Unknown Intent. Select one from the catalog.");
      const d: Detail = await api("intents/" + encodeURIComponent(id));
      if (n !== seq.current) return;
      setDetail(d);
      toggle(!d.request?.params);
      const defaults = Object.fromEntries(
        (d.request?.params ?? [])
          .filter((f) => f.default != null)
          .map((f) => [
            f.name,
            Array.isArray(f.default)
              ? JSON.stringify(f.default)
              : String(f.default),
          ]),
      );
      const baseline = {
        ...defaults,
        ...starters.find((s) => s.id === id)?.params,
      } as Values;
      setInitial(baseline);
      fill(drafts.current.get(id) ?? baseline);
      const url = new URL(location.href);
      if (url.searchParams.get("intent") !== id) {
        url.searchParams.set("intent", id);
        window.history.replaceState(catalogState(), "", url);
      }
    } catch (e) {
      if (n === seq.current) setError((e as Error).message);
    } finally {
      if (n === seq.current) load(false);
    }
  }
  async function init() {
    setCatalogFailed(false);
    setError("");
    load(true);
    try {
      const { intents } = await api("intents");
      setItems(intents);
      const link = new URLSearchParams(location.search).get("intent");
      if (!link && catalogState().browsing) return clearSelection();
      const id =
        link ||
        (intents.some((i: Item) => i.intent_id === starters[0].id)
          ? starters[0].id
          : intents[0]?.intent_id);
      if (link) {
        open("Request");
        expand(false);
      }
      await select(id, intents);
    } catch {
      load(false);
      setCatalogFailed(true);
      toggle(true);
    }
  }
  const restoreChoice = useEffectEvent((e: PopStateEvent) => {
    const id = new URLSearchParams(location.search).get("intent");
    open(e.state?.selectedPanel ?? "Catalog");
    if (id) void select(id);
    else clearSelection();
  });
  useEffect(() => {
    api("config")
      .then((c) => {
        enable(c.shared);
        setVisitor(c.visitor !== false);
      })
      .catch(() => {});
    const restore = (e: PopStateEvent) => restoreChoice(e);
    window.addEventListener("popstate", restore);
    const t = setTimeout(() => void init(), 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener("popstate", restore);
    };
    // Initial navigation only; all subsequent selections are explicit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function send(body: Ask) {
    if (busy) return;
    setError("");
    const problem = problemWith(body);
    if (problem) {
      document.querySelector<HTMLElement>("form input, form textarea")?.focus();
      return setError(problem);
    }
    if (
      mode === "visitor" &&
      (!validKey(key.trim()) || !window.isSecureContext)
    )
      return setError("Enter a valid key over HTTPS or localhost.");
    if ("intent" in body && mode !== "mock") {
      const blocked =
        unavailable(items.find((i) => i.intent_id === body.intent)) ??
        (body === request ? reason : undefined);
      if (blocked) return setError(blocked);
    }
    if ("intent" in body && body === request) {
      const issue = validate(fields ?? [], body.params);
      if (issue) {
        const bad = fields?.find((f) =>
          validate(
            [f],
            Object.hasOwn(body.params, f.name)
              ? { [f.name]: body.params[f.name] }
              : {},
          ),
        );
        document
          .querySelector<HTMLElement>(
            bad
              ? "form [aria-label=" + CSS.escape(bad.name) + "]"
              : "form input, form textarea, form select",
          )
          ?.focus();
        return setError(issue);
      }
    }
    show(undefined);
    setUseRun(body !== request);
    setCleared(false);
    setTab("Answer");
    navigate("Results");
    expand(false);
    setBusy(true);
    tick(0);
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    try {
      const response: Run = await api("ask", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(mode === "visitor"
            ? { "X-Visitor-Telegraph-Key": key.trim() }
            : {}),
        },
        body: JSON.stringify({ execution: mode, request: body }),
      });
      const result =
        mode === "shared" || response.mode === "shared"
          ? { ...maskPayers(response), mode: "shared" as const }
          : response;
      result.index = ++counter.current;
      show(result);
      save((h) => [result, ...h].slice(0, 10));
    } catch (e) {
      setError((e as Error).message + " No automatic retry.");
    } finally {
      clearInterval(timer);
      setBusy(false);
    }
  }
  const action = mode === "mock" ? "Run mock" : "Run live · ~$0.01 per miner";
  return (
    <main data-panel={panel}>
      <a className="skip" href="#Request" onClick={() => navigate("Request")}>
        Skip to request
      </a>
      <header>
        <div className="brand">
          <h1>
            <i aria-hidden="true" />
            Telegraph Intent Playground
          </h1>
          <p>
            Explore live Intents, run a request, and see which miner answered.
          </p>
        </div>
        <nav>
          <span>Testnet　/　Test USDC</span>
          <select
            aria-label="Credentials"
            value={mode}
            disabled={busy}
            onChange={(e) => {
              setError("");
              change(e.target.value as Mode);
            }}
          >
            <option value="mock">Mock mode</option>
            {shared && <option value="shared">Shared demo key</option>}
            <option disabled={!visitor} value="visitor">
              {visitor ? "My API key" : "My API key · unavailable"}
            </option>
          </select>
          <div className="links">
            <a
              href="https://anjoman.ai/dashboard/api-keys"
              target="_blank"
              rel="noreferrer"
            >
              API keys
            </a>
            <a href="https://anjoman.ai/docs" target="_blank" rel="noreferrer">
              Docs
            </a>
          </div>
        </nav>
        <details className="mobile-links">
          <summary>About & links</summary>
          <p>
            Explore live Intents, run a request, and see which miner answered.
          </p>
          <a href="https://anjoman.ai/dashboard/api-keys">API keys</a>
          <a href="https://anjoman.ai/docs">Docs</a>
        </details>
      </header>
      {mode === "visitor" && (
        <div className="credentials">
          <label>
            Anjoman API key
            <input
              type="password"

              aria-label="Anjoman API key"
              autoComplete="off"
              value={key}
              onChange={(e) => {
                setError("");
                setKey(e.target.value);
              }}
            />
          </label>
          <button
            onClick={() => {
              setError("");
              setKey("");
            }}
          >
            Clear
          </button>
        </div>
      )}
      <div className={mode === "mock" ? "banner mock" : "banner"}>
        {mode === "mock"
          ? "Mock mode — sample answers. No question sent to Telegraph. No charge."
          : labels[mode] +
            " · Live requests may hold $0.26 and bill test USDC per miner."}
      </div>
      <div className="switch tabs">
        {["Catalog", "Request", "Results"].map((t) => (
          <button
            aria-pressed={panel === t}
            key={t}
            onClick={() => navigate(t)}
          >
            {t}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="sr-only">
        {busy
          ? "Running request…"
          : run
            ? "Showing run " + run.index + " · " + labels[run.mode]
            : ""}
      </div>
      {catalogFailed && (
        <div className="notice" role="alert">
          Could not load the public catalog. You can still ask a plain language
          question.
          <button onClick={init}>Retry</button>
        </div>
      )}
      {error && (
        <div id="issue" role="alert">
          {error}{" "}
          {!detail &&
            !catalogFailed &&
            (error.startsWith("Unknown Intent") ? (
              <button onClick={browse}>Browse catalog</button>
            ) : (
              <button onClick={init}>Retry</button>
            ))}
        </div>
      )}
      <div className="workspace">
        <Catalog
          loading={loading}
          onHidden={setHidden}
          items={items}
          selected={item?.intent_id ?? ""}
          onPick={pick}
        />
        <section className="panel runner">
          <h2 id="Request" tabIndex={-1}>
            Request{" "}
            <button aria-expanded={examples} onClick={() => expand(!examples)}>
              Starter examples {examples ? "−" : "+"}
            </button>
          </h2>
          {hidden && (
            <p className="notice">
              Selected Intent is outside these results. The draft still targets{" "}
              {item?.intent_id}.
            </p>
          )}
          {examples && (
            <>
              {mode !== "mock" && (
                <p className="notice">
                  Telegraph questions can appear in a public feed. Don’t include
                  secrets or personal data. Several miners can answer, at about
                  0.01 test USDC each.
                </p>
              )}
              <p>
                Run uses the preset below, not your current draft. Load example
                opens your saved draft if you have one.
              </p>
              <div className="starters">
                {starters.map(({ title, id, params }) => {
                  const meta = items.find((x) => x.intent_id === id);
                  const blocked =
                    mode !== "mock" ? unavailable(meta) : undefined;
                  return (
                    <article key={id}>
                      <h3>{title}</h3>
                      <p>{Object.values(params)[0]}</p>
                      <div className="flex flex-wrap gap-1">
                        <button
                          disabled={!meta || busy}
                          onClick={() => {
                            pick(id);
                          }}
                        >
                          Load example
                        </button>
                        <button
                          disabled={busy || !!blocked || !meta}
                          onClick={() => {
                            void send({ intent: id, params });
                          }}
                        >
                          {action}
                        </button>
                      </div>
                      {blocked}
                    </article>
                  );
                })}
              </div>
            </>
          )}
          {loading ? (
            <p>Loading live schemas…</p>
          ) : (
            detail &&
            item && (
              <>
                <b>{item.intent_id}</b>
                <p>
                  {starters.find((s) => s.id === item.intent_id)?.title ??
                    item.description.split(". ")[0]}
                </p>
                <Schemas key={item.intent_id} item={item} d={detail} />
              </>
            )
          )}
          {!fields && <button disabled>Structured</button>}
          <Tabs
            name="Request type"
            options={
              fields ? ["Structured", "Plain language"] : ["Plain language"]
            }
            current={plain || !fields ? "Plain language" : "Structured"}
            choose={(t) => {
              setError("");
              toggle(t === "Plain language");
            }}
          >
            {detail && !fields && (
              <p>No input schema. Ask in plain language instead.</p>
            )}
            <form
              onChange={() => setError("")}
              onSubmit={(e) => {
                e.preventDefault();
                void send(request);
              }}
            >
              {plain ? (
                <label>
                  Question
                  <textarea
                    required
                    rows={4}
                    maxLength={2000}
                    aria-describedby="issue"
                    value={query}
                    onChange={(e) => write(e.target.value)}
                  />
                </label>
              ) : (
                fields?.map((f) => (
                  <Editor
                    key={f.name}
                    field={f}
                    v={values[f.name] ?? ""}
                    set={(s) => {
                      const next = { ...values, [f.name]: s };
                      if (item) drafts.current.set(item.intent_id, next);
                      fill(next);
                    }}
                  />
                ))
              )}
              {draftError && error === draftError && (
                <p className="invalid">{draftError}</p>
              )}
              {!plain && item && json(values) !== json(initial) && (
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm("Discard your edits for this Intent?")) {
                      drafts.current.delete(item.intent_id);
                      fill(initial);
                      setError("");
                    }
                  }}
                >
                  Reset to starter values
                </button>
              )}
              <p className="notice">
                {mode !== "mock" &&
                  "Telegraph questions can appear in a public feed. "}
                Don&apos;t include secrets or personal data.
              </p>
              {reason && <p>{reason} Try plain language or mock mode.</p>}
              <button
                className="primary"
                disabled={busy || !!reason || (!plain && !fields)}
              >
                {busy
                  ? "Running · " + elapsed + "s"
                  : mode === "mock"
                    ? "Run mock request"
                    : action}
              </button>
            </form>
          </Tabs>

          <p>
            {matches
              ? "Draft matches displayed run " + run?.index
              : run
                ? "Draft differs from displayed run " + run.index
                : "No displayed run"}
          </p>
          <h3>Upstream request preview</h3>
          {mode === "mock" && (
            <p>
              Illustration only. Mock mode does not send this request upstream.
            </p>
          )}
          <Code
            disabled={!!draftError}
            text={
              "POST " +
              url +
              "\nAuthorization: Bearer [redacted]\nContent-Type: application/json\n\n" +
              (keyPattern.test(json(request))
                ? "Remove API keys"
                : json(request))
            }
          />
          {mode === "mock" && (
            <details>
              <summary>Actual mock request · POST /api/ask</summary>
              <pre>
                {keyPattern.test(json(request))
                  ? "Remove API keys"
                  : json({ execution: "mock", request })}
              </pre>
            </details>
          )}
        </section>
        <section className="panel results">
          <h2 id="Results" tabIndex={-1}>
            Receipt Explorer{" "}
            <button
              onClick={() => {
                const d =
                  document.querySelector<HTMLDetailsElement>("#history");
                if (d) {
                  d.open = true;
                  d.scrollIntoView();
                  d.querySelector("summary")?.focus();
                }
              }}
            >
              History ({history.length})
            </button>
          </h2>
          {busy ? (
            <p>
              Waiting for {mode === "mock" ? "sample" : "a miner"} ·{" "}
              {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
            </p>
          ) : error ? (
            <button onClick={() => navigate("Request")}>Edit request</button>
          ) : null}
          {run && (
            <details>
              <summary>
                {matches ? "Submitted input" : "Prior run · submitted input"} ·{" "}
                {"intent" in run.request
                  ? run.request.intent
                  : "Plain language"}
              </summary>
              <pre>{json(run.request)}</pre>
            </details>
          )}
          <Explorer
            busy={busy}
            past={useRun}
            setPast={setUseRun}
            run={run}
            draftError={draftError}
            request={request}
            tab={tab}
            setTab={setTab}
          />
          <p>Last 10 runs kept until reload or Clear.</p>
          <p role="status">
            {cleared && "Run history cleared. Draft unchanged."}
          </p>
          <details id="history">
            <summary>History ({history.length})</summary>
            <button
              onClick={() => {
                setCleared(true);
                save([]);
                show(undefined);
              }}
              disabled={!history.length || busy}
            >
              Clear run history
            </button>
            {history.map((r) => (
              <button
                disabled={busy}
                key={r.index}
                aria-pressed={r === run}
                className="row"
                onClick={() => {
                  setError("");
                  show(r);
                  setUseRun(true);
                  navigate("Results");
                }}
              >
                Run {r.index} · {labels[r.mode]} ·{" "}
                {"intent" in r.request ? r.request.intent : "Plain language"}
                <span className="line-clamp-2">
                  {"intent" in r.request
                    ? JSON.stringify(r.request.params)
                    : r.request.query}
                </span>
              </button>
            ))}
          </details>
        </section>
      </div>
    </main>
  );
}
