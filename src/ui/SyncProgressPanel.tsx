import { useState } from "react";
import type { SyncProgress } from "../api";

function StepIcon({ status }: { status: string }) {
  if (status === "running") return <span className="sync-spinner" aria-hidden="true" />;
  if (status === "done") {
    return (
      <svg className="sync-step-icon done" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path
          d="m4.6 8.2 2.2 2.2 4.5-4.8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (status === "failed") {
    return (
      <svg className="sync-step-icon failed" viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path
          d="m5.5 5.5 5 5m0-5-5 5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  return (
    <svg className="sync-step-icon queued" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

export default function SyncProgressPanel({ progress }: { progress: SyncProgress }) {
  const [openStep, setOpenStep] = useState<string | null>(null);
  const failed =
    !progress.running &&
    (progress.stage === "Ошибка" || progress.stage === "Готово с ошибкой");

  return (
    <div className={`sync-live${failed ? " is-error" : ""}`} role="status" aria-live="polite">
      <div className="sync-live-top">
        <b>{progress.stage}</b>
        <span>{progress.detail}</span>
      </div>
      {progress.total > 0 && (
        <div className="sync-live-bar">
          <i
            style={{
              width: `${Math.min(100, (progress.done / progress.total) * 100)}%`,
            }}
          />
        </div>
      )}
      <ul className="sync-steps">
        {progress.steps.map((step) => {
          const logs = step.logs ?? [];
          const open = openStep === step.id;
          return (
            <li className={`sync-step ${step.status}`} key={step.id}>
              <button
                type="button"
                className="sync-step-head"
                disabled={logs.length === 0}
                aria-expanded={open}
                onClick={() => setOpenStep(open ? null : step.id)}
              >
                <StepIcon status={step.status} />
                <span className="sync-step-label">{step.label}</span>
                {logs.length > 0 && (
                  <svg
                    className={`sync-step-chevron${open ? " open" : ""}`}
                    width="10"
                    height="10"
                    viewBox="0 0 10 10"
                    aria-hidden="true"
                  >
                    <path
                      d="m3 2 3 3-3 3"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                )}
              </button>
              {open && logs.length > 0 && (
                <ul className="sync-logs">
                  {logs.map((line, index) => (
                    <li key={`${step.id}-${index}`}>{line}</li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
