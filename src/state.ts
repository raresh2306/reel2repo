import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Friend, InboundMessage, ListEntry, Prompt } from "./types.ts";

export type Chat = { list: { sentAt: number; entries: ListEntry[]; prompts?: Prompt[] } | null; awaitingText: boolean };

export type State = {
  senderId: string | null;
  seenIds: string[];
  queue: InboundMessage[];
  inFlight: InboundMessage | null;
  /** Keyed by sender, so lists never mix. */
  chats: Record<string, Chat>;
  friends: Friend[];
  nextFriend: number;
  invites: { code: string; name: string; expires: number }[];
  /** Posts read for all friends together on `day`. */
  usage: { day: string; count: number };
  /** Hashes of uninvited accounts that already got the one automatic reply. */
  strangers: { day: string; count: number; told: string[] };
  /** One-time codes for connecting a friend's computer. */
  codes: { code: string; friendId: string; expires: number }[];
  /** Installs waiting for, or running on, friends' computers. */
  jobs: { id: string; friendId: string; repo: string; sha: string; skill: string; expires: number; taken: boolean }[];
};

/** Message and account ids are only kept as a hash. */
export const seenKey = (id: string) => createHash("sha256").update(id).digest("hex").slice(0, 32);

const empty = (): State => ({ senderId: null, seenIds: [], queue: [], inFlight: null, chats: {}, friends: [], nextFriend: 1, invites: [], usage: { day: "", count: 0 }, strangers: { day: "", count: 0, told: [] }, codes: [], jobs: [] });

/** Files written before friends existed had one list and raw message ids. */
function upgrade({ list = null, awaitingText = false, ...state }: any): State {
  if (state.chats) return { ...empty(), ...state };
  const chats = state.senderId ? { [state.senderId]: { list, awaitingText } } : {};
  return { ...empty(), ...state, chats, seenIds: (state.seenIds ?? []).map(seenKey) };
}

/** One JSON file. Updates run one at a time and replace the file atomically. */
export class StateStore {
  #dir: string;
  #state: State | null = null;
  #last: Promise<unknown> = Promise.resolve();

  constructor(dir: string) {
    this.#dir = dir;
  }

  load(): Promise<State> {
    return this.#run(async () => structuredClone(await this.#read()));
  }

  update(change: (state: State) => void): Promise<State> {
    return this.#run(async () => {
      const next = structuredClone(await this.#read());
      change(next);
      next.seenIds = next.seenIds.slice(-500);
      next.strangers.told = next.strangers.told.slice(-5000);
      const file = join(this.#dir, "state.json");
      await mkdir(this.#dir, { recursive: true });
      await writeFile(`${file}.tmp`, JSON.stringify(next, null, 2), { mode: 0o600 });
      await rename(`${file}.tmp`, file);
      this.#state = next;
      return structuredClone(next);
    });
  }

  #run<T>(job: () => Promise<T>): Promise<T> {
    const result = this.#last.then(job);
    this.#last = result.catch(() => {});
    return result;
  }

  async #read(): Promise<State> {
    if (this.#state) return this.#state;
    const file = join(this.#dir, "state.json");
    let text: string;
    try {
      text = await readFile(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return (this.#state = empty());
      throw error;
    }
    try {
      return (this.#state = upgrade(JSON.parse(text)));
    } catch {
      throw new Error(`state.json is damaged: ${file}`);
    }
  }
}
