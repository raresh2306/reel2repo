import { looksLikeCommand, parseCommand } from "./commands.ts";
import { findLinks, type Doc } from "./docs.ts";
import { commentKeyword, findGitHubRepos, hasOtherLink } from "./links.ts";
import { formatDetails, formatList, formatPrompts, texts, toEntries } from "./messages.ts";
import type { StateStore } from "./state.ts";
import type { Candidate, Command, ExtractedItem, Extraction, InboundMessage, Lang, ListEntry, Prompt, RepoInfo, SkillRef } from "./types.ts";

export type BotDeps = {
  store: StateStore;
  lang: Lang;
  /** Shown after an install, for example "Claude Code". */
  agents: string;
  now: () => Date;
  log: (message: string) => void;
  /** The one-time code that pairs the owner, or null when no code is active. */
  pairingCode: (attempt: string) => string | null;
  /** Resolves with the time Meta accepted the message. */
  send: (to: string, text: string) => Promise<number>;
  /** Null when no AI key is configured. */
  analyzeText: ((text: string) => Promise<Extraction>) | null;
  resolve: (items: ExtractedItem[]) => Promise<Candidate[]>;
  suggest: (query: string) => Promise<Candidate | null>;
  install: (repo: RepoInfo, skill: SkillRef) => Promise<"installed" | "exists">;
  readDoc: (url: string) => Promise<Doc | "private" | null>;
  save: (prompt: Prompt) => Promise<"saved" | "exists">;
  chat: (entry: ListEntry) => Promise<boolean>;
};

const MAX_LINKS = 10;
const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

export class Bot {
  #deps: BotDeps;
  #draining: Promise<void> | null = null;
  #recovered = false;
  #stopping = false;

  constructor(deps: BotDeps) {
    this.#deps = deps;
  }

  /** Stores new messages from the owner. Everything else is dropped. */
  async receive(messages: InboundMessage[]): Promise<void> {
    const { store, pairingCode, send, lang, log } = this.#deps;
    const { senderId } = await store.load();
    if (!senderId) {
      const match = messages.find((m) => /^\d{6}$/.test(m.text.trim()) && m.text.trim() === pairingCode(m.text.trim()));
      if (!match) return;
      await store.update((s) => { s.senderId = match.fromId; s.seenIds.push(match.id); });
      log("Paired. The bot now answers only this account.");
      await send(match.fromId, texts[lang].paired).catch((error) => log(`Could not send the pairing reply: ${reason(error)}`));
      return;
    }
    await store.update((s) => {
      for (const m of messages) {
        if (m.fromId !== s.senderId || s.seenIds.includes(m.id)) continue;
        s.seenIds.push(m.id);
        s.queue.push(m);
      }
    });
  }

