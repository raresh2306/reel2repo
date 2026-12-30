import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { InboundMessage, ListEntry, Prompt } from "./types.ts";

export type State = {
  senderId: string | null;
  seenIds: string[];
  queue: InboundMessage[];
  inFlight: InboundMessage | null;
  list: { sentAt: number; entries: ListEntry[]; prompts?: Prompt[] } | null;
  awaitingText: boolean;
};

const empty = (): State => ({ senderId: null, seenIds: [], queue: [], inFlight: null, list: null, awaitingText: false });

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
      return (this.#state = { ...empty(), ...JSON.parse(text) });
    } catch {
      throw new Error(`state.json is damaged: ${file}`);
    }
  }
}
