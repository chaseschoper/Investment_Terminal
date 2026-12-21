import { useEffect, useState } from "react";
import ResearchImage from "./ResearchImage";

const FALLBACK_METRICS = {
  revenueGrowth: { label: "Year-over-year revenue growth", unit: "%" },
  grossMargin: { label: "Gross margin", unit: "%" },
  operatingMargin: { label: "Operating margin", unit: "%" },
  netMargin: { label: "Net margin", unit: "%" },
  dilutedEps: { label: "Diluted EPS", unit: "USD" }
};
const EMPTY_RULE = { symbol: "", metric: "operatingMargin", direction: "atLeast", threshold: "", note: "" };
const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
const dayLabel = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
function valueLabel(value, unit) {
  const number = format.format(value);
  if (unit === "%") return number + "%";
  if (unit === "USD") return "$" + number;
  if (unit === "USD B") return "$" + number + "B";
  if (unit === "×") return number + "×";
  return unit ? `${number} ${unit}` : number;
}
const dateLabel = (date) => dayLabel.format(new Date(date + "T00:00:00Z"));

const BROWSER_RULES_KEY = "mrktrally-thesis-guest-v1";

function browserRules(path, options) {
  if (!options.method) {
    const saved = JSON.parse(localStorage.getItem(BROWSER_RULES_KEY) || "[]");
    return { rules: Array.isArray(saved) ? saved : [] };
  }
  const { rules } = browserRules("", {});
  const id = path.slice(1);
  if (options.method === "DELETE") {
    localStorage.setItem(BROWSER_RULES_KEY, JSON.stringify(rules.filter((item) => item._id !== id)));
    return null;
  }
  if (options.method === "POST" && rules.length >= 100) throw new Error("Remove a saved rule before adding another.");
  const rule = { ...JSON.parse(options.body), _id: id || crypto.randomUUID() };
  const next = id ? rules.map((item) => item._id === id ? rule : item) : [...rules, rule];
  localStorage.setItem(BROWSER_RULES_KEY, JSON.stringify(next));
  return { rule };
}

async function requestRules(apiUrl, token, path = "", options = {}, signal) {
  const quarter = path.startsWith("/quarter/");
  if (!token && !quarter) return browserRules(path, options);
  const controller = new AbortController();
  const relayAbort = () => controller.abort();
  if (signal?.aborted) relayAbort();
  signal?.addEventListener("abort", relayAbort, { once: true });
  const timeout = window.setTimeout(relayAbort, quarter ? 16000 : 10000);
  try {
    const endpoint = quarter ? `/api/thesis-metrics/${path.slice("/quarter/".length)}` : `/api/thesis-rules${path}`;
    const response = await fetch(apiUrl + endpoint, {
      ...options, signal: controller.signal,
      headers: {
        ...(!quarter && token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.body ? { "Content-Type": "application/json" } : {})
      }
    });
    if (response.status === 204) return null;
    if (response.status === 401) {
      const error = new Error("Your sign-in expired. Sign in again to access your account’s rules.");
      error.status = 401;
      throw error;
    }
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new Error(data?.error || "Thesis Tracker is temporarily unavailable.");
    return data;
  } catch (error) {
    if (controller.signal.aborted && !signal?.aborted) throw new Error("The request timed out. Try again.", { cause: error });
    throw error;
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener("abort", relayAbort);
  }
}

function describeRule(rule, metric, result, checked) {
  const { quarter } = result || {};
  const market = metric.group?.includes("latest quote");
  const reportedQuarter = metric.group?.includes("quarterly");
  const value = quarter?.metrics?.[rule.metric];
  const hasValue = Number.isFinite(value);
  const passes = hasValue && (rule.direction === "atLeast" ? value >= rule.threshold : value <= rule.threshold);
  const status = hasValue ? (passes ? "Meets target" : "Misses target") : checked ? "Data unavailable" : "Checking…";
  const target = `${rule.direction === "atLeast" ? "≥" : "≤"} ${valueLabel(rule.threshold, metric.unit)}`;
  const period = market && quarter?.quoteTimestamp > 0
    ? dayLabel.format(new Date(quarter.quoteTimestamp * 1000))
    : reportedQuarter && quarter?.date ? dateLabel(quarter.date) : metric.group || "—";
  return { quarter, market, reportedQuarter, hasValue, passes, status, target, period,
    formatted: hasValue ? valueLabel(value, metric.unit) : "Unavailable" };
}

