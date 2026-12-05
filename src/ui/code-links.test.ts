import { describe, expect, it } from "vitest";
import type { TaskLink } from "../api";
import { commitCountLabel, groupCodeLinks, mrLabel, relativeAge } from "./code-links";

const links: TaskLink[] = [
  { kind: "branch", reference: "feature/ABC-1", title: null },
  { kind: "commit", reference: "sha1", title: "fix: one", updated_at: "2026-12-04T10:00:00Z" },
  { kind: "commit", reference: "sha2", title: "test: two", updated_at: "2026-12-03T10:00:00Z" },
  { kind: "mr", reference: "!7 develop", title: "open" },
];

describe("code links", () => {
  it("groups branch, commits and mr", () => {
    const got = groupCodeLinks(links);
    expect(got.branch).toBe("feature/ABC-1");
    expect(got.commits).toHaveLength(2);
    expect(got.mr?.reference).toBe("!7 develop");
  });

  it("formats MR target without inventing data", () => {
    expect(mrLabel("!7 develop")).toBe("!7 → develop");
    expect(mrLabel("!7 → develop")).toBe("!7 → develop");
  });

  it("formats commit age and count in Russian", () => {
    const now = Date.parse("2026-12-05T10:00:00Z");
    expect(relativeAge("2026-12-04T10:00:00Z", now)).toBe("1д");
    expect(relativeAge("2026-12-05T07:00:00Z", now)).toBe("3ч");
    expect(relativeAge(null, now)).toBe("");
    expect(commitCountLabel(1)).toBe("1 коммит");
    expect(commitCountLabel(3)).toBe("3 коммита");
    expect(commitCountLabel(5)).toBe("5 коммитов");
  });
});
