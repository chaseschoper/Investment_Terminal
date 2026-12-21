import { useEffect, useState } from "react";

const SYMBOL = /^[A-Z0-9][A-Z0-9.-]{0,11}$/;
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const dateLabel = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const signed = (value, digits = 1) => `${value > 0 ? "+" : ""}${value.toFixed(digits)}`;
const percent = (value) => signed(value) + "%";
const pe = (value) => value.toFixed(1) + "×";
const tone = (value) => value < 0 ? "loss" : value > 0 ? "gain" : "";
const dateRange = ({ start, end }) => [start, end].map((date) => dateLabel.format(new Date(date + "T00:00:00Z"))).join(" – ");

function makeShareLink(rows, years, end) {
  const url = new URL(window.location.pathname, window.location.origin);
  url.search = new URLSearchParams({
    research: "returns", symbols: rows.map(({ symbol }) => symbol).join(","), years, end
  });
  return url.toString();
}

function bridgeSteps(row) {
  const steps = [{ label: "Price return", value: row.priceReturn, start: 0, end: row.priceReturn }];
  if (row.multipleContribution !== undefined) steps.unshift(
    { label: "EPS effect", value: row.epsContribution, start: 0, end: row.epsContribution },
    { label: "P/E effect", value: row.multipleContribution, start: row.epsContribution, end: row.priceReturn }
  );
  return steps;
}

function bridgeScale(steps) {
  const min = Math.min(0, ...steps.map(({ start, end }) => Math.min(start, end)));
  const max = Math.max(0, ...steps.map(({ start, end }) => Math.max(start, end)));
  return (value) => (value - min) / Math.max(1, max - min);
}

function downloadCard(result) {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 675;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Chart export is unavailable.");
  const gradient = ctx.createLinearGradient(0, 0, 1200, 675);
  gradient.addColorStop(0, "#102d36");
  gradient.addColorStop(1, "#0b1220");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1200, 675);
  const drawText = (content, x, y, size, color, weight = 500) => {
    ctx.font = `${weight} ${size}px system-ui, sans-serif`;
    ctx.fillStyle = color;
    ctx.fillText(content, x, y);
  };
  drawText("MRKTRALLY   /   PERFORMANCE LAB", 64, 70, 21, "#67e8cf", 750);
  drawText("Return Breakdown", 64, 142, 54, "#f4f8ff", 760);
  drawText(dateRange(result), 64, 187, 24, "#b6c9db");
  const commonScale = bridgeScale(result.rows.flatMap(bridgeSteps));
  const cardWidth = result.rows.length === 1 ? 700 : 515;
  result.rows.forEach((row, index) => {
    const x = 64 + index * 556;
    drawText(row.symbol, x, 255, 30, "#f4f8ff", 750);
    const barX = x + 155;
    const barWidth = cardWidth - 270;
    bridgeSteps(row).forEach(({ label, value, start, end }, stepIndex) => {
      const y = 299 + stepIndex * 63;
      const color = label === "Price return" ? "#79b4ff" : value < 0 ? "#ff819a" : "#56dfb4";
      drawText(label, x, y + 19, 21, "#b6c9db");
      ctx.fillStyle = "#26394b";
      ctx.fillRect(barX, y + 4, barWidth, 15);
      ctx.fillStyle = color;
      ctx.fillRect(barX + commonScale(Math.min(start, end)) * barWidth, y + 2,
        Math.max(2, Math.abs(commonScale(end) - commonScale(start)) * barWidth), 19);
      drawText(label === "Price return" ? percent(value) : signed(value) + " pp", barX + barWidth + 14, y + 19, 21, color, 740);
    });
    if (row.startPe !== undefined) {
      drawText(`Trailing P/E  ${pe(row.startPe)} to ${pe(row.endPe)}`, x, 512, 20, "#b6c9db");
    }
  });
  drawText("Split-adjusted price return · Excludes dividends · Source: FMP", 64, 593, 19, "#b6c9db");
  drawText("mrktrally.com", 64, 632, 20, "#67e8cf", 700);
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `mrktrally-return-breakdown-${result.rows.map(({ symbol }) => symbol.toLowerCase()).join("-")}.png`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "image/png");
}

function Bridge({ row, scale }) {
  return <article className="research-card">
    <div className="research-card-heading">
      <h4>{row.symbol}</h4>
      <strong className={tone(row.priceReturn)}>{percent(row.priceReturn)}</strong>
    </div>
    <div className="return-bridge">
      {bridgeSteps(row).map(({ label, value, start, end }) => <div className="return-step" key={label}>
        <span>{label}</span>
        <div className="return-track" aria-hidden="true" style={{ "--zero": `${scale(0) * 100}%` }}>
          <span className={label === "Price return" ? "return-total" : tone(value)} style={{
            left: `${scale(Math.min(start, end)) * 100}%`,
            width: `${Math.abs(scale(end) - scale(start)) * 100}%`
          }} />
        </div>
        <b className={tone(value)}>{label === "Price return" ? percent(value) : signed(value) + " pp"}</b>
      </div>)}
    </div>
    <dl className="research-details">
      <div><dt>Closing price</dt><dd>{dollars.format(row.startPrice)} → {dollars.format(row.endPrice)}</dd></div>
      {row.startPe !== undefined && <>
        <div><dt>Trailing diluted EPS</dt><dd>{dollars.format(row.startEps)} → {dollars.format(row.endEps)} ({percent(row.epsGrowth)})</dd></div>
        <div><dt>Trailing P/E</dt><dd>{pe(row.startPe)} → {pe(row.endPe)} ({percent(row.multipleChange)})</dd></div>
      </>}
    </dl>
    {row.startPe === undefined && <p className="research-muted">The breakdown requires positive trailing diluted EPS in USD at both dates.</p>}
  </article>;
}

