import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { type DigestItem, getDigest, syncNow } from "../api";

export default function Popover() {
  const [items, setItems] = useState<DigestItem[]>([]);
  const [status, setStatus] = useState("Загрузка…");

  useEffect(() => {
    getDigest(true)
      .then((d) => {
        setItems(d);
        setStatus(d.length ? "" : "Всё спокойно");
      })
      .catch((e) => setStatus(String(e)));
  }, []);

  const hide = () => getCurrentWindow().hide().catch(() => {});

  const openMain = async () => {
    await invoke("open_main_window").catch(() => {});
    hide();
  };

  return (
    <div className="popover">
      <div className="popover-head">
        <span>Сегодня</span>
        <button onClick={hide} aria-label="Закрыть">×</button>
      </div>
      {items.map((i) => (
        <div className="popover-row" key={`${i.task_id}:${i.kind}`}>
          <span className={`digest-dot d-${i.kind}`} />
          <span className="digest-key">{i.key}</span>
          <span className="digest-text">{i.text}</span>
        </div>
      ))}
      {status && <div className="popover-empty">{status}</div>}
      <div className="popover-foot">
        <button
          onClick={async () => {
            setStatus("Синхронизация…");
            await syncNow().catch(() => {});
            setItems(await getDigest(true).catch(() => []));
            setStatus("");
          }}
        >
          Обновить
        </button>
        <button className="primary" onClick={openMain}>
          Открыть окно
        </button>
      </div>
    </div>
  );
}
