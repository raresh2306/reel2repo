import { lookup } from "node:dns";
import { request as httpsRequest } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { findGitHubRepos } from "./links.ts";
import { isNotionContent, isNotionPage, readNotionPage } from "./notion.ts";

/** `links` holds the GitHub repos found in the document, one per line. */
export type Doc = { title: string; name: string; url: string; text: string; links: string };
/** With `json`, it is sent as a POST request. */
export type Get = (url: URL, json?: object) => Promise<{ status: number; location: string | null; body: string }>;

const MAX_HOPS = 6;
const MAX_BYTES = 200_000;
/** Notion describes every block of a page, so its answers are much longer than the text. */
const MAX_NOTION_BYTES = 3_000_000;
const DOC_PATH = /^\/document\/(?:u\/\d+\/)?d\/([\w-]{20,})/;

const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["224.0.0.0", 3]] as const) blocked.addSubnet(net, bits, "ipv4");
// Tunnels that can carry a private IPv4 address.
blocked.addSubnet("2001::", 32, "ipv6");
blocked.addSubnet("2002::", 16, "ipv6");
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(ip: string): boolean {
  return isIP(ip) === 4 ? !blocked.check(ip) : publicV6.check(ip, "ipv6") && !blocked.check(ip, "ipv6");
}

/** Checked at connection time, so a name can't point to the local network. */
const publicLookup: LookupFunction = (host, options, done) => {
  lookup(host, { ...options, all: true }, (error, addresses) => {
    const allowed = error ? [] : addresses.filter(({ address }) => isPublicAddress(address));
    const [first] = allowed;
    if (!first) return done(error ?? new Error(`${host} has no public address`), "", 4);
    if (options.all) done(null, allowed);
    else done(null, first.address, first.family);
  });
};

/** Follows no redirects. The body is read only from Google's document storage and Notion. */
const fetchPage: Get = (url, json) => new Promise((resolve, reject) => {
  const notion = isNotionContent(url);
  const max = notion ? MAX_NOTION_BYTES : MAX_BYTES;
  const headers = { "User-Agent": "reel2repo", ...(json ? { "Content-Type": "application/json" } : {}) };
  const request = httpsRequest(url, { method: json ? "POST" : "GET", lookup: publicLookup, headers, signal: AbortSignal.timeout(15_000) }, (res) => {
    const page = { status: res.statusCode ?? 0, location: res.headers.location ?? null };
    if (page.status !== 200 || !(notion || url.hostname.endsWith(".googleusercontent.com"))) {
      resolve({ ...page, body: "" });
      res.destroy();
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    res.on("data", (chunk: Buffer) => {
      chunks.push(chunk);
      if ((size += chunk.length) > max) res.destroy(new Error("The document is too large"));
    });
    res.on("end", () => resolve({ ...page, body: Buffer.concat(chunks).toString("utf8") }));
    res.on("error", reject);
  });
  request.on("error", reject);
  request.end(json && JSON.stringify(json));
});

export function findLinks(text: string): string[] {
  return [...new Set((text.match(/https?:\/\/[^\s<>"]+/gi) ?? []).map((url) => url.replace(/[.,;:!?)\]}'”»]+$/, "")))].slice(0, 3);
}

function safeUrl(link: string, base?: URL): URL | null {
  if (!URL.canParse(link, base)) return null;
  const url = new URL(link, base);
  if (url.protocol === "http:") url.protocol = "https:";
  const plain = url.protocol === "https:" && !url.port && !url.username && !url.password;
  return plain && !isIP(url.hostname.replace(/[[\]]/g, "")) ? url : null;
}

const slug = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-/, "").slice(0, 50).replace(/-$/, "");

/** Invisible characters could hide instructions from the owner. */
const clean = (text: string) => text.replace(/\r\n/g, "\n").replace(/[\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u{E0000}-\u{E007F}]/gu, "").trim();

function toDoc(title: string, text: string, id: string, url: string, source: string): Doc {
  return {
    title, text, url,
    name: slug(title) || `prompt-${slug(id.slice(0, 8))}`,
    links: findGitHubRepos(source).map(({ owner, name }) => `github.com/${owner}/${name}`).join("\n"),
  };
}

/** Null when the link doesn't lead to a Google document or a Notion page. */
export async function readDoc(link: string, get: Get = fetchPage): Promise<Doc | "private" | null> {
  let url = safeUrl(link);
  for (let hop = 0; url && hop < MAX_HOPS; hop++) {
    const id = url.hostname === "docs.google.com" && url.pathname.match(DOC_PATH)?.[1];
    if (id) return readGoogleDoc(id, get);
    if (isNotionPage(url)) return readNotion(url, get);
    const { status, location } = await get(url);
    url = status >= 300 && status < 400 && location ? safeUrl(location, url) : null;
  }
  return null;
}

async function readNotion(url: URL, get: Get): Promise<Doc | "private"> {
  const page = await readNotionPage(url, get);
  if (page === "private") return page;
  const title = clean(page.title);
  const body = clean(page.text).slice(0, MAX_BYTES);
  if (!body && !page.links.length) return "private";
  return toDoc(title, `${title}\n\n${body}`, page.id, `https://www.notion.so/${page.id}`, [body, ...page.links].join("\n"));
}

async function readGoogleDoc(id: string, get: Get): Promise<Doc | "private"> {
  // Plain text keeps a prompt as written. Markdown also shows the addresses behind linked words.
  const [text, markdown] = await Promise.all(["txt", "md"].map(async (format) => {
    const { location } = await get(new URL(`https://docs.google.com/document/d/${id}/export?format=${format}`));
    const file = location ? safeUrl(location) : null;
    if (!file?.hostname.endsWith(".googleusercontent.com")) return null;
    const { status, body } = await get(file);
    return status === 200 ? clean(body) : null;
  }));
  if (!text) return "private";
  const title = text.split("\n", 1)[0]!.trim();
  return toDoc(title, text, id, `https://docs.google.com/document/d/${id}`, `${text}\n${(markdown ?? "").replaceAll("\\", "")}`);
}
