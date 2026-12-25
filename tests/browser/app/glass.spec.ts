import { chat, expect, test } from "./fake-backend";

const PHOTO = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9" fill="tomato"/></svg>')}`;

test("the tabs stay put and their light moves on the tap, before the page has loaded", async ({ app, backend }) => {
  await app.setViewportSize({ width: 390, height: 780 });
  await app.goto("/chats");
  const tabs = app.getByRole("navigation", { name: "Main" }).filter({ visible: true });
  const light = tabs.locator("[aria-hidden][style*=translate]").first();
  await expect(light).toHaveAttribute("style", /translateX\(0%\)/);
  await tabs.evaluate((el) => (el.dataset.same = "yes"));
  backend.stuck.add("listFriendships");
  await tabs.getByRole("link", { name: "People" }).click();
  await expect(light).toHaveAttribute("style", /translateX\(200%\)/);
  await expect(tabs).toHaveAttribute("data-same", "yes");
});

test("a chat is lit by the person's photo, and by the chat's colour without one", async ({ app, backend }) => {
  Object.assign(backend.asha, { avatar_url: PHOTO });
  await app.goto(`/chats/${chat(1)}`);
  await expect(app.locator(".aura canvas[data-lit]")).toBeAttached();
  await app.goto(`/chats/${chat(2)}`);
  await expect(app.getByLabel("Type a message")).toBeVisible();
  await expect(app.locator(".aura canvas")).toHaveCount(0);
});

test("asking the device for less transparency gives solid menus and no glow", async ({ app }) => {
  const cdp = await app.context().newCDPSession(app);
  await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-transparency", value: "reduce" }] });
  await app.goto(`/chats/${chat(1)}`);
  await app.getByRole("button", { name: "More options" }).click();
  const fill = await app.getByRole("menu").evaluate((el) => getComputedStyle(el, "::before").backgroundColor);
  expect(fill).toMatch(/^rgb\(/); // no alpha
  await expect(app.locator(".aura").first()).toBeHidden();
});
