const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

export const PRICE_STUDIES = [
  { key: "bands", label: "Bollinger Bands (20, 2)", detail: "Price envelope based on standard deviation.", lines: [["upper", "#6e9dde", "Bollinger upper"], ["lower", "#6e9dde", "Bollinger lower"]] },
  { key: "donchian", label: "Donchian Channel (20)", detail: "Highest high and lowest low over 20 bars.", lines: [["donchianHigh", "#e1af64", "Donchian high"], ["donchianLow", "#e1af64", "Donchian low"]] },
  { key: "keltner", label: "Keltner Channel (20, 2)", detail: "20-bar EMA plus or minus twice the 20-bar ATR.", lines: [["keltnerHigh", "#a696ed", "Keltner upper"], ["keltnerLow", "#a696ed", "Keltner lower"]] },
  { key: "vwap", label: "Session VWAP", detail: "Volume-weighted typical price. Resets each intraday session.", lines: [["vwap", "#fb9ecc"]], intraday: true }
];

export const PANELS = [
  { key: "volume", label: "Volume", detail: "Shares traded per bar.", bar: "volume", zero: true },
  { key: "rsi", label: "RSI (14)", detail: "Momentum on a 0–100 scale.", domain: [0, 100], levels: [30, 70], lines: [["rsi", "RSI", "#bfa3ff"]] },
  { key: "macd", label: "MACD (12, 26, 9)", detail: "The gap between fast and slow EMAs.", levels: [0], bar: "histogram", lines: [["macd", "MACD", "#67e8f9"], ["signal", "Signal", "#f5bf70"]] },
  { key: "stochastic", label: "Stochastic (14, 3)", detail: "Where the close sits inside its recent range.", domain: [0, 100], levels: [20, 80], lines: [["stochastic", "%K", "#67e8f9"], ["stochasticSignal", "%D", "#f5bf70"]] },
  { key: "atr", label: "ATR (14)", detail: "Average price movement per bar, including gaps.", lines: [["atr", "ATR", "#e1af64"]] },
  { key: "obv", label: "On-Balance Volume", detail: "Cumulative volume added on up bars and subtracted on down bars.", lines: [["obv", "OBV", "#36dfbd"]], compact: true },
  { key: "cci", label: "CCI (20)", detail: "How far typical price is from its 20-bar average.", levels: [-100, 100], lines: [["cci", "CCI", "#bfa3ff"]] },
  { key: "roc", label: "Rate of Change (12)", detail: "Percent move over the last 12 bars.", levels: [0], lines: [["roc", "ROC %", "#67e8f9"]] },
  { key: "willr", label: "Williams %R (14)", detail: "The close's distance from the recent high on a −100 to 0 scale.", domain: [-100, 0], levels: [-80, -20], lines: [["willr", "Williams %R", "#f5bf70"]] },
  { key: "mfi", label: "Money Flow Index (14)", detail: "Momentum weighted by typical price and volume.", domain: [0, 100], levels: [20, 80], lines: [["mfi", "MFI", "#36dfbd"]] },
  { key: "rvol", label: "Relative Volume (20)", detail: "Volume divided by the average of the prior 20 bars.", levels: [1], lines: [["rvol", "Relative volume ×", "#90aaff"]] },
  { key: "cmf", label: "Chaikin Money Flow (20)", detail: "Volume-weighted buying and selling pressure.", levels: [0], lines: [["cmf", "CMF", "#36dfbd"]] },
  { key: "aroon", label: "Aroon (25)", detail: "How recently the 25-bar high and low occurred.", domain: [0, 100], levels: [30, 70], lines: [["aroonUp", "Aroon up", "#36dfbd"], ["aroonDown", "Aroon down", "#fb97a9"]] },
  { key: "bbwidth", label: "Bollinger Bandwidth", detail: "Distance between the Bollinger Bands as a percentage of the middle band.", lines: [["bbwidth", "Bandwidth %", "#90aaff"]] },
  { key: "adr", label: "Average Bar Range (14)", detail: "Average high-to-low range over 14 bars.", lines: [["adr", "Average range", "#e1af64"]] },
  { key: "adx", label: "Directional Movement (14)", detail: "ADX measures trend strength. +DI and −DI show directional pressure.", domain: [0, 100], levels: [25], lines: [["adx", "ADX", "#f5bf70"], ["plusDI", "+DI", "#36dfbd"], ["minusDI", "−DI", "#fb97a9"]] }
];

export function aggregateCandles(rows, interval) {
  if (!["weekly", "monthly"].includes(interval)) return rows;
  const groups = new Map();
  for (const row of rows) {
    const date = new Date(row.date + "T00:00:00Z");
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    const key = interval === "weekly" ? date.toISOString().slice(0, 10) : row.date.slice(0, 7);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { ...row });
      continue;
    }
    group.date = row.date;
    group.high = Math.max(group.high, row.high);
    group.low = Math.min(group.low, row.low);
    group.close = row.close;
    group.volume = Number.isFinite(group.volume) && Number.isFinite(row.volume) ? group.volume + row.volume : null;
  }
  return [...groups.values()];
}