  /** After a restart: an interrupted command is reported, never repeated. Reading a post again is harmless. */
  async #recover(): Promise<void> {
    const { store, lang, send, log } = this.#deps;
    const { inFlight, senderId } = await store.load();
    if (!inFlight) return;
    const command = inFlight.share ? null : parseCommand(inFlight.text);
    await store.update((s) => {
      s.inFlight = null;
      if (!command) s.queue.unshift(inFlight);
    });
    if (command && senderId) {
      await send(senderId, texts[lang].interrupted(inFlight.text.trim())).catch((error) => log(`Could not report the interrupted command: ${reason(error)}`));
    }
  }

  /** Handles queued messages one at a time. Safe to call while already running. */
  async drain(): Promise<void> {
    while (this.#draining) await this.#draining.catch(() => {});
    this.#draining = this.#work().finally(() => { this.#draining = null; });
    return this.#draining;
  }

  /** Finishes the current message and leaves the rest of the queue for the next start. */
  async stop(): Promise<void> {
    this.#stopping = true;
    await this.#draining?.catch(() => {});
  }

  async #work(): Promise<void> {
    const { store, send, lang, log } = this.#deps;
    // Before anything else, because taking the next message replaces the interrupted one.
    if (!this.#recovered) await this.#recover();
    this.#recovered = true;
    while (!this.#stopping) {
      const { inFlight: message } = await store.update((s) => { s.inFlight = s.queue.shift() ?? null; });
      if (!message) return;
      try {
        await this.#handle(message);
      } catch (error) {
        log(`Could not handle a message: ${reason(error)}`);
        await send(message.fromId, texts[lang].failed).catch((e) => log(`Could not send the error reply: ${reason(e)}`));
      }
      await store.update((s) => { s.inFlight = null; });
    }
  }

  async #handle(message: InboundMessage): Promise<void> {
    const { store, send, lang } = this.#deps;
    const { fromId, share } = message;
    const text = message.text.trim();
    if (share) return this.#analyze(fromId, share.caption);
    const command = parseCommand(text);
    if (command) return this.#command(message, command);
    if (findGitHubRepos(text).length) return this.#analyze(fromId, text);
    if (hasOtherLink(text)) return this.#document(fromId, text);
    if (text && !looksLikeCommand(text) && (await store.load()).awaitingText) return this.#analyze(fromId, text);
    await send(fromId, texts[lang].help);
  }

  /** A link the owner pasted, usually the one a creator sends after a comment. */
  async #document(to: string, text: string): Promise<void> {
    const { store, send, lang, readDoc, log } = this.#deps;
    const t = texts[lang];
    const results = await Promise.all(findLinks(text).map((url) => readDoc(url).catch((error) => {
      log(`Could not open a link: ${reason(error)}`);
      return "failed" as const;
    })));
    const docs = results.filter((result) => result !== null && typeof result === "object");
    if (!docs.length) {
      return void (await send(to, results.includes("private") ? t.docPrivate : results.includes("failed") ? t.failed : t.onlyGitHub));
    }
    const links = docs.map((doc) => doc.links).filter(Boolean).join("\n");
    if (links) return this.#analyze(to, links);

    await store.update((s) => { s.list = null; });
    const unique = [...new Map(docs.map((doc) => [doc.url, doc])).values()];
    const prompts = unique.map(({ name, title, url, text }, i): Prompt => ({ label: `${i + 1}`, name, title, url, text }));
    const sentAt = await send(to, formatPrompts(prompts, lang));
    await store.update((s) => {
      s.list = { sentAt, entries: [], prompts };
      s.awaitingText = false;
    });
  }

  async #analyze(to: string, caption: string | null): Promise<void> {
    const { store, send, lang, now, analyzeText, resolve, suggest } = this.#deps;
    const t = texts[lang];
    // A new post replaces the old list even when nothing is found, so "install 1" can't hit a repo from an earlier post.
    await store.update((s) => { s.list = null; s.awaitingText = true; });
    if (!caption) return void (await send(to, t.noCaption));

    const keyword = commentKeyword(caption);
    const allLinks = findGitHubRepos(caption);
    const links = allLinks.slice(0, MAX_LINKS);
    let candidates: Candidate[] = [];
    if (links.length) {
      candidates = await resolve(links);
    } else if (analyzeText) {
      const { items, searchQuery } = await analyzeText(caption);
      if (items.length) candidates = await resolve(items);
      const guess = !items.length && searchQuery ? await suggest(searchQuery) : null;
      if (guess) candidates = [guess];
    } else {
      return void (await send(to, keyword ? `${t.needsAi}\n\n${t.commentKeyword(keyword)}` : t.needsAi));
    }

    const entries = toEntries(candidates);
    const certain = entries.some((e) => !e.guess);
    const blocks = candidates.length ? [formatList(candidates, lang, now())] : [];
    if (allLinks.length > links.length) blocks.push(t.skipped(allLinks.length - links.length));
    const failed = candidates.some((c) => c.status === "failed");
    if (!certain && (keyword || !failed)) blocks.push(keyword ? t.commentKeyword(keyword) : t.nothingFound);
    const sentAt = await send(to, blocks.join("\n\n"));
    await store.update((s) => {
      s.list = entries.length ? { sentAt, entries } : null;
      s.awaitingText = !certain;
    });
  }

  async #command(message: InboundMessage, command: Command): Promise<void> {
    const { store, send, lang, chat, save, log } = this.#deps;
    const t = texts[lang];
    const reply = async (text: string) => void (await send(message.fromId, text));
    if (command.kind === "help") return reply(t.help);

    const { list } = await store.load();
    if (!list) return reply(t.noList);
    if (message.createdAt < list.sentAt) return reply(t.oldList);

    if (command.kind === "install" || command.kind === "confirm") {
      const labels = command.kind === "install" ? command.labels : [command.label];
      const results: string[] = [];
      for (const label of labels) results.push(await this.#install(list.entries, label, command.kind === "confirm"));
      return reply(results.join("\n\n"));
    }
    if (command.kind === "save") {
      const prompt = list.prompts?.find((p) => p.label === command.label);
      if (!prompt) return reply(t.unknownLabel(command.label));
      try {
        return reply((await save(prompt)) === "exists" ? t.alreadyInstalled(prompt.name) : t.saved(prompt.name));
      } catch (error) {
        log(`Could not save ${JSON.stringify(prompt.name)}: ${reason(error)}`);
        return reply(t.installFailed(prompt.name));
      }
    }
    const entry = list.entries.find((e) => e.label === command.label.split(".")[0]);
    if (!entry) return reply(t.unknownLabel(command.label));
    if (command.kind === "details") return reply(formatDetails(entry, lang));
    return reply((await chat(entry)) ? t.chatOpened(entry.repo.fullName) : t.chatMissing);
  }

  async #install(entries: ListEntry[], label: string, confirmed: boolean): Promise<string> {
    const { lang, agents, install, log } = this.#deps;
    const t = texts[lang];
    const [base, index] = label.split(".");
    const entry = entries.find((e) => e.label === base);
    if (!entry) return t.unknownLabel(label);
    const { repo } = entry;
    if (entry.guess && !confirmed) return t.confirmGuess(base!, repo.fullName);
    if (!repo.skills.length) return t.noSkill(base!, repo.fullName);
    if (!index && repo.skills.length > 1) {
      return `${t.chooseSkill(base!, repo.fullName, entry.guess)}\n${repo.skills.map((s, i) => `${base}.${i + 1} ${s.name}`).join("\n")}`;
    }
    const skill = repo.skills[index ? Number(index) - 1 : 0];
    if (!skill) return t.unknownLabel(label);
    try {
      const result = await install(repo, skill);
      return result === "exists" ? t.alreadyInstalled(skill.name) : t.installed(skill.name, repo.sha.slice(0, 7), agents);
    } catch (error) {
      log(`Install of ${JSON.stringify(skill.name)} failed: ${reason(error)}`);
      return t.installFailed(skill.name);
    }
  }
}
