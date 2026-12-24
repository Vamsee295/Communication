import { bubble, chat, composer, expect, test } from "./fake-backend";

const openFromList = (page: import("@playwright/test").Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^(?!Options).*${name}`) }).first().click();

test("sends a message", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(2)}`);
  await expect(bubble(app, "Sent you the files")).toBeVisible();
  await composer(app).fill("Got them, thanks");
  await composer(app).press("Enter");
  await expect(bubble(app, "Got them, thanks")).toBeVisible();
  await expect(composer(app)).toHaveValue("");
  expect(backend.callsTo("sendMessage")).toMatchObject([{ conversation_id: chat(2), body: "Got them, thanks" }]);
});

test("Shift+Enter adds a line instead of sending", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(2)}`);
  await composer(app).fill("one");
  await composer(app).press("Shift+Enter");
  await composer(app).pressSequentially("two");
  await expect(composer(app)).toHaveValue("one\ntwo");
  expect(backend.callsTo("sendMessage")).toHaveLength(0);
});

test("a draft stays in its own chat", async ({ app }) => {
  await app.goto(`/chats/${chat(1)}`);
  await expect(bubble(app, "Message 120")).toBeVisible();
  await composer(app).fill("Only for Asha");
  await openFromList(app, "Leo Martin");
  await expect(bubble(app, "Sent you the files")).toBeVisible();
  await expect(composer(app)).toHaveValue("");
  await openFromList(app, "Asha Rao");
  await expect(bubble(app, "Message 120")).toBeVisible();
  await expect(composer(app)).toHaveValue("Only for Asha");
});

test("a message that fails can be sent again", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(2)}`);
  await expect(bubble(app, "Sent you the files")).toBeVisible();
  backend.offline.add("sendMessage");
  await composer(app).fill("Are you there?");
  await composer(app).press("Enter");
  const retry = app.getByRole("button", { name: "Not sent. Tap to retry" });
  await expect(retry).toBeVisible();
  backend.offline.clear();
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(bubble(app, "Are you there?")).toHaveCount(1);
  expect(backend.messages[chat(2)].filter((m) => m.body === "Are you there?")).toHaveLength(1);
});

test("opens at the newest message and loads older ones without losing your place", async ({ app }) => {
  await app.goto(`/chats/${chat(1)}`);
  await expect(bubble(app, "Message 120")).toBeInViewport();
  await expect(bubble(app, "Message 70")).toHaveCount(0);

  const scroller = app.locator("div.overflow-y-auto").filter({ has: bubble(app, "Message 120") });
  await scroller.evaluate((el) => (el.scrollTop = 60));
  const reading = bubble(app, "Message 73");
  const before = (await reading.boundingBox())!.y;
  await expect(bubble(app, "Message 70")).toHaveCount(1);
  await expect.poll(async () => Math.abs((await reading.boundingBox())!.y - before)).toBeLessThan(4);

  await app.getByRole("button", { name: "Scroll to latest" }).click();
  await expect(bubble(app, "Message 120")).toBeInViewport();
});

test("a starred message opens at that message", async ({ app }) => {
  await app.goto("/starred");
  await app.getByRole("button", { name: "Open" }).click();
  await expect(bubble(app, "Message 5")).toBeInViewport();
});

test("your messages turn solid as they are delivered and read", async ({ app, backend }) => {
  const at = new Date().toISOString();
  const [read, delivered, sent] = ["Read", "Delivered", "Sent"].map((t) => backend.message(chat(2), 1, t));
  backend.messages[chat(2)].push(read, delivered, sent);
  backend.receipts = [
    { message_id: read.id, delivered_at: at, read_at: at },
    { message_id: delivered.id, delivered_at: at, read_at: null },
  ];
  await app.goto(`/chats/${chat(2)}`);
  await expect(bubble(app, "Read")).toHaveCSS("--solid", "100%");
  await expect(bubble(app, "Delivered")).toHaveCSS("--solid", "60%");
  await expect(bubble(app, "Sent")).toHaveCSS("--solid", "35%");
});

test("group messages show who wrote them", async ({ app }) => {
  await app.goto(`/chats/${chat(3)}`);
  await expect(bubble(app, "Who has a tent?")).toContainText("Asha Rao");
  await expect(bubble(app, "Me")).toContainText("Leo Martin");
});

test("Escape closes contact info and returns focus", async ({ app }) => {
  await app.goto(`/chats/${chat(2)}`);
  const opener = app.locator("header").getByRole("button", { name: /Leo Martin/ });
  await opener.click();
  await expect(app.getByRole("dialog")).toBeVisible();
  await app.keyboard.press("Escape");
  await expect(app.getByRole("dialog")).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("a list that fails to load says so and can be retried", async ({ app, backend }) => {
  backend.offline.add("listFriendships");
  await app.goto("/contacts");
  const retry = app.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible({ timeout: 20_000 }); // the app retries quietly first
  await expect(app.getByText(/No friends yet/)).toHaveCount(0);
  backend.offline.clear();
  await retry.click();
  await expect(app.getByText("@asharao")).toBeVisible();
});

test("removing a friend asks first", async ({ app, backend }) => {
  await app.setViewportSize({ width: 800, height: 800 }); // where rows keep all their buttons
  await app.goto("/contacts");
  await app.getByRole("button", { name: "Remove" }).click();
  expect(backend.callsTo("removeFriendship")).toHaveLength(0);
  await app.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect.poll(() => backend.callsTo("removeFriendship")).toEqual([{ friendship_id: "f1" }]);
});

test("a dialog opened from a menu leaves the page usable", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(2)}`);
  await app.getByRole("button", { name: "More options" }).click();
  await app.keyboard.press("ArrowDown");
  await expect(app.getByRole("menuitem", { name: "View profile" })).toBeFocused();
  await app.getByRole("menuitem", { name: "Delete chat" }).click();
  await app.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(app.getByRole("dialog")).toHaveCount(0);
  expect(backend.callsTo("deleteConversation")).toHaveLength(0);
  await composer(app).click();
  await composer(app).fill("still works");
  await expect(composer(app)).toHaveValue("still works");
});

test("the chat list menu pins a chat without opening it", async ({ app, backend }) => {
  await app.goto("/chats");
  await app.getByText("Leo Martin", { exact: true }).hover();
  await app.getByRole("button", { name: "Options for Leo Martin" }).click();
  await app.getByRole("menuitem", { name: "Pin" }).click();
  await expect.poll(() => backend.callsTo("setConversationFlags")).toEqual([{ conversation_id: chat(2), pinned: true }]);
  await expect(app).toHaveURL(/\/chats$/);
});
