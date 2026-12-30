import { test } from "node:test";
import assert from "node:assert/strict";
import { InstagramClient, parseWebhook } from "../src/instagram.ts";

const event = (message: object, over: object = {}) => ({
  object: "instagram",
  entry: [{ id: "bot", time: 2, messaging: [{ sender: { id: "42" }, recipient: { id: "bot" }, timestamp: 1, message: { mid: "m1", ...message }, ...over }] }],
});
const one = (message: object) => parseWebhook(event(message), "bot")[0];

test("text", () => assert.deepEqual(one({ text: "salut" }), { id: "m1", createdAt: 1, fromId: "42", text: "salut", share: null }));
test("reel și postare cu descriere", () => {
  for (const type of ["ig_reel", "ig_post", "reel", "share"])
    assert.deepEqual(one({ attachments: [{ type, payload: { title: "vezi github.com/a/b", url: "https://x" } }] })?.share, { caption: "vezi github.com/a/b" });
});
test("reel fără descriere", () => assert.deepEqual(one({ attachments: [{ type: "ig_reel", payload: { url: "https://x" } }] })?.share, { caption: null }));
test("share necitibil", () => assert.deepEqual(one({ is_unsupported: true })?.share, { caption: null }));
test("la două atașamente alege descrierea existentă", () =>
  assert.deepEqual(one({ attachments: [{ type: "share", payload: { url: "u" } }, { type: "ig_post", payload: { title: "T" } }] })?.share, { caption: "T" }));
test("ignoră ecoul, alt cont și evenimentele fără mesaj", () => {
  assert.deepEqual(parseWebhook(event({ text: "x", is_echo: true }), "bot"), []);
  assert.deepEqual(parseWebhook(event({ text: "x" }, { recipient: { id: "other" } }), "bot"), []);
  assert.deepEqual(parseWebhook(event({}, { message: undefined, read: {} }), "bot"), []);
});
test("date neașteptate nu aruncă erori", () => {
  for (const bad of [null, 1, {}, { object: "page" }, { object: "instagram", entry: [null, { messaging: "x" }, { messaging: [null] }] }])
    assert.deepEqual(parseWebhook(bad, "bot"), []);
});

const json = (body: object, status = 200, date = "Wed, 30 Dec 2026 21:00:00 GMT") =>
  new Response(JSON.stringify(body), { status, headers: { date } });
test("trimite bucățile în ordine și întoarce ora Meta", async () => {
  const sent: { url: string; text: string }[] = [];
  const client = new InstagramClient("tok", async (url, init) => {
    sent.push({ url: String(url), text: JSON.parse(String(init?.body)).message.text });
    return json({ message_id: "x" });
  });
  client.accountId = "bot";
  assert.equal(await client.send("42", "a".repeat(1000) + "b"), Date.parse("2026-12-30T21:00:00Z"));
  assert.deepEqual(sent.map((s) => s.text.length), [1000, 1]);
  assert.ok(sent[0]!.url.endsWith("/bot/messages") && !sent[0]!.url.includes("tok"));
});
test("connect găsește contul și abonează doar mesajele", async () => {
  const urls: string[] = [];
  const client = new InstagramClient("tok", async (url) => {
    urls.push(String(url));
    return String(url).includes("assigned") ? json({ data: [{ id: "bot", username: "b" }] }) : json({ success: true });
  });
  assert.equal(await client.connect(), "b");
  assert.equal(client.accountId, "bot");
  assert.ok(urls[1]!.endsWith("/bot/subscribed_apps?subscribed_fields=messages"));
});
test("mai multe conturi: cere clarificare", () =>
  assert.rejects(new InstagramClient("t", async () => json({ data: [{ id: "1" }, { id: "2" }] })).connect(), /exactly one/));
test("erorile nu conțin tokenul", () =>
  assert.rejects(new InstagramClient("secret-tok", async () => json({ error: { message: "bad secret-tok" } }, 401)).connect(),
    (e: Error) => /401/.test(e.message) && !e.message.includes("secret-tok")));
