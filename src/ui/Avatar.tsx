const COLORS = ["#5b7c99", "#8a6f9e", "#4f8a78", "#a06a6a", "#7b7b45", "#5f6f9e", "#9a6b4f"];

function initials(name?: string | null): string {
  if (!name?.trim()) return "—";
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
}

function colorFor(name?: string | null): string {
  if (!name) return "#4a4a55";
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return COLORS[hash % COLORS.length];
}

export default function Avatar({
  name,
  size = "sm",
}: {
  name?: string | null;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={`avatar avatar-${size}`}
      style={{ background: colorFor(name) }}
      aria-hidden="true"
      title={name ?? "Исполнитель не назначен"}
    >
      {initials(name)}
    </span>
  );
}
