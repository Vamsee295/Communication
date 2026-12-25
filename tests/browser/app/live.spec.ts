import { bubble, chat, composer, expect, test, user } from "./fake-backend";

test("a message from someone else appears by itself", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(2)}`);
  await expect(bubble(app, "Sent you the files")).toBeVisible();
  await backend.listening(2);
  const m = backend.message(chat(2), 3, "One more thing");
  backend.messages[chat(2)].push(m);
  await backend.signal("message", 2);
  await expect(bubble(app, "One more thing")).toBeVisible();
});

test("while reading older messages, new ones are counted instead of moving you", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(1)}`);
  await expect(bubble(app, "Message 120")).toBeInViewport();
  await backend.listening(1);
  await app.locator("div.overflow-y-auto").filter({ has: bubble(app, "Message 120") }).evaluate((el) => (el.scrollTop -= 900));
  await expect(app.getByRole("button", { name: "Scroll to latest" })).toBeVisible();
  const m = backend.message(chat(1), 2, "Hello?");
  backend.messages[chat(1)].push(m);
  await backend.signal("message", 1);
  await expect(app.getByRole("button", { name: "1 new messages, scroll to latest" })).toBeVisible();
  await expect(bubble(app, "Hello?")).not.toBeInViewport();
});

test("a message deleted elsewhere disappears", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(3)}`);
  await expect(bubble(app, "Who has a tent?")).toBeVisible();
  await backend.listening(3);
  const [gone] = backend.messages[chat(3)].splice(0, 1);
  await backend.signal("removed", 3, gone.id);
  await expect(bubble(app, "Who has a tent?")).toHaveCount(0);
  await expect(bubble(app, "Me")).toBeVisible();
});

test("shows who is typing, then stops", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(3)}`);
  await expect(bubble(app, "Me")).toBeVisible();
  await backend.listening(3);
  await app.waitForTimeout(500);
  backend.broadcast(3, "typing", { user_id: user(2), name: "Asha Rao", typing: true });
  await expect(app.getByText("Asha Rao is typing...")).toBeVisible();
  await expect(app.getByText("Asha Rao is typing...")).toHaveCount(0, { timeout: 8_000 });
});

test("vanish messages never reach the server", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(2)}`);
  await expect(bubble(app, "Sent you the files")).toBeVisible();
  await backend.listening(2);
  await app.getByRole("button", { name: "More options" }).click();
  await app.getByRole("menuitem", { name: "Vanish mode" }).click();
  const box = app.getByLabel("Type a vanish message");
  await box.fill("Between us");
  await box.press("Enter");
  await expect(app.getByText("Between us")).toBeVisible();
  backend.broadcast(2, "ephemeral_message", { ...backend.message(chat(2), 3, "Our secret"), is_vanish: true });
  await expect(app.getByText("Our secret")).toBeVisible();
  await app.getByRole("button", { name: "More options" }).click();
  await app.getByRole("menuitem", { name: "Exit vanish mode" }).click();
  await expect(app.getByText("Between us")).toHaveCount(0);
  expect(backend.callsTo("sendMessage")).toHaveLength(0);
  await expect(composer(app)).toBeVisible();
});

test("a group change by someone else shows up, on one steady connection", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(3)}`);
  const header = app.locator("header").filter({ hasText: "Weekend trip" });
  await expect(header).toContainText("3 members");
  await backend.listening(3);
  backend.leftGroup = true;
  await backend.signal("conversation", 3);
  await expect(header).toContainText("2 members");
  await app.waitForTimeout(500);
  expect(backend.joins).toBe(1);
});

test("ticks, reactions and pins change by themselves", async ({ app, backend }) => {
  const mine = backend.message(chat(2), 1, "Thanks!");
  backend.messages[chat(2)].push(mine);
  await app.goto(`/chats/${chat(2)}`);
  await expect(bubble(app, "Thanks!").getByLabel("Sent", { exact: true })).toBeVisible();
  const at = new Date().toISOString();
  backend.receipts = [{ message_id: mine.id, delivered_at: at, read_at: null }];
  await backend.signal("receipts", 2);
  await expect(bubble(app, "Thanks!").getByLabel("Delivered", { exact: true })).toBeVisible();
  backend.receipts = [{ message_id: mine.id, delivered_at: at, read_at: at }];
  await backend.signal("receipts", 2);
  await expect(bubble(app, "Thanks!").getByLabel("Read", { exact: true })).toBeVisible();

  backend.handlers.listReactions = () => [{ message_id: mine.id, user_id: user(3), emoji: "🔥" }];
  await backend.signal("reactions", 2);
  await expect(app.getByRole("button", { name: "🔥" })).toBeVisible();

  backend.handlers.listPins = () => ({ pins: [{ message_id: mine.id, conversation_id: chat(2), pinned_by: user(3), created_at: at }], messages: [mine] });
  await backend.signal("pins", 2);
  await expect(app.getByText("Thanks!")).toHaveCount(3); // bubble, pin bar, chat list
});

test("a message for another chat updates the list, even from Settings", async ({ app, backend }) => {
  await app.goto("/chats");
  await expect(app.getByText("Sent you the files")).toBeVisible();
  backend.messages[chat(2)].push(backend.message(chat(2), 3, "Are you up?"));
  await backend.signal("message", 2);
  await expect(app.getByText("Are you up?")).toBeVisible();
  // Loading the list is what marks messages as delivered, so it must happen on every page.
  await app.getByRole("link", { name: "Settings" }).first().click();
  await expect(app.getByRole("heading", { name: "Settings" })).toBeVisible();
  await app.waitForTimeout(500);
  const before = backend.callsTo("listConversations").length;
  await backend.signal("message", 2);
  await expect.poll(() => backend.callsTo("listConversations").length).toBeGreaterThan(before);
});

test("after losing the connection, the app catches up on what it missed", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(2)}`);
  await expect(bubble(app, "Sent you the files")).toBeVisible();
  await backend.signal("reactions", 2); // connected
  await backend.drop();
  backend.messages[chat(2)].push(backend.message(chat(2), 3, "Sent while you were offline"));
  await expect(bubble(app, "Sent while you were offline")).toBeVisible({ timeout: 25_000 });
});

test("shows when a friend is here, by private signals only", async ({ app, backend }) => {
  backend.online = [user(2)];
  await app.goto(`/chats/${chat(1)}`);
  const header = app.locator("header").filter({ has: app.getByRole("button", { name: "Voice call" }) });
  await expect(header.getByText("Online")).toBeVisible();
  await backend.signal("presence", 1, undefined, { user_id: user(2), online: true });
  await expect(header.getByText("Active now")).toBeVisible();
  await backend.signal("presence", undefined, undefined, { user_id: user(2), online: false });
  await expect(header.getByText(/^Last seen/)).toBeVisible();
  expect(backend.listeningOn.filter((t) => t.includes("presence"))).toEqual([]);
  expect(backend.callsTo("shareMyPresence").at(-1)).toEqual({ online: true, conversation_id: chat(1) });
});
