import { homedir } from "node:os";
import { join, resolve } from "node:path";
import type { Lang } from "./types.ts";

export type Config = {
  igToken: string;
  appSecret: string;
  verifyToken: string;
  geminiKey: string | null;
  geminiModel: string;
  githubToken: string | null;
  lang: Lang;
  installCodex: boolean;
  port: number;
  funnel: boolean;
  workspaceDir: string;
  dataDir: string;
};

const SECRETS = ["IG_ACCESS_TOKEN", "META_APP_SECRET", "WEBHOOK_VERIFY_TOKEN", "GEMINI_API_KEY", "GITHUB_TOKEN"];

/** Call after loadConfig, so no child process inherits the bot's keys. */
export function removeSecrets(env: Record<string, string | undefined>): void {
  for (const key of SECRETS) delete env[key];
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const optional = (key: string) => env[key]?.trim() || null;
  const required = (key: string) => {
    const value = optional(key);
    if (!value) throw new Error(`${key} is missing from .env`);
    return value;
  };
  const flag = (key: string, fallback: boolean) => {
    const value = optional(key);
    if (value !== null && value !== "true" && value !== "false") throw new Error(`${key} must be true or false`);
    return value === null ? fallback : value === "true";
  };
  const lang = optional("BOT_LANG") ?? "ro";
  if (lang !== "ro" && lang !== "en") throw new Error("BOT_LANG must be ro or en");
  const port = Number(optional("PORT") ?? 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be a number between 1 and 65535");
  return {
    igToken: required("IG_ACCESS_TOKEN"),
    appSecret: required("META_APP_SECRET"),
    verifyToken: required("WEBHOOK_VERIFY_TOKEN"),
    geminiKey: optional("GEMINI_API_KEY"),
    geminiModel: optional("GEMINI_MODEL") ?? "gemini-3.5-flash-lite",
    githubToken: optional("GITHUB_TOKEN"),
    lang,
    installCodex: flag("INSTALL_CODEX", false),
    port,
    funnel: flag("TAILSCALE_FUNNEL", true),
    workspaceDir: resolve(optional("WORKSPACE_DIR") ?? join(homedir(), "reel2repo-workspace")),
    dataDir: resolve(optional("DATA_DIR") ?? "data"),
  };
}
