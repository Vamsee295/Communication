import type { Page } from "@playwright/test";
import { chat, composer, expect, test } from "./fake-backend";

const row = (app: Page, name: string) => app.getByRole("listitem").filter({ has: app.getByRole("button", { name: `Options for ${name}` }) });

test("an unsent message shows as a draft, but not in the chat you have open", async ({ app }) => {
  await app.goto(`/chats/${chat(2)}`);
  await composer(app).fill("Can you send the");
  await expect(row(app, "Leo Martin")).toContainText("Sent you the files");
  await row(app, "Asha Rao").click();
  await expect(row(app, "Leo Martin")).toContainText("Draft: Can you send the");
  await row(app, "Leo Martin").click();
  await expect(composer(app)).toHaveValue("Can you send the");
  await composer(app).fill("");
  await row(app, "Asha Rao").click();
  await expect(row(app, "Leo Martin")).toContainText("Sent you the files");
});

test("rows show who is typing, and stop by themselves", async ({ app, backend }) => {
  await app.goto("/chats");
  await backend.typing(2, 3);
  await expect(row(app, "Leo Martin")).toContainText("typing…");
  await backend.typing(3, 2);
  await expect(row(app, "Weekend trip")).toContainText("Asha is typing…");
  await backend.typing(3, 3);
  await expect(row(app, "Weekend trip")).toContainText("2 people are typing…");
  await backend.typing(2, 3, false);
  await expect(row(app, "Leo Martin")).toContainText("Sent you the files");
  await expect(row(app, "Weekend trip")).toContainText("Leo Martin: Me", { timeout: 8_000 });
  // Someone who isn't in the chat can't appear in it.
  await backend.typing(2, 9);
  await app.waitForTimeout(300);
  await expect(row(app, "Leo Martin")).not.toContainText("typing");
});

test("typing in a chat tells the other people's lists", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(2)}`);
  await backend.typing(2, 3); // the list is listening
  await composer(app).pressSequentially("Hi");
  await expect.poll(() => backend.sent.filter((s) => s.event === "broadcast" && s.topic.includes(`chat:typing:${chat(2)}`)).length).toBeGreaterThan(0);
});

test("your last message shows its ticks, and they change when it's read", async ({ app, backend }) => {
  const mine = backend.message(chat(2), 1, "Got them, thanks");
  backend.messages[chat(2)].push(mine);
  await app.goto("/chats");
  const leo = row(app, "Leo Martin");
  await expect(leo.getByLabel("Sent", { exact: true })).toBeVisible();
  await expect(row(app, "Weekend trip").getByLabel(/^(Sent|Delivered|Read)$/)).toHaveCount(0);
  const at = new Date().toISOString();
  backend.receipts = [{ message_id: mine.id, delivered_at: at, read_at: at }];
  await backend.signal("receipts", 2);
  await expect(leo.getByLabel("Read", { exact: true })).toBeVisible();
});

test("stickers and files don't show their code", async ({ app, backend }) => {
  backend.messages[chat(2)].push(backend.message(chat(2), 3, "ghostline:sticker:ghosts:wave:Wave"));
  backend.messages[chat(3)].push(backend.message(chat(3), 2, ""));
  await app.goto("/chats");
  await expect(row(app, "Leo Martin")).toContainText("Sticker");
  await expect(row(app, "Weekend trip")).toContainText("Asha Rao: Attachment");
  await expect(app.getByText("ghostline:")).toHaveCount(0);
});

test("New chat opens a friend, makes a group, or finds people", async ({ app, backend }) => {
  await app.goto("/chats");
  const open = async () => {
    await app.getByRole("button", { name: "New chat" }).click();
    return app.getByRole("dialog", { name: "New chat" });
  };
  await (await open()).getByRole("list", { name: "Friends" }).getByRole("button", { name: /Asha Rao/ }).click();
  await expect(app).toHaveURL(new RegExp(chat(1)));
  expect(backend.callsTo("openDirectConversation")).toHaveLength(1);

  await (await open()).getByRole("button", { name: "New group" }).click();
  const group = app.getByRole("dialog", { name: "New group" });
  await expect(group.getByRole("button", { name: "Create group" })).toBeDisabled();
  await group.getByLabel("Group name").fill("Climbing");
  await group.getByRole("button", { name: /Asha Rao/ }).click();
  await group.getByRole("button", { name: "Create group with 1" }).click();
  await expect(app).toHaveURL(new RegExp(chat(3)));
  expect(backend.callsTo("createGroupConversation")[0]).toMatchObject({ title: "Climbing" });

  await (await open()).getByRole("button", { name: /Find people/ }).click();
  await expect(app.getByRole("tab", { name: "find" })).toHaveAttribute("aria-selected", "true");
});
