import type { Browser, Page } from "@playwright/test";
import { bubble, chat, composer, expect, FakeBackend, test, user } from "./fake-backend";
import { realChat } from "./real-chat";

// Photos, vanish messages and calls in an encrypted chat, on the server's real code.
test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

const url = `/chats/${chat(1)}`;
const PHOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

/** Vik and Asha, both in the chat, both with keys. */
async function pair(vik: Page, backend: FakeBackend, browser: Browser) {
  const world = await realChat();
  world.serve(backend, 1);
  const context = await browser.newContext();
  const asha = await context.newPage();
  const hers = new FakeBackend();
  await hers.attach(asha);
  world.serve(hers, 2);
  await hers.signIn(asha);
  await Promise.all([vik.goto(url), asha.goto(url)]);
  for (const b of [backend, hers]) await expect.poll(() => b.callsTo("registerDeviceKeys").length).toBeGreaterThan(0);
  await Promise.all([vik.reload(), asha.reload()]);
  return { world, asha, hers, close: async () => { await context.close(); await world.db.close(); } };
}

test("photos and files open only in the chat, and the server doesn't even know their names", async ({ app: vik, backend, browser }) => {
  test.setTimeout(120_000);
  const { world, asha, hers, close } = await pair(vik, backend, browser);
  const secretFile = "The spare key is under the third pot";
  await expect(composer(vik)).toBeVisible();
  const data = await vik.evaluateHandle(([photo, text]) => {
    const dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(photo), (c) => c.charCodeAt(0))], "our new house.png", { type: "image/png" }));
    dt.items.add(new File([text], "where the key is.txt", { type: "text/plain" }));
    return dt;
  }, [PHOTO.toString("base64"), secretFile]);
  await composer(vik).dispatchEvent("drop", { dataTransfer: data });
  await vik.getByPlaceholder(/caption/i).fill("Finally ours");
  await vik.keyboard.press("Enter");
  await expect(bubble(vik, "Finally ours").getByAltText("our new house.png")).toBeVisible();
  await hers.signal("message", 1);
  const photo = asha.getByAltText("our new house.png").first();
  await expect(photo).toBeVisible();
  expect(await photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  await expect(bubble(asha, "Finally ours").getByText("Not encrypted")).toHaveCount(0);

  const [download] = await Promise.all([asha.waitForEvent("download"), asha.getByRole("button", { name: "Download where the key is.txt" }).click()]);
  expect(download.suggestedFilename()).toBe("where the key is.txt");
  const { readFile } = await import("node:fs/promises");
  expect((await readFile((await download.path())!)).toString()).toBe(secretFile);

  const stored = await world.everything();
  for (const word of ["our new house", "where the key is", "Finally ours", "image/png", PHOTO.toString("hex").slice(0, 40), Buffer.from("spare key").toString("hex")]) expect(stored).not.toContain(word);
  expect(stored).toContain("encrypted.bin");

  // A file the server slips into an encrypted message isn't shown.
  await world.db.sql`INSERT INTO public.attachments (conversation_id, uploader_id, message_id, storage_key, original_filename, mime_type, file_size, status) SELECT conversation_id, uploader_id, message_id, 'x', 'virus.exe', 'application/octet-stream', 5, 'attached' FROM public.attachments LIMIT 1`;
  await asha.reload();
  await expect(asha.getByAltText("our new house.png").first()).toBeVisible();
  await expect(asha.getByText("virus.exe")).toHaveCount(0);
  await close();
});

test("vanish messages are locked on the way, and can't be played again", async ({ app: vik, backend, browser }) => {
  test.setTimeout(120_000);
  const { world, asha, hers, close } = await pair(vik, backend, browser);
  const wire = world.connect(backend, hers);
  await Promise.all([backend.listening(1), hers.listening(1)]);
  await vik.getByRole("button", { name: "More options" }).click();
  await vik.getByRole("menuitem", { name: "Vanish mode" }).click();
  const box = vik.getByLabel("Type a vanish message");
  await box.fill("Burn after reading");
  await box.press("Enter");
  await expect(vik.getByText("Burn after reading")).toBeVisible();
  await expect(asha.getByText("Burn after reading")).toBeVisible();

  const passed = wire.find((w) => w.event === "ephemeral_message")!.payload;
  expect(JSON.stringify(passed)).not.toContain("Burn");
  // Only for the two browsers, never for anything that could open it later.
  expect(Object.keys(passed.e2ee_envelope.to)).toHaveLength(2);
  expect(await world.everything()).not.toContain(passed.e2ee_envelope.sig);

  // Someone who recorded it sends it again, then tries it as an ordinary stored message.
  await expect(asha.getByText("Burn after reading")).toHaveCount(0, { timeout: 40_000 });
  hers.broadcast(1, "ephemeral_message", passed);
  await world.db.sql`INSERT INTO public.messages (conversation_id, sender_id, body, client_id, e2ee_envelope) VALUES (${chat(1)}, ${user(1)}, '', ${passed.id}, ${JSON.stringify(passed.e2ee_envelope)}::text::jsonb)`;
  await hers.signal("message", 1);
  await expect(asha.getByText("This message couldn't be opened").first()).toBeVisible();
  await expect(asha.getByText("Burn after reading")).toHaveCount(0);
  await close();
});

test("call setup is locked and signed, and a call that isn't doesn't ring", async ({ app: vik, backend, browser }) => {
  test.setTimeout(120_000);
  const { world, asha, hers, close } = await pair(vik, backend, browser);
  const wire = world.connect(backend, hers);
  await expect.poll(() => hers.listeningOn.some((t) => t.endsWith("calls:test"))).toBe(true);
  await vik.getByRole("button", { name: "Voice call" }).first().click();
  await asha.getByRole("button", { name: "Accept call" }).click();
  await expect(vik.getByText(/^0?0:0\d$/).first()).toBeVisible({ timeout: 20_000 });
  await expect(asha.getByText(/^0?0:0\d$/).first()).toBeVisible();
  const setup = wire.filter((w) => /offer|answer|ice/.test(w.event));
  expect(setup.map((w) => w.event)).toEqual(expect.arrayContaining(["call-offer", "call-answer", "ice-candidate"]));
  for (const { payload } of setup) expect(payload).toEqual({ call_id: expect.any(String), envelope: expect.objectContaining({ v: 1 }) });
  await vik.getByRole("button", { name: "End call" }).click();
  await expect(asha.getByRole("button", { name: "End call" })).toHaveCount(0);

  // The server makes up a call from Vik, and then uses his real one with another call's name on it.
  const about = { from: user(1), conversation_id: chat(1), call_type: "voice", peer: { id: user(1), username: "vik", display_name: "Vik Shah", avatar_url: null } };
  const call_id = "20000000-0000-4000-8000-000000000009";
  await asha.waitForTimeout(1_500); // the last call's goodbye
  await hers.call("call-offer", { ...about, call_id, sdp: { type: "offer", sdp: "v=0" } });
  await expect(asha.getByText("A call from Vik Shah was blocked")).toBeVisible();
  await hers.call("call-offer", { ...about, call_id, envelope: wire.find((w) => w.event === "call-offer")!.payload.envelope });
  await expect(asha.getByText(/changed on the way/)).toBeVisible();
  // Or in a chat it says isn't encrypted.
  await hers.call("call-offer", { ...about, conversation_id: chat(2), call_id, sdp: { type: "offer", sdp: "v=0" } });
  await expect.poll(() => hers.callsTo("sendCallSignal").filter((s) => s.event === "call-decline").length).toBe(3);
  await expect(asha.getByRole("button", { name: "Accept call" })).toHaveCount(0);
  await close();
});
