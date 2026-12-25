import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

/** Server only. Fetches a web page someone pasted, without letting the address reach our own network. */

const blocked4 = new net.BlockList();
for (const [address, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked4.addSubnet(address, bits);

// Of IPv6, only ordinary public addresses, minus the kinds that carry an IPv4 address inside.
const public6 = new net.BlockList();
public6.addSubnet("2000::", 3, "ipv6");
const blocked6 = new net.BlockList();
for (const [address, bits] of [["2001::", 32], ["2001:db8::", 32], ["2002::", 16]] as const) blocked6.addSubnet(address, bits, "ipv6");

export function isPublicAddress(address: string): boolean {
  if (net.isIPv4(address)) return !blocked4.check(address);
  if (net.isIPv6(address)) return public6.check(address, "ipv6") && !blocked6.check(address, "ipv6");
  return false;
}

/** What the address itself gives away. Names are checked again once looked up. */
export function isPrivateIpOrHostname(link: string): boolean {
  if (!URL.canParse(link)) return true;
  const url = new URL(link);
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (url.protocol !== "http:" && url.protocol !== "https:") return true;
  if (url.port || url.username || url.password) return true;
  if (net.isIP(host)) return !isPublicAddress(host);
  return !host.includes(".") || /\.(local|internal|localhost|home|lan)$/.test(host);
}

/** The connection uses the very address checked here, so a name can't point elsewhere a moment later. */
export const publicLookup: net.LookupFunction = (host, options, done) => {
  dns.lookup(host, { ...options, all: true }, (err, found) => {
    if (err) return done(err, "", 0);
    if (found.length === 0 || !found.every((a) => isPublicAddress(a.address))) {
      return done(new Error("That address isn't public"), "", 0);
    }
    if (options.all) return done(null, found);
    done(null, found[0].address, found[0].family);
  });
};

type Reply = AsyncIterable<Uint8Array> & { statusCode?: number; headers: http.IncomingHttpHeaders; destroy: () => unknown };

const get = (url: URL, signal: AbortSignal) =>
  new Promise<Reply>((resolve, reject) => {
    (url.protocol === "https:" ? https : http)
      .get(url, {
        agent: false,
        lookup: publicLookup,
        signal,
        headers: { "User-Agent": "GhostlineBot/1.0", Accept: "text/html,application/xhtml+xml", "Accept-Encoding": "identity" },
      }, resolve)
      .on("error", reject);
  });

const MAX_REDIRECTS = 4;
const MAX_BYTES = 512 * 1024;

/** The start of a page, up to the end of its <head>. Every redirect is checked like the first address. */
export async function fetchPageHead(link: string, request = get): Promise<{ url: string; html: string } | null> {
  const signal = AbortSignal.timeout(5_000);
  let next = link;
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    if (isPrivateIpOrHostname(next)) return null;
    const reply = await request(new URL(next), signal);
    const { statusCode = 0, headers } = reply;
    if (statusCode >= 300 && statusCode < 400 && headers.location) {
      reply.destroy();
      if (!URL.canParse(headers.location, next)) return null;
      next = new URL(headers.location, next).href;
      continue;
    }
    if (statusCode !== 200 || !/text\/html|application\/xhtml\+xml/.test(headers["content-type"] ?? "")) {
      reply.destroy();
      return null;
    }
    const decoder = new TextDecoder();
    let html = "";
    let size = 0;
    for await (const chunk of reply) {
      size += chunk.length;
      html += decoder.decode(chunk, { stream: true });
      if (size >= MAX_BYTES || html.includes("</head>")) break; // leaving the loop closes the connection
    }
    return { url: next, html };
  }
  return null;
}
