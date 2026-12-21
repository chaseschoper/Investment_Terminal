import { useEffect, useState } from "react";
import {
  CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis
} from "recharts";
import ResearchImage from "./ResearchImage";
import ReturnBreakdown from "./ReturnBreakdown";
import { readReturnLink } from "./returnLink";
import "./PerformanceLab.css";

const STARTING_VALUE = 10000;
const HISTORY_BATCH_SIZE = 4;
const COLORS = ["#36dfbd", "#67aaff", "#f5bd68", "#bd9cff"];
const seriesColor = (index) => COLORS[index] ?? `hsl(${(index * 137.508) % 360} 78% 69%)`;
const money = new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", maximumFractionDigits: 0
});
const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC"
});
const dateLabel = (date) => shortDate.format(new Date(date + "T00:00:00Z"));
const percent = (value) => (value > 0 ? "+" : "") + value.toFixed(2) + "%";
const tone = (value) => value < 0 ? "loss" : value > 0 ? "gain" : "";

function buildPerformance(histories, symbols, years) {
  if (!symbols.length || symbols.some((symbol) => !histories[symbol])) return null;
  const bySymbol = Object.fromEntries(symbols.map((symbol) => [symbol, new Map(histories[symbol])]));
  const commonDates = [...bySymbol[symbols[0]].keys()]
    .filter((date) => symbols.every((symbol) => bySymbol[symbol].get(date) > 0))
    .sort();
  if (commonDates.length < 2) return null;

  const cutoff = new Date(commonDates.at(-1) + "T00:00:00Z");
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - years);
  const dates = commonDates.filter((date) => date >= cutoff.toISOString().slice(0, 10));
  if (dates.length < 2) return null;

  const peaks = symbols.map(() => STARTING_VALUE);
  const worst = symbols.map(() => 0);
  const points = [];
  const yearEnds = new Map();
  for (const date of dates) {
    const values = symbols.map((symbol) =>
      STARTING_VALUE * bySymbol[symbol].get(date) / bySymbol[symbol].get(dates[0])
    );
    const drawdowns = values.map((value, index) => {
      peaks[index] = Math.max(peaks[index], value);
      const drawdown = (value / peaks[index] - 1) * 100;
      worst[index] = Math.min(worst[index], drawdown);
      return drawdown;
    });
    const point = { date, values, drawdowns };
    points.push(point);
    yearEnds.set(date.slice(0, 4), point);
  }

  let prior = points[0].values;
  const annual = [...yearEnds].flatMap(([year, point]) => {
    if (point === points[0]) return [];
    const returns = point.values.map((value, index) => (value / prior[index] - 1) * 100);
    prior = point.values;
    return [{ year, returns }];
  });

  const ending = points.at(-1).values;
  return { points, annual, ending, worst, start: dates[0], end: dates.at(-1) };
}

