import { describe, expect, it } from "vitest";
import { groupCalls } from "@/lib/call-groups";

const call = (id: string, peer: string, at: string, kind = "out") => ({
  id,
  peer: { id: peer },
  created_at: at,
  kind,
});
const kindOf = (c: { kind: string }) => c.kind;

describe("groupCalls", () => {
  it("merges consecutive calls with same peer, kind and day", () => {
    const g = groupCalls(
      [
        call("1", "a", "2026-09-12T10:00:00"),
        call("2", "a", "2026-09-12T09:00:00"),
        call("3", "a", "2026-09-11T20:00:00"), // different day
        call("4", "a", "2026-09-11T19:00:00", "in"), // different kind
        call("5", "b", "2026-09-11T18:00:00"), // different peer
        call("6", "a", "2026-09-11T17:00:00", "in"), // same as #4 but not consecutive
      ],
      kindOf,
    );
    expect(g.map((x) => x.ids)).toEqual([["1", "2"], ["3"], ["4"], ["5"], ["6"]]);
    expect(g[0].lead.id).toBe("1");
  });

  it("returns nothing for no calls", () => {
    expect(groupCalls([], kindOf)).toEqual([]);
  });
});
