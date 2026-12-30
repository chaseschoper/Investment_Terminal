const WIDTH = 1200;
const MARGIN = 46;
const INNER = WIDTH - 2 * MARGIN;
const ROW = 47;
const GAP = 14;
const WHITE = "#f4f8ff";
const MUTED = "#a8bcd1";
const TEAL = "#65e4cb";
const BLUE = "#79b4ff";
const GRID = "#2a4055";
const PALETTE = [TEAL, BLUE, "#f5c478", "#c6a8ff", "#f092a9", "#9edf88"];

const textOf = (value) => String(typeof value === "object" ? value?.text ?? value?.symbol ?? "—" : value ?? "—");
const slug = (value) => String(value || "research").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, index) =>
  list.slice(index * size, (index + 1) * size));
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
const numberLabel = (value) => compact.format(value);
const revenueFlowScale = (diagram) => Math.min(1, (INNER - 24) / diagram.width);

function blocksForPages(blocks) {
  return blocks.flatMap((block) => {
    if (block.type === "table") {
      if (!block.rows.length) return [];
      const groups = block.columns.length > 9 ? chunks(block.columns.slice(1).map((_, index) => index + 1), 8)
        .map((indices) => [0, ...indices]) : [block.columns.map((_, index) => index)];
      return groups.flatMap((indices, group) => chunks(block.rows, 17).map((rows, index) => ({
        ...block,
        title: block.title + (groups.length > 1 || index ? ` · ${[groups.length > 1 ? `Columns ${group + 1}/${groups.length}` : "", index ? "continued" : ""].filter(Boolean).join(" · ")}` : ""),
        columns: indices.map((column) => block.columns[column]),
        rows: rows.map((row) => indices.map((column) => row[column]))
      })));
    }
    if (block.type === "calendar") {
      return chunks(block.days, 5).flatMap((days) => {
        const parts = Math.max(1, ...days.map(({ events }) => Math.ceil(events.length / 11)));
        return Array.from({ length: parts }, (_, index) => ({
          ...block,
          title: block.title + (parts > 1 ? ` · ${index + 1}/${parts}` : ""),
          days: days.map((day) => ({ ...day, events: day.events.slice(index * 11, (index + 1) * 11) }))
        }));
      });
    }
    if (block.type === "chart") {
      const series = block.series.filter(({ key }) => block.rows.some((row) => Number.isFinite(row[key])));
      const groups = chunks(series, 12);
      return groups.map((items, index) => ({
        ...block,
        title: block.title + (groups.length > 1 ? ` · ${index + 1}/${groups.length}` : ""),
        series: items
      }));
    }
    return [block];
  });
}

function blockHeight(block) {
  if (block.type === "table") return 47 + (block.rows.length + 1) * ROW;
  if (block.type === "chart") return 395 + Math.ceil(block.series.length / 3) * 27;
  if (block.type === "stats") return 48 + Math.ceil(block.items.length / 4) * 84;
  if (block.type === "mix") return Math.max(242, 57 + block.items.length * 36);
  if (block.type === "bridge") return 60 + block.rows.length * 45;
  if (block.type === "revenue-flow") return Math.ceil(block.diagram.height * revenueFlowScale(block.diagram)) + 70;
  if (block.type === "calendar") return 105 + Math.max(1, ...block.days.map(({ events }) => events.length)) * 79;
  return 115;
}

function makePages(blocks) {
  const pages = [];
  let height = 0;
  for (const block of blocksForPages(blocks)) {
    const nextHeight = blockHeight(block) + GAP;
    if (!pages.length || height + nextHeight > 1090) {
      pages.push([]);
      height = 0;
    }
    pages.at(-1).push(block);
    height += nextHeight;
  }
  return pages;
}

async function loadImage(url) {
  if (!url) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  let objectUrl;
  try {
    const response = await fetch(url, { cache: "force-cache", signal: controller.signal });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) return null;
    objectUrl = URL.createObjectURL(await response.blob());
    const image = new Image();
    await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = reject; image.src = objectUrl; });
    return image;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

