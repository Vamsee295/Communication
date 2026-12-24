import type { Page } from "@playwright/test";
import { bubble, chat, composer, expect, test, type FakeBackend } from "./fake-backend";

test.setTimeout(75_000);

const TOTAL = 600;

/** A long chat whose messages differ in height, all handed over at once. */
async function open(app: Page, backend: FakeBackend) {
  backend.messages[chat(1)] = Array.from({ length: TOTAL }, (_, i) =>
    backend.message(chat(1), i % 3 ? 2 : 1, i % 5 ? `Message ${i + 1}` : `Message ${i + 1}\n${"and more\n".repeat(i % 4)}end`, (TOTAL - i) * 10),
  );
  const page = backend.handlers.listMessages;
  backend.handlers.listMessages = (d) => page({ ...d, limit: TOTAL });
  await app.goto(`/chats/${chat(1)}`);
  // The first load compiles the app, which is slow on a busy computer.
  await expect(bubble(app, `Message ${TOTAL}`)).toBeInViewport({ timeout: 40_000 });
  return app.locator("div.overflow-y-auto").filter({ has: app.locator("[data-group]") });
}
const drawn = (app: Page) => app.locator(".bubble-in, .bubble-out").count();

test("only messages near the screen are on the page, all the way up", async ({ app, backend }) => {
  const list = await open(app, backend);
  await expect.poll(() => drawn(app)).toBeLessThan(200);
  // Wherever you stop, the screen is full of messages rather than empty space.
  for (const part of [0.75, 0.5, 0.25, 0]) {
    await list.evaluate((el, p) => (el.scrollTop = el.scrollHeight * p), part);
    await expect.poll(() => app.locator("[data-group] li").filter({ visible: true }).count()).toBeGreaterThan(20);
    await expect
      .poll(() => list.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return !!document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).find((x) => x.matches("[data-group]:not(:empty)"));
      }))
      .toBe(true);
    expect(await drawn(app)).toBeLessThan(250);
  }
  await expect(app.getByText("Message 2", { exact: true })).toBeInViewport();
});

test("the message you're reading stays put as you scroll through undrawn history", async ({ app, backend }) => {
  const list = await open(app, backend);
  await list.evaluate((el) => (el.scrollTop -= 3000));
  await app.waitForTimeout(400);
  for (let i = 0; i < 8; i++) {
    // Pick a message in the middle, scroll by a known amount, and see that it moved by exactly that.
    const moved = await list.evaluate(async (el) => {
      const mid = el.getBoundingClientRect().height / 2;
      const li = [...el.querySelectorAll("[data-group] > li")].find((x) => x.getBoundingClientRect().top > mid)!;
      const before = li.getBoundingClientRect().top;
      el.scrollTop -= 250;
      await new Promise((r) => setTimeout(r, 250));
      return li.getBoundingClientRect().top - before;
    });
    expect(Math.abs(moved - 250), `step ${i}`).toBeLessThan(4);
  }
});

test("search reaches a message that isn't drawn, and the way back works", async ({ app, backend }) => {
  await open(app, backend);
  await expect(bubble(app, "Message 42")).toHaveCount(0);
  await app.keyboard.press("Control+Shift+F");
  await app.getByPlaceholder("Search in chat").fill("message 42");
  await app.keyboard.press("Enter");
  // 42 and 420 to 429, newest first: step back once to reach 42.
  await app.getByRole("button", { name: "Previous" }).click();
  await expect(bubble(app, "Message 42")).toBeInViewport();
  await app.keyboard.press("Escape");
  await app.getByRole("button", { name: /scroll to latest/i }).click();
  await expect(bubble(app, `Message ${TOTAL}`)).toBeInViewport({ timeout: 15_000 });
});

test("sending from the bottom of a long chat stays at the bottom", async ({ app, backend }) => {
  await open(app, backend);
  await composer(app).fill("Newest");
  await composer(app).press("Enter");
  await expect(bubble(app, "Newest")).toBeInViewport();
});
