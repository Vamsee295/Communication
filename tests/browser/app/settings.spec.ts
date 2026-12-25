import { chat, expect, test } from "./fake-backend";

const background = (page: import("@playwright/test").Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test("the theme is pure black or pure white and is remembered", async ({ app }) => {
  await app.goto("/appearance");
  await app.getByRole("radio", { name: "Black" }).click();
  await expect.poll(() => background(app)).toBe("rgb(0, 0, 0)");
  await app.reload();
  await expect(app.getByRole("radio", { name: "Black" })).toBeChecked();
  expect(await background(app)).toBe("rgb(0, 0, 0)");
  await app.getByRole("radio", { name: "White" }).click();
  await expect.poll(() => background(app)).toBe("rgb(255, 255, 255)");
});

test("a profile photo is cropped small, and unsaved text survives", async ({ app, backend }) => {
  await app.goto("/profile");
  const name = app.getByPlaceholder("Your name");
  await expect(name).toHaveValue("Vik Shah");
  await name.fill("Vik (unsaved)");

  const wide = await app.evaluate(async () => {
    const c = Object.assign(document.createElement("canvas"), { width: 1600, height: 900 });
    c.getContext("2d")!.fillRect(0, 0, 1600, 900);
    return c.toDataURL("image/png").split(",")[1];
  });
  await app
    .getByLabel("Choose a photo")
    .setInputFiles({ name: "wide.png", mimeType: "image/png", buffer: Buffer.from(wide, "base64") });
  await expect(app.getByText("Photo updated")).toBeVisible();

  const [{ photo }] = backend.callsTo("setMyPhoto");
  expect(photo).toMatch(/^data:image\/jpeg;base64,/);
  const size = await app.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return [img.width, img.height];
  }, photo);
  expect(size).toEqual([320, 320]);
  await expect(name).toHaveValue("Vik (unsaved)");
});

test("muted chats are listed, and can be unmuted there", async ({ app, backend }) => {
  backend.muted.add(3);
  await app.goto("/muted");
  await expect(app.getByRole("button", { name: /^Unmute/ })).toHaveCount(1);
  await app.getByRole("button", { name: "Unmute Weekend trip" }).click();
  await expect(app.getByText("No muted chats")).toBeVisible();
  expect(backend.callsTo("setConversationFlags")).toEqual([{ conversation_id: chat(3), muted: false }]);
});