async function loadCompanyArtwork(url) {
  const image = await loadImage(url);
  if (!image) return null;

  const sample = document.createElement("canvas");
  sample.width = 40;
  sample.height = 40;
  const ctx = sample.getContext("2d");
  if (!ctx) return { image, background: "#eef4fa" };
  const scale = Math.min(sample.width / image.naturalWidth, sample.height / image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  ctx.drawImage(image, (sample.width - width) / 2, (sample.height - height) / 2, width, height);
  const { data } = ctx.getImageData(0, 0, sample.width, sample.height);
  let visible = 0;
  let brightness = 0;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] / 255;
    visible += alpha;
    brightness += alpha * (.2126 * data[i] + .7152 * data[i + 1] + .0722 * data[i + 2]);
  }
  if (visible < 2) return null;
  return { image, background: brightness / visible >= 155 ? "#0c1723" : "#eef4fa" };
}

async function loadLogos(apiUrl, companies, blocks, brandSrc) {
  const base = String(apiUrl || "").replace(/\/$/, "").replace(/\/api$/, "");
  const symbols = new Map();
  for (const company of companies) symbols.set(company.symbol, company.logo);
  for (const block of blocks) {
    if (block.type === "calendar") {
      for (const day of block.days) for (const { symbol, logo } of day.events) symbols.set(symbol, logo);
    }
    if (block.type !== "table") continue;
    for (const row of block.rows) for (const cell of row) {
      if (cell?.symbol && !symbols.has(cell.symbol)) symbols.set(cell.symbol, cell.logo);
    }
  }
  const promise = loadImage(brandSrc || "/mrktrally-icon.png");
  const logos = new Map();
  for (const group of chunks([...symbols], 10)) {
    await Promise.all(group.map(async ([symbol, provider]) => {
      const endpoint = `${base}/api/company-logo/${encodeURIComponent(symbol)}`;
      const providerUrl = provider && provider !== endpoint ? provider : null;
      const artwork = await loadCompanyArtwork(endpoint)
        || await loadCompanyArtwork(providerUrl)
        || (providerUrl?.startsWith("https://") && !providerUrl.startsWith(`${base}/api/`)
          ? await loadCompanyArtwork(`${base}/api/image-proxy?url=${encodeURIComponent(providerUrl)}`)
          : null);
      if (artwork) logos.set(symbol, artwork);
    }));
  }
  return { brand: { image: await promise }, logos };
}

function drawText(ctx, value, x, y, width, { size = 20, min = 14, color = WHITE, align = "left", weight = 600 } = {}) {
  let label = textOf(value);
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  const font = (fontSize) => { ctx.font = `${weight} ${fontSize}px system-ui, sans-serif`; };
  font(size);
  while (ctx.measureText(label).width > width && size > min) font(--size);
  if (ctx.measureText(label).width > width) {
    while (label.length && ctx.measureText(label + "…").width > width) label = label.slice(0, -1);
    label += "…";
  }
  ctx.fillText(label, x, y);
}

function drawWrapped(ctx, value, x, y, width, lineHeight = 23) {
  ctx.font = "500 18px system-ui, sans-serif";
  const lines = [];
  let line = "";
  for (const word of textOf(value).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  lines.slice(0, 3).forEach((part, index) => drawText(ctx, part, x, y + index * lineHeight, width, { size: 18, color: MUTED }));
}

function box(ctx, x, y, width, height, radius, color, stroke) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  ctx.fillStyle = color;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
}

function imageTile(ctx, artwork, label, x, y, size, brand = false) {
  const { image, background = "#eef4fa" } = artwork || {};
  box(ctx, x, y, size, size, 9, brand ? "#080e15" : background, brand || background === "#0c1723" ? GRID : null);
  if (!image) {
    drawText(ctx, label, x + size / 2, y + size / 2, size - 6, {
      size: 16, min: 10, weight: 850, align: "center", color: brand ? TEAL : "#111b29"
    });
    return;
  }
  const ratio = Math.min((size - 8) / image.width, (size - 8) / image.height);
  const width = image.width * ratio;
  const height = image.height * ratio;
  ctx.drawImage(image, x + (size - width) / 2, y + (size - height) / 2, width, height);
}

