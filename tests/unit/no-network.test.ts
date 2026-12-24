import { expect, it } from "vitest";

it("unit tests can't open network connections, and don't know the real addresses", async () => {
  // An address on this computer, so nothing leaves it even if the block is ever removed.
  await expect(fetch("http://127.0.0.1:59999")).rejects.toMatchObject({
    cause: { message: expect.stringContaining("can't open network connections") },
  });
  expect(process.env.DATABASE_URL).toContain(".invalid");
  expect(process.env.SUPABASE_URL).toContain(".invalid");
});
