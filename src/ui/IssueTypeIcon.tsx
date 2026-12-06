export type IssueTypeKind =
  | "task"
  | "feature"
  | "story"
  | "bug"
  | "epic"
  | "subtask"
  | "default";

export function issueTypeKind(type?: string | null): IssueTypeKind {
  const value = (type ?? "").toLowerCase();
  if (/bug|ошиб/.test(value)) return "bug";
  if (/epic|эпик/.test(value)) return "epic";
  if (/sub|подзад/.test(value)) return "subtask";
  if (/feature|фича/.test(value)) return "feature";
  if (/story|истори/.test(value)) return "story";
  if (/task|задач/.test(value)) return "task";
  return "default";
}

const COLORS: Record<IssueTypeKind, string> = {
  task: "#8fb7ff",
  feature: "#c5a6ff",
  story: "#7ad3a4",
  bug: "#ff9696",
  epic: "#f4bd72",
  subtask: "#9db7d5",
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
      fill="none"
      color={COLORS[kind]}
      aria-hidden="true"
    >
      {kind === "task" && (
        <>
          <path
            d="M4 2.4h5.1L12 5.3v8.3H4z"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinejoin="round"
          />
          <path
            d="M9 2.4v3h3M6.2 9.2l1.3 1.3 2.5-2.7"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      )}
      {kind === "feature" && (
        <path
          d="M8 1.8 9.6 6.4 14.2 8 9.6 9.6 8 14.2 6.4 9.6 1.8 8 6.4 6.4Z"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
      )}
      {kind === "story" && (
        <path
          d="M5 2.2h6v11.6L8 11.4l-3 2.4Z"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinejoin="round"
        />
      )}
      {kind === "bug" && (
        <>
          <path
            d="M5.4 7.1a2.6 2.6 0 0 1 5.2 0v2.5a2.6 2.6 0 0 1-5.2 0Z"
            stroke="currentColor"
            strokeWidth="1.2"
          />
          <path
            d="M8 6.2V4.1M6.3 4.4 5.2 3.1M9.7 4.4l1.1-1.3M4.6 7.6H2.9M4.7 10.2l-1.5.9M11.4 7.6h1.7M11.3 10.2l1.5.9M6.6 3.9h2.8"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </>
      )}
      {kind === "epic" && (
        <path
          d="M4.2 2.5v11M4.2 3.4h8.2l-2.1 3.1 2.1 3H4.2"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {kind === "subtask" && (
        <>
          <path d="M4 2.5v8.3h4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          <path
            d="m6.8 8.8 1.9 2-1.9 2"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M4 5h4.2M8.2 5v1.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </>
      )}
      {kind === "default" && (
        <path
          d="M8 3.2a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 0 0 0-9.6Z"
          stroke="currentColor"
          strokeWidth="1.2"
        />
      )}
    </svg>
  );
}
