import { describe, expect, it } from "vitest";
import { dayLabel, listTime } from "@/lib/chat-dates";

const at = (d: number, h: number) => new Date(2026, 11, d, h).toISOString();
const now = new Date(2026, 11, 24, 1);

describe("chat dates", () => {
  it("uses calendar days, not 24-hour spans", () => {
    expect(dayLabel(at(24, 0), now)).toBe("Today");
    expect(dayLabel(at(23, 23), now)).toBe("Yesterday");
    expect(dayLabel(at(20, 12), now)).toBe(new Date(2026, 11, 20).toLocaleDateString([], { weekday: "long" }));
    expect(dayLabel(at(1, 12), now)).toContain("2026");
  });
  it("shows a time only for today in the chat list", () => {
    expect(listTime(at(24, 0), now)).toMatch(/\d{1,2}[:.]\d{2}/);
    expect(listTime(at(23, 23), now)).toBe("Yesterday");
    expect(listTime(at(1, 12), now)).toBe(new Date(2026, 11, 1).toLocaleDateString());
  });
});
