import { EMAIL, PASSWORD, expect, test } from "./fake-backend";

test("signing in opens the chats", async ({ page, backend }) => {
  void backend;
  await page.goto("/");
  await expect(page).toHaveURL(/\/auth/);
  await page.getByLabel("Email address").fill(EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Chats" })).toBeVisible();
  await expect(page.getByText("Asha Rao")).toBeVisible();
});

test("a wrong password is explained and stays on the page", async ({ page, backend }) => {
  void backend;
  await page.goto("/auth");
  await page.getByLabel("Email address").fill(EMAIL);
  await page.getByLabel("Password", { exact: true }).fill("nope-nope");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Wrong email or password");
  await expect(page).toHaveURL(/\/auth/);
});

test("signed-out people can't open chats", async ({ page, backend }) => {
  await page.goto("/chats");
  await expect(page).toHaveURL(/\/auth/);
  expect(backend.callsTo("listConversations")).toHaveLength(0);
});

test("forgot password never says whether an account exists", async ({ page, backend }) => {
  void backend;
  await page.goto("/forgot-password");
  await page.getByLabel("Email address").fill("stranger@example.test");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(/If stranger@example\.test has an account/)).toBeVisible();
});

test("the new-password page needs a real reset link, even when signed in", async ({ app }) => {
  await app.goto("/reset-password");
  await expect(app.getByRole("heading", { name: "This link doesn't work" })).toBeVisible();
  await expect(app.getByLabel("New password")).toHaveCount(0);
});

test("logging out asks first, then returns to sign in", async ({ app }) => {
  await app.goto("/settings");
  await app.getByRole("button", { name: "Log out" }).click();
  const dialog = app.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(app).toHaveURL(/\/profile/); // Settings opens on Profile
  await app.getByRole("button", { name: "Log out" }).click();
  await dialog.getByRole("button", { name: "Log out" }).click();
  await expect(app).toHaveURL(/\/auth/);
  await app.goto("/chats");
  await expect(app).toHaveURL(/\/auth/);
});
