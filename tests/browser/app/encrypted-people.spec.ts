import type { Browser, Page } from "@playwright/test";
import { bubble, chat, composer, expect, FakeBackend, test, user } from "./fake-backend";
import { realChat } from "./real-chat";

// Recovery keys, new devices, safety codes and groups, on the server's real code. Every browser has its own keys.
type World = Awaited<ReturnType<typeof realChat>>;
const url = `/chats/${chat(1)}`;
const ready = (b: FakeBackend) => expect.poll(() => b.callsTo("registerDeviceKeys").length).toBeGreaterThan(0);

async function join(browser: Browser, world: World, n: 1 | 2 | 3, to = url) {
  const page = await (await browser.newContext()).newPage();
  const backend = new FakeBackend();
  await backend.attach(page);
  world.serve(backend, n);
  await backend.signIn(page);
  await page.goto(to);
  await ready(backend);
  return { page, backend, refresh: (c = 1) => backend.signal("message", c), leave: () => page.context().close() };
}
async function start(vik: Page, backend: FakeBackend, browser: Browser) {
  test.setTimeout(150_000);
  const world = await realChat();
  world.serve(backend, 1);
  const asha = await join(browser, world, 2);
  await vik.goto(url);
  await ready(backend);
  await Promise.all([vik.reload(), asha.page.reload()]);
  return { world, asha };
}
const say = async (page: Page, text: string) => {
  await composer(page).fill(text);
  await page.keyboard.press("Enter");
  await expect(bubble(page, text)).toBeVisible();
  await expect(bubble(page, text).getByLabel("Sending")).toHaveCount(0);
};
const part = (page: Page, title: string) => page.locator("section", { has: page.getByRole("heading", { name: title, exact: true }) }).last();
const code = (page: Page, title: string) => part(page, title).locator("p.tabular-nums").innerText();

test("a recovery key brings old messages to a new device, and nobody is alarmed", async ({ app: vik, backend, browser }) => {
  const { world, asha } = await start(vik, backend, browser);
  await say(vik, "Before there was a key");

  await asha.page.goto("/chats");
  await expect(asha.page.getByText("Save a recovery key")).toBeVisible();
  await asha.page.getByRole("button", { name: "Set up" }).click();
  await asha.page.getByRole("button", { name: "Create recovery key" }).click();
  const shown = asha.page.getByTestId("recovery-key");
  await expect(shown).toHaveText(/^(\w{4}-){6}\w{4}$/);
  const key = await shown.innerText();
  await asha.page.getByRole("button", { name: "I've saved it" }).click();
  await asha.page.getByLabel(/last 4 characters/).fill(key.slice(-4).toLowerCase());
  await asha.page.getByRole("button", { name: "Finish" }).click();
  await expect(asha.page.getByText(/Made on/)).toBeVisible();
  await say(vik, "And one after");
  await asha.leave();

  const laptop = await join(browser, world, 2);
  await expect(laptop.page.locator(".bubble-in, .bubble-out").getByText("sent before this device joined")).toHaveCount(2);
  await laptop.page.goto("/encryption");
  await laptop.page.getByLabel("Recovery key").fill(key.replace(/.$/, key.endsWith("7") ? "8" : "7"));
  await laptop.page.getByRole("button", { name: "Unlock" }).click();
  await expect(laptop.page.getByRole("alert")).toContainText("wrong or missing");
  await laptop.page.getByLabel("Recovery key").fill(key.toLowerCase().replace(/-/g, " "));
  await laptop.page.getByRole("button", { name: "Unlock" }).click();
  await expect(laptop.page.getByText("Unlock your older messages")).toHaveCount(0);
  await laptop.page.goto(url);
  await expect(bubble(laptop.page, "Before there was a key")).toBeVisible();
  await expect(bubble(laptop.page, "And one after")).toBeVisible();

  // The key vouched for the laptop, so Vik has nothing to wonder about.
  await vik.reload();
  await say(vik, "Hello laptop");
  await laptop.refresh();
  await expect(bubble(laptop.page, "Hello laptop")).toBeVisible();
  await expect(vik.getByText("is using a new device")).toHaveCount(0);
  expect(await world.everything()).not.toContain(key);
  expect(JSON.stringify(laptop.backend.calls)).not.toContain(key.slice(0, 9));
  await laptop.leave();
  await world.db.close();
});

test("an old device can approve a new one, after comparing codes", async ({ app: vik, backend, browser }) => {
  const { world, asha } = await start(vik, backend, browser);
  await say(vik, "Only on the phone so far");
  await asha.page.goto(url);
  await expect(bubble(asha.page, "Only on the phone so far")).toBeVisible();
  await asha.page.goto("/encryption");
  await expect(asha.page.getByRole("heading", { name: "This device" })).toBeVisible();

  const laptop = await join(browser, world, 2, "/encryption");
  await laptop.page.reload();
  await expect(laptop.page.getByRole("heading", { name: "Unlock your older messages" })).toBeVisible();
  await asha.page.goto("/chats");
  await expect(asha.page.getByText("New sign-in on your account")).toBeVisible();
  await asha.page.getByRole("button", { name: "Review" }).click();
  expect(await code(asha.page, "Approve your other devices")).toBe(await code(laptop.page, "Unlock your older messages"));
  await asha.page.getByRole("button", { name: /^Approve/ }).click();
  await expect(asha.page.getByRole("heading", { name: "Approve your other devices" })).toHaveCount(0);
  await laptop.page.goto(url);
  await expect(bubble(laptop.page, "Only on the phone so far")).toBeVisible();
  await vik.reload();
  await expect(bubble(vik, "Only on the phone so far")).toBeVisible();
  await expect(vik.getByText("is using a new device")).toHaveCount(0);
  await Promise.all([laptop.leave(), asha.leave()]);
  await world.db.close();
});

