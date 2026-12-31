import { useRef, useEffect, useState } from "react";
import { Search } from "lucide-react";
import {
  type Detail,
  type Item,
  json,
  keyPattern,
  starters,
} from "@/lib/model";
export function catalogState() {
  const {
    selectedPanel,
    catalogSearch = "",
    selectedSearch = "",
    browsing = false,
  } = window.history.state ?? {};
  return { selectedPanel, catalogSearch, selectedSearch, browsing };
}
export function Catalog({
  items,
  selected,
  onPick,
  onHidden,
  loading,
}: {
  items: Item[];
  selected: string;
  onPick: (id: string) => void;
  onHidden: (value: boolean) => void;
  loading: boolean;
}) {
  const [search, setSearch] = useState("");
  const [params, apply] = useState<Record<string, string>>({});
  const facets = ["lifecycle_state", "class", "family"] as const;
  const min = Number(params.min || 0),
    sort = params.sort || "Relevance";
  useEffect(() => {
    function restore() {
      const query = new URLSearchParams(location.search),
        values: Record<string, string> = {};
      for (const facet of ["lifecycle_state", "class", "family"] as const) {
        const value = query.get(facet);
        if (value && items.some((i) => i[facet] === value))
          values[facet] = value;
      }
      if (["1", "10", "50"].includes(query.get("min") ?? ""))
        values.min = query.get("min")!;
      if (["Name", "Miner count"].includes(query.get("sort") ?? ""))
        values.sort = query.get("sort")!;
      setSearch(catalogState().catalogSearch);
      apply(values);
    }
    restore();
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [items]);
  function update(values: Record<string, string>) {
    const url = new URL(location.href);
    for (const k of [...facets, "min", "sort"]) {
      if (values[k]) url.searchParams.set(k, values[k]);
      else url.searchParams.delete(k);
    }
    window.history.replaceState(catalogState(), "", url);
    apply(values);
  }
  function changeSearch(value: string) {
    setSearch(value);
    const query = value.trim().toLowerCase();
    const publicMatch =
      query &&
      !keyPattern.test(query) &&
      items.some((i) =>
        [i.intent_id, i.family, i.description].some((field) =>
          field?.toLowerCase().includes(query),
        ),
      );
    window.history.replaceState(
      { ...catalogState(), catalogSearch: publicMatch ? value.trim() : "" },
      "",
    );
  }
  function clear() {
    update({ sort: params.sort || "" });
  }
  const term = search.trim().toLowerCase();
  const matchesName = (i: Item) =>
    [i.intent_id, i.family].some((x) => x?.toLowerCase().includes(term));
  const rows = items
    .filter(
      (i) =>
        (matchesName(i) || i.description?.toLowerCase().includes(term)) &&
        i.miner_count >= min &&
        facets.every((f) => !params[f] || params[f] === i[f]),
    )
    .sort((a, b) => {
      if (sort === "Miner count") return b.miner_count - a.miner_count;
      if (sort === "Relevance" && matchesName(a) !== matchesName(b))
        return matchesName(a) ? -1 : 1;
      return a.intent_id.localeCompare(b.intent_id);
    });
  const hidden = !!selected && !rows.some((i) => i.intent_id === selected);
  useEffect(() => onHidden(hidden), [hidden, onHidden]);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = scroller.current,
      row = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (list && row && list.clientHeight < list.scrollHeight)
      list.scrollTop +=
        row.getBoundingClientRect().top -
        list.getBoundingClientRect().top -
        list.clientHeight / 3;
  }, [selected, hidden]);
  function reveal() {
    changeSearch("");
    clear();
    requestAnimationFrame(() =>
      scroller.current
        ?.querySelector<HTMLElement>('[aria-pressed="true"]')
        ?.focus(),
    );
  }
  return (
    <aside className="panel">
      <h2 id="Catalog" tabIndex={-1}>
        Catalog{" "}
        <span aria-live="polite">
          {items.length
            ? rows.length + " of " + items.length + " Intents"
            : loading
              ? "Loading…"
              : "Unavailable"}
        </span>
      </h2>
      <p className="metadata">
        Public catalog and schemas · may be cached for 60 seconds
      </p>
      <label className="search">
        <Search size={16} />
        <input
          type="search"
          aria-label="Search Intents"
          value={search}
          onChange={(e) => changeSearch(e.target.value)}
          placeholder="Search Intents…"
        />
      </label>
      <details>
        <summary>Filters & sort</summary>
        {facets.map((f) => (
          <label key={f}>
            {f === "lifecycle_state"
              ? "Lifecycle"
              : f === "class"
                ? "Class"
                : "Family"}
            <select
              aria-label={
                f === "lifecycle_state"
                  ? "Lifecycle"
                  : f === "class"
                    ? "Class"
                    : "Family"
              }
              value={params[f] ?? ""}
              onChange={(e) => update({ ...params, [f]: e.target.value })}
            >
              <option value="">All</option>
              {[...new Set(items.map((i) => i[f]))].sort().map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
        ))}
        <label>
          Minimum miners
          <select
            value={min}
            onChange={(e) =>
              update({
                ...params,
                min: e.target.value === "0" ? "" : e.target.value,
              })
            }
          >
            <option value={0}>Any</option>
            <option value={1}>Has miners</option>
            <option value={10}>10+</option>
            <option value={50}>50+</option>
          </select>
        </label>
        <label>
          Sort by
          <select
            value={sort}
            onChange={(e) =>
              update({
                ...params,
                sort: e.target.value === "Relevance" ? "" : e.target.value,
              })
            }
          >
            <option>Relevance</option>
            <option>Name</option>
            <option>Miner count</option>
          </select>
        </label>
      </details>
      <div className="flex gap-1 flex-wrap">
        {[...facets, "min"]
          .filter((k) => params[k])
          .map((k) => (
            <button
              key={k}
              aria-label={"Remove " + k + " filter"}
              onClick={() => update({ ...params, [k]: "" })}
            >
              {params[k]}
              {k === "min" ? "+ miners" : ""} ×
            </button>
          ))}
      </div>
      {hidden && (
        <div className="notice">
          <p>Selected Intent is outside these results.</p>
          <b>{selected}</b>
          <button onClick={reveal}>Show selected Intent</button>
        </div>
      )}
      <div className="rows" ref={scroller}>
        {rows.map((i) => (
          <button
            className="row"
            key={i.intent_id}
            aria-pressed={selected === i.intent_id}
            onClick={() => onPick(i.intent_id)}
          >
            <b>{i.intent_id}</b>
            <span className="line-clamp-2">
              {starters.find((s) => s.id === i.intent_id)?.title ??
                i.description}
            </span>
            {!matchesName(i) && (
              <span>
                Matched description: …
                {i.description.slice(
                  Math.max(0, i.description.toLowerCase().indexOf(term) - 18),
                  i.description.toLowerCase().indexOf(term) + term.length + 30,
                )}
                …
              </span>
            )}
            <span className="flex gap-2 items-center">
              <small>{i.lifecycle_state}</small>
              <small>{i.class}</small>
              {i.miner_count} miners
            </span>
          </button>
        ))}
        {!rows.length && !!items.length && (
          <>
            <p>No matches</p>
            <button onClick={clear}>Clear filters</button>
            {search && (
              <button onClick={() => changeSearch("")}>Clear search</button>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
export function Schemas({ item, d }: { item: Item; d: Detail }) {
  const [limit, set] = useState(10);
  return (
    <details>
      <summary>Schema and miners · {d.miner_count}</summary>
      <p>{item.description}</p>
      {item.lifecycle_reasons?.map((r) => (
        <p key={r}>{r}</p>
      ))}
      {[d.request?.params, d.response?.fields].map((fields, i) => (
        <div key={i}>
          <h3>{i ? "Output" : "Input"}</h3>
          {fields ? (
            <table>
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Type</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {fields.map((f) => (
                  <tr key={f.name}>
                    <td>
                      {f.name}
                      {f.required ? " *" : ""}
                    </td>
                    <td>{f.type}</td>
                    <td>
                      {f.description} {f.unit} {f.allowed?.join(", ")}{" "}
                      {json(f.range)} {f.pattern}{" "}
                      {f.min != null && "min " + f.min}{" "}
                      {f.max != null && "max " + f.max}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            "Not published"
          )}
        </div>
      ))}
      <details>
        <summary>Raw schema</summary>
        <pre>{json({ request: d.request, response: d.response })}</pre>
      </details>
      <details>
        <summary>Miners</summary>
        {d.miners.slice(0, limit).map((m, i) => (
          <p key={i}>
            {m.name} · {m.id} · {m.slug} ·{" "}
            {m.compatible ? "Compatible" : "Incompatible"}
          </p>
        ))}
        {limit < d.miners.length && (
          <button onClick={() => set(limit + 10)}>Show more</button>
        )}
      </details>
    </details>
  );
}
