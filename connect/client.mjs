import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { checkSource, installSkill } from "./install.mjs";

/** @typedef {{ id: string, repo: string, sha: string, skill: string, expiresIn: number }} Job */
/** @typedef {"installed" | "exists" | "failed" | "declined"} Result */

const TEXTS = {
  ro: {
    connected: "Conectat. Lasă fereastra deschisă; skillurile cerute din Instagram se instalează aici. Ctrl+C oprește programul.",
    trust: "Cine administrează botul poate cere instalarea de skilluri pe acest PC, dar nu poate rula alte comenzi. Pornește cu --ask ca să aprobi fiecare instalare.",
    installing: "Instalez", results: { installed: "✓ Instalat", exists: "Există deja, nu l-am schimbat", failed: "✗ A eșuat", declined: "Nu l-am instalat" },
    ask: "Instalez? Scrie da: ", retry: "Nu mă pot conecta, reîncerc...", back: "Conectat din nou.",
    ended: "Legătura a fost oprită. Ca să revii, scrie-i botului: conectează",
  },
  en: {
    connected: "Connected. Keep this window open; skills you ask for on Instagram are installed here. Ctrl+C stops the program.",
    trust: "Whoever runs the bot can ask for skills to be installed on this PC, but can't run other commands. Start with --ask to approve each install.",
    installing: "Installing", results: { installed: "✓ Installed", exists: "Already here, left unchanged", failed: "✗ Failed", declined: "Not installed" },
    ask: "Install? Type yes: ", retry: "Can't connect, retrying...", back: "Connected again.",
    ended: "The connection was ended. To come back, send the bot: connect",
  },
};

/** @param {string} question */
async function askInTerminal(question) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const stopped = new AbortController();
  terminal.on("SIGINT", () => {
    stopped.abort();
    process.emit("SIGINT");
  });
  try {
    return /^(da|d|yes|y)$/i.test((await terminal.question(question, { signal: stopped.signal })).trim());
  } catch {
    return false;
  } finally {
    terminal.close();
  }
}

/** @param {string} text */
function checkUrl(text) {
  const url = URL.canParse(text) ? new URL(text) : null;
  const local = url?.protocol === "http:" && url.hostname === "127.0.0.1";
  if (!url || (url.protocol !== "https:" && !local)) throw new Error("The bot's address must start with https://");
  return url.origin;
}

/**
 * Usage: <address> <code> [--ask] the first time, then just [--ask].
 * @param {string[]} args
 * @param {{ home?: string, signal?: AbortSignal, fetch?: typeof fetch, install?: typeof installSkill,
 *   print?: (line: string) => void, ask?: (question: string) => Promise<boolean>, pause?: (ms: number) => Promise<unknown> }} [deps]
 */
export async function main(args, { home = homedir(), signal, fetch: request = fetch, install = installSkill,
  print = console.log, ask = askInTerminal, pause = sleep } = {}) {
  const dir = join(home, ".reel2repo");
  const file = join(dir, "connection.json");
  const [address, code] = args.filter((arg) => arg !== "--ask");
  /** @type {{ url: string, key: string, lang: string }} */
  let link;

  /** @param {string} url @param {string} path @param {unknown} body @param {string} [key] @param {AbortSignal} [stop] */
  const post = (url, path, body, key, stop) => request(`${url}/connect/${path}`, {
    method: "POST", body: JSON.stringify(body), redirect: "error", signal: AbortSignal.any([AbortSignal.timeout(40_000), ...(stop ? [stop] : [])]),
    headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
  });

  if (address && code) {
    const url = checkUrl(address);
    const res = await post(url, "pair", { code });
    if (!res.ok) throw new Error("Codul nu e bun sau a expirat. Cere altul botului: conectează\nThe code is wrong or expired. Ask the bot for a new one: connect");
    link = { url, .../** @type {{ key: string, lang: string }} */ (await res.json()) };
    await mkdir(dir, { recursive: true });
    await writeFile(file, JSON.stringify(link), { mode: 0o600 });
  } else {
    try {
      link = JSON.parse(await readFile(file, "utf8"));
      checkUrl(link.url);
    } catch {
      throw new Error("Nicio conexiune salvată. Scrie-i botului: conectează\nNo saved connection. Send the bot: connect");
    }
  }

  const t = link.lang === "en" ? TEXTS.en : TEXTS.ro;
  print(t.connected);
  if (!args.includes("--ask")) print(t.trust);

  /** @type {Map<string, Result>} */
  const done = new Map();
  /** @param {Job} job @returns {Promise<Result>} */
  const handle = async (job) => {
    const received = Date.now();
    try {
      // The bot's word is not enough: everything is checked again before it is shown or used.
      checkSource(job.repo, job.sha, job.skill);
      print(`${new Date().toLocaleTimeString()}  ${t.installing} ${job.skill}: https://github.com/${job.repo}/tree/${job.sha}`);
      if (args.includes("--ask") && !((await ask(t.ask)) && Date.now() - received < job.expiresIn)) return "declined";
      return await install({ fullName: job.repo, sha: job.sha }, { name: job.skill }, { codex: false });
    } catch (error) {
      print(error instanceof Error ? error.message : String(error));
      return "failed";
    }
  };

  let failures = 0;
  while (!signal?.aborted) {
    try {
      const res = await post(link.url, "next", {}, link.key, signal);
      if (res.status === 401) {
        await rm(file, { force: true });
        print(t.ended);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { job } = /** @type {{ job: Job | null }} */ (await res.json());
      if (failures) print(t.back);
      failures = 0;
      if (!job) continue;
      const result = done.get(job.id) ?? await handle(job);
      done.set(job.id, result);
      print(t.results[result]);
      for (let attempt = 1; attempt <= 5; attempt++) {
        const sent = await post(link.url, "result", { id: job.id, result }, link.key).catch(() => null);
        if (sent && sent.status < 500) break;
        await pause(2_000 * attempt);
      }
    } catch {
      if (signal?.aborted) return;
      if (failures++ === 0) print(t.retry);
      await pause(Math.min(5_000 * failures, 60_000));
    }
  }
}
