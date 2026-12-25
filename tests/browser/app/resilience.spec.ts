import { chat, expect, test } from "./fake-backend";

for (const path of ["/chats", `/chats/${chat(2)}`, "/contacts", "/devices"]) {
  test(`one failed request doesn't take down ${path.replace(/\d{4,}.*/, "…")}`, async ({ app, backend }) => {
    backend.offline.add("getMyProfile");
    await app.goto(path);
    await expect.poll(() => backend.callsTo("getMyProfile").length).toBeGreaterThan(0);
    await app.waitForTimeout(800);
    await expect(app.getByRole("navigation", { name: "Main" })).toBeVisible();
    await expect(app.getByText("Something went wrong")).toHaveCount(0);
    // It comes back by itself.
    backend.offline.clear();
    await app.goto(path === "/devices" ? "/devices" : "/chats");
    if (path !== "/devices") await expect(app.getByText("Leo Martin", { exact: true })).toBeVisible({ timeout: 15_000 });
  });
}

test("the chat list recovers without a reload", async ({ app, backend }) => {
  backend.offline.add("getMyProfile");
  await app.goto("/chats");
  await expect.poll(() => backend.callsTo("getMyProfile").length).toBeGreaterThan(1);
  backend.offline.clear();
  await expect(app.getByText("Leo Martin", { exact: true })).toBeVisible({ timeout: 15_000 });
});

test("a page that breaks leaves the rest of the app usable", async ({ app, backend }) => {
  backend.handlers.listDevices = () => ({ nonsense: true });
  await app.goto("/devices");
  await expect(app.getByText("Something went wrong")).toBeVisible({ timeout: 15_000 });
  await app.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Chats" }).click();
  await expect(app.getByText("Leo Martin", { exact: true })).toBeVisible();
});

test("a profile that never arrives doesn't keep the app from opening", async ({ app, backend }) => {
  backend.stuck.add("getMyProfile");
  await app.goto("/settings");
  const menu = app.getByRole("navigation", { name: "Main" });
  await expect(menu).toBeVisible();
  // Only the first page waits for it.
  await menu.getByRole("link", { name: "People" }).click();
  await expect(app.getByRole("heading", { name: "People" })).toBeVisible({ timeout: 2_000 });
});

for (const [stuck, path] of [["listConversations", "/chats"], ["listMessages", `/chats/${chat(2)}`]]) {
  test(`${stuck} never answering ends in Try again, not endless loading`, async ({ app, backend }) => {
    test.setTimeout(75_000);
    backend.stuck.add(stuck);
    await app.goto(path);
    const retry = app.getByRole("button", { name: "Try again" });
    await expect(retry).toBeVisible({ timeout: 45_000 });
    backend.stuck.clear();
    await retry.click();
    await expect(app.getByText("Leo Martin", { exact: true }).first()).toBeVisible();
    await expect(retry).toHaveCount(0);
  });
}

test("the loading screen offers a reload when the app's code never loads", async ({ app }) => {
  const code = /\.(tsx?|js)(\?|$)|\/@id|\/@vite|virtual/;
  await app.route(code, (r) => r.abort());
  await app.goto("/chats", { waitUntil: "commit" });
  const reload = app.locator("#ghostline-boot-splash a");
  await expect(reload).toBeHidden();
  await expect(reload).toBeVisible({ timeout: 15_000 });
  await app.unroute(code);
  await reload.click({ force: true }); // the page's own loading screen can lie exactly on top
  await expect(app.getByText("Leo Martin", { exact: true })).toBeVisible({ timeout: 20_000 });
  // Hidden but still there: React crashes when a node of its own has been removed.
  await expect(app.locator("#ghostline-boot-splash")).toBeAttached();
  await expect(reload).toBeHidden();
});
