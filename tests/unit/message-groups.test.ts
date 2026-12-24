import { describe, expect, it } from "vitest";
import { GROUP_SIZE, groupMessages } from "@/lib/message-groups";

const ids = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => ({ id: `m${from + i}` }));
const cover = (groups: ReturnType<typeof groupMessages>) => groups.reduce((n, g) => (g.start === n ? n + g.size : NaN), 0);

describe("groupMessages", () => {
  it("covers every message once, in order, within the size limit", () => {
    const groups = groupMessages(ids(0, 130), new Set());
    expect(cover(groups)).toBe(130);
    expect(Math.max(...groups.map((g) => g.size))).toBeLessThanOrEqual(GROUP_SIZE);
    expect(groupMessages([], new Set())).toEqual([]);
  });

  it("keeps existing groups when older messages load above", () => {
    const starts = new Set<string>();
    const before = groupMessages(ids(100, 200), starts);
    const after = groupMessages(ids(50, 200), starts);
    expect(after.slice(-before.length).map((g) => [g.key, g.size])).toEqual(before.map((g) => [g.key, g.size]));
    expect(cover(after)).toBe(150);
  });

  it("only changes the last group when a message arrives", () => {
    const starts = new Set<string>();
    const before = groupMessages(ids(0, 90), starts);
    const after = groupMessages(ids(0, 91), starts);
    expect(after.slice(0, -1)).toEqual(before.slice(0, -1));
    expect(after.at(-1)!.size).toBe(before.at(-1)!.size + 1);
  });

  it("keeps the later groups when a gap left by a jump fills in", () => {
    const starts = new Set<string>();
    // The first group is m5 plus m100 to m118, so the next ones start at m119 and m139.
    groupMessages([{ id: "m5" }, ...ids(100, 150)], starts);
    const after = groupMessages(ids(5, 150), starts);
    expect(after.map((g) => g.key)).toEqual(expect.arrayContaining(["m5", "m119", "m139"]));
    expect(cover(after)).toBe(145);
  });
});