function thesisImage(entries) {
  const symbols = [...new Set(entries.map(({ rule }) => rule.symbol))];
  return {
    title: "Thesis Tracker",
    subtitle: `${entries.length} ${entries.length === 1 ? "rule" : "rules"} · Financial targets and latest values`,
    filename: `thesis-tracker-${symbols.join("-")}`, companies: symbols.map((symbol) => ({ symbol })),
    blocks: [
      {
        type: "table", title: "Saved rules", firstWidth: 130,
        columns: ["Ticker", "Metric", "Target", "Latest value", "Status", "Period"],
        rows: entries.map(({ rule, metric, result, checked }) => {
          const record = describeRule(rule, metric, result, checked);
          return [
            { symbol: rule.symbol }, metric.label, record.target, record.formatted,
            { text: record.status, color: record.hasValue ? record.passes ? "#65e4cb" : "#ff91a8" : undefined },
            record.period
          ];
        })
      },
      ...entries.filter(({ rule }) => rule.note?.trim()).map(({ rule, metric }) => ({
        type: "note", title: `${rule.symbol} · ${metric.label}`, text: rule.note
      }))
    ],
    footer: "Quarterly, trailing twelve-month, and quote values as specified by each rule"
  };
}

function RuleCard({ apiUrl, rule, metric, result, checked, busy, onEdit, onRemove }) {
  const { quarter, market, reportedQuarter, hasValue, passes, status, target, formatted } = describeRule(rule, metric, result, checked);
  return <article className="research-card">
    <div className="research-card-heading">
      <h4>{rule.symbol}</h4>
      <b className={hasValue ? (passes ? "gain" : "loss") : "research-muted"}>{status}</b>
    </div>
    <h5>{metric.label} {target}</h5>
    {rule.note && <p className="thesis-note">{rule.note}</p>}
    {quarter && <dl className="research-details">
      <div><dt>{market ? "Latest quote value" : reportedQuarter ? "Reported value" : "Latest value"}</dt>
        <dd>{formatted}</dd></div>
      {reportedQuarter && quarter.date && <>
        <div><dt>Quarter ended</dt><dd>{dateLabel(quarter.date)}</dd></div>
        <div><dt>Filed</dt><dd>{dateLabel(quarter.filed)}</dd></div>
      </>}
      {market && quarter.quoteTimestamp > 0 &&
        <div><dt>Quote date</dt><dd>{dayLabel.format(new Date(quarter.quoteTimestamp * 1000))}</dd></div>}
    </dl>}
    <div className="research-actions">
      <ResearchImage apiUrl={apiUrl} label="Save Rule PNG" disabled={!checked}
        make={() => thesisImage([{ rule, metric, result, checked }])} />
      <button className="research-button" type="button" disabled={busy} aria-label={`Edit ${rule.symbol} rule`} onClick={onEdit}>Edit</button>
      <button className="research-button" type="button" disabled={busy} aria-label={`Remove ${rule.symbol} rule`} onClick={onRemove}>Remove</button>
    </div>
  </article>;
}

