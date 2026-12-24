import { expect, it } from "vitest";
import { firstUnreadId } from "@/lib/first-unread";

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString();
const message = (minute: number, sender_id = "them") => ({ id: `m${minute}`, sender_id, created_at: at(minute) });
const opened = Date.parse(at(30));

it("marks the first message after the last one read", () => {
  expect(firstUnreadId([message(1), message(5), message(9)], at(4), opened, "me")).toBe("m5");
  // Postgres writes its times without the T.
  expect(firstUnreadId([message(1), message(5)], "2026-01-01 12:04:00.5+00", opened, "me")).toBe("m5");
});

it("shows no line when there's nothing to point at", () => {
  const list = [message(1), message(5)];
  expect(firstUnreadId(list, at(5), opened, "me")).toBeUndefined();
  expect(firstUnreadId(list, null, opened, "me")).toBeUndefined();
  expect(firstUnreadId([], at(4), opened, "me")).toBeUndefined();
  // Everything loaded is unread: the start isn't on the page yet.
  expect(firstUnreadId(list, "1970-01-01 00:00:00+00", opened, "me")).toBeUndefined();
  // Arrived while the chat was open.
  expect(firstUnreadId([message(1), message(40)], at(4), opened, "me")).toBeUndefined();
  // Already answered.
  expect(firstUnreadId([message(1), message(5), message(6, "me")], at(4), opened, "me")).toBeUndefined();
});
