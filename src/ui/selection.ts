/** Следующий выбранный id при ↑/↓; на краях не зацикливаемся. */
export function nextSelection(
  ids: string[],
  current: string | null,
  delta: number,
): string | null {
  if (ids.length === 0) return null;
  const index = current ? ids.indexOf(current) : -1;
  if (index === -1) return delta > 0 ? ids[0] : ids[ids.length - 1];
  const next = Math.max(0, Math.min(ids.length - 1, index + delta));
  return ids[next];
}
