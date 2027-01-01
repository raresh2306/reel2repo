import { copyCommand } from "./actions.ts";
import { looksLikeCommand, parseCommand, searchedName } from "./commands.ts";
import type { Connect, PcResult } from "./connect.ts";
import { findLinks, type Doc } from "./docs.ts";
import { commentKeyword, findGitHubRepos, hasOtherLink } from "./links.ts";
import { formatDetails, formatFriends, formatList, formatPrompts, INVITE_ONLY, texts, toEntries } from "./messages.ts";
import { inviteCode } from "./pairing.ts";
import { seenKey, type Chat, type State, type StateStore } from "./state.ts";
import type { Candidate, Command, ExtractedItem, Extraction, Friend, InboundMessage, Lang, ListEntry, Prompt, RepoInfo, SkillRef } from "./types.ts";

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
  /** Skills and repos with exactly this name. */
  find: (name: string) => Promise<Candidate[]>;
  suggest: (query: string) => Promise<Candidate | null>;
  install: (repo: RepoInfo, skill: SkillRef) => Promise<"installed" | "exists">;
  readDoc: (url: string) => Promise<Doc | "private" | null>;
  save: (prompt: Prompt) => Promise<"saved" | "exists">;
  chat: (entry: ListEntry) => Promise<boolean>;
  /** Friends' computers, and the public address they call. */
  connect?: Connect;
  connectUrl?: () => string | null;
  /** Milliseconds without an answer before the bot says it is still searching. */
  slowAfter?: number;
};

/** The message being handled: who waits for it, and how long each service took. */
type Current = { fromId: string; spent: Map<string, number>; timer?: NodeJS.Timeout; notice?: Promise<void> };

