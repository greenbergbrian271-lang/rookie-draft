/** For stats. Shows a number with at most 2 decimals and never adds any: 289.0714 -> "289.07", 94.00000003 -> "94", 8.5 -> "8.5". */
export function num2(value: number | null | undefined, places = 2): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return String(Number(value.toFixed(places)) + 0);
}
/** Grades and scores always show exactly 2 decimals, so a column of them lines up: 95 -> "95.00". */
export function grade2(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  const text = value.toFixed(2);
  return text === "-0.00" ? "0.00" : text;
}
/** Same rule for table cells that may hold text ("62.5714%", "1,204", "6-2"). Anything that isn't a plain number is left alone. */
export function capDecimals(value: unknown): string {
  if (typeof value === "number") return num2(value);
  const text = String(value ?? "").trim(),
    m = text.match(/^(-?)([\d,]*)\.(\d+)(%?)$/);
  if (!m) return text;
  const grouped = m[2].includes(","),
    n = Number(m[1] + (m[2].replace(/,/g, "") || "0") + "." + m[3]),
    out = grouped ? Number(num2(n)).toLocaleString("en-US", { maximumFractionDigits: 2 }) : num2(n);
  return out + m[4];
}
