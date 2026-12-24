import { chat, expect, test } from "./fake-backend";

for (const path of ["/chats", `/chats/${chat(2)}`, "/contacts", "/devices"]) {
  test(`one failed request doesn't take down ${path.replace(/\d{4,}.*/, "…")}`, async ({ app, backend }) => {
    backend.offline.add("getMyProfile");
    await app.goto(path);
    await expect.poll(() => backend.callsTo("getMyProfile").length).toBeGreaterThan(0);
    await app.waitForTimeout(800);
    await expect(app.getByRole("navigation", { name: "Main" })).toBeVisible();
    await expect(app.getByText("Something went wrong")).toHaveCount(0);
    // It comes back by itself.
    backend.offline.clear();
    await app.goto(path === "/devices" ? "/devices" : "/chats");
    if (path !== "/devices") await expect(app.getByText("Leo Martin", { exact: true })).toBeVisible({ timeout: 15_000 });
  });
}

test("the chat list recovers without a reload", async ({ app, backend }) => {
  backend.offline.add("getMyProfile");
  await app.goto("/chats");
  await expect.poll(() => backend.callsTo("getMyProfile").length).toBeGreaterThan(1);
  backend.offline.clear();
  await expect(app.getByText("Leo Martin", { exact: true })).toBeVisible({ timeout: 15_000 });
});

test("a page that breaks leaves the rest of the app usable", async ({ app, backend }) => {
  backend.handlers.listDevices = () => ({ nonsense: true });
  await app.goto("/devices");
  await expect(app.getByText("Something went wrong")).toBeVisible({ timeout: 15_000 });
  await app.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Chats" }).click();
  await expect(app.getByText("Leo Martin", { exact: true })).toBeVisible();
});
