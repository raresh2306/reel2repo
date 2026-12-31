import { test } from "node:test";
import assert from "node:assert/strict";
import { readNotionPage } from "../src/notion.ts";
import { findLinks, isPublicAddress, readDoc, type Get } from "../src/docs.ts";

const ID = "1L97Qv71vvmSsXr2JNyyjHPi_lxixGMlbO5i4ZgCHdeI";
const EXPORT = `https://docs.google.com/document/d/${ID}/export?format=`;
const FILE = "https://doc-00-2s-docstext.googleusercontent.com/export/";
type Page = { status: number; location?: string; body?: string };
const web = (pages: Record<string, Page>) => {
  const asked: string[] = [];
  const get: Get = async (url) => {
    asked.push(url.href);
    const page = pages[url.href];
    if (!page) throw new Error(`unexpected ${url.href}`);
    return { status: page.status, location: page.location ?? null, body: page.body ?? "" };
  };
  return { get, asked };
};
const doc = (txt: string, md = txt): Record<string, Page> => ({
  [`${EXPORT}txt`]: { status: 307, location: `${FILE}txt` }, [`${FILE}txt`]: { status: 200, body: txt },
  [`${EXPORT}md`]: { status: 307, location: `${FILE}md` }, [`${FILE}md`]: { status: 200, body: md },
});

test("găsește linkurile din mesajul creatorului", () =>
  assert.deepEqual(findLinks("First: https://go.x.com/a.\nSecond (https://go.x.com/b)"), ["https://go.x.com/a", "https://go.x.com/b"]));
