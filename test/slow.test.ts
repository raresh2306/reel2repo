import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Bot, type BotDeps } from "../src/bot.ts";
import { texts } from "../src/messages.ts";
import { StateStore } from "../src/state.ts";
import { found, msg, share } from "./helpers.ts";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const WORKING = texts.ro.working;
let store: StateStore, deps: BotDeps, sent: string[], logs: string[], analysis: number;
const run = async (m: ReturnType<typeof msg>) => { const bot = new Bot(deps); await bot.receive([m]); await bot.drain(); };

beforeEach(async () => {
  store = new StateStore(await mkdtemp(join(tmpdir(), "r2r-")));
  await store.update((s) => { s.senderId = "42"; });
  sent = []; logs = []; analysis = 0;
  deps = {
    store, lang: "ro", agents: "Claude Code", now: () => new Date("2026-12-30"), log: (m) => logs.push(m), pairingCode: () => null,
    send: async (_to, text) => { sent.push(text); return 1; },
    analyzeText: async () => { await wait(analysis); return { items: [{ name: "x", owner: null, confidence: "high", evidence: "" }], searchQuery: null }; },
    resolve: async () => [found()], find: async () => [], suggest: async () => null,
    install: async () => { await wait(analysis); return "installed"; },
    readDoc: async () => null, save: async () => "saved", chat: async () => true,
    slowAfter: 40,
  };
});

test("răspuns rapid: fără mesaj de așteptare", async () => {
  await run(share("Try x"));
  await wait(60);
  assert.equal(sent.length, 1);
  assert.notEqual(sent[0], WORKING);
});
test("căutare lentă: un singur mesaj de așteptare, înaintea răspunsului", async () => {
  analysis = 120;
  await run(share("Try x"));
  assert.deepEqual([sent.length, sent[0]], [2, WORKING]);
  assert.match(sent[1]!, /owner\/skill-a/);
});
test("mesajul de așteptare ajunge primul chiar dacă se trimite greu", async () => {
  analysis = 60;
  deps.send = async (_to, text) => { if (text === WORKING) await wait(80); sent.push(text); return 1; };
  await run(share("Try x"));
  assert.deepEqual([sent.length, sent[0]], [2, WORKING]);
});
test("mesajul de așteptare nu poate fi trimis: răspunsul vine oricum", async () => {
  analysis = 80;
  deps.send = async (_to, text) => { if (text === WORKING) throw new Error("nu merge"); sent.push(text); return 1; };
  await run(share("Try x"));
  assert.match(sent.join(), /owner\/skill-a/);
});
test("eroare după mult timp: apare și eroarea", async () => {
  deps.analyzeText = async () => { await wait(80); throw new Error("503"); };
  await run(share("Try x"));
  assert.deepEqual(sent, [WORKING, texts.ro.failed]);
});
test("comenzile nu primesc mesajul de căutare", async () => {
  await run(share("github.com/owner/skill-a"));
  analysis = 80;
  await run(msg("instalează 1"));
  assert.equal(sent.includes(WORKING), false);
});
test("jurnalul arată timpii, fără textul mesajului sau ID-uri", async () => {
  await run(share("Secret caption", { createdAt: Date.parse("2026-12-30") - 2_000 }));
  const line = logs.find((l) => l.startsWith("Answered in")) ?? "";
  assert.match(line, /^Answered in \d+\.\d s \(delivery 2\.0 s, queue 0\.0 s, Gemini \d+\.\d s, GitHub \d+\.\d s, Instagram \d+\.\d s\)\.$/);
  assert.doesNotMatch(logs.join(), /Secret|42/);
});
