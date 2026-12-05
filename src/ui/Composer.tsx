import { useEffect, useRef, useState } from "react";
import { getDraft, saveDraft, sendComment } from "../api";

export default function Composer({ taskId, onSent }: { taskId: string; onSent: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    getDraft(taskId)
      .then((d) => setText(d ?? ""))
      .catch(() => setText(""));
  }, [taskId]);

  const onChange = (value: string) => {
    setText(value);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      saveDraft(taskId, value).catch(() => {});
    }, 400);
  };

  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      await sendComment(taskId, text);
      setText("");
      onSent();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="composer">
      <div className="composer-head">Увидят все, у кого есть доступ к задаче</div>
      <textarea
        value={text}
        placeholder="Написать комментарий…"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") send();
        }}
        rows={3}
      />
      <div className="composer-foot">
        {error && <span className="err">{error}</span>}
        <button className="primary" disabled={!text.trim() || busy} onClick={send}>
          {busy ? "Отправка…" : "Отправить"}
        </button>
        <span className="hint">⌘↩</span>
      </div>
    </div>
  );
}
