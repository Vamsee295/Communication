import { bubble, chat, composer, expect, test } from "./fake-backend";

const file = (name: string) => ({ name, mimeType: "text/plain", buffer: Buffer.from(`contents of ${name}`) });

/** Drops files on the message box, the way a person would from a folder. */
async function drop(page: import("@playwright/test").Page, ...names: string[]) {
  const data = await page.evaluateHandle((files) => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(new File([f], f, { type: "text/plain" }));
    return dt;
  }, names);
  await page.locator("form").dispatchEvent("drop", { dataTransfer: data });
}

test("replies to a message", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(3)}`);
  await bubble(app, "Who has a tent?").click({ button: "right" });
  await app.getByRole("button", { name: "Reply" }).click();
  await expect(app.getByText("Replying to")).toBeVisible();
  await composer(app).fill("I do");
  await composer(app).press("Enter");
  await expect(app.getByText("Replying to")).toHaveCount(0);
  expect(backend.callsTo("sendMessage")).toMatchObject([
    { body: "I do", reply_to_id: backend.messages[chat(3)][0].id },
  ]);
  await expect(app.locator(".bubble-out").filter({ hasText: "I do" })).toContainText("Who has a tent?");
});

test("edits a message without losing or saving a draft", async ({ app, backend }) => {
  backend.messages[chat(2)].push(backend.message(chat(2), 1, "Helo"));
  await app.goto(`/chats/${chat(2)}`);
  await bubble(app, "Helo").click({ button: "right" });
  await app.getByRole("button", { name: "Edit" }).click();
  await expect(composer(app)).toHaveValue("Helo");
  await composer(app).fill("Hello");
  await composer(app).press("Enter");
  await expect(bubble(app, "Hello")).toContainText("Edited");
  expect(backend.callsTo("sendMessage")).toHaveLength(0);
  await app.reload();
  await expect(bubble(app, "Hello")).toBeVisible();
  await expect(composer(app)).toHaveValue("");
});

test("deletes a message for everyone after asking", async ({ app, backend }) => {
  backend.messages[chat(2)].push(backend.message(chat(2), 1, "Oops"));
  await app.goto(`/chats/${chat(2)}`);
  await bubble(app, "Oops").click({ button: "right" });
  await app.getByRole("button", { name: "Delete" }).click();
  backend.messages[chat(2)].pop();
  await app.getByRole("button", { name: "Delete for everyone" }).click();
  await expect(bubble(app, "Oops")).toHaveCount(0);
  expect(backend.callsTo("deleteMessageForEveryone")).toHaveLength(1);
});

test("finds messages and steps through them", async ({ app }) => {
  await app.goto(`/chats/${chat(1)}`);
  await expect(bubble(app, "Message 120")).toBeVisible();
  await app.keyboard.press("Control+Shift+F");
  await app.getByPlaceholder("Search in chat").fill("message 7");
  await app.keyboard.press("Enter");
  await expect(app.getByText("1/11")).toBeVisible(); // 7 and 70 to 79
  await expect(bubble(app, "Message 79")).toBeInViewport();
  await app.getByRole("button", { name: "Next" }).click();
  await expect(app.getByText("2/11")).toBeVisible();
  await expect(bubble(app, "Message 78")).toBeInViewport();
});

test("still reaches the message when something above changes height on the way", async ({ app }) => {
  await app.goto(`/chats/${chat(1)}`);
  await expect(bubble(app, "Message 120")).toBeVisible();
  await app.keyboard.press("Control+Shift+F");
  await app.getByPlaceholder("Search in chat").fill("message 7");
  await app.keyboard.press("Enter");
  await expect(app.getByText("1/11")).toBeVisible();
  await app.waitForTimeout(800);
  await bubble(app, "Message 79").evaluate(async (el) => {
    const frames = async (n: number) => {
      while (n--) await new Promise(requestAnimationFrame);
    };
    let list = el.parentElement!;
    while (!/auto|scroll/.test(getComputedStyle(list).overflowY)) list = list.parentElement!;
    list.scrollTop = list.scrollHeight;
    await frames(20);
    document.querySelector<HTMLElement>('button[aria-label="Next"]')!.click();
    await frames(4);
    list.querySelector<HTMLElement>("[data-group]")!.style.paddingTop = "60px";
  });
  await expect(app.getByText("2/11")).toBeVisible();
  await expect(bubble(app, "Message 78")).toBeInViewport();
});

test("selects several messages and forwards them", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(3)}`);
  await bubble(app, "Who has a tent?").click({ button: "right" });
  await app.getByRole("button", { name: "Select" }).click();
  await bubble(app, "Me").click();
  await expect(app.getByText("2 selected")).toBeVisible();
  await app.getByRole("button", { name: "Forward" }).click();
  const dialog = app.getByRole("dialog");
  await dialog.getByRole("button", { name: /Leo Martin/ }).click();
  await dialog.getByRole("button", { name: "Send", exact: true }).click();
  await expect(app.getByText("2 selected")).toHaveCount(0);
  const [sent] = backend.callsTo("forwardMessages");
  expect(sent.conversation_ids).toEqual([chat(2)]);
  expect(sent.message_ids).toHaveLength(2);
});

test("sends a file with a caption", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(2)}`);
  await expect(bubble(app, "Sent you the files")).toBeVisible();
  await drop(app, "notes.txt");
  await app.getByPlaceholder(/caption/i).fill("As promised");
  await app.keyboard.press("Enter");
  await expect(app.locator(".bubble-out").filter({ hasText: "notes.txt" })).toContainText("As promised");
  expect(backend.callsTo("sendAttachmentMessage")).toMatchObject([{ body: "As promised" }]);
});

test("a file that fails to upload stays, so it can be sent again", async ({ app, backend }) => {
  await app.goto(`/chats/${chat(2)}`);
  await expect(bubble(app, "Sent you the files")).toBeVisible();
  backend.brokenUploads.add("bad.txt");
  await drop(app, file("good.txt").name, file("bad.txt").name);
  await app.getByPlaceholder(/caption/i).press("Enter");
  await expect.poll(() => backend.callsTo("sendAttachmentMessage").length).toBe(1);
  await expect(app.getByPlaceholder(/caption/i)).toBeVisible();
  backend.brokenUploads.clear();
  await app.getByPlaceholder(/caption/i).press("Enter");
  await expect(app.locator(".bubble-out").filter({ hasText: "bad.txt" })).toBeVisible();
  await expect(app.locator(".bubble-out").filter({ hasText: "good.txt" })).toHaveCount(1);
});

test("search and reply put the cursor where you'll type", async ({ app }) => {
  await app.goto(`/chats/${chat(3)}`);
  await expect(bubble(app, "Me")).toBeVisible();
  await app.getByRole("button", { name: "More options" }).click();
  await app.getByRole("menuitem", { name: "Search in group" }).click();
  await expect(app.getByPlaceholder("Search in chat")).toBeFocused();
  await app.waitForTimeout(200);
  await expect(app.getByPlaceholder("Search in chat")).toBeFocused();
  await app.keyboard.press("Escape");
  await bubble(app, "Me").click({ button: "right" });
  await app.getByRole("button", { name: "Reply" }).click();
  await app.waitForTimeout(200);
  await expect(composer(app)).toBeFocused();
});
