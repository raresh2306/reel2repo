import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Bot, type BotDeps } from "../src/bot.ts";
import { Connect } from "../src/connect.ts";
import { StateStore } from "../src/state.ts";
import type { InboundMessage } from "../src/types.ts";
import { found, msg, repo, share, SHA } from "./helpers.ts";

const OWNER = "42000001", ANA = "77000001", DAN = "88000001";
let dir: string, store: StateStore, deps: BotDeps, bot: Bot, clock: number, actions: string[], logs: string[], sent: [string, string][];
const last = (to: string) => sent.filter(([id]) => id === to).at(-1)?.[1] ?? "";
const count = (to: string) => sent.filter(([id]) => id === to).length;
const from = async (fromId: string, m: InboundMessage | string) => {
  clock += 1000;
  await bot.receive([{ ...(typeof m === "string" ? msg(m) : m), fromId, createdAt: clock }]);
  await bot.drain();
};
const invite = async (name: string) => { await from(OWNER, `invită ${name}`); return last(OWNER).match(/\b[A-Z2-9]{8}\b/)![0]; };
const join2 = async (id: string, name: string) => from(id, await invite(name));

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "r2r-"));
  store = new StateStore(dir);
  await store.update((s) => { s.senderId = OWNER; });
  clock = Date.parse("2026-12-31T10:00:00"); actions = []; logs = []; sent = [];
  deps = {
    store, lang: "ro", agents: "Claude Code", now: () => new Date(clock), log: (m) => logs.push(m), pairingCode: () => null,
    send: async (to, text) => { sent.push([to, text]); return (clock += 1000); },
    analyzeText: async () => ({ items: [], searchQuery: "idea" }),
    resolve: async (items) => items.map((i) => found(repo(`${i.owner}/${i.name}`, { risks: ["scripts"] }))),
    find: async (q) => [found(repo(`f/${q}`))],
    suggest: async (q) => ({ status: "suggested", name: q, evidence: "", options: [repo("g/guess")] }),
    install: async () => { actions.push("install"); return "installed"; },
    readDoc: async () => ({ title: "Factory", name: "factory", url: "https://docs.google.com/document/d/x", text: "Factory\nPaste", links: "" }),
    save: async () => { actions.push("save"); return "saved"; },
    chat: async () => { actions.push("chat"); return true; },
  };
  bot = new Bot(deps);
});

