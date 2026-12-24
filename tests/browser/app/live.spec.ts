import { bubble, chat, composer, expect, test, user } from "./fake-backend";

test("a message from someone else appears by itself", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(2)}`);
  await expect(bubble(app, "Sent you the files")).toBeVisible();
  await backend.listening(2);
  const m = backend.message(chat(2), 3, "One more thing");
  backend.messages[chat(2)].push(m);
  backend.change(2, "INSERT", "messages", m);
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
  backend.change(1, "INSERT", "messages", m);
  await expect(app.getByRole("button", { name: "1 new messages, scroll to latest" })).toBeVisible();
  await expect(bubble(app, "Hello?")).not.toBeInViewport();
});

test("a message deleted elsewhere disappears", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(3)}`);
  await expect(bubble(app, "Who has a tent?")).toBeVisible();
  await backend.listening(3);
  const [gone] = backend.messages[chat(3)].splice(0, 1);
  backend.change(3, "DELETE", "messages", { id: gone.id });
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
  backend.change(3, "DELETE", "conversation_members", { user_id: user(3) });
  await expect(header).toContainText("2 members");
  await app.waitForTimeout(500);
  expect(backend.joins).toBe(1);
});
