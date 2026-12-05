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
}: {
  count: number;
  updatedAt: Date | null;
  search?: boolean;
  scoped?: boolean;
  date?: Date;
}): string {
  const tail = `${countLabel(count)} · ${updatedLabel(updatedAt)}`;
  if (search) return `${scoped ? "в выбранном проекте" : "по всем проектам"} · ${tail}`;
  return `${weekdayDate(date)} · ${tail}`;
}

export default function ListHeader({
  title,
  count,
  updatedAt,
  search = false,
  scoped = false,
  date = new Date(),
}: {
  title: string;
  count: number;
  updatedAt: Date | null;
  search?: boolean;
  scoped?: boolean;
  date?: Date;
}) {
  return (
    <div className="list-h">
      <div className="t">{title}</div>
      <div className="s">{listSubtitle({ count, updatedAt, search, scoped, date })}</div>
    </div>
  );
}
