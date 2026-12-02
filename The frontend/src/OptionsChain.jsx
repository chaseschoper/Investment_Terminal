import { Fragment, useEffect, useState } from "react";
import "./PerformanceLab.css";
import "./OptionsChain.css";

const SAMPLE = "SAMPLE";
const NY_DATE = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
const EXPIRATION_DATE = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC"
});
const QUOTE_TIME = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York"
});
const PRICE = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const COUNT = new Intl.NumberFormat("en-US");
const GREEK = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
const display = (formatter, value) => Number.isFinite(value) ? formatter.format(value) : "—";
const iv = (value) => Number.isFinite(value) ? PRICE.format(value * 100) + "%" : "—";
const dayMs = 86400000;

const QUOTES = [
  ["quote", "Bid / Ask"], ["last", "Last"], ["volume", "Vol"], ["openInterest", "OI"], ["iv", "IV"]
];
const GREEKS = [
  ["iv", "IV"], ["delta", "Delta"], ["gamma", "Gamma"], ["theta", "Theta"], ["vega", "Vega"]
];

function sampleChain(selected) {
  const today = NY_DATE.format(new Date());
  const origin = Date.parse(today + "T12:00:00Z");
  const expirations = [4, 11, 32].map((days) => new Date(origin + days * dayMs).toISOString().slice(0, 10));
  const expiration = expirations.includes(selected) ? selected : expirations[0];
  const term = expirations.indexOf(expiration) + 1;
  const price = 101.25;
  const contracts = Array.from({ length: 23 }, (_, i) => 72.5 + i * 2.5).flatMap((strike, i) =>
    ["call", "put"].map((side) => {
      const distance = (price - strike) * (side === "call" ? 1 : -1);
      const premium = Math.max(0.05, Math.max(0, distance) + (2.2 + term) * Math.exp(-Math.abs(distance) / 9));
      const sign = side === "call" ? 1 : -1;
      return {
        code: `sample-${side}-${strike}`, side, strike, bid: premium - 0.04, ask: premium + 0.04, last: premium,
        volume: Math.round(2800 / (1 + Math.abs(distance)) + (i * 17 % 127)),
        openInterest: Math.round(11400 / (1 + Math.abs(distance)) + (i * 61 % 420)),
        iv: 0.26 + Math.abs(distance) * 0.003, delta: sign / (1 + Math.exp(-distance / 5)),
        gamma: 0.043 * Math.exp(-Math.abs(distance) / 7), theta: -0.16 / term, vega: 0.09 * term
      };
    })
  );
  return { symbol: SAMPLE, expiration, expirations, contracts, underlying: { price }, sample: true };
}

function groupStrikes(contracts) {
  const grouped = new Map();
  for (const contract of contracts) {
    const row = grouped.get(contract.strike) || { strike: contract.strike };
    const existing = row[contract.side];
    if (!existing || (contract.openInterest ?? -1) > (existing.openInterest ?? -1)) row[contract.side] = contract;
    grouped.set(contract.strike, row);
  }
  return [...grouped.values()].sort((a, b) => a.strike - b.strike);
}

function ContractCells({ contract, columns, side, inMoney, largestOi }) {
  return columns.map(([key]) => {
    let value = "—";
    if (contract) {
      if (key === "quote") value = <>{display(PRICE, contract.bid)} <span className="options-quote-divider">/</span> {display(PRICE, contract.ask)}</>;
      else if (key === "iv") value = iv(contract.iv);
      else if (key === "last") value = display(PRICE, contract.last);
      else if (key === "volume" || key === "openInterest") value = display(COUNT, contract[key]);
      else value = display(GREEK, contract[key]);
    }
    return <td key={key} className={`options-${side}-cell${inMoney ? " options-in-money" : ""}`}
      title={contract?.asOf ? `${contract.code} · ${QUOTE_TIME.format(new Date(contract.asOf))} ET` : undefined}>
      {value}
      {key === "openInterest" && largestOi > 0 && contract?.openInterest > 0 && <span aria-hidden="true" className="options-oi-meter">
        <span style={{ width: `${100 * contract.openInterest / largestOi}%` }} />
      </span>}
    </td>;
  });
}

