import { bubble, chat, composer, expect, test } from "./fake-backend";

test("moves between the list and a chat", async ({ app }) => {
  await app.goto("/chats");
  const tabs = app.getByRole("navigation", { name: "Main" }).filter({ visible: true });
  await expect(tabs).toBeVisible();
  await app.getByText("Leo Martin", { exact: true }).click();
  await expect(bubble(app, "Sent you the files")).toBeVisible();
  await expect(tabs).toHaveCount(0);
  await expect(composer(app)).toBeInViewport();
  await app.getByRole("button", { name: "Back to chats" }).click();
  await expect(tabs).toBeVisible();
});

test("no screen scrolls sideways", async ({ app }) => {
  for (const path of ["/chats", `/chats/${chat(1)}`, `/chats/${chat(3)}`, "/calls", "/contacts", "/settings", "/profile", "/change-password"]) {
    await app.goto(path);
    await expect(app.locator("header, h1").filter({ visible: true }).first()).toBeVisible();
    expect(await app.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
  }
});
