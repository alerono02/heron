export function fieldsToRows(fields: [string, string, string][]) {
  const half = Math.ceil(fields.length / 2);
  return [fields.slice(0, half), fields.slice(half)];
}
