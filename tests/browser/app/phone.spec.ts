import { bubble, chat, composer, expect, test } from "./fake-backend";

test("moves between the list and a chat", async ({ app }) => {
  await app.goto("/chats");
  const tabs = app.getByRole("navigation", { name: "Main" }).filter({ visible: true });
  await expect(tabs).toBeVisible();
  await app.getByText("Leo Martin", { exact: true }).click();
  await expect(bubble(app, "Sent you the files")).toBeVisible();
  await expect(tabs).toHaveCount(0);
  await expect(composer(app)).toBeInViewport();
  await app.getByRole("button", { name: "Back to chats" }).click();
  await expect(tabs).toBeVisible();
});

test("no screen scrolls sideways", async ({ app }) => {
  for (const path of ["/chats", `/chats/${chat(1)}`, `/chats/${chat(3)}`, "/calls", "/contacts", "/settings", "/profile", "/change-password"]) {
    await app.goto(path);
    await expect(app.locator("header, h1").filter({ visible: true }).first()).toBeVisible();
    expect(await app.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
});

test("every control is big enough for a finger", async ({ app, backend }) => {
  backend.muted.add(3);
  /** Controls where a touch 21px above or below the middle lands on something else. */
  const tooSmall = () =>
    app.evaluate(() => {
      const root = [...document.querySelectorAll('[role="dialog"], [role="menu"]')].at(-1) ?? document.body;
      return [...root.querySelectorAll<HTMLElement>('button, input, textarea, [role="menuitem"], [role="tab"]')]
        .filter((e) => {
          const r = e.getBoundingClientRect();
          const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
          if (!r.width || getComputedStyle(e).pointerEvents === "none" || (e as HTMLButtonElement).disabled) return false;
          if (y < 24 || y > innerHeight - 24 || !e.contains(document.elementFromPoint(x, y))) return false; // off screen or covered
          // Search boxes are 40px, like the rest of their row.
          const reach = e.matches("input, textarea") ? 18 : 21;
          return ![y - reach, y + reach].every((at) => e.contains(document.elementFromPoint(x, at)));
        })
        .map((e) => e.getAttribute("aria-label") || e.innerText || e.getAttribute("placeholder"));
    });
  for (const path of ["/chats", `/chats/${chat(3)}`, "/contacts", "/settings", "/muted", "/starred", "/profile"]) {
    await app.goto(path);
    await expect(app.locator("header, h1").filter({ visible: true }).first()).toBeVisible();
    await app.waitForTimeout(600);
    expect(await tooSmall(), path).toEqual([]);
  }
  await app.goto(`/chats/${chat(3)}`);
  await app.getByRole("button", { name: "More options" }).click();
  await app.waitForTimeout(400);
  expect(await tooSmall(), "chat menu").toEqual([]);
  await app.keyboard.press("Escape");
  await bubble(app, "Me").click({ button: "right" });
  await app.waitForTimeout(400);
  expect(await tooSmall(), "message menu").toEqual([]);
});

test("no field is small enough to make an iPhone zoom in", async ({ app }) => {
  await app.goto(`/chats/${chat(3)}`);
  await app.getByRole("button", { name: "Emoji", exact: true }).click();
  const search = app.getByPlaceholder("Search emoji…");
  await expect(search).toHaveCSS("font-size", "16px");
  // The keyboard would cover the emoji.
  await expect(search).not.toBeFocused();
  // Nothing beside the box shows through the sheet.
  const mic = (await app.getByRole("button", { name: "Voice message" }).boundingBox())!;
  const top = await app.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('[role="dialog"]'), [mic.x + mic.width / 2, mic.y + mic.height / 2]);
  expect(top).toBe(true);
  await expect(app.locator('meta[name="viewport"]')).not.toHaveAttribute("content", /maximum-scale|user-scalable/);
});

const list = (app: import("@playwright/test").Page) => app.locator("div.overflow-y-auto").filter({ has: app.locator("[data-group]") });

test("the keyboard opening keeps the message box and the last message in view", async ({ app }) => {
  await app.goto(`/chats/${chat(1)}`);
  await expect(bubble(app, "Message 120")).toBeInViewport();
  await composer(app).tap();
  // Android: the page gets shorter.
  await app.setViewportSize({ width: 390, height: 440 });
  await expect(composer(app)).toBeInViewport({ ratio: 1 });
  await expect(bubble(app, "Message 120")).toBeInViewport({ ratio: 1 });
  await app.setViewportSize({ width: 390, height: 780 });
  // iPhone: the page stays, and the keyboard covers its lower part.
  await app.evaluate(() => {
    Object.defineProperty(visualViewport!, "height", { configurable: true, value: innerHeight - 336 });
    visualViewport!.dispatchEvent(new Event("resize"));
  });
  await expect.poll(async () => { const b = (await composer(app).boundingBox())!; return b.y + b.height; }).toBeLessThanOrEqual(780 - 336);
  await expect.poll(async () => { const b = (await bubble(app, "Message 120").boundingBox())!; return b.y + b.height; }).toBeLessThanOrEqual(780 - 336 - 48);
});

test("typing while reading older messages keeps your place, sending takes you down", async ({ app }) => {
  await app.goto(`/chats/${chat(1)}`);
  await expect(bubble(app, "Message 120")).toBeInViewport();
  await list(app).evaluate((el) => (el.scrollTop -= 900));
  await expect(app.getByRole("button", { name: "Scroll to latest" })).toBeVisible();
  await composer(app).tap();
  await app.waitForTimeout(500);
  await expect(bubble(app, "Message 120")).not.toBeInViewport();
  await composer(app).fill("On my way");
  await composer(app).press("Enter");
  await expect(bubble(app, "On my way")).toBeInViewport({ ratio: 1 });
});

test("the tab bar steps aside while you type", async ({ app }) => {
  await app.goto("/contacts?tab=find");
  const tabs = app.locator("[data-tab-bar]");
  await app.getByPlaceholder("Search by name or username").tap();
  await expect(tabs).toBeHidden();
  await app.getByRole("heading", { name: "People" }).tap();
  await expect(tabs).toBeVisible();
});
