import "./ui/styles/tokens.css";

export default function App() {
  return (
    <div className="app">
      <aside className="pane sidebar">
        <div className="pane-head">Heron</div>
        <div className="pane-body">Проекты и доски</div>
      </aside>
      <section className="pane">
        <div className="pane-head">Сегодня</div>
        <div className="pane-body">Задачи</div>
      </section>
      <section className="pane">
        <div className="pane-head">Задача</div>
        <div className="pane-body">Карточка</div>
      </section>
    </div>
  );
}
