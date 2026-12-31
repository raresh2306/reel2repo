import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildChatUrl, copyCommand, installSkill, savePrompt, type Run } from "../src/actions.ts";
import { repo, SHA } from "./helpers.ts";

const skill = { name: "skill-a", path: "skills/a" };
let home = "";
let calls: { file: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
const put = async (dir: string, name: string) => {
  await mkdir(join(home, dir, "skills", name), { recursive: true });
  await writeFile(join(home, dir, "skills", name, "SKILL.md"), "x");
};
const run: Run = async (file, args, opts) => {
  calls.push({ file, args, env: opts.env });
  await put(".claude", "skill-a");
  if (args.includes("codex")) await put(".agents", "skill-a");
};
beforeEach(async () => { home = await mkdtemp(join(tmpdir(), "r2r-")); calls = []; });

test("instalează exact commitul verificat", async () => {
  assert.equal(await installSkill(repo(), skill, { codex: false, run, home }), "installed");
  assert.equal(calls[0]!.file, process.execPath);
  assert.deepEqual(calls[0]!.args.slice(1), ["add", `owner/skill-a@${SHA}`, "--skill", "skill-a", "-g", "--copy", "-y", "-a", "claude-code"]);
});
test("codex opțional", async () => {
  await installSkill(repo(), skill, { codex: true, run, home });
  assert.deepEqual(calls[0]!.args.slice(-4), ["-a", "claude-code", "-a", "codex"]);
});
for (const name of ["*", "--all", "x; calc", "@(a|b)", "../x", "", "a b", "my--skill", "my-skill-", "my-skill.", ".hidden"])
  test(`refuză numele ${JSON.stringify(name)}`, async () => {
    await assert.rejects(installSkill(repo(), { name, path: "x" }, { codex: false, run, home }), /name/);
    assert.equal(calls.length, 0);
  });
test("nu suprascrie un skill existent", async () => {
  await put(".claude", "skill-a");
  assert.equal(await installSkill(repo(), skill, { codex: false, run, home }), "exists");
  assert.equal(calls.length, 0);
});
test("respectă CLAUDE_CONFIG_DIR", async () => {
  await put("custom", "skill-a");
  assert.equal(await installSkill(repo(), skill, { codex: false, run, home, claudeDir: join(home, "custom") }), "exists");
});
test("eroarea include motivul scris de CLI", () => {
  const fail: Run = async () => { throw Object.assign(new Error("Command failed"), { stdout: "\u001b[31mNo matching skills\u001b[0m" }); };
  return assert.rejects(installSkill(repo(), skill, { codex: false, run: fail, home }), /Command failed[\s\S]*No matching skills/);
});
test("cod de ieșire bun, dar fără fișiere: eroare", () =>
  assert.rejects(installSkill(repo(), skill, { codex: false, run: async () => {}, home }), /not found after/));
test("subprocesul nu primește cheile botului", async () => {
  const keys = ["IG_ACCESS_TOKEN", "META_APP_SECRET", "WEBHOOK_VERIFY_TOKEN", "GEMINI_API_KEY", "GITHUB_TOKEN"];
  for (const k of keys) process.env[k] = "secret";
  await installSkill(repo(), skill, { codex: false, run, home });
  for (const k of keys) { assert.equal(calls[0]!.env[k], undefined); delete process.env[k]; }
});
test("linkul de chat: limită, folder, commit", () => {
  const url = new URL(buildChatUrl({ label: "1", repo: repo("o/r", { description: "ă".repeat(9000) }), evidence: "ș&\"".repeat(3000), guess: false }, "C:\\work dir", "ro"));
  assert.equal(url.protocol, "claude-cli:");
  assert.equal(url.searchParams.get("cwd"), "C:\\work dir");
  const q = url.searchParams.get("q")!;
  assert.ok(url.href.length <= 2000 && q.includes(SHA) && q.includes("github.com/o/r"));
});
const prompt = { label: "1", name: "my-prompt", title: 'Pro"mpt\n---', url: "https://docs.google.com/document/d/x", text: "Do it !`calc` $ARGUMENTS" };
test("promptul salvat rulează doar la cerere, iar textul străin nu ajunge în SKILL.md", async () => {
  assert.equal(await savePrompt(prompt, { claudeDir: home }), "saved");
  const dir = join(home, "skills", "my-prompt");
  const skill = await readFile(join(dir, "SKILL.md"), "utf8");
  assert.match(skill, /^---\nname: my-prompt\ndescription: .*\ndisable-model-invocation: true\n---\n/);
  assert.doesNotMatch(skill, /!`|\$ARGUMENTS/);
  assert.equal(await readFile(join(dir, "prompt.md"), "utf8"), prompt.text + "\n");
});
test("promptul nu suprascrie un skill și nu iese din folder", async () => {
  await mkdir(join(home, "skills", "my-prompt"), { recursive: true });
  assert.equal(await savePrompt(prompt, { claudeDir: home }), "exists");
  await assert.rejects(savePrompt({ ...prompt, name: "../x" }, { claudeDir: home }), /name/);
});
test("comanda de copiat: versiunea exactă, fără nume periculoase", () => {
  assert.equal(copyCommand(repo(), [skill]), `npx skills@1.13.1 add owner/skill-a@${SHA} --skill skill-a -g -a claude-code`);
  assert.throws(() => copyCommand(repo(), [skill, { name: "x; calc", path: "x" }]));
  assert.throws(() => copyCommand(repo("o/r&calc"), [skill]));
});
