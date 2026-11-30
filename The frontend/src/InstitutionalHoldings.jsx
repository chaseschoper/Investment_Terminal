import { useEffect, useRef, useState } from "react";
import "./PerformanceLab.css";
import "./InstitutionalHoldings.css";

const FEATURED = [
  { cik: "0001067983", name: "Berkshire Hathaway", detail: "Warren Buffett" },
  { cik: "0001336528", name: "Pershing Square", detail: "Bill Ackman" },
  { cik: "0001649339", name: "Scion Asset Management", detail: "Michael Burry" },
  { cik: "0001536411", name: "Duquesne Family Office", detail: "Stanley Druckenmiller" },
  { cik: "0001656456", name: "Appaloosa", detail: "David Tepper" },
  { cik: "0001697748", name: "ARK Investment Management", detail: "Cathie Wood" },
  { cik: "0001350694", name: "Bridgewater Associates", detail: "Investment manager" },
  { cik: "0001166559", name: "Gates Foundation Trust", detail: "Foundation" },
  { cik: "0001037389", name: "Renaissance Technologies", detail: "Investment manager" },
  { cik: "0002012383", name: "BlackRock", detail: "Asset manager" },
  { cik: "0002100119", name: "Vanguard Capital Management", detail: "Asset manager" }
];
const FILTERS = ["All", "New", "Increased", "Reduced", "Exited", "Unchanged"];
const PAGE_SIZE = 35;
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2
});
const fullDollars = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 0
});
const number = new Intl.NumberFormat("en-US");
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const showDate = (value) => date.format(new Date(value + "T00:00:00Z"));
const quarterLabel = (value) => `Q${Number(value.slice(5, 7)) / 3} ${value.slice(0, 4)}`;
const matches = (value, term) => value.toLowerCase().includes(term);

async function apiRequest(url, signal) {
  const response = await fetch(url, { signal });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || "SEC data is temporarily unavailable.");
  return data;
}

function useSecRequest(url, request) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 26000);
    let active = true;
    apiRequest(url, controller.signal).then((data) => {
      if (active) setResult({ request, data });
    }).catch((error) => {
      if (!active) return;
      const message = controller.signal.aborted ? "The SEC request timed out. Try again."
        : error instanceof TypeError ? "MrktRally could not reach the filings service. Try again shortly." : error.message;
      setResult({ request, error: message });
    }).finally(() => window.clearTimeout(timer));
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [url, request]);
  return result?.request === request ? result : null;
}

function FilingLinks({ sources, label }) {
  return sources.length > 0 && <div className="institutional-filing-links">
    <span>{label}</span>
    {sources.map((source) => <a key={source.url} href={source.url} target="_blank" rel="noreferrer">
      {source.form} · {showDate(source.filed)} <span className="external-arrow" aria-hidden="true" />
    </a>)}
  </div>;
}

