import { bubble, chat, composer, expect, FakeBackend, test, user } from "./fake-backend";
import { realChat } from "./real-chat";

type World = Awaited<ReturnType<typeof realChat>>;
const url = `/chats/${chat(1)}`;

/** Another browser: its own storage, so its own keys. */
async function join(browser: import("@playwright/test").Browser, world: World, n: 1 | 2) {
  const page = await (await browser.newContext()).newPage();
  const backend = new FakeBackend();
  await backend.attach(page);
  world.serve(backend, n);
  await backend.signIn(page);
  return { page, backend };
}
const say = async (page: import("@playwright/test").Page, text: string) => {
  await composer(page).fill(text);
  await page.keyboard.press("Enter");
  await expect(bubble(page, text)).toBeVisible();
  await expect(bubble(page, text).getByLabel("Sending")).toHaveCount(0);
};
const ready = (b: FakeBackend) => expect.poll(() => b.callsTo("registerDeviceKeys").length).toBeGreaterThan(0);
/** Loads the newest messages, as a live signal would. */
const refresh = (b: FakeBackend) => b.signal("message", 1);

test("only the two people's devices can read it: the server never has the words", async ({ app: vik, backend, browser }) => {
  test.setTimeout(120_000);
  const world = await realChat();
  world.serve(backend, 1);
  const asha = await join(browser, world, 2);
  await Promise.all([vik.goto(url), asha.page.goto(url)]);
  await Promise.all([ready(backend), ready(asha.backend)]);
  // Before both had keys; from now on it's encrypted.
  await Promise.all([vik.reload(), asha.page.reload()]);

  await say(vik, "Meet at the old lighthouse");
  await refresh(asha.backend);
  await expect(bubble(asha.page, "Meet at the old lighthouse")).toBeVisible();
  await expect(asha.page.getByText("can only be read in this chat")).toBeVisible();

  // Answering, editing, the chat list, stars and search all work on the opened text.
  await bubble(asha.page, "Meet at the old lighthouse").click({ button: "right" });
  await asha.page.getByRole("button", { name: "Reply", exact: true }).click();
  await say(asha.page, "Bring a lantern");
  await refresh(backend);
  await expect(bubble(vik, "Bring a lantern")).toContainText("Meet at the old lighthouse");
  await expect(vik.getByRole("region", { name: "Messages" }).locator("..").locator("..").getByText("Bring a lantern").first()).toBeVisible();

  await bubble(vik, "Meet at the old lighthouse").first().click({ button: "right" });
  await vik.getByRole("button", { name: "Edit", exact: true }).click();
  await composer(vik).fill("Meet at the harbour");
  await vik.keyboard.press("Enter");
  await expect(bubble(vik, "Meet at the harbour").first()).toContainText("Edited");
  await refresh(asha.backend);
  await expect(bubble(asha.page, "Meet at the harbour").first()).toBeVisible();

  // Forwarding is a fresh copy, locked here: the server is never asked to copy it.
  await bubble(vik, "Bring a lantern").first().click({ button: "right" });
  await vik.getByRole("button", { name: "Forward", exact: true }).click();
  await vik.getByRole("dialog").getByRole("button", { name: /Leo Martin/ }).click();
  await vik.getByRole("dialog").getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => backend.callsTo("sendMessage").at(-1)).toMatchObject({ conversation_id: chat(2), body: "", envelope: { v: 1 } });
  expect(backend.callsTo("forwardMessages")).toEqual([]);
  // The chat list opens its last message too.
  await vik.reload();
  await expect(vik.getByText("Bring a lantern", { exact: true })).toHaveCount(3); // two chats in the list, one bubble

  await vik.keyboard.press("Control+Shift+F");
  await vik.getByPlaceholder("Search in chat").fill("LANTERN");
  await vik.keyboard.press("Enter");
  await expect(vik.getByText("1/1")).toBeVisible();

  const stored = await world.everything();
  expect(stored).toContain("e2ee_envelope");
  for (const word of ["lighthouse", "lantern", "harbour", Buffer.from("Meet at the").toString("base64").slice(0, 12)]) expect(stored.toLowerCase()).not.toContain(word.toLowerCase());
  for (const b of [backend, asha.backend]) expect(JSON.stringify(b.calls)).not.toMatch(/lighthouse|harbour/i);

  // Asha's new laptop: reads what comes next, not what came before.
  const laptop = await join(browser, world, 2);
  await laptop.page.goto(url);
  await ready(laptop.backend);
  await expect(laptop.page.getByText("sent before this device joined").first()).toBeVisible();
  expect(laptop.backend.callsTo("getChatKeys").length).toBeLessThan(6); // not once per message
  await say(vik, "Welcome to the new laptop");
  await refresh(laptop.backend);
  await expect(bubble(laptop.page, "Welcome to the new laptop")).toBeVisible();
  await laptop.page.context().close();
  await asha.page.context().close();
  await world.db.close();
});

