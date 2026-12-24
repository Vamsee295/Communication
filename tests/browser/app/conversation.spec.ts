import type { Page } from "@playwright/test";
import { bubble, chat, composer, expect, test, user } from "./fake-backend";

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const line = (app: Page) => app.getByText("New messages", { exact: true });

test("links in messages open, and leave the full stop out", async ({ app, backend }) => {
  backend.messages[chat(2)] = [backend.message(chat(2), 3, "Look at https://example.test/walk?a=1. Nice, no? javascript:alert(1)", 5)];
  await app.goto(`/chats/${chat(2)}`);
  const links = app.locator(".bubble-in a");
  await expect(links).toHaveCount(1);
  await expect(links).toHaveAttribute("href", "https://example.test/walk?a=1");
  await expect(links).toHaveAttribute("rel", /noopener/);
  await expect(app.locator(".bubble-in")).toContainText("walk?a=1. Nice, no? javascript:alert(1)");
});

test("a line shows where the new messages start, until you answer", async ({ app, backend }) => {
  backend.messages[chat(2)] = ["Old", "First new", "Second new"].map((t, i) => backend.message(chat(2), 3, t, 30 - i * 10));
  backend.lastRead[2] = minutesAgo(25);
  await app.goto(`/chats/${chat(2)}`);
  await expect(line(app)).toBeVisible();
  const y = async (l: ReturnType<typeof bubble>) => (await l.boundingBox())!.y;
  expect(await y(bubble(app, "Old"))).toBeLessThan(await y(line(app)));
  expect(await y(line(app))).toBeLessThan(await y(bubble(app, "First new")));
  // Marking the chat read must wait until the app knows where I'd stopped.
  await expect.poll(() => backend.callsTo("markRead").length).toBeGreaterThan(0);
  const names = backend.calls.map((c) => c.name);
  expect(names.indexOf("getConversation")).toBeLessThan(names.indexOf("markRead"));

  await composer(app).fill("On it");
  await composer(app).press("Enter");
  await expect(bubble(app, "On it")).toBeVisible();
  await expect(line(app)).toHaveCount(0);
});

test("messages that arrive while you're looking get no line", async ({ app, backend }) => {
  backend.lastRead[2] = minutesAgo(1);
  await app.goto(`/chats/${chat(2)}`);
  await expect(bubble(app, "Sent you the files")).toBeVisible();
  await backend.listening(2);
  const message = backend.message(chat(2), 3, "Just now", -0.05);
  backend.messages[chat(2)].push(message);
  backend.change(2, "INSERT", "messages", message);
  await expect(bubble(app, "Just now")).toBeVisible();
  await expect(line(app)).toHaveCount(0);
});

test("a chat with many new messages opens where they start", async ({ app, backend }) => {
  backend.lastRead[1] = backend.messages[chat(1)][89].created_at; // read up to "Message 90" of 120
  backend.messages[chat(1)].forEach((m) => (m.sender_id = user(2)));
  await app.goto(`/chats/${chat(1)}`);
  await expect(line(app)).toBeInViewport();
  await expect(bubble(app, "Message 91")).toBeInViewport();
  await app.getByRole("button", { name: /scroll to latest/i }).click();
  await expect(bubble(app, "Message 120")).toBeInViewport();
});

test("the held message stays bright, clear of its menu", async ({ app }) => {
  await app.goto(`/chats/${chat(3)}`);
  const original = bubble(app, "Me");
  const before = (await original.boundingBox())!;
  await original.click({ button: "right" });
  const menu = app.getByRole("dialog", { name: "Message options" });
  const held = app.locator("[inert] [data-bubble]");
  await expect(held).toContainText("Me");
  const [at, box] = [(await held.boundingBox())!, (await menu.boundingBox())!];
  expect(Math.abs(at.y - before.y)).toBeLessThan(3);
  expect(box.x >= at.x + at.width || box.x + box.width <= at.x).toBe(true);
  // No reaction looks picked before you pick one.
  await expect(menu).toBeFocused();
  await app.keyboard.press("Escape");
  await expect(held).toHaveCount(0);
  await expect(original).toBeVisible();
});

test("groups show each person's photo once per turn, and it opens their profile", async ({ app, backend }) => {
  backend.messages[chat(3)].push(backend.message(chat(3), 3, "Sleeps four", 28));
  await app.goto(`/chats/${chat(3)}`);
  await expect(bubble(app, "Sleeps four")).toBeVisible();
  await expect(app.getByRole("button", { name: "View Leo Martin" })).toHaveCount(1);
  await app.getByRole("button", { name: "View Asha Rao" }).click();
  await expect(app.getByRole("dialog")).toContainText("@asharao");
});
