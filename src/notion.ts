import type { Get } from "./docs.ts";

/** Notion has no official way to read a public page without an account, so this uses the address its own website uses. */
type Block = {
  id: string; type: string; space_id?: string; content?: string[]; view_ids?: string[]; collection_id?: string;
  properties?: Record<string, [string, string[][]?][]>;
  format?: { collection_pointer?: { id: string } };
};
type Records = { recordMap?: { block?: Record<string, { value?: Block | { value?: Block } }> }; cursor?: { stack: unknown[] } };
export type Page = { id: string; title: string; text: string; links: string[] };

const MAX_CHUNKS = 5;
const MAX_TABLES = 3;
const MAX_ROWS = 50;
const ID = /([0-9a-f]{8})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{12})$/i;
const PREFIX: Record<string, string> = { header: "# ", sub_header: "## ", sub_sub_header: "### ", bulleted_list: "- ", to_do: "- ", quote: "> " };

const uuid = (text: string) => text.match(ID)?.slice(1).join("-").toLowerCase();
const isSite = (host: string) => host.endsWith(".notion.site");
/** Addresses whose answer may be read, not just followed. */
export const isNotionContent = (url: URL) => isSite(url.hostname) || (url.hostname === "www.notion.so" && url.pathname.startsWith("/api/v3/"));

/** True for links that can be read as a page. Other Notion addresses, such as its product pages, are not documents. */
export function isNotionPage(url: URL): boolean {
  const app = ["notion.so", "www.notion.so", "app.notion.com", "www.notion.com"].includes(url.hostname);
  return isSite(url.hostname) || (app && uuid(url.pathname.replace(/\/$/, "")) !== undefined);
}

export async function readNotionPage(url: URL, get: Get, pause = 700): Promise<Page | "private"> {
  const host = isSite(url.hostname) ? url.hostname : "www.notion.so";
  const load = async (address: URL, body?: object): Promise<string> => {
    const ask = () => get(address, body);
    let res = await ask();
    // Notion's servers sometimes fail once and answer right after.
    for (let retry = 0; retry < 2 && res.status >= 500; retry++) {
      await new Promise((resolve) => setTimeout(resolve, pause));
      res = await ask();
    }
    if (res.status !== 200) throw new Error(`Notion ${res.status}`);
    return res.body;
  };
  const call = async <T>(path: string, body: object) => JSON.parse(await load(new URL(`https://${host}/api/v3/${path}`), body)) as T;

  const path = url.pathname.replace(/^\/|\/$/g, "");
  let id = uuid(url.searchParams.get("p") ?? "") ?? uuid(path);
  if (!id) {
    // An address with a chosen name, like name.notion.site/toolkit. Its HTML says which page it stands for.
    const html = await load(new URL(`https://${host}/${path}`));
    id = uuid(html.match(/"requiredRedirectMetadata",\{"pageId":"([0-9a-f-]{36})"/)?.[1] ?? "");
    if (!id) return "private";
  }

  const blocks = new Map<string, Block>();
  const keep = ({ recordMap }: Records) => {
    for (const record of Object.values(recordMap?.block ?? {})) {
      const value = record?.value && "value" in record.value ? record.value.value : (record?.value as Block | undefined);
      // Blocks the public may not see come without a type.
      if (value?.type) blocks.set(value.id, value);
    }
  };
  let cursor: { stack: unknown[] } = { stack: [] };
  for (let chunk = 0; chunk < MAX_CHUNKS; chunk++) {
    const part = await call<Records>("loadPageChunk", { pageId: id, limit: 100, chunkNumber: chunk, cursor, verticalColumns: false });
    keep(part);
    if (!part.cursor?.stack.length) break;
    cursor = part.cursor;
  }
  const page = blocks.get(id);
  if (!page) return "private";

  const links: string[] = [];
  const read = (value: Block["properties"] = {}, key: string) => (Array.isArray(value[key]) ? value[key] : []).filter(Array.isArray).map(([text, marks]) => {
    for (const [mark, target] of marks ?? []) if (mark === "a" && target) links.push(target);
    return typeof text === "string" ? text : "";
  }).join("");
  const all = ({ properties = {} }: Block, first = "title") =>
    Object.keys(properties).toSorted((a, b) => Number(b === first) - Number(a === first)).map((key) => read(properties, key)).filter(Boolean).join(" | ");

  const lines: string[] = [];
  const seen = new Set<string>();
  let tables = 0;
  const table = async (block: Block): Promise<void> => {
    const collection = block.format?.collection_pointer?.id ?? block.collection_id;
    if (!collection || !block.view_ids?.[0] || ++tables > MAX_TABLES) return;
    const result = await call<Records & { result?: { reducerResults?: { collection_group_results?: { blockIds?: string[] } } } }>("queryCollection", {
      source: { type: "collection", id: collection, spaceId: block.space_id },
      collectionView: { id: block.view_ids[0], spaceId: block.space_id },
      loader: { type: "reducer", reducers: { collection_group_results: { type: "results", limit: MAX_ROWS } }, sort: [], searchQuery: "", userTimeZone: "UTC" },
    }).catch(() => null); // The rest of the page is still useful.
    if (!result) return;
    keep(result);
    for (const row of result.result?.reducerResults?.collection_group_results?.blockIds ?? []) {
      const found = blocks.get(row);
      const text = found ? all(found) : "";
      if (text) lines.push(`- ${text}`);
    }
  };
  const walk = async (ids: string[] = [], indent = ""): Promise<void> => {
    let number = 0;
    for (const child of ids) {
      const block = blocks.get(child);
      if (!block || seen.has(child)) continue;
      seen.add(child);
      const { type } = block;
      number = type === "numbered_list" ? number + 1 : 0;
      if (type === "collection_view" || type === "collection_view_page") {
        await table(block);
        continue;
      }
      const text = type === "table_row" ? all(block) : read(block.properties, "title");
      const target = read(block.properties, "link");
      if (target) links.push(target);
      const line = [text, target].filter(Boolean).join(" ");
      if (line) lines.push(...`${number ? `${number}. ` : PREFIX[type] ?? ""}${line}`.split("\n").map((part) => indent + part));
      // Pages inside this one are only named.
      if (type !== "page") await walk(block.content, /_list$|^to_do$/.test(type) ? `${indent}  ` : indent);
    }
  };
  seen.add(id);
  const title = read(page.properties, "title").replace(/\s+/g, " ").trim() || "Notion";
  if (page.type === "page") await walk(page.content);
  else await table(page);
  return { id: id.replaceAll("-", ""), title, text: lines.join("\n"), links };
}