export default function ReturnBreakdown({ apiUrl, tickers, initial }) {
  const [symbol, setSymbol] = useState(initial?.symbols[0] || tickers[0] || "NVDA");
  const [peer, setPeer] = useState(initial?.symbols[1] || "");
  const [years, setYears] = useState(initial?.years || 3);
  const [request, setRequest] = useState(() => ({
    symbols: initial?.symbols || [tickers[0] || "NVDA"], years: initial?.years || 3, end: initial?.end || ""
  }));
  const [outcome, setOutcome] = useState(null);
  const [message, setMessage] = useState("");
  const [shareStatus, setShareStatus] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ symbols: request.symbols.join(","), years: request.years });
    if (request.end) params.set("end", request.end);
    const timeout = window.setTimeout(() => controller.abort("timeout"), 10000);
    fetch(`${apiUrl}/api/return-breakdown?${params}`, { signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        if (!controller.signal.aborted) setOutcome({ request, data });
      })
      .catch((error) => {
        if (!controller.signal.aborted || controller.signal.reason === "timeout") {
          setOutcome({ request, error: error instanceof Error ? error.message : "The request timed out. Try again." });
        }
      })
      .finally(() => window.clearTimeout(timeout));
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [apiUrl, request]);

  const current = outcome?.request === request ? outcome : null;
  const result = current?.data;
  const rows = result?.rows || [];
  const scale = bridgeScale(rows.flatMap(bridgeSteps));
  const link = rows.length ? makeShareLink(rows, request.years, result.windowEnd) : "";
  const shareText = result?.start ? rows.map((row) => `${row.symbol} ${percent(row.priceReturn)} price return` +
    (row.startPe === undefined ? "" : ` (${percent(row.epsGrowth)} EPS growth, ${pe(row.startPe)} → ${pe(row.endPe)} P/E)`))
    .join(" · ") + ` | ${dateRange(result)}` : "";
  const shareUrl = new URL("https://x.com/intent/tweet");
  shareUrl.search = new URLSearchParams({ text: shareText, url: link });

  return <section className="performance-panel" aria-labelledby="return-breakdown-title">
    <div className="research-heading">
      <h3 id="return-breakdown-title">Return Breakdown</h3>
      <p>See how earnings growth and changes in valuation contributed to a stock’s price return.</p>
    </div>
    <form className="research-form return-form" onSubmit={(event) => {
      event.preventDefault();
      const primary = symbol.trim().toUpperCase();
      const compare = peer.trim().toUpperCase();
      if (!SYMBOL.test(primary) || (compare && (!SYMBOL.test(compare) || compare === primary))) {
        setMessage("Enter a valid stock ticker and a different ticker if you want to compare.");
        return;
      }
      setMessage("");
      setShareStatus(null);
      setRequest({ symbols: compare ? [primary, compare] : [primary], years, end: "" });
    }}>
      <label>Stock<input list="return-symbols" required value={symbol} maxLength={12} onChange={(event) => setSymbol(event.target.value)} /></label>
      <label>Compare with<input list="return-symbols" value={peer} maxLength={12} placeholder="Optional" onChange={(event) => setPeer(event.target.value)} /></label>
      <datalist id="return-symbols">{tickers.map((ticker) => <option key={ticker} value={ticker} />)}</datalist>
      <label>Period<select value={years} onChange={(event) => setYears(Number(event.target.value))}>
        <option value={1}>1 year</option><option value={3}>3 years</option><option value={5}>5 years</option>
      </select></label>
      <button type="submit" className="stock-search-button">Run breakdown</button>
    </form>
    {message && <p role="alert" className="performance-notice">{message}</p>}
    {!current && <p role="status">Loading historical closes and earnings…</p>}
    {current?.error && <p role="alert" className="performance-notice">{current.error}</p>}
    {result?.unavailable?.length > 0 && <p role="status" className="performance-notice">
      Price history for the full period is unavailable for {result.unavailable.join(", ")}. Try a shorter period.
    </p>}
    {rows.length > 0 && <>
      <div className="research-result-header">
        <p>{dateRange(result)} · Split-adjusted prices</p>
        <div className="research-actions">
          <a className="research-button research-primary" href={shareUrl.href} target="_blank" rel="noopener noreferrer">Share on X</a>
          <button className="research-button" type="button" onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setShareStatus({ request, message: "Link copied." });
            } catch {
              setShareStatus({ request, message: "Copy this link", link });
            }
          }}>Copy link</button>
          <button className="research-button" type="button" onClick={() => {
            try { downloadCard(result); }
            catch { setShareStatus({ request, message: "The chart image couldn’t be created." }); }
          }}>Download PNG</button>
        </div>
      </div>
      {shareStatus?.request === request && <p role="status">{shareStatus.message} {shareStatus.link && <a href={shareStatus.link}>{shareStatus.link}</a>}</p>}
      <div className="return-cards">{rows.map((row) => <Bridge key={row.symbol} row={row} scale={scale} />)}</div>
      <details className="research-method">
        <summary>How this is calculated</summary>
        <p>Price return excludes dividends. Trailing EPS uses four fiscal quarters with filing dates before each closing price. EPS and P/E changes are measured on a log scale and converted to percentage-point contributions that add up to the price return. Figures use FMP’s current historical data, which can reflect restatements.</p>
      </details>
    </>}
  </section>;
}
