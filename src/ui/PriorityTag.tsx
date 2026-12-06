function priorityTone(value: string): "high" | "medium" | "low" | "other" {
  const p = value.toLowerCase();
  if (p.includes("high") || p.includes("выс") || p.includes("critical") || p.includes("крит")) {
    return "high";
  }
  if (p.includes("low") || p.includes("низ")) return "low";
  if (p.includes("medium") || p.includes("сред") || p.includes("normal") || p.includes("обыч")) {
    return "medium";
  }
  return "other";
}

export default function PriorityTag({ value }: { value?: string | null }) {
  if (!value) return null;
  return (
    <span className={`prio prio-${priorityTone(value)}`} title={`Приоритет: ${value}`}>
      {value}
    </span>
  );
}
