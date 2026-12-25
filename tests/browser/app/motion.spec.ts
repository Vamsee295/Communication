import type { Page } from "@playwright/test";
import { bubble, chat, composer, expect, test, user } from "./fake-backend";

test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });

/** A finger moving in a straight line. `ms` between steps sets its speed. */
async function drag(page: Page, from: [number, number], to: [number, number], ms = 16, steps = 8, hold = 0) {
  const cdp = await page.context().newCDPSession(page);
  const at = (i: number) => [{ x: from[0] + ((to[0] - from[0]) * i) / steps, y: from[1] + ((to[1] - from[1]) * i) / steps }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
  for (let i = 1; i <= steps; i++) {
    await page.waitForTimeout(ms);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(i) });
  }
  await page.waitForTimeout(hold);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

/** Records every scripted animation, by the property it moves. */
async function watchMotion(page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = ((window as any).__motion = []);
    const real = Element.prototype.animate;
    Element.prototype.animate = function (frames: any, options: any) {
      seen.push(JSON.stringify(frames));
      return real.call(this, frames, options);
    };
  });
  return {
    glides: () => page.evaluate(() => (window as any).__motion.filter((f: string) => f.includes("translateY(0)")).length),
    pops: () => page.evaluate(() => (window as any).__motion.filter((f: string) => f.includes("scale(1.18)")).length),
    fades: () => page.evaluate(() => (window as any).__motion.filter((f: string) => f.includes("opacity")).length),
  };
}

test("new messages glide in once; opening a chat and reading history don't", async ({ app, backend }) => {
  const motion = await watchMotion(app);
  await app.goto(`/chats/${chat(1)}`);
  await expect(bubble(app, "Message 120")).toBeInViewport();
  await app.waitForTimeout(500);
  expect(await motion.glides()).toBe(0);

  await composer(app).fill("Hello");
  await composer(app).press("Enter");
  await expect(bubble(app, "Hello").getByLabel("Sent", { exact: true })).toBeVisible(); // the server's copy has replaced it
  await app.waitForTimeout(400);
  expect(await motion.glides()).toBe(1);
  await expect(bubble(app, "Hello")).toBeInViewport({ ratio: 1 });

  backend.messages[chat(1)].push(backend.message(chat(1), 2, "Hi there"));
  await backend.signal("message", 1);
  await expect(bubble(app, "Hi there")).toBeInViewport({ ratio: 1 });
  expect(await motion.glides()).toBe(2);
  // Settled exactly at the bottom.
  await app.waitForTimeout(300);
  const list = app.locator("div.overflow-y-auto").filter({ has: app.locator("[data-group]") });
  expect(await list.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(2);

  await list.evaluate((el) => (el.scrollTop = 60));
  await expect(bubble(app, "Message 60")).toHaveCount(1);
  backend.messages[chat(1)].push(backend.message(chat(1), 2, "Still there?"));
  await backend.signal("message", 1);
  await expect(app.getByRole("button", { name: /new messages?, scroll/ })).toBeVisible();
  expect(await motion.glides()).toBe(2);
});

test("a reaction pops when it's added, not when it's loaded", async ({ app, backend }) => {
  const motion = await watchMotion(app);
  const [target] = backend.messages[chat(2)];
  const reactions = [{ message_id: target.id, user_id: user(3), emoji: "🔥" }];
  backend.handlers.listReactions = () => [...reactions];
  await app.goto(`/chats/${chat(2)}`);
  await expect(app.getByRole("button", { name: "🔥" })).toBeVisible();
  await app.waitForTimeout(300);
  expect(await motion.pops()).toBe(0);
  reactions.push({ message_id: target.id, user_id: user(1), emoji: "👍" });
  await backend.signal("reactions", 2);
  await expect(app.getByRole("button", { name: "👍" })).toBeVisible();
  expect(await motion.pops()).toBe(1);
});

test("reduced motion fades instead of moving", async ({ app }) => {
  await app.emulateMedia({ reducedMotion: "reduce" });
  const motion = await watchMotion(app);
  await app.goto(`/chats/${chat(2)}`);
  await expect(bubble(app, "Sent you the files")).toBeVisible();
  await composer(app).fill("Quietly");
  await composer(app).press("Enter");
  await expect(bubble(app, "Quietly")).toBeInViewport({ ratio: 1 });
  expect(await motion.glides()).toBe(0);
  expect(await motion.fades()).toBeGreaterThan(0);
});

test("a sheet follows the finger: a little springs back, a lot closes it", async ({ app }) => {
  await app.goto(`/chats/${chat(2)}`);
  await bubble(app, "Sent you the files").click({ button: "right" });
  const menu = app.getByRole("dialog", { name: "Message options" });
  await expect(menu).toBeVisible();
  await app.waitForTimeout(350);
  const top = (await menu.boundingBox())!.y;

  await drag(app, [195, top + 30], [195, top + 90], 30, 6, 150);
  await app.waitForTimeout(350);
  await expect(menu).toBeVisible();
  expect(Math.abs((await menu.boundingBox())!.y - top)).toBeLessThan(2);

  await drag(app, [195, top + 30], [195, top + 330], 20);
  await expect(menu).toHaveCount(0);
  // The same movement on the chat itself is something else: it mustn't get through.
  await expect(app.getByLabel("Type a message")).toBeVisible();
});

test("a side panel flicks away to the right, and still scrolls", async ({ app }) => {
  await app.goto(`/chats/${chat(3)}`);
  await app.getByText("3 members").click();
  const panel = app.getByRole("dialog");
  await expect(panel).toContainText("Group info");
  await app.waitForTimeout(350);
  await drag(app, [200, 600], [205, 300]);
  await app.waitForTimeout(300);
  const scrolled = () => panel.locator(".overflow-y-auto").first().evaluate((el) => el.scrollTop);
  expect(await scrolled()).toBeGreaterThan(150);
  await expect(panel).toBeVisible();
  expect((await panel.boundingBox())!.x).toBe(0);
  await drag(app, [100, 400], [220, 405], 4, 3); // short of a third of the way: only its speed closes it
  await expect(panel).toHaveCount(0);
});

test("swiping a message replies; scrolling over it doesn't", async ({ app }) => {
  await app.goto(`/chats/${chat(2)}`);
  const box = (await bubble(app, "Sent you the files").boundingBox())!;
  const [x, y] = [box.x + 40, box.y + box.height / 2];
  await drag(app, [x, y], [x + 60, y + 90]);
  await expect(app.getByText("Replying to")).toHaveCount(0);
  await drag(app, [x, y], [x + 110, y + 4]);
  await expect(app.getByText("Replying to")).toBeVisible();
});

test("dragging a panel away doesn't end vanish mode, though the same swipe on the chat does", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(2)}`);
  await backend.listening(2);
  await app.waitForTimeout(500);
  await app.getByRole("button", { name: "More options" }).click();
  await app.getByRole("menuitem", { name: "Vanish mode" }).click();
  const box = app.getByLabel("Type a vanish message");
  await expect(box).toBeVisible();
  await bubble(app, "Sent you the files").click({ button: "right" });
  const menu = app.getByRole("dialog", { name: "Message options" });
  await app.waitForTimeout(350);
  const top = (await menu.boundingBox())!.y;
  await drag(app, [195, top + 30], [195, top + 330]);
  await expect(menu).toHaveCount(0);
  await expect(box).toBeVisible();
  await drag(app, [195, 300], [195, 600]);
  await expect(app.getByLabel("Type a message")).toBeVisible();
});
