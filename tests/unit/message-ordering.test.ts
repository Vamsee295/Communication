import { describe, it, expect } from "vitest";
import {
  normalizeMessageTimestamp,
  sortMessagesChronologically,
  compareMessagesChronologically,
  dedupeMessages,
  oldestMessage,
} from "@/lib/domain/message-ordering";
import type { Message } from "@/lib/domain/types";

function m(
  id: string,
  created_at: string,
  over: Partial<Message> = {},
): Message {
  return {
    id,
    conversation_id: "conv-1",
    sender_id: "sender-1",
    body: "",
    client_id: null,
    created_at,
    edited_at: null,
    deleted_at: null,
    reply_to_id: null,
    forwarded_from_id: null,
    is_vanish: false,
    ...over,
  };
}

describe("normalizeMessageTimestamp", () => {
  it("parses Postgres timestamptz ::text (space-separated, +00 offset) — the format the UI was failing on", () => {
    expect(normalizeMessageTimestamp("2026-09-14 05:14:00.123456+00")).toBe(
      new Date("2026-09-14T05:14:00.123Z").getTime(),
    );
  });

  it("parses Postgres offset with minutes (+05:30)", () => {
    expect(normalizeMessageTimestamp("2026-09-14 05:14:00.123456+05:30")).toBe(
      new Date("2026-09-14T05:14:00.123+05:30").getTime(),
    );
  });

  it("parses naive timestamps with no zone as UTC", () => {
    expect(normalizeMessageTimestamp("2026-09-14 05:14:00")).toBe(
      new Date("2026-09-14T05:14:00.000Z").getTime(),
    );
  });

  it("parses ISO toISOString() format", () => {
    expect(normalizeMessageTimestamp("2026-09-14T05:14:00.000Z")).toBe(
      new Date("2026-09-14T05:14:00.000Z").getTime(),
    );
  });

  it("never returns NaN for the real Postgres format (the prior GetTime bug)", () => {
    for (const ts of [
      "2026-09-14 05:14:00.123456+00",
      "2026-09-14 05:14:00+00",
      "2026-09-14 05:14:00.123456+05:30",
      "2026-09-14T05:14:00.000Z",
      "2026-09-14 05:14:00",
      "2026-09-14T05:14:00.000+00:00",
    ]) {
      expect(Number.isNaN(normalizeMessageTimestamp(ts))).toBe(false);
    }
  });
});

describe("sortMessagesChronologically", () => {
  it("renders oldest → newest regardless of input order (DESC server response)", () => {
    const desc = [m("c", "2026-09-14 05:14:00+00"), m("a", "2026-09-14 05:12:00+00"), m("b", "2026-09-14 05:13:00+00")];
    const ordered = sortMessagesChronologically(desc).map((x) => x.id);
    expect(ordered).toEqual(["a", "b", "c"]);
  });

  it("puts a fresh ISO-format message (new send) at the BOTTOM, next to the composer", () => {
    // Mix of Postgres-format rows + the newest message in ISO (optimistic/server).
    const msgs = [
      m("m1", "2026-09-14 05:14:00.000+00"),
      m("m2", "2026-09-14 05:15:00.000+00"),
      m("hello", "2026-09-14T05:16:00.000Z"), // the red "Hello"
    ];
    const ordered = sortMessagesChronologically(msgs);
    expect(ordered[ordered.length - 1].id).toBe("hello"); // newest is LAST, closest to composer
    expect(ordered[0].id).toBe("m1");
  });

  it("does not mutate the input array", () => {
    const src = [m("b", "2026-09-14 05:13:00+00"), m("a", "2026-09-14 05:12:00+00")];
    const snapshot = src.map((x) => x.id);
    sortMessagesChronologically(src);
    expect(src.map((x) => x.id)).toEqual(snapshot);
  });

  it("is stable: equal timestamps tie-break by id deterministically", () => {
    const equal = [m("z", "2026-09-14 05:14:00+00"), m("a", "2026-09-14 05:14:00+00")];
    expect(sortMessagesChronologically(equal).map((x) => x.id)).toEqual(["a", "z"]);
  });

  it("reaction/read-receipt updates that don't touch created_at do NOT reorder messages", () => {
    const before = sortMessagesChronologically([
      m("a", "2026-09-14 05:12:00+00"),
      m("b", "2026-09-14 05:13:00+00"),
      m("c", "2026-09-14 05:14:00+00"),
    ]);
    // Simulate a reaction bump — same rows, same created_at (new {reactions}[] field ignored by sort)
    const after = sortMessagesChronologically([
      m("a", "2026-09-14 05:12:00+00"),
      m("b", "2026-09-14 05:13:00+00"),
      m("c", "2026-09-14 05:14:00+00"),
    ]);
    expect(after.map((x) => x.id)).toEqual(before.map((x) => x.id));
    expect(after.map((x) => x.id)).toEqual(["a", "b", "c"]);
  });
});

describe("dedupeMessages", () => {
  it("dedupes by id (duplicate realtime event does not duplicate a message)", () => {
    const dup = [m("a", "2026-09-14 05:12:00+00"), m("a", "2026-09-14 05:12:00+00")];
    expect(dedupeMessages(dup)).toHaveLength(1);
  });

  it("server row (real id) wins over the pending optimistic row with the same client_id", () => {
    const pending = m("client-1", "2026-09-14T05:14:00.000Z", {
      client_id: "client-1",
    });
    const server = m("uuid-1", "2026-09-14 05:14:00.123+00", {
      client_id: "client-1",
    });
    const out = dedupeMessages([pending, server]);
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("uuid-1"); // authoritative row kept, optimistic dropped
  });

  it("keeps the optimistic row if no server row has arrived yet", () => {
    const pending = m("client-1", "2026-09-14T05:14:00.000Z", {
      client_id: "client-1",
    });
    expect(dedupeMessages([pending])).toHaveLength(1);
  });
});

describe("oldestMessage + pagination prepend (cache stays newest-first)", () => {
  it("oldestMessage returns the true oldest message from a DESC cache (the cursor bug)", () => {
    const desc = [m("newest", "2026-09-14 05:14:00+00"), m("oldest", "2026-09-14 05:12:00+00"), m("mid", "2026-09-14 05:13:00+00")];
    expect(oldestMessage(desc)!.id).toBe("oldest");
  });

  it("prepending older messages then sorting newest-first keeps the newest at top (matches server DESC cache)", () => {
    const current = [m("newest", "2026-09-14 05:14:00+00"), m("oldest-visible", "2026-09-14 05:12:00+00")];
    const older = [m("even-older", "2026-09-14 05:10:00+00")];
    const merged = [...older, ...current].sort((a, b) => compareMessagesChronologically(b, a));
    // newest-first cache order: newest ..., even-older last
    expect(merged[0].id).toBe("newest");
    expect(merged[merged.length - 1].id).toBe("even-older");
  });
});