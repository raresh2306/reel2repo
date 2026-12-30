import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seenKey, StateStore } from "../src/state.ts";
import { msg } from "./helpers.ts";

const dir = () => mkdtemp(join(tmpdir(), "r2r-"));
test("starea supraviețuiește repornirii", async () => {
  const d = await dir();
  await new StateStore(d).update((s) => { s.senderId = "42"; });
  assert.equal((await new StateStore(d).load()).senderId, "42");
});
test("fișier corupt: eroare, nu stare goală", async () => {
  const d = await dir();
  await writeFile(join(d, "state.json"), "{");
  await assert.rejects(new StateStore(d).load(), /state\.json/);
});
test("actualizările simultane nu se pierd", async () => {
  const store = new StateStore(await dir());
  await Promise.all(Array.from({ length: 20 }, () => store.update((s) => { s.queue.push(msg("x")); })));
  assert.equal((await store.load()).queue.length, 20);
});
test("păstrează ultimele 500 de ID-uri", async () => {
  const store = new StateStore(await dir());
  const s = await store.update((s) => { s.seenIds = Array.from({ length: 600 }, (_, i) => String(i)); });
  assert.deepEqual([s.seenIds.length, s.seenIds.at(-1)], [500, "599"]);
});
test("starea veche păstrează asocierea, lista și mesajele deja văzute", async () => {
  const d = await dir();
  const list = { sentAt: 5, entries: [] };
  await writeFile(join(d, "state.json"), JSON.stringify({ senderId: "42", seenIds: ["mid1"], queue: [], inFlight: null, list, awaitingText: true }));
  const s = await new StateStore(d).load();
  assert.deepEqual([s.senderId, s.chats, s.friends], ["42", { 42: { list, awaitingText: true } }, []]);
  assert.deepEqual(s.seenIds, [seenKey("mid1")]);
  assert.ok(!("list" in s));
});
