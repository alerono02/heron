import type { DigestItem } from "../api";

export default function Digest({
  items,
  onSelect,
}: {
  items: DigestItem[];
  onSelect: (taskId: string) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="digest">
      {items.map((item) => (
        <button key={`${item.task_id}:${item.kind}`} className="digest-row" onClick={() => onSelect(item.task_id)}>
          <span className={`digest-dot d-${item.kind}`} aria-hidden="true" />
          <span className="digest-key">{item.key}</span>
          <span className="digest-text">{item.text}</span>
        </button>
      ))}
    </div>
  );
}