function SavedRules({ apiUrl, token, onSignIn }) {
  const [rules, setRules] = useState(null);
  const [rulesError, setRulesError] = useState(null);
  const [readVersion, setReadVersion] = useState(0);
  const [checkVersion, setCheckVersion] = useState(0);
  const [checks, setChecks] = useState({});
  const [catalog, setCatalog] = useState(null);
  const [catalogFailed, setCatalogFailed] = useState(false);
  const [catalogVersion, setCatalogVersion] = useState(0);
  const [form, setForm] = useState(EMPTY_RULE);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [removeId, setRemoveId] = useState("");
  const definitions = catalog || Object.entries(FALLBACK_METRICS).map(([id, descriptor]) =>
    ({ id, ...descriptor, group: "Quarterly metrics" }));
  const metrics = new Map(definitions.map((metric) => [metric.id, metric]));
  const getMetric = (id) => metrics.get(id) || { id, label: id, unit: "" };
  const options = metrics.has(form.metric) ? definitions : [...definitions, { ...getMetric(form.metric), group: "Saved metric" }];
  const grouped = new Map();
  for (const option of options) {
    if (!grouped.has(option.group)) grouped.set(option.group, []);
    grouped.get(option.group).push(option);
  }
  const selected = getMetric(form.metric);
  const byTicker = new Map();
  for (const { symbol, metric } of rules || []) {
    if (!byTicker.has(symbol)) byTicker.set(symbol, new Set());
    byTicker.get(symbol).add(metric);
  }
  const checksKey = JSON.stringify([...byTicker.keys()].sort().map((symbol) => [symbol, [...byTicker.get(symbol)].sort()]));

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort("timeout"), 9000);
    fetch(`${apiUrl}/api/thesis-metric-options`, { signal: controller.signal })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data.metrics?.length) throw new Error("Metric list unavailable.");
        if (!controller.signal.aborted) setCatalog(data.metrics);
      })
      .catch(() => { if (!controller.signal.aborted || controller.signal.reason === "timeout") setCatalogFailed(true); })
      .finally(() => window.clearTimeout(timer));
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [apiUrl, catalogVersion]);

  useEffect(() => {
    const controller = new AbortController();
    requestRules(apiUrl, token, "", {}, controller.signal)
      .then(({ rules: saved }) => { if (!controller.signal.aborted) setRules(saved); })
      .catch((error) => { if (!controller.signal.aborted) setRulesError(error); });
    return () => controller.abort();
  }, [apiUrl, token, readVersion]);

  useEffect(() => {
    const symbols = JSON.parse(checksKey);
    if (!symbols.length) return;
    const controller = new AbortController();
    async function check() {
      for (let index = 0; index < symbols.length; index += 3) {
        const batch = await Promise.all(symbols.slice(index, index + 3).map(async ([symbol, ids]) => {
          try {
            const params = new URLSearchParams({ metrics: ids.join(",") });
            const { quarter } = await requestRules(apiUrl, token, `/quarter/${encodeURIComponent(symbol)}?${params}`, {}, controller.signal);
            return [symbol, { quarter, version: checkVersion, ids }];
          } catch {
            return [symbol, { quarter: null, version: checkVersion, ids }];
          }
        }));
        if (controller.signal.aborted) return;
        setChecks((current) => ({ ...current, ...Object.fromEntries(batch) }));
      }
    }
    check();
    return () => controller.abort();
  }, [apiUrl, token, checkVersion, checksKey]);

  const setField = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));
  async function saveRule(event) {
    event.preventDefault();
    const symbol = form.symbol.trim().toUpperCase();
    const threshold = form.threshold === "" ? NaN : Number(form.threshold);
    if (!/^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(symbol) || !Number.isFinite(threshold)) {
      setMessage("Enter a valid stock ticker and target value.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { rule } = await requestRules(apiUrl, token, form._id ? `/${form._id}` : "", {
        method: form._id ? "PATCH" : "POST",
        body: JSON.stringify({ symbol, metric: form.metric, direction: form.direction, threshold, note: form.note })
      });
      setRules((saved) => form._id ? saved.map((item) => item._id === rule._id ? rule : item) : [...saved, rule]);
      setForm(EMPTY_RULE);
    } catch (error) {
      setMessage(error.message);
      if (error.status === 401) setRulesError(error);
    } finally {
      setBusy(false);
    }
  }

  async function removeRule() {
    setBusy(true);
    setMessage("");
    try {
      await requestRules(apiUrl, token, `/${removeId}`, { method: "DELETE" });
      setRules((saved) => saved.filter((rule) => rule._id !== removeId));
      if (form._id === removeId) setForm(EMPTY_RULE);
      setRemoveId("");
    } catch (error) {
      setMessage(error.message);
      if (error.status === 401) setRulesError(error);
    } finally {
      setBusy(false);
    }
  }

  if (rulesError) return <div className="performance-panel">
    <p role="alert">{rulesError.message}</p>
    <div className="research-actions">
      {rulesError.status === 401 && <button type="button" className="stock-search-button" onClick={onSignIn}>Sign in again</button>}
      <button type="button" className="research-button" onClick={() => {
        setRulesError(null);
        setReadVersion((version) => version + 1);
      }}>Retry</button>
    </div>
  </div>;
  if (!rules) return <p role="status">Loading your thesis rules…</p>;

  const entries = rules.map((rule) => {
    const result = checks[rule.symbol];
    const checked = result?.version === checkVersion && result.ids.includes(rule.metric);
    return { rule, metric: getMetric(rule.metric), result: checked ? result : null, checked };
  });
  return <>
    <section className="performance-panel" aria-labelledby="thesis-rule-form">
      <h3 id="thesis-rule-form">{form._id ? "Edit rule" : "Add a rule"}</h3>
      <form className="research-form thesis-form" onSubmit={saveRule}>
        <label>Stock<input value={form.symbol} onChange={setField("symbol")} placeholder="AAPL" maxLength={12} required /></label>
        <label>Metric<select value={form.metric} onChange={setField("metric")}>
          {[...grouped].map(([group, options]) => <optgroup key={group} label={group}>
            {options.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </optgroup>)}
        </select></label>
        <label>Condition<select value={form.direction} onChange={setField("direction")}>
          <option value="atLeast">At least</option><option value="atMost">At most</option>
        </select></label>
        <label>Target {selected.unit && `(${selected.unit})`}<input type="number" step="any" value={form.threshold}
          onChange={setField("threshold")} min={-1000000} max={1000000} required /></label>
        <label className="thesis-note-input">Thesis note <span>(optional)</span><textarea rows={2} value={form.note}
          onChange={setField("note")} maxLength={240} placeholder="What would this result tell you about the business?" /></label>
        <div className="research-actions">
          <button type="submit" className="stock-search-button" disabled={busy}>Save rule</button>
          {form._id && <button className="research-button" type="button" disabled={busy} onClick={() => setForm(EMPTY_RULE)}>Cancel edit</button>}
        </div>
      </form>
      {message && <p className="performance-notice" role="alert">{message}</p>}
      {catalogFailed && <button type="button" className="research-button" onClick={() => {
        setCatalogFailed(false);
        setCatalogVersion((version) => version + 1);
      }}>Retry loading all metrics</button>}
    </section>
    <div className="research-result-header">
      <h3>Saved rules</h3>
      {rules.length > 0 && <div className="research-actions">
        <ResearchImage apiUrl={apiUrl} label="Save Rules Image" disabled={entries.some(({ checked }) => !checked)}
          make={() => thesisImage(entries)} />
        <button className="research-button" type="button" onClick={() => setCheckVersion((version) => version + 1)}>Refresh metrics</button>
      </div>}
    </div>
    {removeId && <div className="performance-panel research-result-header">
      <p>Remove this {rules.find(({ _id }) => _id === removeId)?.symbol} rule?</p>
      <div className="research-actions">
        <button type="button" className="research-button" disabled={busy} onClick={removeRule}>Remove rule</button>
        <button type="button" className="research-button" disabled={busy} onClick={() => setRemoveId("")}>Keep rule</button>
      </div>
    </div>}
    {!rules.length && <p className="research-muted">Saved rules will show how the latest available values compare with your targets.</p>}
    <div className="thesis-grid">{entries.map(({ rule, metric, result, checked }) => (
      <RuleCard key={rule._id} apiUrl={apiUrl} rule={rule} metric={metric} result={result} checked={checked}
        busy={busy} onEdit={() => {
          setForm({ ...rule, threshold: String(rule.threshold) });
          document.getElementById("thesis-rule-form")?.scrollIntoView({ block: "center" });
        }} onRemove={() => setRemoveId(rule._id)} />
    ))}</div>
  </>;
}

export default function ThesisTracker({ apiUrl, token, onSignIn }) {
  return <section className="performance-lab" aria-labelledby="thesis-title">
    <header className="financial-statement-hero comparison-hero performance-hero">
      <div><h2 id="thesis-title">Thesis Tracker</h2>
        <p>Set the financial targets that matter to your investment thesis and check them against the latest financials and market data.</p>
      </div>
    </header>
    {!token && <div className="research-result-header">
      <p className="research-muted">Guest rules stay in this browser. Sign in to use your account’s rules across devices.</p>
      <button type="button" className="research-button" onClick={onSignIn}>Sign in</button>
    </div>}
    <SavedRules key={token || "guest"} apiUrl={apiUrl} token={token} onSignIn={onSignIn} />
  </section>;
}
