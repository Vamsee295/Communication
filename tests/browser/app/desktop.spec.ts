import { chat, expect, test, user, type FakeBackend } from "./fake-backend";

const call = (n: number, backend: FakeBackend, extra: object = {}) => ({
  id: `40000000-0000-4000-8000-00000000000${n}`,
  conversation_id: chat(1),
  direction: "outgoing",
  peer: backend.asha,
  call_type: "voice",
  status: "ended",
  created_at: new Date(Date.now() - n * 7_200_000).toISOString(),
  ended_at: null,
  duration_seconds: 65 * n,
  ...extra,
});

test("Settings keeps its menu while pages open beside it", async ({ app }) => {
  await app.goto("/settings");
  await expect(app).toHaveURL(/\/profile$/);
  const menu = app.getByRole("heading", { name: "Settings", exact: true });
  await expect(menu).toBeVisible();
  await expect(app.getByRole("heading", { name: "Profile" })).toBeVisible();

  for (const [link, title, path] of [[/Muted chats/, "Muted chats", "/muted"], [/Starred messages/, "Starred messages", "/starred"], [/Blocked contacts/, "Blocked contacts", "/blocked"], [/Change password/, "Change password", "/change-password"], [/Devices/, "Devices", "/devices"]] as const) {
    const item = app.getByRole("link", { name: link });
    await item.click();
    await expect(app).toHaveURL(new RegExp(`${path}$`));
    await expect(app.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await expect(menu).toBeVisible();
    await expect(item).toHaveAttribute("aria-current", "page");
    // The list is right there, so there's nothing to go back to.
    await expect(app.getByRole("link", { name: "Back" })).toBeHidden();
  }
  await expect(app.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page");
});

test("picking a friend shows them beside the list", async ({ app, backend }) => {
  await app.goto("/contacts");
  await expect(app.getByText("Select someone to see their profile")).toBeVisible();
  await app.getByRole("button", { name: /Asha Rao @asharao/ }).click();
  const asha = app.getByRole("region", { name: "Asha Rao" });
  await expect(asha).toContainText("@asharao");
  await expect(app.getByRole("tab", { name: "friends" })).toBeVisible();

  await asha.getByRole("button", { name: "Remove friend" }).click();
  await app.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  expect(backend.callsTo("removeFriendship")).toHaveLength(0);

  await asha.getByRole("button", { name: "Message" }).click();
  await expect(app).toHaveURL(new RegExp(chat(1)));
});

test("someone who isn't a friend can be added, not messaged", async ({ app, backend }) => {
  backend.handlers.searchUsers = () => [{ id: user(8), username: "nora", display_name: "Nora Lind", avatar_url: null }];
  await app.goto("/contacts?tab=find");
  await app.getByPlaceholder("Search by name or username").fill("nora");
  await app.getByRole("button", { name: /Nora Lind @nora/ }).click();
  const nora = app.getByRole("region", { name: "Nora Lind" });
  await expect(nora.getByRole("button", { name: "Message" })).toHaveCount(0);
  await nora.getByRole("button", { name: "Add friend" }).click();
  await expect.poll(() => backend.callsTo("sendFriendRequest")).toEqual([{ addressee_id: user(8) }]);
});

test("picking a call shows every call with that person", async ({ app, backend }) => {
  const calls = [call(1, backend), call(2, backend, { status: "missed", direction: "incoming", duration_seconds: 0 }), call(3, backend, { peer: backend.leo, call_type: "video" })];
  backend.handlers.listCalls = () => calls;
  await app.goto("/calls");
  await expect(app.getByText("Select a call to see the details")).toBeVisible();
  await app.getByRole("listitem").filter({ hasText: "Asha Rao" }).first().click();
  const asha = app.getByRole("region", { name: "Asha Rao" });
  await expect(asha.getByRole("list", { name: "Calls with this person" }).getByRole("listitem")).toHaveCount(2);
  await expect(asha).toContainText("Missed voice call");
  await app.getByRole("listitem").filter({ hasText: "Leo Martin" }).click();
  await expect(app.getByRole("region", { name: "Leo Martin" })).toContainText("Outgoing video call");
  await expect(asha).toHaveCount(0);
});

test("a narrow window still shows one page at a time", async ({ app }) => {
  await app.setViewportSize({ width: 800, height: 800 });
  await app.goto("/settings");
  await expect(app).toHaveURL(/\/settings$/);
  await app.getByRole("link", { name: /Starred messages/ }).click();
  await expect(app.getByRole("heading", { name: "Starred messages" })).toBeVisible();
  await expect(app.getByRole("heading", { name: "Settings", exact: true })).toBeHidden();
  await app.getByRole("link", { name: "Back" }).click();
  await expect(app.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
});
