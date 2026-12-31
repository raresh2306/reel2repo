import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Connect, connectRoutes } from "../src/connect.ts";
import { createWebhookServer } from "../src/server.ts";
import { StateStore } from "../src/state.ts";
import { repo, SHA } from "./helpers.ts";

const ANA = "77", DAN = "88", skill = { name: "skill-a", path: "x" };
let dir: string, store: StateStore, connect: Connect, clock: number, reports: string[][], server: Server, base: string;
const friend = (id: string, number: number) => ({ id, number, name: id, day: "", count: 0, told: false });
const make = () => new Connect({ store, now: () => clock, wait: 80, report: async (...r) => { reports.push(r); }, paired: async (id) => { reports.push([id, "paired"]); } });
const post = async (path: string, body: unknown, key = "") => {
  const res = await fetch(`${base}/connect/${path}`, { method: "POST", body: JSON.stringify(body), headers: { authorization: `Bearer ${key}` } });
  return { status: res.status, body: res.status === 200 ? await res.json() as any : null };
};
const pair = async (id: string): Promise<string> => (await post("pair", { code: await connect.code(id) })).body.key;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "r2r-"));
  store = new StateStore(dir);
  await store.update((s) => { s.senderId = "42"; s.friends = [friend(ANA, 1), friend(DAN, 2)]; });
  clock = Date.now(); reports = [];
  connect = make();
  server = createWebhookServer({ appSecret: "s", verifyToken: "v", onEvent: async () => {}, connect: (...a) => connectRoutes(connect, "ro")(...a) });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => { server.closeAllConnections(); server.close(); });

test("codul merge o dată, 10 minute, iar cheia nu e salvată în clar", async () => {
  const code = await connect.code(ANA);
  const first = await post("pair", { code: code.toLowerCase() });
  assert.deepEqual([first.status, first.body.lang, reports], [200, "ro", [[ANA, "paired"]]]);
  assert.equal((await post("pair", { code })).status, 403);
  assert.ok(!(await readFile(join(dir, "state.json"), "utf8")).includes(first.body.key));
  const late = await connect.code(ANA);
  clock += 10 * 60_000 + 1;
  assert.equal((await post("pair", { code: late })).status, 403);
});
test("prea multe coduri greșite", async () => {
  for (let i = 0; i < 30; i++) assert.equal((await post("pair", { code: "x" })).status, 403);
  assert.equal((await post("pair", { code: "x" })).status, 429);
  clock += 60_001;
  assert.equal((await post("pair", { code: "x" })).status, 403);
});
test("cererea ajunge o singură dată, doar la PC-ul potrivit", async () => {
  const [ana, dan] = [await pair(ANA), await pair(DAN)];
  assert.equal(await connect.add(ANA, repo(), skill), true);
  assert.equal((await post("next", {}, dan)).body.job, null);
  const { job } = (await post("next", {}, ana)).body;
  assert.deepEqual([job.repo, job.sha, job.skill, Object.keys(job).length], ["owner/skill-a", SHA, "skill-a", 5]);
  assert.equal((await post("next", {}, ana)).body.job, null);
  reports = [];
  await post("result", { id: job.id, result: "installed" }, dan);
  assert.deepEqual(reports, []);
  for (let i = 0; i < 2; i++) assert.equal((await post("result", { id: job.id, result: "installed" }, ana)).status, 204);
  assert.deepEqual(reports, [[ANA, "skill-a", "installed"]]);
});
test("o cerere nouă trezește PC-ul care așteaptă", async () => {
  const key = await pair(ANA);
  const waiting = post("next", {}, key);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(connect.online(ANA), true);
  await connect.add(ANA, repo(), skill);
  assert.equal((await waiting).body.job.skill, "skill-a");
});
test("conexiunea închisă nu consumă cererea", async () => {
  const key = await pair(ANA);
  const abort = new AbortController();
  const gone = fetch(`${base}/connect/next`, { method: "POST", body: "{}", headers: { authorization: `Bearer ${key}` }, signal: abort.signal }).catch(() => {});
  await new Promise((r) => setTimeout(r, 30));
  abort.abort(); await gone;
  await new Promise((r) => setTimeout(r, 20));
  await connect.add(ANA, repo(), skill);
  assert.equal((await post("next", {}, key)).body.job.skill, "skill-a");
});
test("expirare: neluată sau fără rezultat, raportată o dată", async () => {
  const key = await pair(ANA);
  reports = [];
  await connect.add(ANA, repo(), skill);
  clock += 10 * 60_000 + 1;
  assert.equal((await post("next", {}, key)).body.job, null);
  await connect.expire(); await connect.expire();
  assert.deepEqual(reports, [[ANA, "skill-a", "expired"]]);
  await connect.add(ANA, repo(), skill);
  await post("next", {}, key);
  connect = make();
  assert.equal((await post("next", {}, key)).body.job, null);
  clock += 15 * 60_000 + 1;
  await connect.expire();
  assert.deepEqual(reports.at(-1), [ANA, "skill-a", "unknown"]);
});
test("cheia veche, anulată sau greșită nu mai merge", async () => {
  const old = await pair(ANA), key = await pair(ANA);
  assert.equal((await post("next", {}, old)).status, 401);
  assert.equal((await post("next", {}, "")).status, 401);
  const waiting = post("next", {}, key);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(await connect.disconnect(ANA), true);
  assert.equal((await waiting).status, 401);
  assert.equal(connect.online(ANA), false);
  assert.equal(await connect.disconnect(ANA), false);
});
test("fără dubluri și cel mult 20 de cereri", async () => {
  await pair(ANA);
  for (let i = 0; i < 3; i++) assert.equal(await connect.add(ANA, repo(), skill), true);
  assert.equal((await store.load()).jobs.length, 1);
  for (let i = 0; i < 19; i++) await connect.add(ANA, repo(`o/s${i}`), { name: `s${i}`, path: "" });
  assert.equal(await connect.add(ANA, repo("o/s99"), { name: "s99", path: "" }), false);
});
test("corp prea mare, JSON greșit, alte căi", async () => {
  assert.equal((await post("pair", { code: "x".repeat(20_000) })).status, 413);
  assert.equal((await fetch(`${base}/connect/pair`, { method: "POST", body: "{" })).status, 400);
  assert.equal((await post("other", {})).status, 404);
  assert.equal((await fetch(`${base}/connect/next`)).status, 405);
});
