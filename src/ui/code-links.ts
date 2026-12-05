import type { TaskLink } from "../api";
import { plural } from "./ListHeader";

export interface CodeLinks {
  branch: string | null;
  commits: TaskLink[];
  mr: TaskLink | null;
}

export function groupCodeLinks(links: TaskLink[]): CodeLinks {
  return {
    branch: links.find((l) => l.kind === "branch")?.reference ?? null,
    commits: links.filter((l) => l.kind === "commit"),
    mr: links.find((l) => l.kind === "mr") ?? null,
  };
}

/** Бэкенд хранит MR как «!220 develop», демо — уже со стрелкой. */
export function mrLabel(reference: string): string {
  const trimmed = reference.trim();
  if (trimmed.includes("→")) return trimmed;
  const [num, ...rest] = trimmed.split(/\s+/);
  return rest.length ? `${num} → ${rest.join(" ")}` : num;
}

export function mrStateLabel(state?: string | null): string {
  if (!state) return "";
  if (state === "open" || state === "opened") return "открыт";
  if (state === "merged") return "смержен";
  if (state === "closed") return "закрыт";
  return state;
}

/** «2д», «3ч» — по дате коммита, без выдуманного времени. */
export function relativeAge(iso?: string | null, now = Date.now()): string {
  if (!iso) return "";
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  const diff = now - time;
  if (diff < 0) return "";
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "сейчас";
  if (minutes < 60) return `${minutes}м`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}ч`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1д" : `${days}д`;
}

export function commitCountLabel(n: number): string {
  return `${n} ${plural(n, "коммит", "коммита", "коммитов")}`;
}
