import { useEffect, useState } from "react";

const TRADE_TIME = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York"
});

export default function StockExtendedQuote({ apiUrl, symbol, formatPrice, formatPercent }) {
  const [trade, setTrade] = useState(null);

  useEffect(() => {
    let timer;
    let controller;
    let active = true;

    async function refresh() {
      if (controller) return;
      let nextCheckMs = 60000;
      if (document.visibilityState === "visible") {
        controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 6500);
        try {
          const response = await fetch(`${apiUrl}/api/stock-extended-quote/${encodeURIComponent(symbol)}`, {
            signal: controller.signal
          });
          if (!response.ok) throw new Error("Extended-hours quote unavailable");
          const data = await response.json();
          nextCheckMs = Math.max(1000, Number(data.nextCheckMs) || nextCheckMs);
          if (active) setTrade(data.trade || null);
        } catch {
          if (active) setTrade(null);
        } finally {
          window.clearTimeout(timeout);
          controller = null;
        }
      }
      if (active) timer = window.setTimeout(refresh, nextCheckMs);
    }

    function refreshWhenVisible() {
      if (document.visibilityState !== "visible") return;
      window.clearTimeout(timer);
      refresh();
    }

    refresh();
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      active = false;
      controller?.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [apiUrl, symbol]);

  if (!Number.isFinite(trade?.price)) return null;
  const timestamp = Date.parse(trade.timestamp);
  const signedChange = Number.isFinite(trade.change) ? `${trade.change < 0 ? "−" : "+"}${formatPrice(Math.abs(trade.change))}` : null;
  return <div className="stock-hero-after-hours">
    <div className="stock-extended-quote-line">
      <span>{trade.session === "preMarket" ? "Pre-market" : "After hours"}</span>
      <b>{formatPrice(trade.price)}</b>
      {signedChange && <b className={trade.change < 0 ? "negative-text" : "positive-text"}>
        {signedChange} ({formatPercent(trade.percentChange)})
      </b>}
    </div>
    <small>{Number.isFinite(trade.regularClose) && <>vs. {formatPrice(trade.regularClose)} regular close</>}
      {Number.isFinite(trade.regularClose) && Number.isFinite(timestamp) && " · "}
      {Number.isFinite(timestamp) && <time dateTime={trade.timestamp}>{TRADE_TIME.format(timestamp)} ET</time>}
    </small>
  </div>;
}
