import { expect, it, vi } from "vitest";
import { fetchPageHead, isPrivateIpOrHostname, isPublicAddress, publicLookup } from "@/lib/safe-fetch";

it("knows public addresses from private ones, however they're written", () => {
  for (const a of ["8.8.8.8", "2606:4700::1111"]) expect(isPublicAddress(a), a).toBe(true);
  for (const a of ["127.0.0.1", "10.1.2.3", "100.64.0.1", "169.254.169.254", "::1", "::ffff:10.0.0.1", "fd00::1", "fe80::1", "2002:7f00:1::", "nonsense"])
    expect(isPublicAddress(a), a).toBe(false);
  for (const u of ["http://2130706433/", "http://0x7f.1/", "http://[::ffff:127.0.0.1]/", "http://localhost./", "http://intranet/", "https://example.com:8080/", "https://me:pw@example.com/", "ftp://example.com/"])
    expect(isPrivateIpOrHostname(u), u).toBe(true);
});

it("a public-looking name that leads home is refused when connecting", async () => {
  const err = await new Promise((done) => publicLookup("localhost", {}, done as never));
  expect(String(err)).toMatch(/isn't public/);
});

const reply = (statusCode: number, headers: object, body = "") => ({
  statusCode, headers, destroy: vi.fn(),
  async *[Symbol.asyncIterator]() { yield new TextEncoder().encode(body); },
});

it("follows redirects, but never to a private address, and not forever", async () => {
  const page = { "content-type": "text/html" };
  const site = (pages: Record<string, unknown>) => vi.fn(async (url: URL) => pages[url.href] ?? reply(404, {})) as never;
  const ok = site({ "https://a.com/": reply(301, { location: "/b" }), "https://a.com/b": reply(200, page, "<head><title>B</title></head>") });
  expect(await fetchPageHead("https://a.com/", ok)).toMatchObject({ url: "https://a.com/b" });

  const trap = site({ "https://a.com/": reply(302, { location: "http://169.254.169.254/latest" }), "http://169.254.169.254/latest": reply(200, page, "secret") });
  expect(await fetchPageHead("https://a.com/", trap)).toBeNull();
  expect(trap).toHaveBeenCalledTimes(1);

  const loop = site({ "https://a.com/": reply(302, { location: "https://a.com/" }) });
  expect(await fetchPageHead("https://a.com/", loop)).toBeNull();
});