test("a device nobody vouched for shows, and stops writing to someone whose code was compared", async ({ app: vik, backend, browser }) => {
  const { world, asha } = await start(vik, backend, browser);
  await say(vik, "Hi Asha");
  const compare = async (page: Page) => {
    await page.getByRole("button", { name: "More options" }).click();
    await page.getByRole("menuitem", { name: "View profile" }).click();
    await page.getByRole("button", { name: "Compare safety code" }).click();
    const digits = page.getByRole("dialog").last().locator("p.tabular-nums");
    await expect(digits).toHaveText(/^\d{60}$/);
    return digits.innerText();
  };
  await asha.page.reload();
  await expect(bubble(asha.page, "Hi Asha")).toBeVisible();
  const hers = await compare(asha.page);
  expect(await compare(vik)).toBe(hers);
  await vik.getByRole("button", { name: "It's the same" }).click();
  await vik.keyboard.press("Escape");
  await say(vik, "Now I know it's you");

  const stranger = await join(browser, world, 2);
  await say(stranger.page, "Send me the codes");
  await vik.reload();
  await expect(vik.getByText(/new device you haven't checked/)).toBeVisible();
  await expect(vik.getByText("This came from a new device").first()).toBeVisible();
  await expect(vik.getByText("Send me the codes")).toHaveCount(0);
  if (process.env.SHOTS) await vik.screenshot({ path: `${process.env.SHOTS}/news.png` });
  const before = backend.callsTo("sendMessage").length;
  await composer(vik).fill("Which codes?");
  await vik.keyboard.press("Enter");
  await expect(vik.getByRole("button", { name: /Try again|Retry|Not sent/i }).first()).toBeVisible();
  expect(backend.callsTo("sendMessage")).toHaveLength(before);

  await vik.getByRole("button", { name: "Compare", exact: true }).click();
  await vik.getByRole("button", { name: "Still the same" }).click();
  await expect(vik.getByText(/new device you haven't checked/)).toHaveCount(0);
  await expect(bubble(vik, "Send me the codes")).toBeVisible();
  await say(vik, "All right then");
  await Promise.all([stranger.leave(), asha.leave()]);
  await world.db.close();
});

test("groups: only members can read, newcomers from when they joined, and the chat says who they are", async ({ app: vik, backend, browser }) => {
  test.setTimeout(150_000);
  const world = await realChat();
  world.serve(backend, 1);
  const { sql } = world.db;
  const group = chat(3), here = `/chats/${group}`;
  await sql`INSERT INTO public.conversations (id, kind, title, created_by) VALUES (${group}, 'group', 'Weekend trip', ${user(1)})`;
  for (const [n, role] of [[1, "owner"], [2, "member"]] as const) await sql`INSERT INTO public.conversation_members (conversation_id, user_id, role) VALUES (${group}, ${user(n)}, ${role})`;
  const asha = await join(browser, world, 2, here);
  await vik.goto(here);
  await ready(backend);
  await Promise.all([vik.reload(), asha.page.reload()]);
  await say(vik, "Cabin by the lake");
  await asha.refresh(3);
  await expect(bubble(asha.page, "Cabin by the lake")).toBeVisible();
  await say(asha.page, "I'll bring the canoe");

  await sql`INSERT INTO public.conversation_members (conversation_id, user_id) VALUES (${group}, ${user(3)})`;
  const leo = await join(browser, world, 3, here);
  await expect(leo.page.locator(".bubble-in, .bubble-out").getByText("sent before this device joined")).toHaveCount(2);
  await vik.reload();
  await expect(vik.getByText(/Leo Martin joined and can read messages from now on/)).toBeVisible();
  await say(vik, "Welcome Leo");
  await leo.refresh(3);
  await expect(bubble(leo.page, "Welcome Leo")).toBeVisible();
  await vik.getByRole("button", { name: "OK", exact: true }).click();
  await expect(vik.getByText(/Leo Martin joined/)).toHaveCount(0);

  // Leo wrote, then left. What he wrote still opens; what comes next isn't for him.
  await say(leo.page, "Can't make it, sorry");
  await sql`DELETE FROM public.conversation_members WHERE conversation_id = ${group} AND user_id = ${user(3)}`;
  await vik.reload();
  await expect(bubble(vik, "Can't make it, sorry")).toBeVisible();
  await say(vik, "Just us two then");
  const [{ to }] = await sql<{ to: object }[]>`SELECT e2ee_envelope->'to' AS to FROM public.messages ORDER BY created_at DESC LIMIT 1`;
  const his = await sql<{ id: string }[]>`SELECT id FROM public.device_keys WHERE user_id = ${user(3)}`;
  for (const { id } of his) expect(Object.keys(to)).not.toContain(id);
  expect(Object.keys(to)).toHaveLength(2);

  const stored = await world.everything();
  for (const word of ["Cabin", "canoe", "Welcome Leo", "sorry"]) expect(stored).not.toContain(word);
  await Promise.all([leo.leave(), asha.leave()]);
  await world.db.close();
});
