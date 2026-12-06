/** Русские склонения: 1 задача, 2 задачи, 5 задач. */
export function plural(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last > 1 && last < 5) return few;
  if (last === 1) return one;
  return many;
}

export function countLabel(n: number): string {
  return `${n} ${plural(n, "задача", "задачи", "задач")}`;
}

/** «пятница, 4 декабря» — как в прототипе. */
export function weekdayDate(date: Date): string {
  return date.toLocaleDateString("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

/** «обновлено 10:42»; до первого успешного опроса — честный прочерк. */
export function updatedLabel(date: Date | null): string {
  if (!date) return "обновлено —";
  const time = date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  return `обновлено ${time}`;
}

export function listSubtitle({
  count,
  updatedAt,
  search = false,
  scoped = false,
  date = new Date(),
  boards,
  board = false,
}: {
  count: number;
  updatedAt: Date | null;
  search?: boolean;
  scoped?: boolean;
  date?: Date;
  boards?: number;
  board?: boolean;
}): string {
  const tail = `${countLabel(count)} · ${updatedLabel(updatedAt)}`;
  if (search) return `${scoped ? "в выбранном проекте" : "по всем проектам"} · ${tail}`;
  if (board) return `доска · ${tail}`;
  if (boards != null) {
    return `${boards} ${plural(boards, "доска", "доски", "досок")} · ${tail}`;
  }
  return `${weekdayDate(date)} · ${tail}`;
}

export type SortKey = "updated" | "priority" | "assignee";
export type SortDirection = "asc" | "desc";

const SORT_LABELS: Record<SortKey, string> = {
  updated: "Дата",
  priority: "Приоритет",
  assignee: "Исполнитель",
};

export default function ListHeader({
  title,
  count,
  updatedAt,
  search = false,
  scoped = false,
  date = new Date(),
  boards,
  board = false,
  sortKey,
  sortDirection,
  onSort,
}: {
  title: string;
  count: number;
  updatedAt: Date | null;
  search?: boolean;
  scoped?: boolean;
  date?: Date;
  boards?: number;
  board?: boolean;
  sortKey?: SortKey;
  sortDirection?: SortDirection;
  onSort?: (key: SortKey) => void;
}) {
  return (
    <div className="list-h">
      <div className="t">{title}</div>
      <div className="s">
        {listSubtitle({ count, updatedAt, search, scoped, date, boards, board })}
      </div>
      {sortKey && onSort && (
        <div className="list-sort" aria-label="Сортировка списка">
          <span>Сортировка</span>
          {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
            <button
              key={key}
              className={sortKey === key ? "on" : ""}
              onClick={() => onSort(key)}
              aria-pressed={sortKey === key}
              title={
                sortKey === key
                  ? "Изменить направление сортировки"
                  : `Сортировать по: ${SORT_LABELS[key].toLowerCase()}`
              }
            >
              {SORT_LABELS[key]}
              {sortKey === key && (
                <span className="sort-arrow">{sortDirection === "asc" ? "↑" : "↓"}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
