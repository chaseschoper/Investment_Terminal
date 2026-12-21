import { useEffect, useState } from "react";
import { GUIDANCE } from "./guidanceData";

const formatDate = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const formatRevenue = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 3 });
const dollars = (number) => "$" + formatRevenue.format(number) + "B";
const range = (low, high) => `${dollars(low)} – ${dollars(high)}`;
const dateLabel = (date) => formatDate.format(new Date(date + "T00:00:00Z"));
const outcome = (actual, low, high) => actual > high ? "Above range" : actual < low ? "Below range" : "Within range";

function GuidancePeriod({ period, forecasts, actual, automated }) {
  const [, low, high] = forecasts[0];
  const [, finalLow, finalHigh] = forecasts.at(-1);
  const baseline = actual ? outcome(actual[1], low, high) : "Result pending";
  const final = actual ? outcome(actual[1], finalLow, finalHigh) : "";
  return <article className="research-card guidance-period">
    <div className="research-card-heading">
      <h4>{period}</h4>
      <span className={final === "Above range" ? "gain" : final === "Below range" ? "loss" : "research-muted"}>
        {final || baseline}
      </span>
    </div>
    <dl className="research-details">
      <div><dt>{automated ? "First guidance found" : "Original guidance"}</dt><dd>{range(low, high)}</dd></div>
      {forecasts.length > 1 && <div><dt>Latest guidance</dt><dd>{range(finalLow, finalHigh)}</dd></div>}
      <div><dt>Reported revenue</dt><dd>{actual ? dollars(actual[1]) : "Pending"}</dd></div>
      {actual && forecasts.length > 1 && <div><dt>{automated ? "Against first range found" : "Against original"}</dt><dd>{baseline}</dd></div>}
    </dl>
    <details className="research-method">
      <summary>{forecasts.length > 1 ? "Revision history and sources" : "Release sources"}</summary>
      <ol className="guidance-timeline">
        {forecasts.map(([date, lower, upper, url], index) => <li key={date}>
          <span>{dateLabel(date)} · {index ? "Revision" : automated ? "First found" : "Original"}</span>
          <a href={url} target="_blank" rel="noopener noreferrer">{range(lower, upper)}</a>
        </li>)}
        {actual && <li>
          <span>{dateLabel(actual[0])} · Reported</span>
          {actual[2] ? <a href={actual[2]} target="_blank" rel="noopener noreferrer">{dollars(actual[1])}</a> : <span>{dollars(actual[1])} · FMP</span>}
        </li>}
      </ol>
    </details>
  </article>;
}

const emptyMessages = {
  "no-filer": "This ticker could not be matched to an SEC filer.",
  "no-releases": "No recent earnings releases were found in the company’s 8-K filings.",
  "no-guidance": "No comparable revenue guidance ranges were found in the recent filings.",
  "partial-sources": "Some earnings releases could not be read. No comparable ranges were found in the releases that were available.",
  busy: "The filing search is busy. You can view reported revenue below or try the search again.",
  "currency-unverified": "Revenue guidance was found, but the reporting currency could not be verified as USD.",
  "source-unavailable": "The filings were found, but their earnings exhibits could not be read. Try again later."
};

