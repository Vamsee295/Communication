import { DEVICE, expect, FakeBackend, test, user } from "./fake-backend";
import { verifyDeviceKeys } from "../../../src/lib/e2ee/keys";

const registered = (b: FakeBackend) => b.callsTo("registerDeviceKeys");

test("two people's devices each get their own keys, and only public ones leave", async ({ app, backend, browser }) => {
  const context = await browser.newContext();
  const theirs = await context.newPage();
  const them = new FakeBackend();
  them.signedInAs = user(2);
  await them.attach(theirs);
  await them.signIn(theirs);
  await Promise.all([app.goto("/settings"), theirs.goto("/chats")]);
  await expect.poll(() => Math.min(registered(backend).length, registered(them).length)).toBeGreaterThan(0);
  const [mine, other] = [registered(backend)[0], registered(them)[0]];
  expect(Object.keys(mine).sort()).toEqual(["agreement_key", "device_id", "signature", "signing_key"]);
  expect(await verifyDeviceKeys({ ...mine, user_id: user(1) })).toBe(true);
  expect(await verifyDeviceKeys({ ...other, user_id: user(2) })).toBe(true);
  expect(mine.device_id).toBe(DEVICE);
  expect(mine.signing_key).not.toBe(other.signing_key);
  await context.close();

  // The same after a reload, and no script can read the private halves.
  const before = registered(backend).length;
  await app.reload();
  await expect.poll(() => registered(backend).length).toBeGreaterThan(before);
  expect(new Set(registered(backend).map((k) => k.signing_key)).size).toBe(1);
  const stolen = await app.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("ghostline-keys"); q.onsuccess = () => r(q.result); });
    const all = await new Promise<any[]>((r) => { const q = db.transaction("devices").objectStore("devices").getAll(); q.onsuccess = () => r(q.result); });
    const tries = all.flatMap(({ keys }) => [keys.signing.privateKey, keys.agreement.privateKey]).map((k) => crypto.subtle.exportKey("pkcs8", k).then(() => "readable", () => "refused"));
    return Promise.all(tries);
  });
  expect(stolen).toEqual(["refused", "refused"]);
});

test("signing out erases this browser's keys", async ({ app, backend }) => {
  await app.goto("/settings");
  await expect.poll(() => registered(backend).length).toBeGreaterThan(0);
  await app.getByRole("button", { name: "Log out" }).first().click();
  await app.getByRole("dialog").getByRole("button", { name: "Log out" }).click();
  await expect(app.getByLabel("Email")).toBeVisible();
  const left = await app.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => { const q = indexedDB.open("ghostline-keys"); q.onsuccess = () => r(q.result); });
    return new Promise((r) => { const q = db.transaction("devices").objectStore("devices").count(); q.onsuccess = () => r(q.result); });
  });
  expect(left).toBe(0);
});

test("a browser that can't make keys still works", async ({ app }) => {
  await app.addInitScript(() => { Object.assign(crypto.subtle, { generateKey: () => Promise.reject(new Error("unsupported")) }); });
  await app.goto("/chats");
  await expect(app.getByText("Leo Martin", { exact: true })).toBeVisible();
});