function HoldingsTable({ data }) {
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [sort, setSort] = useState("value");
  const term = search.trim().toLowerCase();
  const holdings = data.holdings.filter((row) =>
    [row.issuer, row.cusip, row.securityClass, row.option].some((value) => matches(value, term))
  );
  const counts = holdings.reduce((result, row) => {
    if (row.change) result[row.change] = (result[row.change] || 0) + 1;
    return result;
  }, {});
  const filtered = holdings.filter((row) => filter === "All" || row.change === filter);
  if (sort === "issuer") filtered.sort((a, b) => a.issuer.localeCompare(b.issuer));
  const leaders = data.holdings.filter((row) => row.value > 0).slice(0, 5);
  return <>
    {leaders.length > 0 && <section className="performance-panel institutional-weights" aria-labelledby="top-positions">
      <h3 id="top-positions">Largest disclosed positions</h3>
      <ol>
        {leaders.map((row) => <li key={row.key}>
          <span>{row.issuer}{row.option ? ` · ${row.option}` : ""}</span>
          <meter min={0} max={1} value={row.value / data.total} aria-label={`${row.issuer} share of reported value`} />
          <strong>{percent.format(row.value / data.total)}</strong>
        </li>)}
      </ol>
    </section>}
    <section className="performance-panel institutional-table" aria-labelledby="position-list">
      <div className="performance-toolbar">
        <h3 id="position-list">Holdings and changes</h3>
        <span>{number.format(filtered.length)} matching positions</span>
      </div>
      <div className="institutional-controls">
        <label className="screener-filter"><span>Find a holding</span>
          <input value={search} placeholder="Issuer or CUSIP" onChange={(event) => {
            setSearch(event.target.value);
            setVisible(PAGE_SIZE);
          }} />
        </label>
        <label className="screener-filter"><span>Sort by</span>
          <select value={sort} onChange={(event) => { setSort(event.target.value); setVisible(PAGE_SIZE); }}>
            <option value="value">Reported value</option>
            <option value="issuer">Issuer A–Z</option>
          </select>
        </label>
      </div>
      {data.compared && <div className="performance-toolbar institutional-filters" role="group" aria-label="Position changes">
        {FILTERS.map((label) => <button key={label} type="button" aria-pressed={filter === label} onClick={() => {
          setFilter(label);
          setVisible(PAGE_SIZE);
        }}>{label} · {number.format(label === "All" ? holdings.length : counts[label] || 0)}</button>)}
      </div>}
      {filtered.length ? <div className="performance-table-wrap" tabIndex={0} role="region" aria-label="Reported holdings table">
        <table>
          <thead><tr>
            <th scope="col">Issuer</th><th scope="col">Reported quantity</th>
            {data.compared && <th scope="col">Quarterly change</th>}
            <th scope="col">Reported value</th><th scope="col">Weight</th>
          </tr></thead>
          <tbody>{filtered.slice(0, visible).map((row) => <tr key={row.key}>
            <th scope="row">{row.issuer}
              <small>{[row.securityClass, row.option, row.cusip].filter(Boolean).join(" · ")}</small>
            </th>
            <td>{number.format(row.quantity)} <small>{row.amountType === "PRN" ? "Principal amount" : "Shares"}</small></td>
            {data.compared && <td className={row.delta > 0 ? "gain" : row.delta < 0 ? "loss" : ""}>
              {row.change}
              <small title={`Prior reported quantity ${number.format(row.priorQuantity)}`}>
                {row.delta > 0 ? "+" : ""}{number.format(row.delta)}
                {row.priorQuantity > 0 ? ` · ${percent.format(row.delta / row.priorQuantity)}` : ""}
              </small>
            </td>}
            <td title={fullDollars.format(row.value)}>{dollars.format(row.value)}</td>
            <td>{data.total > 0 ? percent.format(row.value / data.total) : "—"}</td>
          </tr>)}</tbody>
        </table>
      </div> : <p role="status">No positions match these filters.</p>}
      {visible < filtered.length && <button type="button" className="stock-search-button institutional-more"
        onClick={() => setVisible((old) => old + PAGE_SIZE)}>Show more</button>}
      <p>Quarterly quantity changes can reflect trades, splits, transfers, or reporting changes. Option entries report underlying shares and values.</p>
    </section>
  </>;
}