test("invitația: o singură dată, fără diferență de litere", async () => {
  const code = await invite("Ana");
  await from(ANA, ` ${code.toLowerCase()} `);
  assert.match(last(ANA), /PRIVACY\.md/);
  assert.match(last(ANA), /șterge datele mele/);
  await from(DAN, code);
  assert.match(last(DAN), /invite-only/);
  assert.equal((await store.load()).friends.length, 1);
  await from(ANA, share("github.com/a/one"));
  assert.match(last(ANA), /1\. a\/one/);
});
test("două conturi trimit același cod deodată: intră unul", async () => {
  const code = await invite("Ana");
  await Promise.all([bot.receive([msg(code, { fromId: ANA })]), bot.receive([msg(code, { fromId: DAN })])]);
  assert.equal((await store.load()).friends.length, 1);
});
test("invitația expiră după 24 de ore", async () => {
  const code = await invite("Ana");
  clock += 24 * 3_600_000 + 1;
  await from(ANA, code);
  assert.match(last(ANA), /invite-only/);
  assert.equal((await store.load()).friends.length, 0);
});
test("cel mult 10 prieteni, cu tot cu invitațiile active", async () => {
  for (let i = 0; i < 10; i++) await invite(`P${i}`);
  await from(OWNER, "invită Extra");
  assert.match(last(OWNER), /10/);
  assert.equal((await store.load()).invites.length, 10);
});
test("prietenul nu ajunge la PC-ul proprietarului", async () => {
  await join2(ANA, "Ana");
  await from(ANA, share("github.com/a/one"));
  assert.doesNotMatch(last(ANA), /chat 1/);
  await from(ANA, "instalează 1");
  assert.match(last(ANA), new RegExp(`npx skills@1\\.13\\.1 add a/one@${SHA} --skill one -g -a claude-code`));
  assert.match(last(ANA), /scripturi executabile/);
  await from(ANA, "chat 1");
  assert.match(last(ANA), /propriul PC/);
  await from(ANA, "https://x.com/doc");
  assert.doesNotMatch(last(ANA), /salvează 1/);
  await from(ANA, "salvează 1");
  await from(ANA, share("A tool. Comment \"LINK\""));
  await from(ANA, "confirm 1a");
  assert.match(last(ANA), /npx .*g\/guess/);
  for (const text of ["invită Dan", "prieteni", "scoate 1"]) { await from(ANA, text); assert.match(last(ANA), /Comenzi/); }
  assert.deepEqual(actions, []);
  const s = await store.load();
  assert.deepEqual([s.friends.length, s.invites.length], [1, 0]);
});
test("listele nu se amestecă", async () => {
  await join2(ANA, "Ana"); await join2(DAN, "Dan");
  await from(ANA, share("github.com/a/one"));
  await from(DAN, share("github.com/d/two"));
  await from(OWNER, "instalează 1");
  assert.match(last(OWNER), /Nu am o listă/);
  await from(ANA, "instalează 1");
  assert.match(last(ANA), /a\/one@/);
});
test("repornire: comanda prietenului nu instalează nimic și nu ajunge la proprietar", async () => {
  await join2(ANA, "Ana");
  await from(ANA, share("github.com/a/one"));
  const before = count(OWNER);
  await store.update((s) => { s.inFlight = msg("instalează 1", { fromId: ANA, createdAt: clock + 1000 }); });
  bot = new Bot(deps); await bot.drain();
  assert.match(last(ANA), /npx/);
  assert.deepEqual([actions.length, count(OWNER)], [0, before]);
});
test("limita pe prieten: anunțată o dată, apoi tăcere; revine a doua zi", async () => {
  await join2(ANA, "Ana");
  for (let i = 0; i < 15; i++) await from(ANA, share(`github.com/a/r${i}`));
  assert.match(last(ANA), /a\/r14/);
  await from(ANA, share("github.com/a/r15"));
  assert.match(last(ANA), /miezul nopții/);
  const n = count(ANA);
  await from(ANA, share("github.com/a/r16"));
  assert.equal(count(ANA), n);
  await from(OWNER, share("github.com/o/mine"));
  assert.match(last(OWNER), /o\/mine/);
  clock += 24 * 3_600_000;
  await from(ANA, share("github.com/a/r17"));
  assert.match(last(ANA), /a\/r17/);
});
test("limita comună de 40, nici ștergerea datelor nu o ocolește", async () => {
  await join2(ANA, "Ana"); await join2(DAN, "Dan");
  await store.update((s) => { s.usage = { day: "2026-12-31", count: 39 }; });
  await from(ANA, share("github.com/a/one"));
  assert.match(last(ANA), /a\/one/);
  await from(ANA, "șterge datele mele");
  await from(DAN, share("github.com/d/two"));
  assert.match(last(DAN), /miezul nopții/);
});
test("coada: proprietarul primul, cel mult 5 mesaje de la un prieten", async () => {
  await join2(ANA, "Ana");
  sent = [];
  await bot.receive(Array.from({ length: 8 }, () => msg("ajutor", { fromId: ANA })));
  await bot.receive([msg("ajutor", { fromId: OWNER })]);
  await bot.drain();
  assert.equal(sent[0]![0], OWNER);
  assert.equal(count(ANA), 5);
});
test("ștergerea datelor: nu rămâne nimic despre om", async () => {
  await join2(ANA, "Zenobia");
  await from(ANA, share("github.com/a/one"));
  await bot.receive([msg("șterge datele mele", { fromId: ANA, id: `m_${ANA}_1` }), msg("secret-text", { fromId: ANA })]);
  await bot.drain();
  assert.match(last(ANA), /șters/);
  const file = await readFile(join(dir, "state.json"), "utf8");
  for (const trace of [ANA, "Zenobia", "a/one", "secret-text"]) assert.ok(!file.includes(trace), trace);
  const n = count(ANA);
  await from(ANA, "ajutor"); await from(ANA, "ajutor");
  assert.equal(count(ANA), n + 1);
  assert.match(last(ANA), /invite-only/);
});
test("proprietarul scoate pe cineva; numerele celorlalți nu se schimbă", async () => {
  await join2(ANA, "Ana"); await join2(DAN, "Dan");
  await from(OWNER, "scoate 1");
  assert.match(last(OWNER), /Ana/);
  await from(OWNER, "prieteni");
  assert.match(last(OWNER), /2\. Dan/);
  assert.doesNotMatch(last(OWNER), /Ana/);
  await from(OWNER, "scoate 1");
  assert.match(last(OWNER), /Nu există/);
  const n = count(ANA);
  await from(ANA, "ajutor"); await from(ANA, "ajutor");
  assert.equal(count(ANA), n + 1);
  assert.match(last(ANA), /invite-only/);
});
test("listele se șterg după 24 de ore, și fără mesaje noi", async () => {
  await join2(ANA, "Ana");
  await from(ANA, share("github.com/a/one"));
  clock += 24 * 3_600_000 + 1;
  await bot.cleanup();
  assert.doesNotMatch(await readFile(join(dir, "state.json"), "utf8"), /a\/one/);
});
test("logul nu conține date despre prieteni", async () => {
  await join2(ANA, "Ana");
  deps.resolve = async () => { throw new Error(`boom ${ANA} github.com/a/one`); };
  deps.readDoc = async () => { throw new Error("secret.example has no public address"); };
  bot = new Bot(deps);
  await from(ANA, share("github.com/a/one"));
  await from(ANA, "https://secret.example/x");
  assert.ok(logs.length >= 2);
  assert.doesNotMatch(logs.join("\n"), /77000001|a\/one|secret\.example|Ana/);
});

