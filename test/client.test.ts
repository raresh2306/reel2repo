import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main } from "../connect/client.mjs";
import { SHA } from "./helpers.ts";

const job = { id: "j1", repo: "owner/skill-a", sha: SHA, skill: "skill-a", expiresIn: 60_000 };
let home: string, installs: unknown[][], printed: string[], results: any[], jobs: any[], file: string;
const run = (args: string[], over = {}) => main(args, {
  home, print: (line: string) => { printed.push(line); }, pause: async () => {}, ask: async () => true,
  install: async (repo: any, skill: any) => { installs.push([repo.fullName, repo.sha, skill.name]); return "installed" as const; },
  fetch: (async (url: string, init: any) => {
    const path = new URL(url).pathname, body = JSON.parse(init.body);
    if (init.redirect !== "error") throw new Error("redirect");
    if (path.endsWith("/pair")) return body.code === "GOOD2345" ? Response.json({ key: "k", lang: "ro" }) : new Response("", { status: 403 });
    if (init.headers.authorization !== "Bearer k") return new Response("", { status: 401 });
    if (path.endsWith("/result")) { results.push(body); return new Response(null, { status: 204 }); }
    const next = jobs.shift();
    if (next === "down") throw new TypeError("fetch failed");
    return next === undefined ? new Response("", { status: 401 }) : Response.json({ job: next });
  }) as typeof fetch, ...over,
});
beforeEach(async () => { home = await mkdtemp(join(tmpdir(), "r2r-")); file = join(home, ".reel2repo", "connection.json"); installs = []; printed = []; results = []; jobs = []; });

test("conectare, instalare, rezultat, apoi cheia anulată e ștearsă", async () => {
  jobs = [null, "down", job];
  await run(["https://pc.example", "GOOD2345"]);
  assert.deepEqual(installs, [["owner/skill-a", SHA, "skill-a"]]);
  assert.deepEqual(results, [{ id: "j1", result: "installed" }]);
  assert.match(printed.join("\n"), /Conectat[\s\S]*owner\/skill-a/);
  assert.ok(!existsSync(file));
});
test("a doua pornire nu mai cere cod", async () => {
  jobs = [job];
  const stop = new AbortController();
  await run(["https://pc.example", "GOOD2345"], { signal: stop.signal, install: async () => { stop.abort(); return "installed"; } });
  assert.equal(JSON.parse(await readFile(file, "utf8")).key, "k");
  jobs = [{ ...job, id: "j2" }];
  await run([]);
  assert.equal(results.at(-1).id, "j2");
});
for (const [what, bad] of Object.entries({
  "nume": { skill: "--all" }, "repo cu opțiune": { repo: "-x/y" }, "cale locală": { repo: "../x" }, "trei segmente": { repo: "a/b/c" },
  "commit scurt": { sha: "main" }, "repo lipsă": { repo: undefined }, "punct": { repo: "a/.." },
})) test(`refuză o cerere periculoasă de la bot: ${what}`, async () => {
  jobs = [{ ...job, ...bad }];
  await run(["https://pc.example", "GOOD2345"]);
  assert.deepEqual([installs, results], [[], [{ id: "j1", result: "failed" }]]);
});
test("--ask: refuzul sau răspunsul târziu nu instalează", async () => {
  jobs = [job, { ...job, id: "j2", expiresIn: -1 }];
  let n = 0;
  await run(["https://pc.example", "GOOD2345", "--ask"], { ask: async () => n++ > 0 });
  assert.deepEqual([installs, results.map((r) => r.result)], [[], ["declined", "declined"]]);
});
test("aceeași cerere primită de două ori rulează o dată", async () => {
  jobs = [job, job];
  await run(["https://pc.example", "GOOD2345"]);
  assert.equal(installs.length, 1);
});
test("rezultatul pierdut e retrimis; eroarea de instalare nu oprește programul", async () => {
  jobs = [job];
  await run(["https://pc.example", "GOOD2345"], { install: async () => { throw new Error("no git"); } });
  assert.equal(results[0].result, "failed");
  assert.match(printed.join("\n"), /no git/);
});
test("doar HTTPS, cod greșit, fără conexiune salvată", async () => {
  await assert.rejects(run(["http://pc.example", "GOOD2345"]), /https/);
  await assert.rejects(run(["https://pc.example", "BAD"]), /cod|code/i);
  await assert.rejects(run([]), /conecteaz|connect/i);
  assert.ok(!existsSync(file));
});
test("oprirea nu așteaptă răspunsul botului", async () => {
  const stop = new AbortController();
  const slow = (async (url: string, init: any) => url.endsWith("/pair") ? Response.json({ key: "k", lang: "en" })
    : new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch;
  setTimeout(() => stop.abort(), 50);
  const start = Date.now();
  await run(["https://pc.example", "GOOD2345"], { fetch: slow, signal: stop.signal });
  assert.ok(Date.now() - start < 2_000);
});