function ChainTable({ chain, sides, view, width }) {
  const rows = groupStrikes(chain.contracts);
  const spot = chain.underlying?.price;
  const nearest = rows.reduce((best, row, i) => Math.abs(row.strike - spot) < Math.abs(rows[best].strike - spot) ? i : best, 0);
  const shown = width && Number.isFinite(spot) ? rows.slice(Math.max(0, nearest - width), nearest + width + 1) : rows;
  const calls = sides !== "puts";
  const puts = sides !== "calls";
  const columns = view === "greeks" ? GREEKS : QUOTES;
  const callColumns = [...columns].reverse();
  const largestOi = shown.reduce((max, row) => Math.max(max, calls ? row.call?.openInterest ?? 0 : 0, puts ? row.put?.openInterest ?? 0 : 0), 0);
  const strikeCount = columns.length * (Number(calls) + Number(puts)) + 1;
  const marker = Number.isFinite(spot) ? shown.findIndex((row) => row.strike >= spot) : -1;
  const spotRow = <tr className="options-spot-row"><td colSpan={strikeCount}>
    <span>{chain.symbol} <strong>{PRICE.format(spot)}</strong></span>
  </td></tr>;

  if (rows.length === 0) return <p role="status">No contracts are available for this expiration.</p>;
  return <div className="performance-table-wrap options-table-wrap" role="region" aria-label={`${chain.symbol} options chain`} tabIndex={0}>
    <table>
      <caption className="options-visually-hidden">{chain.symbol} options expiring {chain.expiration}</caption>
      <colgroup span={calls ? callColumns.length : 1} className={calls ? "options-call-columns" : "options-strike-columns"} />
      {calls && <colgroup span={1} className="options-strike-columns" />}
      {puts && <colgroup span={columns.length} className="options-put-columns" />}
      <thead>
        <tr className="options-side-row">
          {calls && <th colSpan={columns.length} scope="colgroup" className="options-call-label">Calls</th>}
          <th scope="col" rowSpan={2} className="options-strike">Strike</th>
          {puts && <th colSpan={columns.length} scope="colgroup" className="options-put-label">Puts</th>}
        </tr>
        <tr>
          {calls && callColumns.map(([key, label]) => <th key={key} scope="col">{label}</th>)}
          {puts && columns.map(([key, label]) => <th key={key} scope="col">{label}</th>)}
        </tr>
      </thead>
      <tbody>
        {shown.map((row, i) => <Fragment key={row.strike}>
          {i === marker && spotRow}
          <tr>
            {calls && <ContractCells contract={row.call} columns={callColumns} side="call" inMoney={row.strike < spot} largestOi={largestOi} />}
            <th scope="row" className="options-strike">{PRICE.format(row.strike)}</th>
            {puts && <ContractCells contract={row.put} columns={columns} side="put" inMoney={row.strike > spot} largestOi={largestOi} />}
          </tr>
        </Fragment>)}
        {Number.isFinite(spot) && marker < 0 && spotRow}
      </tbody>
    </table>
  </div>;
}