export function extraStudies(rows) {
  let previousSession = "";
  let cumulativeVolume = 0;
  let cumulativeValue = 0;
  let obv = 0;
  let atr = 0;
  let atr20 = 0;
  let gain = 0;
  let loss = 0;
  let adx = 0;
  const stochastic = [];
  const flows = [];
  return rows.map((row, index) => {
    const previous = rows[index - 1];
    const trueRange = previous
      ? Math.max(row.high - row.low, Math.abs(row.high - previous.close), Math.abs(row.low - previous.close))
      : row.high - row.low;
    atr = index < 14 ? atr + trueRange / 14 : (atr * 13 + trueRange) / 14;
    atr20 = index < 20 ? atr20 + trueRange / 20 : (atr20 * 19 + trueRange) / 20;
    if (previous && Number.isFinite(row.volume)) obv += Math.sign(row.close - previous.close) * row.volume;
    const day = row.date.slice(0, 10);
    if (day !== previousSession) {
      previousSession = day;
      cumulativeVolume = 0;
      cumulativeValue = 0;
    }
    const typicalPrice = (row.high + row.low + row.close) / 3;
    const priorTypical = previous ? (previous.high + previous.low + previous.close) / 3 : typicalPrice;
    flows.push(Number.isFinite(row.volume) ? Math.sign(typicalPrice - priorTypical) * typicalPrice * row.volume : null);
    const moveUp = previous ? row.high - previous.high : 0;
    const moveDown = previous ? previous.low - row.low : 0;
    const positive = moveUp > 0 && moveUp > moveDown ? moveUp : 0;
    const negative = moveDown > 0 && moveDown > moveUp ? moveDown : 0;
    gain = index < 14 ? gain + positive / 14 : (gain * 13 + positive) / 14;
    loss = index < 14 ? loss + negative / 14 : (loss * 13 + negative) / 14;
    const dx = gain + loss > 0 ? 100 * Math.abs(gain - loss) / (gain + loss) : 0;
    if (index >= 13) adx = index < 27 ? adx + dx / 14 : (adx * 13 + dx) / 14;
    if (row.date.includes(" ") && row.volume > 0) {
      cumulativeVolume += row.volume;
      cumulativeValue += typicalPrice * row.volume;
    }
    const recent14 = index >= 13 ? rows.slice(index - 13, index + 1) : [];
    const recent20 = index >= 19 ? rows.slice(index - 19, index + 1) : [];
    const recent26 = index >= 25 ? rows.slice(index - 25, index + 1) : [];
    const highIndex = recent26.reduce((best, item, i) => item.high >= recent26[best].high ? i : best, 0);
    const lowIndex = recent26.reduce((best, item, i) => item.low <= recent26[best].low ? i : best, 0);
    const volume20 = recent20.every((item) => Number.isFinite(item.volume))
      ? recent20.reduce((sum, item) => sum + item.volume, 0) : 0;
    const moneyFlowVolume = volume20 > 0 ? recent20.reduce((sum, item) => {
      const spread = item.high - item.low;
      return sum + (spread > 0 ? item.volume * (2 * item.close - item.high - item.low) / spread : 0);
    }, 0) : null;
    let k = null;
    if (recent14.length) {
      const low = Math.min(...recent14.map((item) => item.low));
      const high = Math.max(...recent14.map((item) => item.high));
      k = high === low ? 50 : 100 * (row.close - low) / (high - low);
    }
    stochastic.push(k);
    const signal = stochastic.slice(-3);
    const typicals = recent20.map((item) => (item.high + item.low + item.close) / 3);
    const typicalMean = average(typicals);
    const meanDeviation = average(typicals.map((value) => Math.abs(value - typicalMean)));
    const recentFlows = index >= 14 ? flows.slice(-14) : [];
    const positiveFlow = recentFlows.reduce((sum, value) => sum + Math.max(value, 0), 0);
    const negativeFlow = recentFlows.reduce((sum, value) => sum + Math.max(-value, 0), 0);
    const totalFlow = positiveFlow + negativeFlow;
    const priorVolumes = index >= 20 ? rows.slice(index - 20, index).map((item) => item.volume) : [];
    const baselineVolume = priorVolumes.length && priorVolumes.every(Number.isFinite) ? average(priorVolumes) : 0;
    return {
      ...row,
      atr: index >= 13 ? atr : null,
      adr: recent14.length ? average(recent14.map((item) => item.high - item.low)) : null,
      cmf: moneyFlowVolume === null ? null : moneyFlowVolume / volume20,
      aroonUp: recent26.length ? highIndex * 4 : null,
      aroonDown: recent26.length ? lowIndex * 4 : null,
      bbwidth: row.sma20 > 0 ? 100 * (row.upper - row.lower) / row.sma20 : null,
      obv: Number.isFinite(row.volume) ? obv : null,
      vwap: cumulativeVolume > 0 ? cumulativeValue / cumulativeVolume : null,
      stochastic: k,
      willr: k === null ? null : k - 100,
      mfi: recentFlows.length && recentFlows.every(Number.isFinite) ? (totalFlow ? 100 * positiveFlow / totalFlow : 50) : null,
      rvol: baselineVolume > 0 && Number.isFinite(row.volume) ? row.volume / baselineVolume : null,
      plusDI: index >= 13 ? (atr > 0 ? 100 * gain / atr : 0) : null,
      minusDI: index >= 13 ? (atr > 0 ? 100 * loss / atr : 0) : null,
      adx: index >= 26 ? adx : null,
      stochasticSignal: signal.length === 3 && signal.every(Number.isFinite) ? average(signal) : null,
      cci: typicals.length ? (meanDeviation > 0 ? (typicalPrice - typicalMean) / (0.015 * meanDeviation) : 0) : null,
      roc: index >= 12 ? (row.close / rows[index - 12].close - 1) * 100 : null,
      donchianHigh: recent20.length ? Math.max(...recent20.map((item) => item.high)) : null,
      donchianLow: recent20.length ? Math.min(...recent20.map((item) => item.low)) : null,
      keltnerHigh: row.ema20 === null ? null : row.ema20 + 2 * atr20,
      keltnerLow: row.ema20 === null ? null : row.ema20 - 2 * atr20
    };
  });
}

