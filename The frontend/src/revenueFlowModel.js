const STAGES = [
  ["revenue", "Revenue"],
  ["grossProfit", "Gross profit"],
  ["operatingIncome", "Operating income"],
  ["incomeBeforeTax", "Income before taxes"],
  ["netIncomeFromContinuingOperations", "Income from continuing operations"],
  ["netIncome", "Net income"],
  ["bottomLineNetIncome", "Bottom-line net income"]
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

const line = (label, value) => ({ label, value });
const nonzero = (items) => items.filter(({ value }) => number(value) && value !== 0);
const sum = (items) => items.reduce((total, { value }) => total + value, 0);
const minus = (value) => number(value) ? -value : null;
const matches = (a, b) => number(a) && number(b) && Math.abs(a - b) < 1;

function operatingAdjustments(statement, filing) {
  const {
    operatingExpenses, researchAndDevelopmentExpenses, sellingGeneralAndAdministrativeExpenses,
    sellingAndMarketingExpenses, generalAndAdministrativeExpenses, otherExpenses
  } = statement;
  const reportedSga = sellingGeneralAndAdministrativeExpenses;
  const splitSga = nonzero([
    line("Selling and marketing", minus(sellingAndMarketingExpenses)),
    line("General and administrative", minus(generalAndAdministrativeExpenses))
  ]);
  const combined = line("Selling, general and administrative", minus(reportedSga));
  const sga = !reportedSga || matches(-sum(splitSga), reportedSga) ? splitSga :
    splitSga.length && -sum(splitSga) < reportedSga
      ? [...splitSga, line("Remaining selling, general and administrative expenses", minus(reportedSga) - sum(splitSga))]
      : [combined];
  const core = nonzero([line("Research and development", minus(researchAndDevelopmentExpenses)), ...sga]);
  const reduction = matches(filing?.restructuring?.value, otherExpenses)
    ? line("Restructuring charges", minus(otherExpenses))
    : line("Other reported operating expenses", minus(otherExpenses));
  const withOther = nonzero([...core, reduction]);
  if (!number(operatingExpenses)) return core;
  const target = -operatingExpenses;
  if (matches(sum(withOther), target)) return withOther;
  if (sum(core) < target) return [line("Operating expenses", target)];
  const known = sum(withOther) >= target ? withOther : core;
  return [...known, line("Remaining operating expenses", target - sum(known))];
}

function nonOperatingAdjustments(statement, change, filing) {
  const { totalOtherIncomeExpensesNet, interestIncome, interestExpense, netInterestIncome, nonOperatingIncomeExcludingInterest } = statement;
  const subtotal = number(totalOtherIncomeExpensesNet) ? totalOtherIncomeExpensesNet : change;
  const filed = nonzero([
    line("Interest income", filing?.interestIncome?.value),
    line("Interest expense", minus(filing?.interestExpense?.value)),
    line(filing?.otherIncome?.label || "Other non-operating income / expense", filing?.otherIncome?.value)
  ]);
  if (filed.length && matches(sum(filed), change)) return filed;
  const interest = nonzero([line("Interest income", interestIncome), line("Interest expense", minus(interestExpense))]);
  const netInterest = number(netInterestIncome) ? netInterestIncome : sum(interest);
  if (matches(subtotal, -netInterest) && interest.length === 1 && matches(nonOperatingIncomeExcludingInterest, netInterest * 2)) {
    return [line("Interest and other income / expense, net", subtotal)];
  }
  if (subtotal === 0 && netInterest !== 0 && !matches(netInterest + nonOperatingIncomeExcludingInterest, 0)) return [];
  const split = matches(sum(interest), netInterest) ? interest : [line("Net interest income / expense", netInterest)];
  const other = subtotal - netInterest;
  return [...split, line(other < 0 ? "Other non-operating expense" : "Other non-operating income", other)];
}

export function buildRevenueFlow(statement, breakdown, directCosts, filing) {
  const includeContinuing = number(statement.netIncomeFromContinuingOperations) &&
    (statement.netIncomeFromDiscontinuedOperations || statement.otherAdjustmentsToNetIncome ||
      !matches(statement.netIncomeFromContinuingOperations, statement.netIncome));
  const stages = STAGES.filter(([key]) => number(statement[key]) &&
    (key !== "netIncomeFromContinuingOperations" || includeContinuing) &&
    (key !== "bottomLineNetIncome" || !matches(statement.netIncome, statement.bottomLineNetIncome)))
    .map(([key, label]) => ({ key, label, value: statement[key] }));
  const taxes = line(statement.incomeTaxExpense < 0 ? "Tax benefit" : "Income tax", minus(statement.incomeTaxExpense));
  const belowTax = [
    line("Discontinued operations", statement.netIncomeFromDiscontinuedOperations),
    line("Other reported net income adjustments", statement.otherAdjustmentsToNetIncome)
  ];
  const minority = line("Net income attributable to noncontrolling interests",
    minus(filing?.noncontrolling?.value));
  if (number(minority.value) && matches(statement.netIncomeFromContinuingOperations + sum(nonzero([...belowTax, minority])), statement.netIncome)) {
    belowTax.push(minority);
  }
  const bridges = stages.slice(1).map((to, index) => {
    const from = stages[index];
    const change = to.value - from.value;
    let adjustments;
    switch (`${from.key}:${to.key}`) {
      case "revenue:grossProfit":
        adjustments = directCosts?.segments?.length
          ? directCosts.segments.map(({ label, value }) => line(label === "Unallocated revenue" ? "Other direct costs" : label, -value))
          : [line("Cost of revenue", minus(statement.costOfRevenue))];
        break;
      case "grossProfit:operatingIncome":
        adjustments = operatingAdjustments(statement, filing);
        break;
      case "operatingIncome:incomeBeforeTax":
        adjustments = nonOperatingAdjustments(statement, change, filing);
        break;
      case "incomeBeforeTax:netIncomeFromContinuingOperations":
        adjustments = [taxes];
        break;
      case "incomeBeforeTax:netIncome":
        adjustments = [taxes, ...belowTax];
        break;
      case "netIncomeFromContinuingOperations:netIncome":
        adjustments = belowTax;
        break;
      case "netIncome:bottomLineNetIncome":
        adjustments = [line("Net income deductions", minus(statement.netIncomeDeductions))];
        break;
      default:
        adjustments = [];
    }
    adjustments = nonzero(adjustments);
    const residual = change - sum(adjustments);
    if (Math.abs(residual) >= 1) adjustments.push(line("Unitemized difference", residual));
    return { from, to, change, adjustments };
  });
  const segments = breakdown?.segments || [];
  return { stages, bridges, segments, allSegments: segments };
}

function ribbonPath(x1, y1, x2, y2, width) {
  const mid = (x1 + x2) / 2;
  return `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2} v${width} C${mid},${y2 + width} ${mid},${y1 + width} ${x1},${y1 + width} Z`;
}

function wrapFlowLabel(text, maxLength) {
  const lines = [];
  for (const word of text.trim().split(/\s+/).flatMap((word) => {
    if (word.length <= maxLength) return [word];
    return Array.from({ length: Math.ceil(word.length / maxLength) }, (_, i) => word.slice(i * maxLength, (i + 1) * maxLength));
  })) {
    if (!word) continue;
    const current = lines.at(-1);
    if (current && current.length + word.length + 1 <= maxLength) lines[lines.length - 1] += " " + word;
    else lines.push(word);
  }
  return lines;
}

export function layoutRevenueFlow({ stages, bridges, segments }, format, signedFormat = format) {
  const left = segments.length ? 278 : 90;
  const width = Math.max(1060, left + 100 + (stages.length - 1) * 218);
  const signed = stages.some(({ value }) => value < 0);
  const paths = [], rects = [], labels = [];
  const spacing = (width - 90 - left) / Math.max(1, stages.length - 1);
  const segmentMagnitude = sum(segments.filter(({ value }) => value > 0));
  const max = Math.max(1, segmentMagnitude, ...stages.map(({ value }) => Math.abs(value)));
  const highest = Math.max(0, ...stages.map(({ value }) => value));
  const lowest = Math.min(0, ...stages.map(({ value }) => value));
  const range = Math.max(1, highest - lowest);
  const yAt = (value) => 47 + (highest - value + range * .08) / (range * 1.16) * 200;
  const half = 25;
  const top = signed ? yAt(stages[0]?.value || 0) : 162;
  const unit = signed ? 200 / (range * 1.16) : 121 / max;
  const detailY = signed ? 335 : 376;
  const label = (text, x, y, { color = "#f1f7fd", size = 14, align = "start", maxWidth = 165 } = {}) =>
    labels.push({ text, x, y, color, size, align, maxWidth });
  const rect = (x, y, w, h, color) => rects.push({ x, y, w, h, color });
  const band = (x1, y1, x2, y2, amount, color, opacity) => {
    if (amount > 0) paths.push({ d: ribbonPath(x1, y1, x2, y2, amount * unit), color, opacity });
  };

  let segmentBottom = 0;
  if (segments.length) {
    let added = 0;
    let deducted = 0;
    let rowTop = 26;
    const segmentScale = stages[0]?.value > 0 ? stages[0].value / sum(segments) : 1;
    const target = signed ? left - half : left;
    segments.forEach(({ label: name, value }, index) => {
      const amount = Math.abs(value) * segmentScale;
      const thickness = Math.max(3, amount * unit);
      const color = value < 0 ? RED : SEGMENT_COLORS[index % SEGMENT_COLORS.length];
      const lines = wrapFlowLabel(name, 26);
      const rowHeight = Math.max(48, lines.length * 16 + 28, thickness + 12);
      const y = rowTop + rowHeight / 2;
      const textTop = y - (lines.length - 1) * 8 - 4;
      const sourceY = y - amount * unit / 2;
      if (value >= 0) {
        band(221, sourceY, target, top + added, amount, color, .48);
        added += amount * unit;
      } else {
        band(target, top + stages[0].value * unit + deducted, 221, sourceY, amount, RED, .57);
        deducted += amount * unit;
      }
      rect(215, y - thickness / 2, 6, thickness, color);
      lines.forEach((text, i) => label(text, 12, textTop + i * 16, { maxWidth: 194, size: 12 }));
      label(format(value), 12, textTop + lines.length * 16, { color, size: 13, maxWidth: 194 });
      rowTop += rowHeight;
    });
    segmentBottom = rowTop;
  }

  if (signed) {
    const zero = yAt(0);
    rect(left - 36, zero, width - left + 2, 1, "#416078");
    label(format(0), left - 39, zero + 4, { color: MUTED, align: "end", size: 11 });
    stages.forEach(({ key, label: name, value }, index) => {
      const x = left + spacing * index;
      const y = yAt(value);
      const color = value < 0 ? RED : key === "revenue" ? BLUE : GREEN;
      rect(x - half, Math.min(y, zero), half * 2, Math.max(2, Math.abs(y - zero)), color);
      wrapFlowLabel(name, 24).forEach((text, i, lines) =>
        label(text, x, 274 - (lines.length - 1 - i) * 15, { align: "middle", size: 13 }));
      label(format(value), x, 296, { align: "middle", color, size: 16 });
    });
  } else {
    stages.forEach(({ label: name, value, key }, index) => {
      const x = left + spacing * index;
      rect(x, top, 8, Math.max(2, value * unit), index === 0 ? BLUE : GREEN);
      wrapFlowLabel(name, 24).forEach((text, i, lines) =>
        label(text, x + 3, 111 - (lines.length - 1 - i) * 15, { align: "middle", size: 13 }));
      label(format(value), x + 3, 137, { align: "middle", color: key === "revenue" ? BLUE : GREEN, size: 18 });
    });
  }

  let detailBottom = detailY;
  bridges.forEach(({ from, to, change, adjustments }, index) => {
    const x = left + spacing * index;
    const middle = x + spacing / 2;
    const next = x + spacing;
    const tone = change < 0 ? RED : change > 0 ? GREEN : MUTED;
    let anchorX = middle;
    let anchorY;

    if (signed) {
      const before = yAt(from.value);
      const after = yAt(to.value);
      anchorY = Math.max(before, after);
      if (change === 0) {
        rect(x + half, before, spacing - half * 2, 1.5, "#59758e");
      } else {
        const stepHalf = 19;
        const connector = spacing / 2 - half - stepHalf;
        rect(x + half, before, connector, 1.5, "#59758e");
        rect(middle - stepHalf, Math.min(before, after), stepHalf * 2, Math.max(2, Math.abs(after - before)), change < 0 ? "#c9576b" : "#30aa88");
        rect(middle + stepHalf, after, connector, 1.5, "#59758e");
      }
    } else {
      const carried = Math.min(from.value, to.value);
      band(x + 8, top, next, top, carried, index === 0 ? BLUE : GREEN, .43);
      anchorY = top + carried * unit;
      if (change !== 0) {
        const extra = Math.abs(change);
        const y = 338 - extra * unit;
        const branch = change < 0 ? x + spacing * .78 : x + spacing * .28;
        if (change < 0) band(x + 8, top + carried * unit, branch, y, extra, RED, .52);
        else band(branch + 5, y, next, top + carried * unit, extra, GREEN, .56);
        rect(branch, y, 5, Math.max(2, extra * unit), tone);
        anchorX = branch + 2;
        anchorY = Math.max(y + 2, 338);
      }
    }

    if (!adjustments.length) return;
    const elbow = detailY - 21;
    const guide = "#526e86";
    rect(anchorX, anchorY + 4, 1, elbow - anchorY - 4, guide);
    if (anchorX !== middle) rect(Math.min(middle, anchorX), elbow, Math.abs(middle - anchorX), 1, guide);
    rect(middle, elbow, 1, 8, guide);

    let y = detailY;
    for (const text of wrapFlowLabel(`${from.label} to ${to.label}`, 28)) {
      label(text, middle, y, { align: "middle", size: 11, color: MUTED, maxWidth: spacing - 16 });
      y += 14;
    }
    label(`Net change ${signedFormat(change)}`, middle, y + 4, { color: tone, align: "middle", size: 13 });
    y += 27;
    const inset = spacing / 2 - 9;
    for (const { label: name, value } of adjustments) {
      const lines = wrapFlowLabel(name, 23);
      lines.forEach((text, i) =>
        label(text, middle - inset, y + i * 15, { maxWidth: spacing - 81, color: MUTED, size: 11 }));
      label(signedFormat(value), middle + inset, y, { maxWidth: 70, color: value < 0 ? RED : GREEN, align: "end", size: 11 });
      y += Math.max(19, lines.length * 15 + 5);
    }
    detailBottom = Math.max(detailBottom, y);
  });
  const height = Math.max(403, segmentBottom + 23, detailBottom + 15);
  return { width, height, paths, rects, labels, signed };
}