export default function InstitutionalHoldings({ apiUrl }) {
  const reportRef = useRef(null);
  const [selection, setSelection] = useState({ cik: FEATURED[0].cik, quarter: "" });
  const [query, setQuery] = useState(null);
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState("");
  const manager = useSecRequest(
    `${apiUrl}/api/institutional-holdings/${selection.cik}${selection.quarter ? `?quarter=${selection.quarter}` : ""}`, selection
  );
  const search = useSecRequest(query ? `${apiUrl}/api/institutional-holdings/search?q=${encodeURIComponent(query.term)}` : "", query);
  const data = manager?.data;
  const quarters = data?.quarters ?? selection.quarters ?? [];

  function openManager(cik) {
    setSelection({ cik, quarter: "" });
    reportRef.current?.scrollIntoView({ block: "start" });
  }

  function submitSearch(event) {
    event.preventDefault();
    const term = input.trim().toLowerCase();
    if (!term) return;
    if (/^\d{1,10}$/.test(term)) {
      setQuery(null);
      setInputError("");
      openManager(term.padStart(10, "0"));
      return;
    }
    if (term.length < 2) {
      setInputError("Enter at least two characters or an SEC CIK.");
      return;
    }
    setInputError("");
    const featured = FEATURED.filter((item) => matches(`${item.name} ${item.detail}`, term));
    setQuery({ term, featured });
  }

  const searchResults = query ? [...new Map([
    ...query.featured, ...(search?.data?.managers || [])
  ].map((item) => [item.cik, item])).values()] : [];

  return <section className="performance-lab institutional-holdings" aria-labelledby="institutional-title">
    <header className="financial-statement-hero comparison-hero performance-hero">
      <div>
        <span className="home-feature-label">SEC Form 13F</span>
        <h2 id="institutional-title">Institutional Holdings</h2>
        <p>Explore portfolios disclosed by prominent investors and institutions. See what appeared, grew, shrank, or disappeared between quarterly filings.</p>
      </div>
    </header>
    <section className="performance-panel" aria-labelledby="institutional-directory">
      <h3 id="institutional-directory">Find a manager</h3>
      <form className="institutional-controls" onSubmit={submitSearch}>
        <label className="screener-filter"><span>Name or SEC CIK</span>
          <input value={input} onChange={(event) => setInput(event.target.value)}
            placeholder="Warren Buffett, BlackRock, or a CIK" maxLength={100} />
        </label>
        <button type="submit" className="stock-search-button">Search filers</button>
      </form>
      {inputError && <p role="alert">{inputError}</p>}
      {query && <div className="institutional-search-results">
        {!search && <p role="status">Searching SEC filers…</p>}
        {search?.error && <p role="status">{search.error}</p>}
        {search?.data && searchResults.length === 0 && <p role="status">No filers found for “{query.term}”. Try the firm’s legal name or CIK.</p>}
        {searchResults.length > 0 && <ul>{searchResults.map(({ cik, name }) => <li key={cik}>
          <button type="button" onClick={() => openManager(cik)} aria-pressed={selection.cik === cik}>
            <strong>{name}</strong><small>CIK {cik}</small>
          </button>
        </li>)}</ul>}
      </div>}
      <details className="institutional-featured" open={!query}>
        <summary>Featured managers</summary>
        <div>{FEATURED.map(({ cik, name, detail }) => <button key={cik} type="button" aria-pressed={selection.cik === cik}
          onClick={() => openManager(cik)}><strong>{name}</strong><small>{detail}</small></button>)}</div>
      </details>
    </section>
    <section className="performance-panel institutional-report" ref={reportRef} aria-labelledby="filing-heading">
      <div className="performance-toolbar">
        <h3 id="filing-heading">{data?.name || FEATURED.find(({ cik }) => cik === selection.cik)?.name || `CIK ${selection.cik}`}</h3>
        {quarters.length > 0 && <label className="screener-filter institutional-quarter"><span>Reporting quarter</span>
          <select value={selection.quarter || quarters[0]} onChange={(event) =>
            setSelection({ cik: selection.cik, quarter: event.target.value, quarters })}>
            {quarters.map((quarter) => <option value={quarter} key={quarter}>{quarterLabel(quarter)} · {showDate(quarter)}</option>)}
          </select>
        </label>}
      </div>
      {!manager && <p className="performance-notice" role="status">Loading this manager’s SEC filings…</p>}
      {manager?.error && <div className="performance-toolbar">
        <p className="performance-notice" role="status">{manager.error}</p>
        <button type="button" onClick={() => setSelection({ ...selection })}>Try again</button>
      </div>}
      {data && !data.quarter && <p role="status">No recent public 13F holdings report was found for this filer.</p>}
      {data?.notice && (!data.quarter || data.notice.quarter >= data.quarter) && <FilingLinks
        sources={[data.notice]} label={`Latest 13F notice · ${quarterLabel(data.notice.quarter)}`} />}
      {data?.quarter && <>
        <dl className="institutional-summary">
          <div><dt>Quarter ended</dt><dd>{showDate(data.quarter)}</dd></div>
          <div><dt>Disclosed value</dt><dd title={fullDollars.format(data.total)}>{dollars.format(data.total)}</dd></div>
          <div><dt>Disclosed positions</dt><dd>{number.format(data.positions)}</dd></div>
          <div><dt>Compared with</dt><dd>{data.compared ? quarterLabel(data.priorQuarter) : "—"}</dd></div>
        </dl>
        <FilingLinks sources={data.sources} label="Current filings" />
        <FilingLinks sources={data.priorSources} label="Comparison filings" />
        {!data.compared && <p>{data.priorUnavailable
          ? "The prior quarter’s filing is temporarily unavailable. Try reloading to compare changes."
          : "No holdings report is available for the immediately preceding quarter."}</p>}
        {data.confidential && <p>A filing indicates confidential holdings were omitted.</p>}
        {data.combination && <p>A combination report indicates some holdings are reported by other managers.</p>}
      </>}
      <p>13Fs cover certain securities held at quarter-end and can be filed weeks later. They provide a partial view of each portfolio.</p>
    </section>
    {data?.quarter && <HoldingsTable key={`${data.cik}:${data.quarter}`} data={data} />}
  </section>;
}
