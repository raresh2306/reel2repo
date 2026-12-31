// Shared by the bot and by the program friends run. Plain JavaScript, because Node doesn't run TypeScript from node_modules.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify, stripVTControlCharacters } from "node:util";

/** @typedef {(file: string, args: string[], opts: { env: NodeJS.ProcessEnv, timeout: number, windowsHide: boolean }) => Promise<unknown>} Run */

const exec = promisify(execFile);
const SKILLS_CLI = join(dirname(createRequire(import.meta.url).resolve("skills/package.json")), "bin", "cli.mjs");
const SECRETS = ["IG_ACCESS_TOKEN", "META_APP_SECRET", "WEBHOOK_VERIFY_TOKEN", "GEMINI_API_KEY", "GITHUB_TOKEN"];

/**
 * Names the `skills` CLI installs unchanged. It rewrites others (`my--skill` becomes `my-skill`) and could
 * then replace a different skill, and it treats special characters as a glob.
 */
export const SKILL_NAME = /^(?=.{1,64}$)[a-z0-9_]+(?:[._-][a-z0-9_]+)*$/i;
export const REPO = /^[a-z\d][a-z\d-]{0,38}\/(?!\.{1,2}$)[\w.-]{1,100}$/i;
const COMMIT = /^[0-9a-f]{40}$/;

/**
 * Only a GitHub repo, a full commit and a plain skill name may reach the CLI or a command line.
 * @param {string} repo @param {string} sha @param {string} skill
 */
export function checkSource(repo, sha, skill) {
  if (!SKILL_NAME.test(skill)) throw new Error(`Refused skill name ${JSON.stringify(skill)}`);
  if (!REPO.test(repo) || !COMMIT.test(sha)) throw new Error("Refused repo or commit");
}

/** @param {Record<string, string | undefined>} env */
export function removeSecrets(env) {
  for (const key of SECRETS) delete env[key];
}

/** @param {string} home */
export const claudeRoot = (home) => process.env.CLAUDE_CONFIG_DIR?.trim() || join(home, ".claude");

/**
 * Installs one skill at the commit that was shown in the list. Never replaces an existing skill.
 * @param {{ fullName: string, sha: string }} repo
 * @param {{ name: string, path?: string }} skill
 * @param {{ codex: boolean, run?: Run, home?: string, claudeDir?: string }} options
 * @returns {Promise<"installed" | "exists">}
 */
export async function installSkill(repo, skill, { codex, run = exec, home = homedir(), claudeDir = claudeRoot(home) }) {
  checkSource(repo.fullName, repo.sha, skill.name);
  const targets = [claudeDir, ...(codex ? [join(home, ".agents")] : [])].map((dir) => join(dir, "skills", skill.name.toLowerCase()));
  if (targets.some((dir) => existsSync(dir))) return "exists";
  const agents = ["claude-code", ...(codex ? ["codex"] : [])].flatMap((agent) => ["-a", agent]);
  /** @type {NodeJS.ProcessEnv} */
  const env = { ...process.env, DISABLE_TELEMETRY: "1" };
  removeSecrets(env);
  try {
    // windowsHide also gives the child its own console, so Ctrl+C doesn't cut an install short.
    await run(process.execPath, [SKILLS_CLI, "add", `${repo.fullName}@${repo.sha}`, "--skill", skill.name, "-g", "--copy", "-y", ...agents],
      { env, timeout: 120_000, windowsHide: true });
  } catch (error) {
    const { message, stdout } = /** @type {Error & { stdout?: string }} */ (error);
    throw new Error(`${message}\n${stripVTControlCharacters(stdout ?? "").trim().slice(-1000)}`);
  }
  const missing = targets.filter((dir) => !existsSync(join(dir, "SKILL.md")));
  if (missing.length) throw new Error(`Skill not found after install: ${missing.join(", ")}`);
  return "installed";
}