test("urmează linkul scurt până la document", async () => {
  const { get } = web({ "https://go.x.com/a": { status: 302, location: `https://docs.google.com/document/d/${ID}/edit?utm=1` }, ...doc("\uFEFFSkill Factory Prompt\r\n\r\nPaste\u202E this") });
  assert.deepEqual(await readDoc("http://go.x.com/a", get), {
    title: "Skill Factory Prompt", name: "skill-factory-prompt", url: `https://docs.google.com/document/d/${ID}`,
    text: "Skill Factory Prompt\n\nPaste this", links: "",
  });
});
test("vede și linkurile GitHub ascunse sub text", async () => {
  const { get } = web(doc("Get it here", "[Get it here](https://github.com/o/my\\_repo)"));
  const result = await readDoc(`https://docs.google.com/document/u/0/d/${ID}/edit`, get);
  assert.ok(result && result !== "private");
  assert.equal(result.links, "github.com/o/my_repo");
});
test("nume sigur și pentru titluri ciudate", async () => {
  for (const [title, name] of [["../../Ștergere: TOT!", "stergere-tot"], ["🔥🔥", "prompt-1l97qv71"], ["a ".repeat(100), /^a(-a)+$/]] as const) {
    const result = await readDoc(`https://docs.google.com/document/d/${ID}`, web(doc(title)).get);
    assert.ok(result && result !== "private");
    if (typeof name === "string") assert.equal(result.name, name); else { assert.match(result.name, name); assert.ok(result.name.length <= 50); }
  }
});
test("document privat", async () => {
  const login = { status: 302, location: "https://accounts.google.com/x" };
  assert.equal(await readDoc(`https://docs.google.com/document/d/${ID}`, web({ [`${EXPORT}txt`]: login, [`${EXPORT}md`]: login }).get), "private");
});
test("alt site: null, fără să meargă mai departe", async () => {
  const { get, asked } = web({ "https://www.notion.com/product": { status: 200, body: `docs.google.com/document/d/${ID}` } });
  assert.equal(await readDoc("https://www.notion.com/product", get), null);
  assert.equal(asked.length, 1);
});
test("se oprește la bucle și la redirecturi spre alte porturi, parole sau IP-uri", async () => {
  assert.equal(await readDoc("https://a.com/", web({ "https://a.com/": { status: 302, location: "https://a.com/" } }).get), null);
  for (const bad of ["https://a.com:8443/", "https://u:p@a.com/", "http://127.0.0.1/", "http://2130706433/", "https://[::1]/", "file:///c:/x"]) {
    const { get, asked } = web({ "https://s.com/": { status: 302, location: bad } });
    assert.equal(await readDoc("https://s.com/", get), null, bad);
    assert.equal(asked.length, 1, bad);
  }
});
test("doar adrese publice", () => {
  for (const ip of ["127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "100.100.1.1", "169.254.169.254", "0.0.0.0", "224.0.0.1", "::1", "fe80::1", "fd7a:115c::1", "::ffff:127.0.0.1", "2002:7f00:1::"])
    assert.equal(isPublicAddress(ip), false, ip);
  for (const ip of ["8.8.8.8", "185.40.234.55", "2a00:1450:4001::1"]) assert.equal(isPublicAddress(ip), true, ip);
});

const PAGE = "341137f4-2ebd-806c-8521-e95057895cb1";
const HEX = PAGE.replaceAll("-", "");
type Notion = { block: Record<string, object>; next?: Record<string, object>; rows?: Record<string, object>; pageId?: string };
const notion = ({ block, next, rows, pageId }: Notion) => {
  const calls: [string, any][] = [];
  const wrap = (blocks: Record<string, object>) => Object.fromEntries(Object.entries(blocks).map(([id, b]) => [id, { value: { value: { id, ...b } } }]));
  const get: Get = async (url, json: any) => {
    calls.push([url.href, json]);
    if (!json) return { status: 200, location: null, body: `<p>["requiredRedirectMetadata",{"pageId":${JSON.stringify(pageId ?? null)},"requiresRedirect":false}]` };
    const reply = (body: object) => ({ status: 200, location: null, body: JSON.stringify(body) });
    if (url.pathname.endsWith("queryCollection")) return rows ? reply({ result: { reducerResults: { collection_group_results: { blockIds: Object.keys(rows) } } }, recordMap: { block: wrap(rows) } }) : { status: 500, location: null, body: "" };
    return reply(json.chunkNumber ? { recordMap: { block: wrap(next!) }, cursor: { stack: [] } } : { recordMap: { block: wrap(block) }, cursor: { stack: next ? [1] : [] } });
  };
  return { get, calls };
};
const text = (title: unknown[], type = "text", more = {}) => ({ type, properties: { title }, ...more });
const readable = async (link: string, get: Get) => { const d = await readDoc(link, get); assert.ok(d && d !== "private"); return d; };

test("Notion: textul în ordine, liste, pagini lungi și subpagini", async () => {
  const { get, calls } = notion({
    block: {
      [PAGE]: text([["My\u202E Prompt"]], "page", { content: ["b", "a", "l1", "l2", "sub", "hidden", "c"] }),
      a: text([["Hello "], ["world", [["b"]]]]), b: text([["Start"]], "header"),
      l1: text([["one"]], "numbered_list", { content: ["n"] }), l2: text([["two"]], "numbered_list"), n: text([["inner"]], "bulleted_list"),
      sub: text([["Other page"]], "page", { content: ["x"] }), x: text([["not here"]]), hidden: {},
    },
    next: { c: text([["if (a) {\n  b();\n}"]], "code") },
  });
  const d = await readable(`https://someone.notion.site/My-Prompt-${HEX}?pvs=4`, get);
  assert.deepEqual([d.title, d.name, d.url, d.links], ["My Prompt", "my-prompt", `https://www.notion.so/${HEX}`, ""]);
  assert.equal(d.text, "My Prompt\n\n# Start\nHello world\n1. one\n  - inner\n2. two\nOther page\nif (a) {\n  b();\n}");
  assert.deepEqual(calls.map(([url]) => url), Array(2).fill("https://someone.notion.site/api/v3/loadPageChunk"));
  assert.equal(calls[0]![1].pageId, PAGE);
});
test("Notion: linkuri GitHub din text, bookmark și tabele", async () => {
  const { get } = notion({
    block: {
      [PAGE]: text([["Repos"]], "page", { content: ["a", "b", "t"] }),
      a: text([["here", [["a", "https://github.com/o/one"]]]]),
      b: { type: "bookmark", properties: { link: [["https://github.com/o/two"]] } },
      t: { type: "collection_view", view_ids: ["v"], format: { collection_pointer: { id: "c" } } },
    },
    rows: { r: { type: "page", properties: { "x|y": [["https://github.com/o/three"]], title: [["Three"]] } } },
  });
  const d = await readable(`https://www.notion.so/team/Repos-${HEX}`, get);
  assert.deepEqual(d.links.split("\n").toSorted(), ["github.com/o/one", "github.com/o/three", "github.com/o/two"]);
  assert.match(d.text, /- Three \| https/);
});
test("Notion: un tabel care nu se încarcă nu strică pagina", async () => {
  const { get } = notion({ block: { [PAGE]: text([["T"]], "page", { content: ["t", "a"] }), a: text([["still here"]]), t: { type: "collection_view", view_ids: ["v"], collection_id: "c" } } });
  assert.match((await readable(`https://www.notion.so/${HEX}`, get)).text, /still here/);
});
test("Notion: adresă cu nume ales și link scurt", async () => {
  const site = notion({ pageId: PAGE, block: { [PAGE]: text([["Kit"]], "page", { content: ["a"] }), a: text([["x"]]) } });
  assert.equal((await readable("https://me.notion.site/toolkit", site.get)).title, "Kit");
  assert.deepEqual(site.calls.map(([url]) => url), ["https://me.notion.site/toolkit", "https://me.notion.site/api/v3/loadPageChunk"]);
  const get: Get = async (url, json) => (url.hostname === "bit.ly" ? { status: 301, location: "https://me.notion.site/toolkit", body: "" } : site.get(url, json));
  assert.equal((await readable("https://bit.ly/x", get)).title, "Kit");
});
test("Notion: pagină privată, goală sau inexistentă", async () => {
  assert.equal(await readDoc(`https://www.notion.so/${HEX}`, notion({ block: {} }).get), "private");
  assert.equal(await readDoc(`https://www.notion.so/${HEX}`, notion({ block: { [PAGE]: text([["T"]], "page") } }).get), "private");
  assert.equal(await readDoc("https://me.notion.site/nope", notion({ block: {} }).get), "private");
});
test("Notion: doar domeniile reale", async () => {
  for (const host of ["notion.site.evil.com", "evilnotion.site", "notion.so.evil.com"]) {
    const { get, asked } = web({ [`https://${host}/${HEX}`]: { status: 200 } });
    assert.equal(await readDoc(`https://${host}/${HEX}`, get), null, host);
    assert.equal(asked.length, 1);
  }
});
test("Notion: reîncearcă după o eroare trecătoare, dar nu la nesfârșit", async () => {
  const { get } = notion({ block: { [PAGE]: text([["T"]], "page", { content: ["a"] }), a: text([["x"]]) } });
  const flaky = (times: number): Get => async (url, json) => (times-- > 0 ? { status: 500, location: null, body: "" } : get(url, json));
  const page = await readNotionPage(new URL(`https://www.notion.so/${HEX}`), flaky(2), 0);
  assert.ok(page !== "private" && page.text === "x");
  await assert.rejects(readNotionPage(new URL(`https://www.notion.so/${HEX}`), flaky(9), 0), /Notion 500/);
});
test("Notion: câmpuri cu formă neașteptată sunt sărite", async () => {
  const { get } = notion({ block: { [PAGE]: text([["T"]], "page", { content: ["a", "b"] }), a: { type: "text", properties: { title: "odd", link: { x: 1 } } }, b: text([null, [5], ["ok"]]) } });
  assert.equal((await readable(`https://www.notion.so/${HEX}`, get)).text, "T\n\nok");
});
