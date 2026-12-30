import { test } from "node:test";
import assert from "node:assert/strict";
import { findLinks, isPublicAddress, readGoogleDoc, type Get } from "../src/docs.ts";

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
  assert.deepEqual(await readGoogleDoc("http://go.x.com/a", get), {
    title: "Skill Factory Prompt", name: "skill-factory-prompt", url: `https://docs.google.com/document/d/${ID}`,
    text: "Skill Factory Prompt\n\nPaste this", links: "",
  });
});
test("vede și linkurile GitHub ascunse sub text", async () => {
  const { get } = web(doc("Get it here", "[Get it here](https://github.com/o/my\\_repo)"));
  const result = await readGoogleDoc(`https://docs.google.com/document/u/0/d/${ID}/edit`, get);
  assert.ok(result && result !== "private");
  assert.equal(result.links, "github.com/o/my_repo");
});
test("nume sigur și pentru titluri ciudate", async () => {
  for (const [title, name] of [["../../Ștergere: TOT!", "stergere-tot"], ["🔥🔥", "prompt-1l97qv71"], ["a ".repeat(100), /^a(-a)+$/]] as const) {
    const result = await readGoogleDoc(`https://docs.google.com/document/d/${ID}`, web(doc(title)).get);
    assert.ok(result && result !== "private");
    if (typeof name === "string") assert.equal(result.name, name); else { assert.match(result.name, name); assert.ok(result.name.length <= 50); }
  }
});
test("document privat", async () => {
  const login = { status: 302, location: "https://accounts.google.com/x" };
  assert.equal(await readGoogleDoc(`https://docs.google.com/document/d/${ID}`, web({ [`${EXPORT}txt`]: login, [`${EXPORT}md`]: login }).get), "private");
});
test("alt site: null, fără să meargă mai departe", async () => {
  const { get, asked } = web({ "https://notion.so/x": { status: 200, body: `docs.google.com/document/d/${ID}` } });
  assert.equal(await readGoogleDoc("https://notion.so/x", get), null);
  assert.equal(asked.length, 1);
});
test("se oprește la bucle și la redirecturi spre alte porturi, parole sau IP-uri", async () => {
  assert.equal(await readGoogleDoc("https://a.com/", web({ "https://a.com/": { status: 302, location: "https://a.com/" } }).get), null);
  for (const bad of ["https://a.com:8443/", "https://u:p@a.com/", "http://127.0.0.1/", "http://2130706433/", "https://[::1]/", "file:///c:/x"]) {
    const { get, asked } = web({ "https://s.com/": { status: 302, location: bad } });
    assert.equal(await readGoogleDoc("https://s.com/", get), null, bad);
    assert.equal(asked.length, 1, bad);
  }
});
test("doar adrese publice", () => {
  for (const ip of ["127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "100.100.1.1", "169.254.169.254", "0.0.0.0", "224.0.0.1", "::1", "fe80::1", "fd7a:115c::1", "::ffff:127.0.0.1", "2002:7f00:1::"])
    assert.equal(isPublicAddress(ip), false, ip);
  for (const ip of ["8.8.8.8", "185.40.234.55", "2a00:1450:4001::1"]) assert.equal(isPublicAddress(ip), true, ip);
});
