import { readFile } from "node:fs/promises";
import { bubble, chat, composer, expect, PASSWORD, test, user } from "./fake-backend";

const look = (page: import("@playwright/test").Page) => page.evaluate(() => ({ ...document.documentElement.dataset, size: getComputedStyle(document.documentElement).fontSize }));

test("choices save themselves, come back after a reload, and follow the account to another browser", async ({ app, backend, browser }) => {
  await app.goto("/appearance");
  await app.getByRole("radio", { name: "Rose" }).click();
  await app.getByLabel("Text size").selectOption("large");
  await app.getByRole("switch", { name: "Compact" }).click();
  await app.getByRole("radio", { name: "Black" }).click();
  await expect(app.getByText("Saved", { exact: true })).toBeVisible();
  const chosen = { accent: "rose", text: "large", density: "compact", size: "18px" };
  expect(await look(app)).toMatchObject(chosen);
  expect(backend.preferences).toEqual({ accent: "rose", text_size: "large", compact: true, theme: "dark" });
  await app.reload();
  await expect(app.getByRole("radio", { name: "Rose" })).toBeChecked();
  expect(await look(app)).toMatchObject(chosen);

  const other = await (await browser.newContext()).newPage();
  await backend.attach(other);
  await backend.signIn(other);
  await other.goto("/appearance");
  await expect.poll(() => look(other)).toMatchObject(chosen);
  await expect(other.getByRole("radio", { name: "Black" })).toBeChecked();
  await other.context().close();
});

test("a choice that can't be saved goes back, says so, and can be tried again", async ({ app, backend }) => {
  await app.goto("/privacy");
  const receipts = app.getByRole("switch", { name: "Read receipts" });
  await expect(receipts).toBeChecked();
  backend.offline.add("savePreferences");
  await receipts.click();
  await expect(app.getByText("Not saved.")).toBeVisible();
  await expect(receipts).toBeChecked();
  backend.offline.clear();
  await app.getByRole("button", { name: "Try again" }).click();
  await expect(app.getByText("Saved", { exact: true })).toBeVisible();
  await expect(receipts).not.toBeChecked();
  expect(backend.preferences).toEqual({ read_receipts: false });
  await app.getByLabel("Online status").selectOption("nobody");
  await app.getByRole("combobox", { name: "Calls" }).selectOption({ label: "Nobody" });
  await expect.poll(() => backend.preferences).toEqual({ read_receipts: false, online_visibility: "nobody", calls_from: "nobody" });
});

test("typing stays on this device when switched off, and Enter can start a new line", async ({ app, backend }) => {
  backend.preferences = { typing_indicator: false, enter_sends: false };
  await app.goto(`/chats/${chat(2)}`);
  await expect(bubble(app, "Sent you the files")).toBeVisible();
  await backend.listening(2);
  await expect.poll(() => backend.callsTo("getPreferences").length).toBeGreaterThan(0);
  await app.waitForTimeout(500);
  await composer(app).pressSequentially("One");
  await app.keyboard.press("Enter");
  await composer(app).pressSequentially("Two");
  await expect(composer(app)).toHaveValue("One\nTwo");
  expect(backend.callsTo("sendMessage")).toHaveLength(0);
  expect(backend.sent.filter((s) => s.event === "broadcast" && s.topic.includes("typing"))).toEqual([]);
  await app.keyboard.press("Control+Enter");
  await expect.poll(() => backend.callsTo("sendMessage").map((m) => m.body)).toEqual(["One\nTwo"]);
});

test("the chat list can hide what was written, and link previews can stay off", async ({ app, backend }) => {
  backend.preferences = { list_previews: false, link_previews: false };
  backend.messages[chat(2)].push(backend.message(chat(2), 3, "See https://example.com/secret-plan", 5));
  await app.goto(`/chats/${chat(2)}`);
  await expect(app.locator(".bubble-in").getByRole("link", { name: "https://example.com/secret-plan" })).toBeVisible();
  await expect.poll(() => app.locator("[data-chat-row]").allInnerTexts().then((t) => t.join())).not.toContain("secret-plan");
  expect(backend.callsTo("getLinkPreview")).toEqual([]);
});

