/* Only the label shortener survives here. The correlation matrix that used
 * the rest was never rendered, and its colour scale was hardcoded to a
 * palette the product no longer uses. */
export function compactLabel(value, maxLength = 16) {
  const text = String(value ?? "");
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}...` : text;
}