export function comparePriceHistory(rows, comparisons) {
  const series = comparisons.map(({ symbol, candles }) => [symbol, new Map(candles.map((bar) => [bar.date, bar.close]))]);
  const covered = series.filter(([, prices]) => rows.some(({ date }) => prices.has(date)));
  const first = covered.length && rows.find(({ date }) => covered.every(([, prices]) => prices.has(date)));
  if (!first) return { rows: [], symbols: [] };
  return {
    symbols: covered.map(([symbol]) => symbol),
    rows: rows.filter(({ date }) => date >= first.date).map(({ date, close }) => ({
      date,
      primary: 100 * (close / first.close - 1),
      comparisons: Object.fromEntries(covered.map(([symbol, prices]) => [
        symbol, prices.has(date) ? 100 * (prices.get(date) / prices.get(first.date) - 1) : null
      ]))
    }))
  };
}

export function visibleVolumeProfile(rows, count = 16) {
  const priced = rows.filter(({ volume }) => Number.isFinite(volume) && volume > 0);
  if (!priced.length) return [];
  const low = Math.min(...priced.map((row) => row.low));
  const high = Math.max(...priced.map((row) => row.high));
  const step = (high - low) / count;
  if (step === 0) return [{ low, high, volume: priced.reduce((sum, row) => sum + row.volume, 0) }];
  const bins = Array.from({ length: count }, (_, i) => ({ low: low + i * step, high: low + (i + 1) * step, volume: 0 }));
  for (const row of priced) {
    bins[Math.min(count - 1, Math.floor((row.close - low) / step))].volume += row.volume;
  }
  return bins.reverse();
}

export function candlePatterns(rows, mode) {
  return rows.flatMap((row, index) => {
    const previous = rows[index - 1];
    const body = Math.abs(row.close - row.open);
    const range = row.high - row.low;
    if (mode === "doji" && range > 0 && body <= range * 0.1) return [{ date: row.date, name: "Doji" }];
    if (mode === "hammer" && body > 0 && body <= range / 3 &&
      Math.min(row.open, row.close) - row.low >= 2 * body &&
      row.high - Math.max(row.open, row.close) <= body) return [{ date: row.date, name: "Hammer shape" }];
    if (mode !== "engulfing" || !previous) return [];
    if (previous.close < previous.open && row.close > row.open &&
      row.open <= previous.close && row.close >= previous.open) return [{ date: row.date, name: "Bullish engulfing" }];
    if (previous.close > previous.open && row.close < row.open &&
      row.open >= previous.close && row.close <= previous.open) return [{ date: row.date, name: "Bearish engulfing" }];
    return [];
  });
}

export function backtestCrossovers(rows, fast, slow) {
  let cash = 1;
  let shares = 0;
  let peak = 1;
  let drawdown = 0;
  let trades = 0;
  const signals = [];
  const equity = rows.map((row, index) => {
    const before = rows[index - 2];
    const signal = rows[index - 1];
    if ([before?.[fast], before?.[slow], signal?.[fast], signal?.[slow]].every(Number.isFinite)) {
      const crossedUp = before[fast] <= before[slow] && signal[fast] > signal[slow];
      const crossedDown = before[fast] >= before[slow] && signal[fast] < signal[slow];
      if (!shares && crossedUp) {
        shares = cash / row.open;
        cash = 0;
        signals.push({ date: row.date, name: "Entry" });
      } else if (shares && crossedDown) {
        cash = shares * row.open;
        shares = 0;
        trades += 1;
        signals.push({ date: row.date, name: "Exit" });
      }
    }
    const value = cash + shares * row.close;
    peak = Math.max(peak, value);
    drawdown = Math.min(drawdown, 100 * (value / peak - 1));
    return { date: row.date, strategy: 100 * (value - 1), hold: 100 * (row.close / rows[0].open - 1) };
  });
  return { equity, drawdown, trades, signals };
}
