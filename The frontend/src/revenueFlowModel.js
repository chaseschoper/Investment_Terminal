const STAGES = [
  ["revenue", "Revenue"],
  ["grossProfit", "Gross profit"],
  ["operatingIncome", "Operating income"],
  ["incomeBeforeTax", "Pre-tax income"],
  ["netIncome", "Net income"]
];
const SEGMENT_COLORS = ["#79b4ff", "#82d5fb", "#a9a7fd", "#79cbd0", "#b1bfdc", "#7d9fbc"];
const BLUE = "#79b4ff";
const GREEN = "#53deae";
const RED = "#fb8196";
const MUTED = "#a8bcd1";
const number = Number.isFinite;

export function revenueFlowFormatters(currency) {
  const options = /^[A-Z]{3}$/.test(currency) ? { style: "currency", currency } : {};
  const amount = new Intl.NumberFormat("en-US", { ...options, notation: "compact", maximumFractionDigits: 2 });
  const signed = new Intl.NumberFormat("en-US", { ...options, notation: "compact", maximumFractionDigits: 2, signDisplay: "exceptZero" });
  const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" });
  return {
    amount: (value) => number(value) ? amount.format(value) : "—",
    signed: (value) => number(value) ? signed.format(value) : "—",
    change: (current, prior) => number(current) && number(prior) && prior !== 0 && Math.sign(current) === Math.sign(prior)
      ? percent.format((current - prior) / Math.abs(prior))
      : null
  };
}

function operatingAdjustments(statement) {
  const total = statement.operatingExpenses;
  if (!number(total)) return [];
  const research = statement.researchAndDevelopmentExpenses;
  const selling = statement.sellingGeneralAndAdministrativeExpenses;
  const itemized = [
    { label: "Research and development", value: research },
    { label: "Selling, general and administrative", value: selling }
  ].filter(({ value }) => number(value) && value > 0);
  const remainder = total - itemized.reduce((sum, { value }) => sum + value, 0);
  if (!itemized.length || remainder < 0) return [{ label: "Operating expenses", value: -total }];
  return [
    ...itemized.map(({ label, value }) => ({ label, value: -value })),
    { label: "Other operating expenses", value: -remainder }
  ];
}

export function buildRevenueFlow(statement, breakdown) {
  const stages = STAGES.filter(([key]) => number(statement[key]))
    .map(([key, label]) => ({ key, label, value: statement[key] }));
  const bridges = stages.slice(1).map((to, index) => {
    const from = stages[index];
    const id = `${from.key}:${to.key}`;
    const change = to.value - from.value;
    let adjustments;
    switch (id) {
      case "revenue:grossProfit":
        adjustments = [{ label: "Cost of revenue", value: -statement.costOfRevenue }];
        break;
      case "grossProfit:operatingIncome":
        adjustments = operatingAdjustments(statement);
        break;
      case "operatingIncome:incomeBeforeTax":
        adjustments = [{ label: "Non-operating income / expense", value: statement.totalOtherIncomeExpensesNet }];
        break;
      case "incomeBeforeTax:netIncome":
        adjustments = [{ label: statement.incomeTaxExpense < 0 ? "Tax benefit" : "Income tax", value: -statement.incomeTaxExpense }];
        break;
      default:
        adjustments = [];
    }
    adjustments = adjustments.filter((row) => number(row.value) && row.value !== 0);
    const residual = change - adjustments.reduce((sum, row) => sum + row.value, 0);
    if (Math.abs(residual) > .01) adjustments.push({ label: "Other adjustments", value: residual });
    return { from, to, change, adjustments };
  });
  const allSegments = breakdown?.segments || [];
  const segmentRows = allSegments.filter(({ label }) => label !== "Unallocated revenue");
  const segments = segmentRows.length > 6 ? segmentRows.slice(0, 5) : segmentRows;
  if (segmentRows.length > 6) {
    segments.push({ label: "Other reported segments", value: segmentRows.slice(5).reduce((sum, row) => sum + row.value, 0) });
  }
  segments.push(...allSegments.filter(({ label }) => label === "Unallocated revenue"));
  return { stages, bridges, segments, allSegments };
}