const MAX_LINKS = 10;
/** Longer texts are sentences, so the AI looks for names in them first. */
const MAX_NAME = 60;
const MAX_NAMES = 3;
const MAX_FRIENDS = 10;
const MAX_WAITING = 5;
const POSTS_PER_FRIEND = 15;
const POSTS_ALL_FRIENDS = 40;
const REPLIES_TO_STRANGERS = 100;
const DAY = 24 * 3_600_000;
const SLOW_AFTER = 6_000;
const NEW_CHAT: Chat = { list: null };
const dayOf = (date: Date) => `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;

/** Removes everything kept about a friend. */
function forget(state: State, id: string): void {
  state.friends = state.friends.filter((f) => f.id !== id);
  state.queue = state.queue.filter((m) => m.fromId !== id);
  state.codes = state.codes.filter((c) => c.friendId !== id);
  state.jobs = state.jobs.filter((j) => j.friendId !== id);
  delete state.chats[id];
}

const seconds = (ms: number) => `${(Math.max(ms, 0) / 1000).toFixed(1)} s`;

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

export class Bot {
  #given: BotDeps;
  #draining: Promise<void> | null = null;
  #recovered = false;
  #stopping = false;
  #lastIgnored = -Infinity;
  #current: Current | null = null;

  constructor(deps: BotDeps) {
    this.#given = deps;
  }

  /** What the bot was given, with the slow parts timed. */
  get #deps(): BotDeps {
    const deps = this.#given;
    const timed = <A extends unknown[], R>(name: string, call: (...args: A) => Promise<R>) => (...args: A) => this.#time(name, () => call(...args));
    return {
      ...deps,
      analyzeText: deps.analyzeText && timed("Gemini", deps.analyzeText),
      resolve: timed("GitHub", deps.resolve),
      find: timed("GitHub", deps.find),
      suggest: timed("GitHub", deps.suggest),
      readDoc: timed("links", deps.readDoc),
      install: timed("install", deps.install),
      send: async (to, text) => {
        const current = this.#current;
        if (to !== current?.fromId) return deps.send(to, text);
        // The answer is ready. A "still searching" message already on its way arrives first.
        clearTimeout(current.timer);
        await current.notice;
        return this.#time("Instagram", () => deps.send(to, text));
      },
    };
  }

  async #time<R>(name: string, call: () => Promise<R>): Promise<R> {
    const spent = this.#current?.spent;
    const start = performance.now();
    try {
      return await call();
    } finally {
      spent?.set(name, (spent.get(name) ?? 0) + performance.now() - start);
    }
  }

  /** Searching can take long when the AI is busy, so the person hears that the message arrived. */
  #announceWait(friend: boolean): void {
    const current = this.#current;
    if (!current) return;
    const { lang, slowAfter = SLOW_AFTER } = this.#deps;
    current.timer = setTimeout(() => {
      current.notice = this.#given.send(current.fromId, texts[lang].working)
        .then(() => {}, (error) => this.#logError("Could not say that the search takes longer", error, friend));
    }, slowAfter);
  }

  /** Stores new messages from the owner and invited friends. Anyone else gets one automatic reply, and their message is dropped. */
  async receive(messages: InboundMessage[]): Promise<void> {
    const { store, pairingCode, send, lang, log, now } = this.#deps;
    const { senderId } = await store.load();
    if (!senderId) {
      const match = messages.find((m) => /^\d{6}$/.test(m.text.trim()) && m.text.trim() === pairingCode(m.text.trim()));
      if (!match) return;
      await store.update((s) => { s.senderId = match.fromId; s.seenIds.push(seenKey(match.id)); });
      log("Paired. The bot now answers only this account.");
      await send(match.fromId, texts[lang].paired).catch((error) => log(`Could not send the pairing reply: ${reason(error)}`));
      return;
    }
    const joined: string[] = [];
    const strangers: string[] = [];
    const day = dayOf(now());
    let ignored = false;
    await store.update((s) => {
      for (const m of messages) {
        const key = seenKey(m.id);
        if (s.seenIds.includes(key)) continue;
        const friend = s.friends.some((f) => f.id === m.fromId);
        if (m.fromId !== s.senderId && !friend) {
          const code = m.text.trim().toUpperCase();
          const invite = s.invites.find((i) => i.code === code && i.expires >= now().getTime());
          if (!invite) {
            ignored = true;
            if (s.strangers.day !== day) Object.assign(s.strangers, { day, count: 0 });
            const account = seenKey(m.fromId);
            if (s.strangers.count < REPLIES_TO_STRANGERS && !s.strangers.told.includes(account)) {
              // Saved before sending, so nobody gets it twice.
              s.strangers.count++;
              s.strangers.told.push(account);
              strangers.push(m.fromId);
            }
            continue;
          }
          s.invites = s.invites.filter((i) => i !== invite);
          s.friends.push({ id: m.fromId, number: s.nextFriend++, name: invite.name, day: "", count: 0, told: false });
          joined.push(m.fromId);
        } else if (!friend || s.queue.filter((q) => q.fromId === m.fromId).length < MAX_WAITING) {
          s.queue.push({ ...m, receivedAt: now().getTime() });
        }
        s.seenIds.push(key);
      }
    });
    // At most one line a minute, so strangers can't fill the log.
    if (ignored && now().getTime() - this.#lastIgnored >= 60_000) {
      this.#lastIgnored = now().getTime();
      log("Ignored a message from another account.");
    }
    for (const id of strangers) {
      await send(id, INVITE_ONLY).catch((error) => log(`Could not answer an uninvited account (${error instanceof Error ? error.name : "error"}).`));
    }
    for (const id of joined) {
      log("A friend joined.");
      await send(id, texts[lang].welcome).catch((error) => this.#logError("Could not send the welcome message", error, true));
    }
  }

  /** Deletes lists older than a day and expired invites. */
  async cleanup(): Promise<void> {
    const { store, now } = this.#deps;
    const time = now().getTime();
    await store.update((s) => {
      for (const chat of Object.values(s.chats)) if (chat.list && time - chat.list.sentAt > DAY) chat.list = null;
      s.invites = s.invites.filter((i) => i.expires >= time);
    });
  }

  /** Errors can quote links or names, so for friends only their type is logged. */
  #logError(what: string, error: unknown, friend: boolean): void {
    this.#deps.log(friend ? `${what} for a friend (${error instanceof Error ? error.name : "error"}).` : `${what}: ${reason(error)}`);
  }

  async #setChat(id: string, change: Partial<Chat>): Promise<void> {
    await this.#deps.store.update((s) => { s.chats[id] = { ...NEW_CHAT, ...s.chats[id], ...change }; });
  }

  /** Counts a friend's post against today's limits. Says once a day when there are none left. */
  async #allow(id: string): Promise<boolean> {
    const { store, send, lang, now } = this.#deps;
    const day = dayOf(now());
    let allowed = false;
    let tell = false;
    await store.update((s) => {
      const friend = s.friends.find((f) => f.id === id);
      if (!friend) return;
      if (friend.day !== day) Object.assign(friend, { day, count: 0, told: false });
      if (s.usage.day !== day) s.usage = { day, count: 0 };
      allowed = friend.count < POSTS_PER_FRIEND && s.usage.count < POSTS_ALL_FRIENDS;
      if (allowed) {
        friend.count++;
        s.usage.count++;
      } else {
        tell = !friend.told;
        friend.told = true;
      }
    });
    if (tell) await send(id, texts[lang].limit);
    return allowed;
  }

  /** After a restart: an interrupted command from the owner is reported, never repeated. The rest changes nothing on this PC and can run again. */
  async #recover(): Promise<void> {
    const { store, lang, send, log } = this.#deps;
    const { inFlight, senderId } = await store.load();
    if (!inFlight) return;
    const command = inFlight.fromId !== senderId || inFlight.share ? null : parseCommand(inFlight.text);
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
      await this.cleanup();
      const { inFlight: message, senderId } = await store.update((s) => {
        const owner = s.queue.findIndex((m) => m.fromId === s.senderId);
        s.inFlight = s.queue.splice(Math.max(owner, 0), 1)[0] ?? null;
      });
      if (!message) return;
      const current: Current = { fromId: message.fromId, spent: new Map() };
      this.#current = current;
      const { createdAt, receivedAt } = message;
      if (createdAt && receivedAt) current.spent.set("delivery", receivedAt - createdAt);
      if (receivedAt) current.spent.set("queue", this.#deps.now().getTime() - receivedAt);
      const start = performance.now();
      try {
        await this.#handle(message);
      } catch (error) {
        const friend = message.fromId !== senderId;
        this.#logError("Could not handle a message", error, friend);
        await send(message.fromId, texts[lang].failed).catch((e) => this.#logError("Could not send the error reply", e, friend));
      }
      clearTimeout(current.timer);
      this.#current = null;
      // Only durations, so the log says nothing about the message.
      log(`Answered in ${seconds(performance.now() - start)} (${[...current.spent].map(([name, ms]) => `${name} ${seconds(ms)}`).join(", ")}).`);
      await store.update((s) => { s.inFlight = null; });
    }
  }

  async #handle(message: InboundMessage): Promise<void> {
    const { store, send, lang } = this.#deps;
    const { fromId, share } = message;
    const t = texts[lang];
    const text = message.text.trim();
    const state = await store.load();
    const friend = fromId === state.senderId ? null : state.friends.find((f) => f.id === fromId);
    // Removed while the message was waiting.
    if (friend === undefined) return;

    const command = share ? null : parseCommand(text);
    if (command) return friend ? this.#friendCommand(message, command) : this.#command(message, command);
    const isDocument = !share && hasOtherLink(text);
    const isPost = share || findGitHubRepos(text).length > 0;
    const name = isDocument || isPost || looksLikeCommand(text) ? "" : searchedName(text);
    if (!isDocument && !isPost && !name) return void (await send(fromId, friend ? t.helpFriend : t.help));

    // A post without a caption costs nothing, so it doesn't count.
    if (friend && share?.caption !== null && !(await this.#allow(fromId))) return;
    this.#announceWait(friend !== null);
    if (isDocument) return this.#document(fromId, text, friend);
    if (name) return this.#search(fromId, name, friend);
    return this.#analyze(fromId, share ? share.caption : text, friend);
  }

  /** A pasted link, usually the one a creator sends after a comment. */
  async #document(to: string, text: string, friend: Friend | null): Promise<void> {
    const { send, lang, readDoc } = this.#deps;
    const t = texts[lang];
    const results = await Promise.all(findLinks(text).map((url) => readDoc(url).catch((error) => {
      this.#logError("Could not open a link", error, friend !== null);
      return "failed" as const;
    })));
    const docs = results.filter((result) => result !== null && typeof result === "object");
    if (!docs.length) {
      return void (await send(to, results.includes("private") ? t.docPrivate : results.includes("failed") ? t.failed : t.onlyGitHub));
    }
    const links = docs.map((doc) => doc.links).filter(Boolean).join("\n");
    if (links) return this.#analyze(to, links, friend);

    await this.#setChat(to, { list: null });
    const unique = [...new Map(docs.map((doc) => [doc.url, doc])).values()];
    const prompts = unique.map(({ name, title, url, text }, i): Prompt => ({ label: `${i + 1}`, name, title, url, text }));
    const sentAt = await send(to, formatPrompts(prompts, lang, friend !== null));
    await this.#setChat(to, { list: friend ? null : { sentAt, entries: [], prompts } });
  }

  /** A message with the name of a skill or repo, or a sentence that mentions one. */
  async #search(to: string, text: string, friend: Friend | null): Promise<void> {
    const { send, lang, now, analyzeText, resolve, find, suggest } = this.#deps;
    const [, owner, repo] = text.match(/^([a-z\d][a-z\d-]{0,38})\/([\w.-]+)$/i) ?? [];
    let query = text;
    let candidates: Candidate[] = [];
    if (owner && repo) candidates = await resolve([{ name: repo, owner, confidence: "high", evidence: "" }]);
    else if (text.length <= MAX_NAME) candidates = await find(text);

    if (!candidates.length && analyzeText) {
      const { items, searchQuery } = await analyzeText(text);
      // Ordinary conversation. The last list stays usable.
      if (!items.length && !searchQuery) return void (await send(to, friend ? texts[lang].helpFriend : texts[lang].help));
      query = items[0]?.name ?? searchQuery!;
      for (const item of items.slice(0, MAX_NAMES)) {
        if (item.owner) candidates.push(...(await resolve([{ ...item, evidence: "" }])));
        else if (item.name !== text) candidates.push(...(await find(item.name)));
      }
    }
    if (!candidates.length) candidates = [(await suggest(query)) ?? { status: "not_found", name: query, evidence: "" }];

    const entries = toEntries(candidates);
    await this.#setChat(to, { list: null });
    const sentAt = await send(to, formatList(candidates, lang, now(), friend !== null));
    if (entries.length) await this.#setChat(to, { list: { sentAt, entries } });
  }

  async #analyze(to: string, caption: string | null, friend: Friend | null): Promise<void> {
    const { send, lang, now, analyzeText, resolve, suggest } = this.#deps;
    const t = texts[lang];
    // A new post replaces the old list even when nothing is found, so "install 1" can't hit a repo from an earlier post.
    await this.#setChat(to, { list: null });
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
      const missing = friend ? t.nothingFound : t.needsAi;
      return void (await send(to, keyword ? `${missing}\n\n${t.commentKeyword(keyword)}` : missing));
    }

    const entries = toEntries(candidates);
    const certain = entries.some((e) => !e.guess);
    const blocks = candidates.length ? [formatList(candidates, lang, now(), friend !== null)] : [];
    if (allLinks.length > links.length) blocks.push(t.skipped(allLinks.length - links.length));
    const failed = candidates.some((c) => c.status === "failed");
    if (!certain && (keyword || !failed)) blocks.push(keyword ? t.commentKeyword(keyword) : t.nothingFound);
    const sentAt = await send(to, blocks.join("\n\n"));
    await this.#setChat(to, { list: entries.length ? { sentAt, entries } : null });
  }

  async pcPaired(friendId: string): Promise<void> {
    const { send, lang, log } = this.#deps;
    log("A friend connected a computer.");
    await send(friendId, texts[lang].pcConnected).catch((error) => this.#logError("Could not confirm a computer", error, true));
  }

  async pcResult(friendId: string, skill: string, result: PcResult): Promise<void> {
    const { send, lang } = this.#deps;
    await send(friendId, texts[lang].pcResults[result](skill)).catch((error) => this.#logError("Could not report an install", error, true));
  }

  /** Friends get text back, or an install on their own computer. Nothing here may reach install, save or chat. */
  async #friendCommand({ fromId, createdAt }: InboundMessage, command: Command): Promise<void> {
    const { store, send, lang, connect, connectUrl } = this.#deps;
    const t = texts[lang];
    const reply = async (text: string) => void (await send(fromId, text));
    switch (command.kind) {
      case "help": case "invite": case "friends": case "remove":
        return reply(t.helpFriend);
      case "chat": case "save":
        return reply(t.ownerOnly);
      case "forget":
        await store.update((s) => forget(s, fromId));
        connect?.wake(fromId);
        return reply(t.forgotten);
      case "connect": {
        const url = connectUrl?.();
        if (!connect || !url) return reply(t.connectOff);
        return reply(t.connectPc(`npx --yes github:raresh2306/reel2repo ${url} ${await connect.code(fromId)}`));
      }
      case "disconnect":
        return reply((await connect?.disconnect(fromId)) ? t.pcDisconnected : t.noPc);
    }
    const { chats, friends, jobs } = await store.load();
    const { list } = chats[fromId] ?? NEW_CHAT;
    if (!list) return reply(t.noList);
    if (createdAt < list.sentAt) return reply(t.oldList);
    if (command.kind === "details") return reply(this.#details(list.entries, command.label));
    const confirmed = command.kind === "confirm";
    const labels = this.#labels(list.entries, command);
    if (typeof labels === "string") return reply(labels);
    const linked = connect && friends.some((f) => f.id === fromId && f.pc);
    // A computer that is busy with an install doesn't call in, but it will.
    const online = linked && (connect.online(fromId) || jobs.some((j) => j.friendId === fromId && j.taken));
    const chosen: { repo: RepoInfo; skills: SkillRef[] }[] = [];
    const answers = labels.map((label) => {
      const choice = this.#choose(list.entries, label, confirmed, true, command.all);
      if (typeof choice === "string") return choice;
      const { repo, skills } = choice;
      const names = skills.map((s) => s.name).join(", ");
      const risks = repo.risks.map((risk) => `⚠ ${t.risks[risk]}`);
      if (online) chosen.push(choice);
      if (command.all && repo.risks.includes("incomplete_scan")) risks.push(t.notAll(repo.fullName));
      return [online ? t.sentToPc(names) : t.copy(names, copyCommand(repo, skills)), ...risks].join("\n");
    });
    if (linked && !online) answers.unshift(t.pcOffline);
    // Said first, so the result can't arrive before it.
    await reply(answers.join("\n\n"));
    for (const { repo, skills } of chosen) for (const skill of skills) if (!(await connect!.add(fromId, repo, skill))) return reply(t.pcBusy);
  }

  async #friends(command: Extract<Command, { kind: "invite" | "friends" | "remove" }>): Promise<string> {
    const { store, lang, now, connect } = this.#deps;
    const t = texts[lang];
    const { friends, invites } = await store.load();
    if (command.kind === "friends") return formatFriends(friends, lang);
    if (command.kind === "remove") {
      const friend = friends.find((f) => f.number === command.number);
      if (!friend) return t.unknownFriend(command.number);
      await store.update((s) => forget(s, friend.id));
      connect?.wake(friend.id);
      return t.removed(friend.name);
    }
    if (friends.length + invites.length >= MAX_FRIENDS) return t.friendsFull;
    const code = inviteCode();
    await store.update((s) => { s.invites.push({ code, name: command.name, expires: now().getTime() + DAY }); });
    return t.invited(command.name, code);
  }

  async #command(message: InboundMessage, command: Command): Promise<void> {
    const { store, send, lang, chat, save, log } = this.#deps;
    const t = texts[lang];
    const reply = async (text: string) => void (await send(message.fromId, text));
    if (command.kind === "help" || command.kind === "forget" || command.kind === "connect" || command.kind === "disconnect") return reply(t.help);
    if (command.kind === "invite" || command.kind === "friends" || command.kind === "remove") return reply(await this.#friends(command));

    const { list } = (await store.load()).chats[message.fromId] ?? NEW_CHAT;
    if (!list) return reply(t.noList);
    if (message.createdAt < list.sentAt) return reply(t.oldList);

    if (command.kind === "install" || command.kind === "confirm") {
      const labels = this.#labels(list.entries, command);
      if (typeof labels === "string") return reply(labels);
      const confirmed = command.kind === "confirm";
      const count = !command.all ? 0 : labels.map((label) => this.#choose(list.entries, label, confirmed, false, true))
        .reduce((sum, choice) => sum + (typeof choice === "string" ? 0 : choice.skills.length), 0);
      // One skill takes a few seconds, so a long wait is announced.
      if (count > 1) await reply(t.installingAll(count));
      const results: string[] = [];
      for (const label of labels) results.push(await this.#install(list.entries, label, confirmed, command.all));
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
    if (command.kind === "details") return reply(this.#details(list.entries, command.label));
    const entry = list.entries.find((e) => e.label === command.label.split(".")[0]);
    if (!entry) return reply(t.unknownLabel(command.label));
    return reply((await chat(entry)) ? t.chatOpened(entry.repo.fullName) : t.chatMissing);
  }

  #details(entries: ListEntry[], label: string): string {
    const { lang } = this.#deps;
    const entry = entries.find((e) => e.label === label.split(".")[0]);
    return entry ? formatDetails(entry, lang) : texts[lang].unknownLabel(label);
  }

  /** The labels a command names. "install all" alone works when only one repo in the list has skills. */
  #labels(entries: ListEntry[], command: Extract<Command, { kind: "install" | "confirm" }>): string[] | string {
    const t = texts[this.#deps.lang];
    if (command.kind === "confirm") return [command.label];
    if (command.labels.length) return command.labels;
    const options = entries.filter((e) => e.repo.skills.length);
    if (options.length > 1) return [t.whichAll, ...options.map((e) => `${t.allOf(e.label, e.guess)} → ${e.repo.fullName} (${e.repo.skills.length})`)].join("\n");
    const only = options[0] ?? entries[0];
    return only ? [only.label] : t.noList;
  }

  /** The skills a label stands for, or a message explaining what is missing. */
  #choose(entries: ListEntry[], label: string, confirmed: boolean, friend: boolean, all = false): { repo: RepoInfo; skills: SkillRef[] } | string {
    const t = texts[this.#deps.lang];
    const [base, index] = label.split(".");
    const entry = entries.find((e) => e.label === base);
    if (!entry) return t.unknownLabel(label);
    const { repo } = entry;
    if (entry.guess && !confirmed) return t.confirmGuess(base!, repo.fullName, all && repo.skills.length > 1);
    if (!repo.skills.length) return friend ? t.noSkillFriend(repo.fullName) : t.noSkill(base!, repo.fullName);
    if (all) return { repo, skills: repo.skills };
    if (!index && repo.skills.length > 1) {
      return `${t.chooseSkill(base!, repo.fullName, entry.guess)}\n${repo.skills.map((s, i) => `${base}.${i + 1} ${s.name}`).join("\n")}\n\n${t.orAll(t.allOf(base!, entry.guess))}`;
    }
    const skill = repo.skills[index ? Number(index) - 1 : 0];
    return skill ? { repo, skills: [skill] } : t.unknownLabel(label);
  }

  async #install(entries: ListEntry[], label: string, confirmed: boolean, all = false): Promise<string> {
    const { lang, agents, install, log } = this.#deps;
    const t = texts[lang];
    const choice = this.#choose(entries, label, confirmed, false, all);
    if (typeof choice === "string") return choice;
    const { repo, skills } = choice;
    const names: Record<"installed" | "exists" | "failed", string[]> = { installed: [], exists: [], failed: [] };
    for (const skill of skills) {
      const { name } = skill;
      const result = await install(repo, skill).catch((error) => {
        log(`Install of ${JSON.stringify(name)} failed: ${reason(error)}`);
        return "failed" as const;
      });
      names[result].push(name);
    }
    const lines: string[] = [];
    if (names.installed.length) lines.push(t.installed(names.installed.join(", "), repo.sha.slice(0, 7), agents));
    if (names.exists.length) lines.push(t.alreadyInstalled(names.exists.join(", ")));
    if (names.failed.length) lines.push(t.installFailed(names.failed.join(", ")));
    if (all && repo.risks.includes("incomplete_scan")) lines.push(t.notAll(repo.fullName));
    return lines.join("\n");
  }
}