function panelHeading(ctx, title, y) {
  drawText(ctx, title, MARGIN + 21, y + 23, INNER - 42, { size: 23, weight: 750 });
}

function drawTable(ctx, block, top, logos) {
  const startX = MARGIN + 14;
  const startY = top + 43;
  const available = INNER - 28;
  const totalColumns = block.columns.length;
  const first = block.firstWidth ?? Math.max(182, available / totalColumns);
  const width = totalColumns > 1 ? (available - first) / (totalColumns - 1) : available;
  const left = (index) => index ? startX + first + (index - 1) * width : startX;
  const cellWidth = (index) => index ? width : first;
  box(ctx, startX, startY, available, ROW - 2, 7, "#1c3347");
  block.columns.forEach((header, index) => drawText(ctx, header, left(index) + 10, startY + ROW / 2, cellWidth(index) - 18,
    { size: 17, min: 11, weight: 750, color: "#bde9ef" }));
  block.rows.forEach((row, rowIndex) => {
    const y = startY + (rowIndex + 1) * ROW;
    if (rowIndex % 2 === 0) box(ctx, startX, y, available, ROW - 2, 5, "#122234");
    row.forEach((cell, index) => {
      const x = left(index) + 10;
      if (cell?.symbol) imageTile(ctx, logos.get(cell.symbol), cell.symbol, x, y + 8, 30);
      const offset = cell?.symbol ? 38 : 0;
      drawText(ctx, cell, x + offset, y + ROW / 2, cellWidth(index) - 19 - offset, {
        color: cell?.color || (index ? WHITE : "#c1d4e8"), size: 17, min: 11, weight: index ? 650 : 750
      });
    });
  });
}

