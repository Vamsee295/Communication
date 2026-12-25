import { chat, expect, FakeBackend, test, user } from "./fake-backend";

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

const CALL = "20000000-0000-4000-8000-000000000001";

test("two people can call each other, through the server only", async ({ app, backend, browser }) => {
  // The other person, in their own browser.
  const context = await browser.newContext();
  const theirs = await context.newPage();
  const them = new FakeBackend();
  them.signedInAs = user(2);
  await them.attach(theirs);
  await them.signIn(theirs);

  // What the real server does: work out who it's from and for, and pass it on.
  const relay = (from: string, to: FakeBackend) => ({ event, ...signal }: any) => {
    void to.call(event, { ...signal, from, conversation_id: chat(1), call_type: "voice", peer: event === "call-offer" ? { id: from, username: "vik", display_name: "Vik Shah", avatar_url: null } : null });
    return { ok: true };
  };
  backend.handlers.createCall = () => ({ id: CALL });
  backend.handlers.sendCallSignal = relay(user(1), them);
  them.handlers.sendCallSignal = relay(user(2), backend);

  await Promise.all([app.goto(`/chats/${chat(1)}`), theirs.goto("/chats")]);
  await expect.poll(() => them.listeningOn.some((t) => t.endsWith("calls:test"))).toBe(true);
  await app.getByRole("button", { name: "Voice call" }).first().click();

  const ringing = theirs.getByRole("dialog").or(theirs.getByRole("alertdialog")).filter({ hasText: "is calling you" });
  await expect(ringing).toContainText("Vik Shah");
  await theirs.getByRole("button", { name: "Accept call" }).click();

  // The timer only starts once the two browsers are really connected.
  await expect(app.getByText(/^0?0:0\d$/).first()).toBeVisible({ timeout: 20_000 });
  await expect(theirs.getByText(/^0?0:0\d$/).first()).toBeVisible();

  await app.getByRole("button", { name: "End call" }).click();
  await expect(theirs.getByRole("button", { name: "End call" })).toHaveCount(0);

  // Nobody listens on, or sends to, an address made from someone's id.
  for (const b of [backend, them]) {
    expect(b.listeningOn.filter((t) => t.includes("calls") && /[0-9a-f]{8}-/.test(t))).toEqual([]);
    expect(b.sent.filter((s) => s.topic.includes("calls:signal"))).toEqual([]);
  }
  await context.close();
});

test("declining tells the caller, by the call and nothing else", async ({ app, backend }) => {
  await app.goto("/chats");
  await backend.call("call-offer", { call_id: CALL, from: user(2), call_type: "voice", sdp: { type: "offer", sdp: "v=0" }, peer: { id: user(2), username: "asha", display_name: "Asha Rao", avatar_url: null } });
  await app.getByRole("button", { name: "Decline call" }).click();
  await expect.poll(() => backend.callsTo("sendCallSignal")).toEqual([{ event: "call-decline", call_id: CALL }]);
});
