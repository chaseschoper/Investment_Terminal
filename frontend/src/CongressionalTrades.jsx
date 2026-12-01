import { useEffect, useState } from "react";
import "./PerformanceLab.css";
import "./CongressionalTrades.css";

const PAGE_SIZE = 25;
const DATE_FORMAT = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC"
});

function formatDate(value) {
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(timestamp) ? DATE_FORMAT.format(timestamp) : "—";
}

function tradeCategory(type) {
  const value = String(type || "").trim();
  if (/^(purchase|buy)\b/i.test(value)) return "buy";
  if (/^(sale|sell)\b/i.test(value)) return "sell";
  return "other";
}

export default function CongressionalTrades({ apiUrl }) {
  const [ticker, setTicker] = useState("");
  const [query, setQuery] = useState({ symbol: "", member: "" });
  const [chamber, setChamber] = useState("all");
  const [transaction, setTransaction] = useState("buy");
  const [member, setMember] = useState("");
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [inputError, setInputError] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 16000);
    let active = true;

    async function fetchTrades() {
      try {
        const params = new URLSearchParams();
        if (query.symbol) params.set("symbol", query.symbol);
        if (query.member) params.set("member", query.member);
        const response = await fetch(`${apiUrl}/api/congressional-trades?${params}`, { signal: controller.signal });
        const data = await response.json().catch(() => null);
        if (!response.ok || !Array.isArray(data?.trades)) {
          throw new Error(data?.error || "Congressional disclosures are temporarily unavailable.");
        }
        if (active) setResult({ query, data });
      } catch (error) {
        if (active) {
          setResult({ query, error: error.name === "AbortError"
            ? "The request timed out. Try again."
            : error.message });
        }
      } finally {
        window.clearTimeout(timer);
      }
    }
    fetchTrades();

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [apiUrl, query]);

  function submitSearch(event) {
    event.preventDefault();
    const symbol = ticker.trim().toUpperCase();
    if (symbol && !/^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(symbol)) {
      setInputError("Enter a valid ticker.");
      return;
    }
    setInputError("");
    setTicker(symbol);
    setVisible(PAGE_SIZE);
    setQuery({ symbol, member: member.trim() });
  }

  const loaded = result?.query === query ? result : null;
  const trades = (loaded?.data?.trades || []).filter((row) =>
    (chamber === "all" || row.chamber === chamber) &&
    (transaction === "all" || tradeCategory(row.type) === transaction)
  );
  const title = [query.member, query.symbol].filter(Boolean).join(" · ");

  return (
    <section className="performance-lab congressional-trades" aria-labelledby="congressional-trades-title">
      <header className="financial-statement-hero comparison-hero performance-hero">
        <div>
          <span className="home-feature-label">Public financial disclosures</span>
          <h2 id="congressional-trades-title">Congressional Trades</h2>
          <p>Explore investments disclosed by U.S. House and Senate members, and see when each trade was made public.</p>
        </div>
      </header>

      <section className="performance-panel congressional-panel" aria-labelledby="congressional-feed-title">
        <div className="performance-toolbar">
          <h3 id="congressional-feed-title">{title ? `${title} disclosures` : "Latest disclosures"}</h3>
          {loaded?.data && <span>{trades.length} matching {trades.length === 1 ? "trade" : "trades"}</span>}
        </div>

        <form className="congressional-filters" onSubmit={submitSearch}>
          <label className="screener-filter">
            <span>Ticker</span>
            <input value={ticker} maxLength={12} onChange={(event) => setTicker(event.target.value)}
              placeholder="All tickers" autoComplete="off" />
          </label>
          <label className="screener-filter">
            <span>Member</span>
            <input value={member} maxLength={100} onChange={(event) => setMember(event.target.value)}
              placeholder="Search by name" autoComplete="off" />
          </label>
          <label className="screener-filter">
            <span>Chamber</span>
            <select value={chamber} onChange={(event) => { setChamber(event.target.value); setVisible(PAGE_SIZE); }}>
              <option value="all">House and Senate</option>
              <option value="House">House</option>
              <option value="Senate">Senate</option>
            </select>
          </label>
          <label className="screener-filter">
            <span>Transaction</span>
            <select value={transaction} onChange={(event) => { setTransaction(event.target.value); setVisible(PAGE_SIZE); }}>
              <option value="buy">Buys</option>
              <option value="sell">Sells</option>
              <option value="all">All transactions</option>
            </select>
          </label>
          <button className="stock-search-button" type="submit">Search disclosures</button>
        </form>
        {inputError && <p className="performance-notice" role="alert">{inputError}</p>}
        {!loaded && <p className="performance-notice" role="status">Loading congressional disclosures…</p>}
        {loaded?.error && (
          <div className="congressional-error" role="status">
            <p>{loaded.error}</p>
            <button type="button" className="stock-search-button" onClick={() => setQuery({ ...query })}>Try again</button>
          </div>
        )}
        {!!loaded?.data?.unavailable?.length && (
          <p className="performance-notice" role="status">{loaded.data.unavailable.join(" and ")} disclosures are temporarily unavailable.</p>
        )}
        {loaded?.data?.surnameFallback && (
          <p className="performance-notice" role="status">
            Showing matches for the surname “{loaded.data.surnameFallback}”. Check the member name in each result.
          </p>
        )}
        {loaded?.data && !trades.length && (
          <p className="performance-notice" role="status">No available disclosures match this search and filters.</p>
        )}

        {trades.length > 0 && (
          <>
            <div className="performance-table-wrap" role="region" aria-label="Congressional trades table" tabIndex={0}>
              <table>
                <thead><tr>
                  <th scope="col">Asset</th><th scope="col">Member</th><th scope="col">Transaction</th>
                  <th scope="col">Reported amount</th><th scope="col">Owner</th><th scope="col">Trade date</th>
                  <th scope="col">Disclosed</th><th scope="col">Filing</th>
                </tr></thead>
                <tbody>
                  {trades.slice(0, visible).map((row, index) => {
                    const category = tradeCategory(row.type);
                    return (
                      <tr key={`${row.chamber}-${row.symbol}-${row.disclosureDate}-${index}`}>
                        <th scope="row">{row.symbol || row.asset || "—"}
                          {row.symbol && row.asset && <small>{row.asset}</small>}
                          {row.assetType && <small>{row.assetType}</small>}
                        </th>
                        <td>{row.member || "—"}<small>{row.chamber}{row.district ? ` · ${row.district}` : ""}</small></td>
                        <td className={category === "buy" ? "gain" : category === "sell" ? "loss" : ""}>{row.type || "—"}</td>
                        <td>{row.amount || "—"}</td><td>{row.owner || "—"}</td>
                        <td>{formatDate(row.transactionDate)}</td><td>{formatDate(row.disclosureDate)}</td>
                        <td>{row.link ? <a href={row.link} target="_blank" rel="noreferrer"
                          aria-label={`View original filing for ${row.member || row.chamber}`}>View filing <span className="external-arrow" aria-hidden="true" /></a> : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {visible < trades.length && <button type="button" className="stock-search-button congressional-more"
              onClick={() => setVisible((count) => count + PAGE_SIZE)}>Show more</button>}
          </>
        )}

        <p>Sorted by disclosure date. Reported amounts are ranges, and filings may appear weeks after a trade. Source: Financial Modeling Prep.</p>
      </section>
    </section>
  );
}
