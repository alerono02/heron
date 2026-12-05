import { useState } from "react";
import SettingsSheet from "./ui/SettingsSheet";
import "./ui/styles/tokens.css";
import "./ui/styles/shell.css";

export default function App() {
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <div className="app">
      <aside className="pane sidebar">
        <div className="pane-head">Heron</div>
        <div className="pane-body">Проекты и доски</div>
        <button className="pane-foot" onClick={() => setSettingsOpen(true)}>
          Настройки
        </button>
      </aside>
      <section className="pane">
        <div className="pane-head">Сегодня</div>
        <div className="pane-body">Задачи</div>
      </section>
      <section className="pane">
        <div className="pane-head">Задача</div>
        <div className="pane-body">Карточка</div>
      </section>
      {settingsOpen && <SettingsSheet onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
