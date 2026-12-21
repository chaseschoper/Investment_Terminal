const SYMBOL = /^[A-Z0-9][A-Z0-9.-]{0,11}$/;

export function readReturnLink() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("research") !== "returns") return null;
  const symbols = [...new Set((params.get("symbols") || "").toUpperCase().split(","))];
  if (symbols.length > 2 || !symbols.every((symbol) => SYMBOL.test(symbol))) return null;
  const years = Number(params.get("years"));
  const end = params.get("end");
  return { symbols, years: [1, 3, 5].includes(years) ? years : 3, end: /^\d{4}-\d{2}-\d{2}$/.test(end || "") ? end : "" };
}
