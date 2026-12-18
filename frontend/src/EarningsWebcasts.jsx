import { useEffect, useState } from "react";

const dateTime = new Intl.DateTimeFormat("en-US", {
  weekday: "short", month: "short", day: "numeric", year: "numeric",
  hour: "numeric", minute: "2-digit", timeZoneName: "short"
});
const dateOnly = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const CALL_WINDOW_MS = 90 * 60000;

function getEventAction(event, now) {
  const { startsAt, detailsOnly, sourceUrl, webcastUrl, replayUrl, replayPosted, replayAnnounced, replayFrom, replayUntil } = event;
  const start = Date.parse(startsAt);
  const ended = now >= start + CALL_WINDOW_MS;
  const expired = replayUntil && now >= Date.parse(replayUntil);
  if (now < start) {
    return {
      status: "Scheduled",
      label: detailsOnly ? "Company call details" : "Open official webcast",
      url: webcastUrl || sourceUrl
    };
  }
  if (!ended && !replayPosted) {
    return {
      status: "Scheduled start passed",
      label: detailsOnly ? "Company call details" : "Open official webcast",
      url: webcastUrl || sourceUrl
    };
  }
  if (expired) return { status: "Replay window ended", label: "Company event page", url: sourceUrl };
  if (replayPosted) return { status: "Replay posted", label: "Open official replay", url: replayUrl || sourceUrl };
  if (replayFrom && now < Date.parse(replayFrom)) {
    return { status: `Replay scheduled for ${dateTime.format(new Date(replayFrom))}`, label: "Company event page", url: sourceUrl };
  }
  return {
    status: replayAnnounced ? "Replay announced by company" : "Replay availability varies",
    label: detailsOnly ? "Company call details" : "Check company replay",
    url: replayUrl || webcastUrl || sourceUrl
  };
}

export function EarningsWebcasts({ apiUrl }) {
  const [view, setView] = useState("upcoming");
  const [filter, setFilter] = useState("");
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 9000);
    let active = true;
    async function load() {
      try {
        const response = await fetch(`${apiUrl}/api/earnings-webcasts`, { signal: controller.signal });
        if (!response.ok) throw Error("Webcasts unavailable");
        const { events } = await response.json();
        if (!Array.isArray(events)) throw Error("Invalid webcast schedule");
        if (active) setResult({ attempt, apiUrl, events });
      } catch {
        if (active) setResult({ attempt, apiUrl, error: true });
      } finally {
        window.clearTimeout(timeout);
      }
    }
    load();
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [apiUrl, attempt]);

  const current = result?.attempt === attempt && result.apiUrl === apiUrl ? result : null;
  const term = filter.trim().toLowerCase();
  const events = (current?.events || []).filter((event) => {
    const past = event.replayPosted || Date.parse(event.startsAt) + CALL_WINDOW_MS <= now;
    return (view === "recent" ? past : !past) &&
      `${event.symbol} ${event.company} ${event.title}`.toLowerCase().includes(term);
  });
  if (view === "recent") events.reverse();

  return <section className="performance-panel earnings-webcasts" aria-labelledby="earnings-webcasts-title">
    <div className="earnings-webcasts-header">
      <div>
        <h3 id="earnings-webcasts-title">Earnings Calls</h3>
        <p>Company-confirmed webcasts and replays. Times are shown in your local time zone.</p>
      </div>
      <div className="performance-toolbar" role="group" aria-label="Earnings call schedule">
        <button type="button" aria-pressed={view === "upcoming"} onClick={() => setView("upcoming")}>Upcoming calls</button>
        <button type="button" aria-pressed={view === "recent"} onClick={() => setView("recent")}>Recent calls &amp; replays</button>
      </div>
    </div>
    <label className="screener-filter earnings-webcasts-filter">
      <span>Find a company or ticker</span>
      <input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="NVDA, Micron…" />
    </label>
    {!current && <p role="status">Loading company webcasts…</p>}
    {current?.error && <div className="performance-toolbar">
      <p role="status">Company webcasts are temporarily unavailable.</p>
      <button type="button" onClick={() => setAttempt((value) => value + 1)}>Retry</button>
    </div>}
    {current?.events && (events.length ? <ul className="earnings-webcasts-list">
      {events.map((event) => {
        const action = getEventAction(event, now);
        const replayUntil = Date.parse(event.replayUntil);
        return <li key={`${event.symbol}:${event.startsAt}`}>
          <div className="earnings-webcasts-company">
            <strong>{event.symbol} <span>{event.company}</span></strong>
            <small>{event.title}</small>
          </div>
          <div className="earnings-webcasts-time">
            <time dateTime={event.startsAt}>{dateTime.format(new Date(event.startsAt))}</time>
            <small>{action.status}{view === "recent" && replayUntil > now ? ` · Through ${dateOnly.format(replayUntil)}` : ""}</small>
          </div>
          <div className="earnings-webcasts-actions">
            <a href={action.url} target="_blank" rel="noreferrer">{action.label}</a>
            {action.url !== event.sourceUrl && <a href={event.sourceUrl} target="_blank" rel="noreferrer">Company source</a>}
          </div>
        </li>;
      })}
    </ul> : <p role="status">{term ? "No confirmed calls match your search." : view === "recent"
      ? "No recent company calls are listed." : "No upcoming company calls are listed yet."}</p>)}
  </section>;
}
