export type IssueTypeKind = "task" | "feature" | "bug" | "epic" | "subtask" | "default";

export function issueTypeKind(type?: string | null): IssueTypeKind {
  const value = (type ?? "").toLowerCase();
  if (/bug|ошиб/.test(value)) return "bug";
  if (/epic|эпик/.test(value)) return "epic";
  if (/sub|подзад/.test(value)) return "subtask";
  if (/feature|фича|story|истори/.test(value)) return "feature";
  if (/task|задач/.test(value)) return "task";
  return "default";
}

const COLORS: Record<IssueTypeKind, string> = {
  task: "#4c9aff",
  feature: "#57d9a3",
  bug: "#ff7452",
  epic: "#8777d9",
  subtask: "#4c9aff",
  default: "#8f8f99",
};

export default function IssueTypeIcon({
  type,
  size = 14,
}: {
  type?: string | null;
  size?: number;
}) {
  const kind = issueTypeKind(type);
  return (
    <svg
      className={`type-icon type-${kind}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      <rect x="1" y="1" width="14" height="14" rx="3" fill={COLORS[kind]} />
      {kind === "task" && (
        <path
          d="m4.4 8.2 2.2 2.2 4.8-5"
          fill="none"
          stroke="#fff"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {kind === "feature" && (
        <path d="M8 4v8M4 8h8" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
      )}
      {kind === "bug" && (
        <>
          <circle cx="8" cy="8" r="2.4" fill="#fff" />
          <path d="M8 3.4v1.2M8 11.4v1.2M3.4 8h1.2M11.4 8h1.2M4.7 4.7l.9.9M10.4 10.4l.9.9M11.3 4.7l-.9.9M5.6 10.4l-.9.9" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" />
        </>
      )}
      {kind === "epic" && (
        <path d="M9.2 3 4.8 9h3l-.9 4 4.3-6h-3l.9-4Z" fill="#fff" />
      )}
      {kind === "subtask" && (
        <path d="M4.5 8h7m-3-3 3 3-3 3" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      )}
      {kind === "default" && <circle cx="8" cy="8" r="2" fill="#fff" />}
    </svg>
  );
}
