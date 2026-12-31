import { GoogleGenAI } from "@google/genai";
import { installSkill, openChat, savePrompt } from "./actions.ts";
import { Bot } from "./bot.ts";
import { loadConfig, removeSecrets } from "./config.ts";
import { Connect, connectRoutes } from "./connect.ts";
import { readDoc } from "./docs.ts";
import { Extractor } from "./extract.ts";
import { startFunnel } from "./funnel.ts";
import { GitHubResolver } from "./github.ts";
import { InstagramClient, parseWebhook } from "./instagram.ts";
import { Pairing } from "./pairing.ts";
import { createWebhookServer } from "./server.ts";
import { StateStore } from "./state.ts";

const log = (message: string) => console.log(`${new Date().toLocaleString()}  ${message}`);

async function main() {
  const config = loadConfig(process.env);
  removeSecrets(process.env);
  const store = new StateStore(config.dataDir);
  const { senderId } = await store.load();
  const instagram = new InstagramClient(config.igToken);
  const username = await instagram.connect();
  const github = new GitHubResolver(config.githubToken);
  const extractor = config.geminiKey ? new Extractor(new GoogleGenAI({ apiKey: config.geminiKey }), config.geminiModel) : null;
  const pairing = senderId ? null : new Pairing((code) => log(`To pair, send this code to @${username} from your own account: ${code}`));

  let publicUrl = config.publicUrl;
  const connect = new Connect({
    store, now: Date.now,
    report: (friendId, skill, result) => bot.pcResult(friendId, skill, result),
    paired: (friendId) => bot.pcPaired(friendId),
  });
  const bot: Bot = new Bot({
    store, log, lang: config.lang,
    agents: config.installCodex ? "Claude Code + Codex" : "Claude Code",
    now: () => new Date(),
    pairingCode: (attempt) => pairing?.check(attempt) ?? null,
    send: (to, text) => instagram.send(to, text),
    analyzeText: extractor ? (text) => extractor.fromText(text) : null,
    resolve: (items) => github.resolve(items),
    find: (name) => github.find(name),
    suggest: (query) => github.suggest(query),
    install: (repo, skill) => installSkill(repo, skill, { codex: config.installCodex }),
    readDoc: (url) => readDoc(url),
    save: (prompt) => savePrompt(prompt),
    chat: (entry) => openChat(entry, config.workspaceDir, config.lang),
    connect, connectUrl: () => publicUrl,
  });
  const drain = () => void bot.drain().catch((error) => {
    log(`Could not process the queue, retrying: ${error.message}`);
    setTimeout(drain, 5_000);
  });

  const server = createWebhookServer({
    appSecret: config.appSecret, verifyToken: config.verifyToken,
    onEvent: async (event) => {
      await bot.receive(parseWebhook(event, instagram.accountId));
      drain();
    },
    connect: connectRoutes(connect, config.lang),
  });
  // The port also keeps a second copy of the bot from starting on the same state.
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.port, "127.0.0.1", resolve);
  });
  drain();
  setInterval(() => void bot.cleanup().catch((error) => log(`Could not clean up: ${error.message}`)), 3_600_000).unref();
  setInterval(() => void connect.expire().catch((error) => log(`Could not check installs: ${error.message}`)), 60_000).unref();

  const funnel = config.funnel ? await startFunnel(config.port, log) : null;
  if (funnel) publicUrl = new URL(funnel.url).origin;
  log(`@${username} is running. Webhook: ${funnel?.url ?? `your public address -> 127.0.0.1:${config.port}/webhook`}`);
  if (!extractor) log("GEMINI_API_KEY is not set, so only GitHub links are recognised.");

  const stop = () => {
    log("Stopping after the current message.");
    // The port stays taken until the work is done, so a restart can't pick up the same message.
    void bot.stop().finally(() => {
      funnel?.stop();
      process.exit(0);
    });
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, stop);
}

main().catch((error: NodeJS.ErrnoException) => {
  console.error(error.code === "EADDRINUSE" ? "The port is in use. Is the bot already running?" : `Could not start: ${error.message}`);
  process.exit(1);
});