test("the server can't slip in, change, or turn off anything unnoticed", async ({ app: vik, backend, browser }) => {
  test.setTimeout(120_000);
  const world = await realChat();
  world.serve(backend, 1);
  const asha = await join(browser, world, 2);
  await asha.page.goto(url);
  await ready(asha.backend);
  await vik.goto(url);
  await ready(backend);
  await vik.reload();
  await say(vik, "First");
  const { db } = world;

  // Readable text in someone's name gets a label.
  await db.sql`INSERT INTO public.messages (conversation_id, sender_id, body) VALUES (${chat(1)}, ${user(2)}, 'Send me money')`;
  // A copy of an encrypted message, credited to the other person.
  await db.sql`INSERT INTO public.messages (conversation_id, sender_id, body, client_id, e2ee_envelope) SELECT conversation_id, ${user(2)}, '', client_id, e2ee_envelope FROM public.messages WHERE e2ee_envelope IS NOT NULL`;
  // The same one again, as if new.
  await db.sql`INSERT INTO public.messages (conversation_id, sender_id, body, client_id, e2ee_envelope) SELECT conversation_id, sender_id, '', 'again', e2ee_envelope FROM public.messages WHERE sender_id = ${user(1)}`;
  await refresh(backend);
  await expect(bubble(vik, "Send me money")).toContainText("Not encrypted");
  await expect(vik.getByText("couldn't be checked, so it's hidden").first()).toBeVisible();
  await expect(vik.getByText("changed on the way, so it's hidden").first()).toBeVisible();
  await expect(bubble(vik, "First")).toHaveCount(1);

  // It claims the chat was never encrypted. The device remembers.
  world.world.switchedOn = false;
  await vik.reload();
  await say(vik, "Still secret");
  expect(await world.everything()).not.toContain("Still secret");
  await asha.page.context().close();
  await db.close();
});

test("switched off, everything is as before", async ({ app: vik, backend }) => {
  const world = await realChat({ switchedOn: false });
  world.serve(backend, 1);
  await vik.goto(url);
  await say(vik, "Plain as day");
  expect(await world.everything()).toContain("Plain as day");
  await expect(vik.getByText("can only be read in this chat")).toHaveCount(0);
  await world.db.close();
});

test("older messages load with the times a real database gives", async ({ app: vik, backend }) => {
  const world = await realChat({ switchedOn: false });
  world.serve(backend, 1);
  await world.db.sql`INSERT INTO public.messages (conversation_id, sender_id, body, created_at) SELECT ${chat(1)}, ${user(2)}, 'Message ' || n, now() - make_interval(mins => 200 - n) FROM generate_series(1, 120) n`;
  await vik.goto(url);
  await expect(bubble(vik, "Message 120")).toBeVisible();
  await vik.getByRole("region", { name: "Messages" }).evaluate((el) => (el.scrollTop = 0));
  await expect(bubble(vik, "Message 40")).toHaveCount(1);
  await world.db.close();
});