test("quiet hours keep the time zone they were set in, and the example shows what a notification says", async ({ app, backend }) => {
  await app.goto("/notifications");
  await app.getByLabel("Show", { exact: true }).selectOption({ label: "Nothing" });
  await expect(app.getByRole("img", { name: "Example notification" })).not.toContainText("Alex");
  await app.getByRole("switch", { name: "Quiet hours" }).click();
  await app.getByLabel("From").fill("23:30");
  const zone = await app.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  await expect.poll(() => backend.preferences).toEqual({ notify_preview: "none", quiet_hours: true, quiet_from: 1410, time_zone: zone });
});

test("my data downloads as one file", async ({ app, backend }) => {
  backend.handlers.exportMyData = () => ({ profile: { username: "vik" }, friends: [] });
  backend.handlers.listMyMessages = () => [backend.message(chat(1), 1, "I wrote this")];
  await app.goto("/your-data");
  const [download] = await Promise.all([app.waitForEvent("download"), app.getByRole("button", { name: "Download" }).click()]);
  const file = JSON.parse(await readFile((await download.path())!, "utf8"));
  expect(file).toMatchObject({ profile: { username: "vik" }, messages_i_sent: [{ chat: chat(1), text: "I wrote this" }] });
});

test("deleting an account needs the password and a clear yes, then signs out", async ({ app, backend }) => {
  await app.goto("/your-data");
  await app.getByRole("button", { name: "Delete", exact: true }).click();
  const go = app.getByRole("button", { name: "Delete for good" });
  await app.getByLabel("Your password").fill("wrong");
  await expect(go).toBeDisabled();
  await app.getByLabel("I understand this is permanent").check();
  await go.click();
  await expect(app.getByRole("alert")).toContainText("password is wrong");
  expect(backend.callsTo("deleteMyAccount")).toEqual([]);
  await app.getByLabel("Your password").fill(PASSWORD);
  await go.click();
  await expect(app).toHaveURL(/\/auth/);
  expect(backend.callsTo("deleteMyAccount")).toHaveLength(1);
});

test("every settings page opens from the menu", async ({ app }) => {
  await app.goto("/settings");
  for (const [row, title] of [["Account", "Account"], ["Privacy", "Privacy"], ["Notifications", "Notifications"], ["Appearance", "Appearance"], ["Chats and media", "Chats and media"], ["Devices", "Devices"], ["Your data", "Your data"], ["Help and about", "Help and about"]]) {
    await app.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: row }).click();
    await expect(app.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    if (process.env.SHOTS) await app.screenshot({ path: `${process.env.SHOTS}/set-${title.replace(/ /g, "-")}.png` });
    if ((app.viewportSize()?.width ?? 0) < 1024) await app.getByRole("link", { name: "Back" }).click();
  }

});

test("all other devices can be signed out at once, never this one", async ({ app, backend }) => {
  const device = (id: string, device_key: string) => ({ id, device_key, device_name: id, platform: "web", user_agent: "", last_seen_at: new Date().toISOString(), revoked_at: null });
  await app.goto("/settings");
  const key = () => app.evaluate((id) => localStorage.getItem(`ghostline.device_key.${id}`), user(1));
  await expect.poll(key).not.toBeNull();
  const mine = await key();
  backend.handlers.listDevices = () => [device("here", mine!), device("phone", "a"), device("laptop", "b")];
  await app.goto("/devices");
  await expect(app.getByRole("listitem").filter({ hasText: "This device" })).toContainText("here");
  await app.getByRole("button", { name: "Sign out all other devices" }).click();
  await expect(app.getByText("All other devices are signed out")).toBeVisible();
  expect(backend.callsTo("revokeDevice").map((d) => d.device_id)).toEqual(["phone", "laptop"]);
});