export default function PerformanceLab({ apiUrl }) {
  const [initialReturn] = useState(readReturnLink);
  const [labView, setLabView] = useState(initialReturn ? "returns" : "performance");
  const [tickers, setTickers] = useState("AAPL, MSFT, NVDA");
  const [benchmark, setBenchmark] = useState("SPY");
  const [mode, setMode] = useState("adjusted");
  const [years, setYears] = useState(3);
  const [view, setView] = useState("growth");
  const [request, setRequest] = useState({
    stocks: ["AAPL", "MSFT", "NVDA"], benchmark: "SPY", mode: "adjusted"
  });
  const [validation, setValidation] = useState("");
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (labView !== "performance") return;
    const controller = new AbortController();
    const symbols = [request.benchmark, ...request.stocks];

    async function loadHistory() {
      const histories = {};
      let successfulBatches = 0;
      for (let offset = 0; offset < symbols.length; offset += HISTORY_BATCH_SIZE) {
        const batch = symbols.slice(offset, offset + HISTORY_BATCH_SIZE);
        const params = new URLSearchParams({ symbols: batch.join(","), mode: request.mode });
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(9500)]);
        try {
          const response = await fetch(apiUrl + "/api/performance-history?" + params, { signal });
          if (!response.ok) throw new Error("History request failed");
          const data = await response.json();
          Object.assign(histories, data.histories);
          successfulBatches++;
        } catch {
          // Continue loading the other batches if this one failed or timed out.
        }
        if (controller.signal.aborted) return;
        const processed = offset + batch.length;
        if (processed < symbols.length) setResult({ request, processed });
      }
      setResult(successfulBatches
        ? { request, histories }
        : { request, error: "Couldn’t load price history. Try running the comparison again." });
    }
    loadHistory();
    return () => controller.abort();
  }, [apiUrl, request, labView]);

  function runComparison(event) {
    event.preventDefault();
    const stocks = [...new Set(tickers.toUpperCase().split(/[,\s]+/).filter(Boolean))];
    if (!stocks.length || stocks.some((symbol) => !/^[A-Z0-9][A-Z0-9.-]{0,11}$/.test(symbol))) {
      setValidation("Enter valid U.S. stock or ETF tickers separated by commas.");
      return;
    }
    const distinctStocks = stocks.filter((symbol) => symbol !== benchmark);
    if (!distinctStocks.length) {
      setValidation("Enter at least one ticker other than the selected benchmark.");
      return;
    }
    setValidation("");
    setRequest({ stocks: distinctStocks, benchmark, mode });
  }

  const current = result?.request === request ? result : null;
  const histories = current?.histories || {};
  const hasHistory = (symbol) => Array.isArray(histories[symbol]) && histories[symbol].length >= 2;
  const available = request.stocks.filter(hasHistory);
  const missing = request.stocks.filter((symbol) => !hasHistory(symbol));
  const symbols = [...available, request.benchmark];
  const performance = labView === "performance" && available.length && hasHistory(request.benchmark)
    ? buildPerformance(histories, symbols, years)
    : null;
  const isDrawdown = view === "drawdown";
  const plotValue = isDrawdown ? percent : (value) => money.format(value);
  const returnLabel = request.mode === "adjusted" ? "Dividend-adjusted return" : "Price return";
  const chartTitle = isDrawdown ? "Drawdown from peak" : "Growth of $10,000";
  const exportPerformance = () => ({
    title: "Historical Performance",
    subtitle: `${dateLabel(performance.start)} – ${dateLabel(performance.end)} · ${returnLabel}`,
    filename: `performance-${years}y-${request.benchmark}`,
    companies: symbols.map((symbol) => ({ symbol, name: symbol === request.benchmark ? "Benchmark" : "" })),
    blocks: [
      {
        type: "chart", title: chartTitle,
        rows: performance.points.map((point) => ({
          label: point.date.slice(0, 7),
          ...Object.fromEntries(symbols.map((symbol, index) => [symbol, (isDrawdown ? point.drawdowns : point.values)[index]]))
        })),
        series: symbols.map((symbol, index) => ({ key: symbol, label: symbol, color: seriesColor(index), dashed: symbol === request.benchmark })),
        format: plotValue
      },
      {
        type: "table", title: "Performance summary", columns: ["Ticker", "Role", "Ending value", "Period return", "Max drawdown"],
        rows: symbols.map((symbol, index) => [
          { symbol }, symbol === request.benchmark ? "Benchmark" : "Comparison", money.format(performance.ending[index]),
          percent((performance.ending[index] / STARTING_VALUE - 1) * 100), percent(performance.worst[index])
        ])
      },
      {
        type: "table", title: "Calendar-year returns", columns: ["Year", ...symbols],
        rows: performance.annual.map(({ year, returns }) => [
          year + ([performance.start.slice(0, 4), performance.end.slice(0, 4)].includes(year) ? "*" : ""),
          ...returns.map(percent)
        ])
      }
    ],
    footer: "* First and last years cover only dates inside the comparison window · Source: FMP"
  });

  return (
    <section className="performance-lab" aria-labelledby="performance-lab-title">
      <header className="financial-statement-hero comparison-hero performance-hero">
        <div>
          <span className="home-feature-label">Historical performance</span>
          <h2 id="performance-lab-title">Performance Lab</h2>
          <p>See what $10,000 would have grown to, how it held up in a downturn, and how it compares with the market.</p>
        </div>
      </header>

      <div className="research-actions lab-views" role="group" aria-label="Performance Lab view">
        <button className="research-button" type="button" aria-pressed={labView === "performance"} onClick={() => setLabView("performance")}>Historical Performance</button>
        <button className="research-button" type="button" aria-pressed={labView === "returns"} onClick={() => setLabView("returns")}>Return Breakdown</button>
      </div>
      {labView === "returns" ? <ReturnBreakdown apiUrl={apiUrl} tickers={request.stocks} initial={initialReturn} /> : <>
      <form className="financial-statement-toolbar performance-controls" onSubmit={runComparison}>
        <label className="screener-filter">
          <span>Stocks or ETFs</span>
          <input value={tickers} onChange={(event) => setTickers(event.target.value)}
            placeholder="AAPL, MSFT, NVDA" autoComplete="off" />
        </label>
        <label className="screener-filter">
          <span>Benchmark</span>
          <select value={benchmark} onChange={(event) => setBenchmark(event.target.value)}>
            <option value="SPY">SPY · S&amp;P 500</option>
            <option value="QQQ">QQQ · Nasdaq-100</option>
          </select>
        </label>
        <label className="screener-filter">
          <span>Return type</span>
          <select value={mode} onChange={(event) => setMode(event.target.value)}>
            <option value="adjusted">Dividend-adjusted</option>
            <option value="price">Price only</option>
          </select>
        </label>
        <button type="submit" className="stock-search-button">Run comparison</button>
        {validation && <p className="performance-notice" role="alert">{validation}</p>}
      </form>

      <div className="performance-toolbar">
        <span>{returnLabel}</span>
        <div role="group" aria-label="Comparison period">
          {[1, 3, 5].map((year) => (
            <button type="button" key={year} aria-pressed={year === years} onClick={() => setYears(year)}>
              {year}Y
            </button>
          ))}
        </div>
      </div>

      {(!current || current.processed) && <p className="performance-notice" role="status">
        Loading daily price history… {current?.processed ? `${current.processed} of ${request.stocks.length + 1} symbols checked` : ""}
      </p>}
      {current?.error && <p className="performance-notice" role="status">{current.error}</p>}
      {current?.histories && missing.length > 0 && (
        <p className="performance-notice" role="status">Daily history unavailable for {missing.join(", ")}.</p>
      )}
      {current?.histories && !hasHistory(request.benchmark) && (
        <p className="performance-notice" role="status">Daily history unavailable for {request.benchmark}. Try the other benchmark or run the comparison again.</p>
      )}
      {current?.histories && available.length > 0 && hasHistory(request.benchmark) && !performance && (
        <p className="performance-notice" role="status">There aren’t enough shared trading dates for these tickers.</p>
      )}

      {performance && (
        <>
          <div className="performance-summary">
            {symbols.map((symbol, index) => {
              const change = (performance.ending[index] / STARTING_VALUE - 1) * 100;
              return (
                <article key={symbol} style={{ "--series": seriesColor(index) }}>
                  <div className="performance-symbol">{symbol}{symbol === request.benchmark && <small>Benchmark</small>}</div>
                  <strong>{money.format(performance.ending[index])}</strong>
                  <dl>
                    <div><dt>Period return</dt><dd className={tone(change)}>{percent(change)}</dd></div>
                    <div><dt>Max drawdown</dt><dd className={tone(performance.worst[index])}>{percent(performance.worst[index])}</dd></div>
                  </dl>
                </article>
              );
            })}
          </div>

          <section className="performance-panel" aria-labelledby="performance-chart-title">
            <div className="performance-toolbar">
              <div>
                <h3 id="performance-chart-title">{chartTitle}</h3>
                <p>{dateLabel(performance.start)} – {dateLabel(performance.end)} · Shared trading dates</p>
              </div>
              <div className="research-actions" role="group" aria-label="Chart view">
                <ResearchImage apiUrl={apiUrl} make={exportPerformance} />
                <button type="button" aria-pressed={!isDrawdown} onClick={() => setView("growth")}>Growth</button>
                <button type="button" aria-pressed={isDrawdown} onClick={() => setView("drawdown")}>Drawdown</button>
              </div>
            </div>
            <div className="performance-chart">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={performance.points} margin={{ top: 12, right: 16, bottom: 4, left: 4 }}>
                  <CartesianGrid stroke="#263849" strokeDasharray="4 5" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={(date) => date.slice(0, 7)} minTickGap={24} />
                  <YAxis tickFormatter={plotValue} width={76} domain={isDrawdown ? ["auto", 0] : [0, "auto"]} />
                  <Tooltip labelFormatter={dateLabel} formatter={plotValue}
                    contentStyle={{ background: "#101c29", border: "1px solid #334b62", borderRadius: 8 }} />
                  <Legend />
                  {symbols.map((symbol, index) => (
                    <Line key={symbol} name={symbol} stroke={seriesColor(index)} dot={false}
                      strokeDasharray={symbol === request.benchmark ? "6 4" : undefined}
                      strokeWidth={2} isAnimationActive={false}
                      dataKey={(point) => (isDrawdown ? point.drawdowns : point.values)[index]} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="performance-panel" aria-labelledby="performance-annual-title">
            <h3 id="performance-annual-title">Calendar-year returns</h3>
            <div className="performance-table-wrap">
              <table>
                <thead><tr><th scope="col">Year</th>{symbols.map((symbol) => <th scope="col" key={symbol}>{symbol}</th>)}</tr></thead>
                <tbody>
                  {performance.annual.map(({ year, returns }) => (
                    <tr key={year}>
                      <th scope="row">{year}{(year === performance.start.slice(0, 4) || year === performance.end.slice(0, 4)) && "*"}</th>
                      {returns.map((value, index) => <td key={symbols[index]} className={tone(value)}>{percent(value)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>* First and last calendar years show only the dates inside the comparison window.</p>
          </section>
        </>
      )}
      </>}
    </section>
  );
}
