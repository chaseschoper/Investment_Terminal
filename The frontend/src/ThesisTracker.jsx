import { useEffect, useState } from "react";

const METRICS = {
  revenueGrowth: { label: "Year-over-year revenue growth", unit: "%" },
  grossMargin: { label: "Gross margin", unit: "%" },
  operatingMargin: { label: "Operating margin", unit: "%" },
  netMargin: { label: "Net margin", unit: "%" },
  dilutedEps: { label: "Diluted EPS", unit: "USD" }
};
const EMPTY_RULE = { symbol: "", metric: "operatingMargin", direction: "atLeast", threshold: "", note: "" };
const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
const dayLabel = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const valueLabel = (value, unit) => unit === "USD" ? `$${format.format(value)}` : `${format.format(value)}%`;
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
  const timeout = window.setTimeout(relayAbort, 10000);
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

function RuleCard({ rule, result, checked, busy, onEdit, onRemove }) {
  const metric = METRICS[rule.metric];
  const value = result?.quarter?.metrics?.[rule.metric];
  const passes = Number.isFinite(value) && (rule.direction === "atLeast" ? value >= rule.threshold : value <= rule.threshold);
  const status = Number.isFinite(value) ? (passes ? "Meets target" : "Misses target") : checked ? "Data unavailable" : "Checking…";
  return <article className="research-card">
    <div className="research-card-heading">
      <h4>{rule.symbol}</h4>
      <b className={Number.isFinite(value) ? (passes ? "gain" : "loss") : "research-muted"}>{status}</b>
    </div>
    <h5>{metric.label} {rule.direction === "atLeast" ? "≥" : "≤"} {valueLabel(rule.threshold, metric.unit)}</h5>
    {rule.note && <p className="thesis-note">{rule.note}</p>}
    {result?.quarter && <dl className="research-details">
      <div><dt>Reported value</dt><dd>{Number.isFinite(value) ? valueLabel(value, metric.unit) : "Unavailable"}</dd></div>
      <div><dt>Quarter ended</dt><dd>{dateLabel(result.quarter.date)}</dd></div>
      <div><dt>Filed</dt><dd>{dateLabel(result.quarter.filed)}</dd></div>
    </dl>}
    <div className="research-actions">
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
  const [form, setForm] = useState(EMPTY_RULE);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [removeId, setRemoveId] = useState("");
  const symbolList = [...new Set((rules || []).map(({ symbol }) => symbol))].sort().join(",");

  useEffect(() => {
    const controller = new AbortController();
    requestRules(apiUrl, token, "", {}, controller.signal)
      .then(({ rules: saved }) => { if (!controller.signal.aborted) setRules(saved); })
      .catch((error) => { if (!controller.signal.aborted) setRulesError(error); });
    return () => controller.abort();
  }, [apiUrl, token, readVersion]);

  useEffect(() => {
    if (!symbolList) return;
    const controller = new AbortController();
    const symbols = symbolList.split(",");
    async function check() {
      for (let index = 0; index < symbols.length; index += 3) {
        const batch = await Promise.all(symbols.slice(index, index + 3).map(async (symbol) => {
          try {
            const { quarter } = await requestRules(apiUrl, token, `/quarter/${encodeURIComponent(symbol)}`, {}, controller.signal);
            return [symbol, { quarter, version: checkVersion }];
          } catch {
            return [symbol, { quarter: null, version: checkVersion }];
          }
        }));
        if (controller.signal.aborted) return;
        setChecks((current) => ({ ...current, ...Object.fromEntries(batch) }));
      }
    }
    check();
    return () => controller.abort();
  }, [apiUrl, token, checkVersion, symbolList]);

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

  return <>
    <section className="performance-panel" aria-labelledby="thesis-rule-form">
      <h3 id="thesis-rule-form">{form._id ? "Edit rule" : "Add a rule"}</h3>
      <form className="research-form thesis-form" onSubmit={saveRule}>
        <label>Stock<input value={form.symbol} onChange={setField("symbol")} placeholder="AAPL" maxLength={12} required /></label>
        <label>Quarterly metric<select value={form.metric} onChange={setField("metric")}>
          {Object.entries(METRICS).map(([key, { label }]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label>Condition<select value={form.direction} onChange={setField("direction")}>
          <option value="atLeast">At least</option><option value="atMost">At most</option>
        </select></label>
        <label>Target ({METRICS[form.metric].unit})<input type="number" step="any" value={form.threshold}
          onChange={setField("threshold")} min={-1000000} max={1000000} required /></label>
        <label className="thesis-note-input">Thesis note <span>(optional)</span><textarea rows={2} value={form.note}
          onChange={setField("note")} maxLength={240} placeholder="What would this result tell you about the business?" /></label>
        <div className="research-actions">
          <button type="submit" className="stock-search-button" disabled={busy}>Save rule</button>
          {form._id && <button className="research-button" type="button" disabled={busy} onClick={() => setForm(EMPTY_RULE)}>Cancel edit</button>}
        </div>
      </form>
      {message && <p className="performance-notice" role="alert">{message}</p>}
    </section>
    <div className="research-result-header">
      <h3>Saved rules</h3>
      {rules.length > 0 && <button className="research-button" type="button" onClick={() => setCheckVersion((version) => version + 1)}>Check latest quarter</button>}
    </div>
    {removeId && <div className="performance-panel research-result-header">
      <p>Remove this {rules.find(({ _id }) => _id === removeId)?.symbol} rule?</p>
      <div className="research-actions">
        <button type="button" className="research-button" disabled={busy} onClick={removeRule}>Remove rule</button>
        <button type="button" className="research-button" disabled={busy} onClick={() => setRemoveId("")}>Keep rule</button>
      </div>
    </div>}
    {!rules.length && <p className="research-muted">Saved rules will show how the latest reported quarter compares with your targets.</p>}
    <div className="thesis-grid">{rules.map((rule) => {
      const result = checks[rule.symbol];
      return <RuleCard key={rule._id} rule={rule} result={result?.version === checkVersion ? result : null} checked={result?.version === checkVersion}
        busy={busy} onEdit={() => {
          setForm({ ...rule, threshold: String(rule.threshold) });
          document.getElementById("thesis-rule-form")?.scrollIntoView({ block: "center" });
        }} onRemove={() => setRemoveId(rule._id)} />;
    })}</div>
  </>;
}

export default function ThesisTracker({ apiUrl, token, onSignIn }) {
  return <section className="performance-lab" aria-labelledby="thesis-title">
    <header className="financial-statement-hero comparison-hero performance-hero">
      <div><h2 id="thesis-title">Thesis Tracker</h2>
        <p>Set the financial targets that matter to your investment thesis and check them against the latest quarterly results.</p>
      </div>
    </header>
    {!token && <div className="research-result-header">
      <p className="research-muted">Guest rules stay in this browser. Sign in to use your account’s rules across devices.</p>
      <button type="button" className="research-button" onClick={onSignIn}>Sign in</button>
    </div>}
    <SavedRules key={token || "guest"} apiUrl={apiUrl} token={token} onSignIn={onSignIn} />
  </section>;
}