function drawChart(ctx, { rows, series, xKey = "label", format = numberLabel, formatRight = numberLabel }, top) {
  const right = series.some(({ axis }) => axis === "right");
  const x = MARGIN + 96;
  const y = top + 58;
  const width = INNER - 96 - (right ? 96 : 30);
  const height = 268;
  const group = series.filter((line) => line.type === "bar" && !line.stack);
  const getRange = (axis) => {
    const lines = series.filter((line) => (line.axis || "left") === axis);
    let min = Infinity;
    let max = -Infinity;
    for (const row of rows) {
      const stacks = new Map();
      for (const { key, type, stack } of lines) {
        const value = row[key];
        if (!Number.isFinite(value)) continue;
        if (type === "bar") { min = Math.min(min, 0); max = Math.max(max, 0); }
        if (stack) {
          const id = `${stack}${value < 0 ? "-" : "+"}`;
          stacks.set(id, (stacks.get(id) || 0) + value);
        } else { min = Math.min(min, value); max = Math.max(max, value); }
      }
      for (const value of stacks.values()) { min = Math.min(min, value); max = Math.max(max, value); }
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) return [0, 1];
    if (min === max) return min === 0 ? [-1, 1] : [min - Math.abs(min) * .05, max + Math.abs(max) * .05];
    const padding = (max - min) * .06;
    return [min === 0 ? 0 : min - padding, max === 0 ? 0 : max + padding];
  };
  const leftRange = getRange("left");
  const rightRange = getRange("right");
  const scaleY = (value, axis = "left") => {
    const [min, max] = axis === "right" ? rightRange : leftRange;
    return y + height * (max - value) / (max - min);
  };
  const step = width / rows.length;
  const xAt = (index) => x + step * (index + .5);
  for (let i = 0; i <= 4; i++) {
    const tickY = y + i * height / 4;
    ctx.fillStyle = GRID;
    ctx.fillRect(x, tickY, width, 1);
    drawText(ctx, format(leftRange[1] - i * (leftRange[1] - leftRange[0]) / 4), x - 9, tickY, 78, { size: 14, min: 11, align: "right", color: MUTED });
    if (right) drawText(ctx, formatRight(rightRange[1] - i * (rightRange[1] - rightRange[0]) / 4), x + width + 9, tickY, 76, { size: 14, min: 11, color: TEAL });
  }
  const ticks = Math.min(6, rows.length);
  for (let index = 0; index < ticks; index++) {
    const point = Math.round(index * (rows.length - 1) / Math.max(1, ticks - 1));
    const anchor = point === 0 ? Math.max(x + 42, xAt(point))
      : point === rows.length - 1 ? Math.min(x + width - 42, xAt(point)) : xAt(point);
    drawText(ctx, rows[point][xKey], anchor, y + height + 20, 125, { size: 14, align: "center", color: MUTED });
  }
  const stackValues = new Map();
  for (const [index, line] of series.entries()) {
    const color = line.color || PALETTE[index % PALETTE.length];
    if (line.type === "bar") {
      const barWidth = Math.max(2, Math.min(40, step * .7 / (line.stack ? 1 : Math.max(1, group.length))));
      rows.forEach((row, rowIndex) => {
        const value = row[line.key];
        if (!Number.isFinite(value)) return;
        const stack = `${rowIndex}|${line.stack}|${value < 0 ? "-" : "+"}`;
        const baseline = line.stack ? stackValues.get(stack) || 0 : 0;
        if (line.stack) stackValues.set(stack, baseline + value);
        const barX = xAt(rowIndex) + (line.stack ? -.5 : group.indexOf(line) - group.length / 2) * barWidth;
        const first = scaleY(baseline, line.axis);
        const second = scaleY(baseline + value, line.axis);
        ctx.fillStyle = color;
        ctx.globalAlpha = right ? .72 : .94;
        ctx.fillRect(barX, Math.min(first, second), Math.max(1, barWidth - 1), Math.max(1, Math.abs(first - second)));
        ctx.globalAlpha = 1;
      });
    }
  }
  series.forEach((line, index) => {
    if (line.type === "bar") return;
    const color = line.color || PALETTE[index % PALETTE.length];
    let first = null;
    let count = 0;
    ctx.beginPath();
    rows.forEach((row, rowIndex) => {
      if (!Number.isFinite(row[line.key])) {
        if (!line.connect) first = null;
        return;
      }
      const point = [xAt(rowIndex), scaleY(row[line.key], line.axis)];
      if (first) ctx.lineTo(...point);
      else ctx.moveTo(...point);
      first = point;
      count++;
    });
    ctx.lineWidth = right && line.axis === "right" ? 5 : 3;
    ctx.strokeStyle = color;
    ctx.lineJoin = "round";
    if (line.axis === "right" || line.dashed) ctx.setLineDash([8, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (count === 1 && first) {
      ctx.beginPath();
      ctx.arc(...first, 5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
  });
  series.forEach((line, index) => {
    const legendX = MARGIN + 25 + (index % 3) * (INNER - 40) / 3;
    const legendY = top + 374 + Math.floor(index / 3) * 27;
    ctx.fillStyle = line.color || PALETTE[index % PALETTE.length];
    ctx.fillRect(legendX, legendY - 3, 21, 6);
    drawText(ctx, line.label, legendX + 30, legendY, (INNER - 40) / 3 - 36, { size: 16, min: 12, color: MUTED });
  });
}

function drawStats(ctx, block, top) {
  const size = (INNER - 52) / 4;
  block.items.forEach(([label, value, color], index) => {
    const x = MARGIN + 14 + (index % 4) * (size + 8);
    const y = top + 43 + Math.floor(index / 4) * 84;
    box(ctx, x, y, size, 75, 9, "#172b3d");
    drawText(ctx, label, x + 12, y + 20, size - 24, { size: 15, min: 12, color: MUTED });
    drawText(ctx, value, x + 12, y + 49, size - 24, { size: 27, weight: 750, color: color || WHITE });
  });
}

function drawMix(ctx, block, top) {
  let angle = -Math.PI / 2;
  const x = MARGIN + 133;
  const y = top + blockHeight(block) / 2 + 12;
  block.items.forEach(({ label, value, share, color }, index) => {
    const finish = angle + share * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(x, y, 77, angle, finish);
    ctx.arc(x, y, 47, finish, angle, true);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    angle = finish;
    const line = top + 52 + index * 36;
    ctx.fillRect(MARGIN + 247, line - 5, 13, 10);
    drawText(ctx, label, MARGIN + 270, line, 470, { color: WHITE });
    drawText(ctx, `${(share * 100).toFixed(1)}%`, WIDTH - MARGIN - 205, line, 110, { align: "right", color: MUTED });
    drawText(ctx, value, WIDTH - MARGIN - 22, line, 160, { align: "right", weight: 760 });
  });
}

function drawBridge(ctx, block, top) {
  const floor = Math.min(0, ...block.rows.flatMap(({ start, end }) => [start, end]));
  const ceiling = Math.max(0, ...block.rows.flatMap(({ start, end }) => [start, end]));
  const range = Math.max(1, ceiling - floor);
  const scale = (value) => (value - floor) / range * 630;
  block.rows.forEach(({ label, text, start, end, color }, index) => {
    const y = top + 57 + index * 45;
    const x = MARGIN + 230;
    drawText(ctx, label, MARGIN + 22, y, 195, { size: 18, color: MUTED });
    box(ctx, x, y - 8, 630, 16, 5, GRID);
    ctx.fillStyle = "#87a0b7";
    ctx.fillRect(x + scale(0), y - 10, 1, 20);
    box(ctx, x + scale(Math.min(start, end)), y - 8, Math.max(2, Math.abs(scale(start) - scale(end))), 16, 4, color);
    drawText(ctx, text, WIDTH - MARGIN - 24, y, 185, { size: 22, align: "right", color });
  });
}

function drawCalendar(ctx, block, top, logos) {
  const width = (INNER - 24) / block.days.length;
  for (const [index, day] of block.days.entries()) {
    const x = MARGIN + 12 + index * width;
    box(ctx, x + 3, top + 44, width - 7, 43, 7, "#1c3347");
    drawText(ctx, day.weekday, x + 12, top + 55, width - 23, { size: 16, weight: 780 });
    drawText(ctx, day.shortDate, x + 12, top + 73, width - 23, { size: 13, color: TEAL });
    if (!day.events.length) drawText(ctx, "No qualifying reports", x + 12, top + 115, width - 23, { size: 13, color: MUTED });
    day.events.forEach(({ symbol, company, cap, estimates, actuals }, position) => {
      const y = top + 97 + position * 79;
      box(ctx, x + 3, y, width - 7, 73, 7, position % 2 ? "#112135" : "#172a3d");
      imageTile(ctx, logos.get(symbol), symbol, x + 11, y + 7, 25);
      drawText(ctx, symbol, x + 42, y + 10, width - 54, { size: 15, weight: 850, color: TEAL });
      drawText(ctx, company, x + 42, y + 25, width - 54, { size: 12, min: 9, color: WHITE });
      drawText(ctx, `Market cap ${cap}`, x + 11, y + 39, width - 23, { size: 11, min: 9, color: MUTED });
      drawText(ctx, estimates, x + 11, y + 52, width - 23, { size: 11, min: 9, color: MUTED });
      drawText(ctx, actuals, x + 11, y + 64, width - 23, { size: 11, min: 9, color: TEAL });
    });
  }
}

async function renderPage(data, page, index, total, artwork) {
  const companies = (data.companies || []).slice(0, 12);
  const companyRows = Math.ceil(companies.length / 6);
  const headerHeight = 155 + 45 * companyRows;
  const contentHeight = page.reduce((sum, block) => sum + blockHeight(block) + GAP, 0);
  const height = Math.max(630, headerHeight + contentHeight + 56);
  const canvas = document.createElement("canvas");
  const density = 1.5;
  canvas.width = WIDTH * density;
  canvas.height = Math.ceil(height * density);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Image export is unavailable in this browser.");
  ctx.scale(density, density);
  const background = ctx.createLinearGradient(0, 0, WIDTH, height);
  background.addColorStop(0, "#103138");
  background.addColorStop(.43, "#0b1726");
  background.addColorStop(1, "#07101d");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, WIDTH, height);
  ctx.fillStyle = TEAL;
  ctx.fillRect(0, 0, WIDTH, 5);
  imageTile(ctx, artwork.brand, "MR", MARGIN, 25, 43, true);
  drawText(ctx, "Powered by MrktRally", MARGIN + 54, 47, 530, { size: 20, weight: 750, color: TEAL });
  drawText(ctx, total > 1 ? `PAGE ${index + 1} / ${total}` : "mrktrally.com",
    WIDTH - MARGIN, 47, 230, { size: 16, align: "right", color: MUTED });
  drawText(ctx, data.title, MARGIN, 97, INNER, { size: 49, min: 25, weight: 790 });
  drawText(ctx, data.subtitle, MARGIN, 134, INNER, { size: 20, color: MUTED });

  companies.forEach(({ symbol, name }, companyIndex) => {
    const x = MARGIN + (companyIndex % 6) * (INNER / 6);
    const y = 149 + Math.floor(companyIndex / 6) * 45;
    imageTile(ctx, artwork.logos.get(symbol), symbol, x, y, 33);
    drawText(ctx, symbol, x + 42, y + 10, INNER / 6 - 48, { size: 16, weight: 800, color: TEAL });
    drawText(ctx, name || "", x + 42, y + 25, INNER / 6 - 48, { size: 13, min: 11, color: MUTED });
  });

  let y = headerHeight;
  for (const block of page) {
    const blockSize = blockHeight(block);
    box(ctx, MARGIN, y, INNER, blockSize, 13, "#0e1d2c", GRID);
    panelHeading(ctx, block.title, y);
    if (block.type === "table") drawTable(ctx, block, y, artwork.logos);
    else if (block.type === "chart") drawChart(ctx, block, y);
    else if (block.type === "stats") drawStats(ctx, block, y);
    else if (block.type === "mix") drawMix(ctx, block, y);
    else if (block.type === "bridge") drawBridge(ctx, block, y);
    else if (block.type === "revenue-flow") drawRevenueFlow(ctx, block.diagram, y);
    else if (block.type === "calendar") drawCalendar(ctx, block, y, artwork.logos);
    else if (block.type === "note") drawWrapped(ctx, block.text, MARGIN + 21, y + 52, INNER - 42);
    y += blockSize + GAP;
  }

  drawText(ctx, "mrktrally.com", MARGIN, height - 23, 240, { size: 16, color: TEAL });
  drawText(ctx, data.footer || "MrktRally research", WIDTH - MARGIN, height - 23, INNER - 245,
    { size: 15, color: MUTED, align: "right" });
  return new Promise((resolve, reject) => canvas.toBlob((blob) => {
    if (blob) resolve(blob);
    else reject(new Error("The image couldn’t be rendered."));
  }, "image/png"));
}

function drawRevenueFlow(ctx, diagram, y) {
  const scale = revenueFlowScale(diagram);
  ctx.save();
  ctx.translate(MARGIN + (INNER - diagram.width * scale) / 2, y + 52);
  ctx.scale(scale, scale);
  ctx.translate(0, -diagram.viewTop);
  for (const { d, color, opacity } of diagram.paths) {
    ctx.globalAlpha = opacity;
    ctx.fillStyle = color;
    ctx.fill(new Path2D(d));
  }
  ctx.globalAlpha = 1;
  for (const rect of diagram.rects) {
    ctx.fillStyle = rect.color;
    ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  }
  for (const { text, x, y, color, size, align, maxWidth } of diagram.labels) {
    drawText(ctx, text, x, y - 4, maxWidth, { size, min: 9, color,
      align: align === "middle" ? "center" : align === "end" ? "right" : "left" });
  }
  ctx.restore();
}

function saveBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function downloadResearchImage(apiUrl, data) {
  const pages = makePages(data.blocks);
  if (!pages.length) throw new Error("There is no data to export yet.");
  const artwork = await loadLogos(apiUrl, data.companies || [], data.blocks, data.brandSrc);
  const filename = `mrktrally-${slug(data.filename || data.title)}`;
  if (pages.length === 1) return saveBlob(filename + ".png", await renderPage(data, pages[0], 0, 1, artwork));

  const { zipSync } = await import("fflate");
  const images = {};
  for (const [index, page] of pages.entries()) {
    const blob = await renderPage(data, page, index, pages.length, artwork);
    images[`${filename}-${String(index + 1).padStart(2, "0")}.png`] = new Uint8Array(await blob.arrayBuffer());
  }
  return saveBlob(filename + ".zip", new Blob([zipSync(images, { level: 0 })], { type: "application/zip" }));
}
