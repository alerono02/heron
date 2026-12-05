import type { DigestItem } from "../api";
import { projectColor } from "./ListPane";

export default function Digest({
  items,
  onSelect,
  projects = [],
}: {
  items: DigestItem[];
  onSelect: (taskId: string) => void;
  projects?: { id: string; color?: string | null }[];
}) {
  if (!items.length) return null;
  return (
    <div className="digest">
      {items.map((item) => (
        <button key={`${item.task_id}:${item.kind}`} className="digest-row" onClick={() => onSelect(item.task_id)}>
          <span className={`digest-dot d-${item.kind}`} aria-hidden="true" />
          <span
            className="digest-key"
            style={{ color: projectColor(item.key.split("-")[0], projects) }}
          >
            {item.key}
          </span>
          <span className="digest-text">{item.text}</span>
        </button>
      ))}
    </div>
  );
}