export default function OptionsChain({ apiUrl }) {
  const [input, setInput] = useState("");
  const [request, setRequest] = useState({ symbol: SAMPLE, expiration: "" });
  const [response, setResponse] = useState(null);
  const [validation, setValidation] = useState("");
  const [sides, setSides] = useState("both");
  const [width, setWidth] = useState(6);
  const [view, setView] = useState("quotes");
  const localSample = request.symbol === SAMPLE;
  const result = response?.request === request ? response : null;
  const chain = localSample ? sampleChain(request.expiration) : result?.data;
  const expirations = chain?.expirations ?? request.expirations ?? [];
  const selectedExpiration = chain?.expiration ?? request.expiration;
  const isLoading = !localSample && !result;
  const underlying = chain?.underlying;
  const days = selectedExpiration ? Math.round(
    (Date.parse(selectedExpiration + "T12:00:00Z") - Date.parse(NY_DATE.format(new Date()) + "T12:00:00Z")) / dayMs
  ) : null;

  useEffect(() => {
    if (request.symbol === SAMPLE) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 14500);
    let active = true;
    const params = request.expiration ? "?" + new URLSearchParams({ expiration: request.expiration }) : "";
    async function loadChain() {
      try {
        const res = await fetch(`${apiUrl}/api/options-chain/${encodeURIComponent(request.symbol)}${params}`, {
          signal: controller.signal
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !Array.isArray(data?.contracts)) {
          throw new Error(data?.error || "Options quotes are temporarily unavailable.");
        }
        if (active) setResponse({ request, data });
      } catch (error) {
        if (active) setResponse({ request, error: controller.signal.aborted
          ? "The request timed out. Try loading the chain again." : error.message });
      } finally {
        window.clearTimeout(timer);
      }
    }
    loadChain();
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [apiUrl, request]);

  function submit(event) {
    event.preventDefault();
    const symbol = input.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9.-]{0,11}$/.test(symbol) || symbol === SAMPLE) {
      setValidation("Enter a U.S. stock or ETF ticker.");
      return;
    }
    setValidation("");
    setInput(symbol);
    setRequest({ symbol, expiration: "" });
  }

  return <section className="performance-lab options-chain" aria-labelledby="options-title">
    <header className="financial-statement-hero comparison-hero performance-hero">
      <div><h2 id="options-title">Options Chain</h2>
        <p>Compare calls and puts by strike, expiration, and liquidity.</p>
      </div>
    </header>
    <section className="performance-panel options-panel" aria-labelledby="options-chain-heading">
      <div className="options-search-row">
        <form className="options-search" onSubmit={submit}>
          <label className="screener-filter"><span>Underlying ticker</span>
            <input value={input} onChange={(event) => setInput(event.target.value)}
              placeholder="NVDA or SPY" maxLength={12} autoComplete="off" />
          </label>
          <button type="submit" className="stock-search-button">Load chain</button>
        </form>
        {!localSample && <button type="button" className="options-secondary" onClick={() => {
          setValidation("");
          setRequest({ symbol: SAMPLE, expiration: "" });
        }}>View sample chain</button>}
      </div>
      {validation && <p className="performance-notice" role="alert">{validation}</p>}
      <div className="options-quote-header">
        <h3 id="options-chain-heading">{localSample ? "Sample chain" : request.symbol}
          {Number.isFinite(underlying?.price) && <strong>${PRICE.format(underlying.price)}</strong>}
        </h3>
        {localSample ? <p>Illustrative data for a fictional stock.</p> : chain && <p>
          {chain.source} · Quotes delayed {chain.delayMinutes} minutes
          {chain.asOf && ` · Latest contract update ${QUOTE_TIME.format(new Date(chain.asOf))} ET`}
          {underlying?.source && underlying.source !== chain.source && ` · Underlying price from ${underlying.source}`}
        </p>}
      </div>
      {(expirations.length > 0 || chain) && <div className="options-controls">
        {expirations.length > 0 && <label className="screener-filter"><span>Expiration{days >= 0 ? ` · ${days} DTE` : ""}</span>
          <select value={selectedExpiration} onChange={(event) =>
            setRequest({ symbol: request.symbol, expiration: event.target.value, expirations })}>
            {expirations.map((date) => <option key={date} value={date}>
              {EXPIRATION_DATE.format(new Date(date + "T12:00:00Z"))}
            </option>)}
          </select>
        </label>}
        <label className="screener-filter"><span>Strikes</span>
          <select value={width} onChange={(event) => setWidth(Number(event.target.value))}>
            <option value="6">±6 around spot</option><option value="12">±12 around spot</option><option value="0">All strikes</option>
          </select>
        </label>
        <label className="screener-filter"><span>Columns</span>
          <select value={view} onChange={(event) => setView(event.target.value)}>
            <option value="quotes">Quotes</option><option value="greeks">Greeks</option>
          </select>
        </label>
        <div className="options-side-switch" role="group" aria-label="Contract type">
          {[["calls", "Calls"], ["both", "Both"], ["puts", "Puts"]].map(([key, label]) =>
            <button key={key} type="button" aria-pressed={sides === key} onClick={() => setSides(key)}>{label}</button>)}
        </div>
        {!localSample && <button type="button" className="options-secondary" disabled={isLoading}
          onClick={() => setRequest({ ...request, expiration: selectedExpiration, expirations })}>Refresh quotes</button>}
      </div>}
      {isLoading && <p className="performance-notice" role="status">Loading {request.symbol} options…</p>}
      {result?.error && <p className="performance-notice" role="status">{result.error}</p>}
      {chain && <ChainTable chain={chain} sides={sides} view={view} width={width} />}
      {chain?.contracts.length > 0 && <p className="options-legend">
        <span>Shaded cells are in the money.</span>
        <span>OI = open interest · IV = implied volatility · DTE = days to expiration</span>
      </p>}
    </section>
  </section>;
}