export default function GuidanceScorecard({ apiUrl }) {
  const [input, setInput] = useState("NVDA");
  const [request, setRequest] = useState({ symbol: "NVDA", lookup: false });
  const [response, setResponse] = useState(null);
  const [validation, setValidation] = useState("");
  const { symbol } = request;

  useEffect(() => {
    if (!request.lookup) return;
    const controller = new AbortController();
    let active = true;
    const timer = window.setTimeout(() => controller.abort(), 25000);
    fetch(`${apiUrl}/api/guidance-scorecard/${encodeURIComponent(request.symbol)}`, { signal: controller.signal })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Guidance lookup failed.");
        if (active) setResponse({ request, data });
      })
      .catch((error) => {
        if (active) setResponse({ request, error: controller.signal.aborted ? "The filing search timed out. Try again." : error.message });
      })
      .finally(() => window.clearTimeout(timer));
    return () => { active = false; window.clearTimeout(timer); controller.abort(); };
  }, [apiUrl, request]);

  function search(value) {
    const clean = value.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(clean)) {
      setValidation("Enter a valid stock ticker.");
      return;
    }
    setInput(clean);
    setValidation("");
    setRequest({ symbol: clean, lookup: true });
  }

  const current = response?.request === request ? response : null;
  const data = current?.data;
  const curated = GUIDANCE[symbol];
  const company = curated?.company || data?.company || symbol;
  const verified = curated?.periods || [];
  const automatic = (data?.periods || [])
    .filter((period) => !verified.some((entry) => entry.period === period.period))
    .map((period) => ({ ...period, automated: true }));
  const periods = [...verified, ...automatic]
    .sort((a, b) => b.forecasts.at(-1)[0].localeCompare(a.forecasts.at(-1)[0]));
  const resolved = periods.filter(({ actual }) => actual);
  const above = resolved.filter(({ actual, forecasts }) => actual[1] > forecasts.at(-1)[2]).length;
  const within = resolved.filter(({ actual, forecasts }) => outcome(actual[1], ...forecasts.at(-1).slice(1, 3)) === "Within range").length;
  return <section className="performance-lab" aria-labelledby="guidance-title">
    <header className="financial-statement-hero comparison-hero performance-hero">
      <div><h2 id="guidance-title">Guidance Scorecard</h2>
        <p>Compare management’s revenue outlook and revisions with what the company reported.</p>
      </div>
    </header>
    <section className="performance-panel" aria-labelledby="guidance-company">
      <form className="research-form guidance-search" onSubmit={(event) => { event.preventDefault(); search(input); }}>
        <label>Stock ticker<input value={input} maxLength={12} required placeholder="PLTR, AMZN, SNOW" autoComplete="off"
          onChange={(event) => setInput(event.target.value)} /></label>
        <button type="submit" className="stock-search-button">Find guidance</button>
      </form>
      {validation && <p className="performance-notice" role="alert">{validation}</p>}
      <div className="research-result-header guidance-header">
        <div><h3 id="guidance-company">{company}</h3><p>Revenue guidance from company releases · USD</p></div>
        <div className="research-actions" role="group" aria-label="Popular tickers">
          {Object.keys(GUIDANCE).map((ticker) => <button className="research-button" key={ticker} type="button"
            aria-pressed={ticker === symbol} onClick={() => search(ticker)}>{ticker}</button>)}
        </div>
      </div>
      {request.lookup && !current && <p role="status">Checking recent SEC earnings releases for {symbol}…</p>}
      {current?.error && <p role="alert" className="performance-notice">{current.error}</p>}
      {data && (!periods.length || data.status === "busy" || data.status === "source-unavailable") &&
        <p role="status">{emptyMessages[data.status] || "No comparable revenue ranges are available."}</p>}
      {data?.partial && data.status === "available" &&
        <p className="research-muted">Some release documents were unavailable. The scorecard shows the ranges found in the documents that loaded.</p>}
      {periods.length > 0 && <>
        <dl className="guidance-counts" aria-label="Reported periods versus latest guidance">
          <div><dt>Above latest range</dt><dd className="gain">{above}</dd></div>
          <div><dt>Within latest range</dt><dd>{within}</dd></div>
          <div><dt>Below latest range</dt><dd className="loss">{resolved.length - above - within}</dd></div>
        </dl>
        <div className="guidance-grid">{periods.map((item) => <GuidancePeriod key={item.period} {...item} />)}</div>
      </>}
      {data?.actuals?.length > 0 && <div className="guidance-actuals">
        <h4>Reported quarterly revenue</h4>
        <div className="performance-table-wrap">
          <table>
            <thead><tr><th scope="col">Fiscal quarter</th><th scope="col">Quarter ended</th><th scope="col">Reported revenue</th></tr></thead>
            <tbody>{data.actuals.map(({ period, date, currency, revenue }) => <tr key={date}>
              <th scope="row">{period}</th><td>{dateLabel(date)}</td><td>{currency} {formatRevenue.format(revenue)}B</td>
            </tr>)}</tbody>
          </table>
        </div>
        <p className="research-muted">Source: FMP financial statements.</p>
      </div>}
      {data?.releases?.length > 0 && <details className="research-method">
        <summary>Recent SEC source documents</summary>
        <ul className="guidance-timeline">{data.releases.map(({ date, url }) =>
          <li key={url}><a href={url} target="_blank" rel="noopener noreferrer">{dateLabel(date)} · SEC document</a></li>
        )}</ul>
      </details>}
    </section>
  </section>;
}