const withConnect = () => {
  const connect = new Connect({ store, now: () => clock, wait: 10, report: (id, skill, result) => bot.pcResult(id, skill, result), paired: (id) => bot.pcPaired(id) });
  bot = new Bot({ ...deps, connect, connectUrl: () => "https://pc.example" });
  return connect;
};
const link = async (connect: Connect, id: string) => {
  await from(id, "conectează");
  const code = last(id).match(/npx --yes github:raresh2306\/reel2repo https:\/\/pc\.example ([A-Z2-9]{8})/)![1]!;
  const key = await connect.pair(code);
  assert.ok(typeof key === "string");
  return key;
};
const open = new AbortController().signal;

test("PC conectat: instalează la prieten, iar rezultatul ajunge doar la el", async () => {
  const connect = withConnect();
  await join2(ANA, "Ana");
  const key = await link(connect, ANA);
  assert.match(last(ANA), /conectat/);
  await connect.next(key, open);
  await from(ANA, share("github.com/a/one"));
  const owner = count(OWNER);
  await from(ANA, "instalează 1");
  assert.match(last(ANA), /PC-ul tău/);
  assert.match(last(ANA), /scripturi executabile/);
  assert.doesNotMatch(last(ANA), /npx/);
  const job = await connect.next(key, open);
  assert.ok(job && job !== "denied");
  assert.deepEqual([job.repo, job.sha, job.skill], ["a/one", SHA, "one"]);
  await connect.finish(key, job.id, "installed");
  assert.match(last(ANA), /✓.*one/);
  assert.deepEqual([actions.length, count(OWNER)], [0, owner]);
});
test("PC conectat, dar oprit: comanda de copiat", async () => {
  const connect = withConnect();
  await join2(ANA, "Ana"); await link(connect, ANA);
  clock += 60_000;
  await from(ANA, share("github.com/a/one"));
  await from(ANA, "instalează 1");
  assert.match(last(ANA), /nu răspunde[\s\S]*npx skills/);
  assert.equal((await store.load()).jobs.length, 0);
});
test("deconectează, scoate și ștergerea datelor anulează cheia", async () => {
  const connect = withConnect();
  for (const [text, who] of [["deconectează", ANA], ["șterge datele mele", ANA], ["scoate 1", OWNER]] as const) {
    await store.update((s) => { s.friends = []; s.nextFriend = 1; });
    await join2(ANA, "Ana");
    const key = await link(connect, ANA);
    await connect.add(ANA, repo("a/one"), { name: "one", path: "" });
    await from(who, text);
    assert.equal(await connect.next(key, open), "denied", text);
    assert.equal((await store.load()).jobs.length, 0, text);
  }
});
test("fără adresă publică: explică", async () => {
  await join2(ANA, "Ana");
  await from(ANA, "conectează");
  assert.match(last(ANA), /nu e disponibil/);
  await from(OWNER, "conectează");
  assert.match(last(OWNER), /Comenzi/);
});
test("neinvitații primesc un singur răspuns, fără să fie analizați", async () => {
  await from(DAN, share("github.com/a/one"));
  assert.match(last(DAN), /invite-only[\s\S]*github\.com\/raresh2306\/reel2repo/);
  await from(DAN, "instalează 1");
  bot = new Bot(deps);
  await from(DAN, "hello?");
  assert.deepEqual([count(DAN), count(OWNER), actions.length], [1, 0, 0]);
  const saved = await readFile(join(dir, "state.json"), "utf8");
  assert.ok(!saved.includes(DAN) && !saved.includes("hello"));
  await from(DAN, await invite("Dan"));
  assert.match(last(DAN), /PRIVACY\.md/);
});
test("aceeași persoană, mai multe mesaje deodată: un răspuns", async () => {
  await Promise.all([bot.receive([msg("a", { fromId: DAN }), msg("b", { fromId: DAN })]), bot.receive([msg("c", { fromId: DAN })])]);
  assert.equal(count(DAN), 1);
});
test("răspuns eșuat: nu insistă și nu scrie contul în log", async () => {
  const works = deps.send;
  deps.send = async () => { throw new Error(`no ${DAN}`); };
  await from(DAN, "hi");
  deps.send = works;
  await from(DAN, "hi");
  assert.equal(count(DAN), 0);
  assert.ok(!logs.join().includes(DAN));
});
test("cel mult 100 de răspunsuri pe zi; restul le primesc altă dată", async () => {
  await bot.receive(Array.from({ length: 101 }, (_, i) => msg("hi", { fromId: `9${i}` })));
  assert.equal(sent.length, 100);
  clock += 24 * 3_600_000;
  await from("9100", "hi");
  assert.equal(count("9100"), 1);
});
test("prietenii pot căuta după nume, în limita zilnică", async () => {
  await join2(ANA, "Ana");
  for (let i = 0; i < 15; i++) await from(ANA, "caveman");
  assert.match(last(ANA), /f\/caveman[\s\S]*instalează 1 · detalii 1/);
  await from(ANA, "caveman");
  assert.match(last(ANA), /limita/);
  assert.deepEqual(actions, []);
  assert.equal((await store.load()).friends[0]!.count, 15);
});
test("prieten: instalează tot, cu o singură comandă sau pe PC-ul lui", async () => {
  const skills = Array.from({ length: 20 }, (_, i) => ({ name: `s${i}`, path: "" }));
  deps.resolve = async () => [found(repo("a/many", { skills }))];
  const connect = withConnect();
  await join2(ANA, "Ana");
  await from(ANA, share("github.com/a/many")); await from(ANA, "instalează tot");
  assert.equal(last(ANA).match(/npx skills/g)!.length, 1);
  assert.match(last(ANA), /--skill s0 --skill s1 .*--skill s19 -g/);
  const key = await link(connect, ANA);
  await connect.next(key, open);
  await from(ANA, share("github.com/a/many")); await from(ANA, "instalează tot");
  assert.equal((await store.load()).jobs.length, 20);
  assert.match(last(ANA), /PC-ul tău/);
  assert.deepEqual(actions, []);
});
