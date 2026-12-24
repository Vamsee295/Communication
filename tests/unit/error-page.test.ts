import { expect, it } from "vitest";
import { errorResponse } from "@/lib/error-page";

it("a failed page is a page that tries again; a failed request is one short sentence", async () => {
  const page = errorResponse(new Request("https://app.test/chats"));
  expect(page.status).toBe(500);
  expect(page.headers.get("content-type")).toContain("text/html");
  expect(await page.text()).toContain("location.reload()");

  for (const request of [
    new Request("https://app.test/_serverFn/abc"),
    new Request("https://app.test/x", { headers: { "x-tsr-serverFn": "true" } }),
  ]) {
    const body = await errorResponse(request).text();
    expect(body).not.toContain("<");
    expect(body.length).toBeLessThan(80);
  }
});