function ribbonPath(x1, y1, x2, y2, width) {
  const mid = (x1 + x2) / 2;
  return `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2} v${width} C${mid},${y2 + width} ${mid},${y1 + width} ${x1},${y1 + width} Z`;
}

export function layoutRevenueFlow({ stages, bridges, segments }, format) {
  const width = 1060;
  const height = 388;
  const signed = stages.some(({ value }) => value < 0);
  const paths = [], rects = [], labels = [];
  const max = Math.max(1, ...stages.map(({ value }) => Math.abs(value)));
  const label = (text, x, y, { color = "#f1f7fd", size = 14, align = "start", maxWidth = 165 } = {}) =>
    labels.push({ text, x, y, color, size, align, maxWidth });
  const rect = (x, y, w, h, color) => rects.push({ x, y, w, h, color });

  if (signed) {
    const zero = 190;
    const spacing = width / stages.length;
    rect(35, zero, width - 70, 1, "#416078");
    stages.forEach(({ key, label: name, value }, index) => {
      const x = spacing * (index + .5);
      const h = Math.max(2, Math.abs(value) / max * 112);
      const color = value < 0 ? RED : key === "revenue" ? BLUE : GREEN;
      rect(x - 25, value < 0 ? zero : zero - h, 50, h, color);
      label(name, x, 343, { align: "middle" });
      label(format(value), x, 367, { align: "middle", color, size: 17 });
    });
    return { width, height, paths, rects, labels, signed };
  }

  const start = segments.length ? 220 : 70;
  const spacing = (width - 112 - start) / Math.max(1, stages.length - 1);
  const top = 166;
  const unit = 136 / max;
  const band = (x1, y1, x2, y2, amount, color, opacity) => {
    if (amount > 0) paths.push({ d: ribbonPath(x1, y1, x2, y2, amount * unit), color, opacity });
  };
  if (segments.length) {
    const revenue = stages[0].value;
    const segmentTotal = segments.reduce((sum, row) => sum + row.value, 0);
    let offset = 0;
    segments.forEach(({ label: name, value }, index) => {
      const amount = value * revenue / segmentTotal;
      const color = SEGMENT_COLORS[index % SEGMENT_COLORS.length];
      const y = 28 + (index + .5) * (height - 50) / segments.length;
      band(163, y - amount * unit / 2, start, top + offset, amount, color, .48);
      rect(157, y - Math.max(3, amount * unit) / 2, 6, Math.max(3, amount * unit), color);
      label(name.length > 23 ? name.slice(0, 21) + "…" : name, 12, y - 4, { maxWidth: 143, size: 12 });
      label(format(value), 12, y + 14, { color, size: 13, maxWidth: 143 });
      offset += amount * unit;
    });
  }

  stages.forEach(({ label: name, value, key }, index) => {
    const x = start + spacing * index;
    rect(x, top, 8, Math.max(2, value * unit), index === 0 ? BLUE : GREEN);
    label(name, x + 3, 112, { align: "middle" });
    label(format(value), x + 3, 138, { align: "middle", color: key === "revenue" ? BLUE : GREEN, size: 18 });
  });

  bridges.forEach(({ from, to, change, adjustments }, index) => {
    const x = start + spacing * index;
    const next = x + spacing;
    const carried = Math.min(from.value, to.value);
    band(x + 8, top, next, top, carried, index === 0 ? BLUE : GREEN, .43);
    if (change === 0) return;
    const extra = Math.abs(change);
    const name = adjustments.length === 1 ? adjustments[0].label : change < 0 ? "Net deductions" : "Net additions";
    const y = height - 50 - extra * unit;
    const branch = change < 0 ? x + spacing * .78 : x + spacing * .28;
    if (change < 0) {
      band(x + 8, top + carried * unit, branch, y, extra, RED, .52);
    } else {
      band(branch + 5, y, next, top + carried * unit, extra, GREEN, .56);
    }
    rect(branch, y, 5, Math.max(2, extra * unit), change < 0 ? RED : GREEN);
    label(name, x + spacing / 2, height - 34, { align: "middle", size: 12, color: MUTED });
    label(format(change), x + spacing / 2, height - 14, { align: "middle", color: change < 0 ? RED : GREEN });
  });
  return { width, height, paths, rects, labels, signed };
}
