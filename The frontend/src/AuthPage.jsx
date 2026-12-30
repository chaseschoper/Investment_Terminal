import { useLayoutEffect, useRef, useState } from "react";
import { HomeCalendarPreview, HomeDcfPreview, HomeIncomePreview, HomeRevenuePreview, RevenueMixPreview } from "./HomeMarketPreviews";
import "./AuthPage.css";

export function AuthPasswordField({ label, value, onChange, autoComplete }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="auth-password-field">
      <label>{label}
        <input name="password" type={visible ? "text" : "password"} value={value} required
          autoComplete={autoComplete} onChange={(event) => onChange(event.target.value)} />
      </label>
      <button type="button" className="auth-text-button" aria-label={visible ? "Hide password" : "Show password"}
        onClick={() => setVisible(!visible)}>{visible ? "Hide" : "Show"}</button>
    </div>
  );
}

export default function AuthPage({ apiUrl, brand, getLogo, title, backLabel, onBack, calendar, children }) {
  const heading = useRef(null);
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <main className="auth-page">
      <section className="auth-page-account" aria-labelledby="auth-page-title">
        <div className="auth-page-account-inner">
          <button type="button" className="auth-text-button auth-back" onClick={onBack}>
            <span aria-hidden="true">←</span> {backLabel}
          </button>
          <div className="auth-page-brand"><img src={brand} alt="" /><span>MrktRally</span></div>
          <h1 id="auth-page-title" ref={heading} tabIndex={-1}>{title}</h1>
          {children}
        </div>
      </section>
      <section className="auth-page-research" aria-labelledby="auth-research-title">
        <header>
          <div className="home-feature-label">MrktRally research</div>
          <h2 id="auth-research-title">See what drives the numbers.</h2>
        </header>
        <div className="auth-preview-grid">
          <HomeRevenuePreview apiUrl={apiUrl} logo={getLogo("MSFT")} />
          <HomeDcfPreview apiUrl={apiUrl} logo={getLogo("NVDA")} allowScenario />
          <HomeIncomePreview apiUrl={apiUrl} logo={getLogo("AAPL")} />
          <RevenueMixPreview apiUrl={apiUrl} logo={getLogo("AMZN")} />
          <HomeCalendarPreview apiUrl={apiUrl} getLogo={getLogo}
            weekStart={calendar.weekStart} today={calendar.today} onOpen={calendar.onOpen} />
        </div>
      </section>
    </main>
  );
}
