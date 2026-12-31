import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { inviteCode } from "./pairing.ts";
import type { StateStore } from "./state.ts";
import type { Friend, Lang, RepoInfo, SkillRef } from "./types.ts";

export type PcResult = "installed" | "exists" | "failed" | "declined" | "expired" | "unknown";
export type PcJob = { id: string; repo: string; sha: string; skill: string; expiresIn: number };
type Deps = {
  store: StateStore;
  now: () => number;
  report: (friendId: string, skill: string, result: PcResult) => Promise<void>;
  paired: (friendId: string) => Promise<void>;
  /** How long a computer waits for work before it asks again. */
  wait?: number;
};

const CODE_LIFETIME = 10 * 60_000;
const JOB_LIFETIME = 10 * 60_000;
/** Extra time to finish after a computer has taken a job. */
const JOB_GRACE = 5 * 60_000;
/** Enough for every skill of one repo. */
export const MAX_JOBS = 20;
const MAX_WRONG_CODES = 30;
const ONLINE = 45_000;
const hash = (key: string) => createHash("sha256").update(key).digest("hex");

/** Friends' computers. They call in and may only receive "install this skill at this commit". */
export class Connect {
  #deps: Deps;
  #wait: number;
  #seen = new Map<string, number>();
  #waiting = new Map<string, () => void>();
  #wrong = { since: 0, count: 0 };

  constructor(deps: Deps) {
    this.#deps = deps;
    this.#wait = deps.wait ?? 25_000;
  }

  /** A one-time code. A new one replaces the friend's older code. */
  async code(friendId: string): Promise<string> {
    const code = inviteCode();
    await this.#deps.store.update((s) => {
      s.codes = [...s.codes.filter((c) => c.friendId !== friendId), { code, friendId, expires: this.#deps.now() + CODE_LIFETIME }];
    });
    return code;
  }

  /** Returns the computer's key. A computer that was connected before loses access. */
  async pair(code: string): Promise<string | "wrong" | "busy"> {
    const now = this.#deps.now();
    if (now - this.#wrong.since > 60_000) this.#wrong = { since: now, count: 0 };
    if (this.#wrong.count >= MAX_WRONG_CODES) return "busy";
    const key = randomBytes(32).toString("base64url");
    let friendId = "";
    await this.#deps.store.update((s) => {
      const match = s.codes.find((c) => c.code === code.trim().toUpperCase() && c.expires >= now);
      const friend = s.friends.find((f) => f.id === match?.friendId);
      if (!match || !friend) return;
      s.codes = s.codes.filter((c) => c !== match);
      friend.pc = hash(key);
      friendId = friend.id;
    });
    if (!friendId) {
      this.#wrong.count++;
      return "wrong";
    }
    this.#seen.set(friendId, now);
    this.wake(friendId);
    // Not awaited: the computer needs its key even when Instagram is slow.
    void this.#deps.paired(friendId).catch(() => {});
    return key;
  }

  online(friendId: string): boolean {
    return this.#waiting.has(friendId) || this.#deps.now() - (this.#seen.get(friendId) ?? -Infinity) < ONLINE;
  }

  /** False when too many installs are waiting. */
  async add(friendId: string, repo: RepoInfo, skill: SkillRef): Promise<boolean> {
    let added = false;
    await this.#deps.store.update((s) => {
      const own = s.jobs.filter((j) => j.friendId === friendId);
      added = own.some((j) => j.repo === repo.fullName && j.sha === repo.sha && j.skill === skill.name);
      if (added || own.length >= MAX_JOBS) return;
      s.jobs.push({ id: randomUUID(), friendId, repo: repo.fullName, sha: repo.sha, skill: skill.name, expires: this.#deps.now() + JOB_LIFETIME, taken: false });
      added = true;
    });
    this.wake(friendId);
    return added;
  }

  /** Waits for work. `closed` tells that the computer hung up, so a job isn't handed to nobody. */
  async next(key: string, closed: AbortSignal): Promise<PcJob | null | "denied"> {
    const friend = await this.#owner(key);
    if (!friend) return "denied";
    const { id } = friend;
    this.#seen.set(id, this.#deps.now());
    const ready = await this.#take(id, closed);
    if (ready) return ready;

    this.wake(id);
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        if (this.#waiting.get(id) === done) this.#waiting.delete(id);
        resolve();
      };
      const timer = setTimeout(done, this.#wait);
      this.#waiting.set(id, done);
      closed.addEventListener("abort", done, { once: true });
      if (closed.aborted) done();
    });
    if (closed.aborted) return null;
    if (!(await this.#owner(key))) return "denied";
    this.#seen.set(id, this.#deps.now());
    return this.#take(id, closed);
  }

  async finish(key: string, jobId: string, result: PcResult): Promise<boolean> {
    const friend = await this.#owner(key);
    if (!friend) return false;
    this.#seen.set(friend.id, this.#deps.now());
    let skill: string | undefined;
    await this.#deps.store.update((s) => {
      skill = s.jobs.find((j) => j.id === jobId && j.friendId === friend.id && j.taken)?.skill;
      if (skill) s.jobs = s.jobs.filter((j) => j.id !== jobId);
    });
    if (skill) await this.#deps.report(friend.id, skill, result);
    return true;
  }

  /** False when no computer was connected. */
  async disconnect(friendId: string): Promise<boolean> {
    let connected = false;
    await this.#deps.store.update((s) => {
      const friend = s.friends.find((f) => f.id === friendId);
      connected = Boolean(friend?.pc);
      if (friend) delete friend.pc;
      s.codes = s.codes.filter((c) => c.friendId !== friendId);
      s.jobs = s.jobs.filter((j) => j.friendId !== friendId);
    });
    this.#seen.delete(friendId);
    this.wake(friendId);
    return connected;
  }

  /** Makes a waiting computer look again: for work, or whether its key still counts. */
  wake(friendId: string): void {
    this.#waiting.get(friendId)?.();
  }

  /** Tells friends about installs that were never picked up or never finished. */
  async expire(): Promise<void> {
    const { store, now, report } = this.#deps;
    const old = (list: { expires: number }[]) => list.some((x) => x.expires < now());
    const state = await store.load();
    if (!old(state.jobs) && !old(state.codes)) return;
    let gone: typeof state.jobs = [];
    await store.update((s) => {
      gone = s.jobs.filter((j) => j.expires < now());
      s.jobs = s.jobs.filter((j) => j.expires >= now());
      s.codes = s.codes.filter((c) => c.expires >= now());
    });
    for (const job of gone) await report(job.friendId, job.skill, job.taken ? "unknown" : "expired");
  }

  async #owner(key: string): Promise<Friend | undefined> {
    const wanted = hash(key);
    return (await this.#deps.store.load()).friends.find((f) => f.pc === wanted);
  }

  async #take(friendId: string, closed: AbortSignal): Promise<PcJob | null> {
    const now = this.#deps.now();
    const open = (j: { friendId: string; taken: boolean; expires: number }) => j.friendId === friendId && !j.taken && j.expires >= now;
    if (closed.aborted || !(await this.#deps.store.load()).jobs.some(open)) return null;
    let job: PcJob | null = null;
    await this.#deps.store.update((s) => {
      const found = s.jobs.find(open);
      if (!found) return;
      // Saved before it is sent, so a job never runs twice.
      const { id, repo, sha, skill, expires } = found;
      job = { id, repo, sha, skill, expiresIn: expires - now };
      found.taken = true;
      found.expires += JOB_GRACE;
    });
    return job;
  }
}

/** The /connect/ routes. The caller has already limited the body's size. */
export function connectRoutes(connect: Connect, lang: Lang) {
  return async (path: string, body: string, req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const end = (status: number, data?: unknown) => {
      if (res.headersSent || res.destroyed) return;
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(data === undefined ? "" : JSON.stringify(data));
    };
    let data: any;
    try {
      data = JSON.parse(body);
    } catch {
      return end(400);
    }
    const key = String(req.headers.authorization ?? "").replace(/^Bearer /, "");
    if (path === "/connect/pair") {
      const result = await connect.pair(String(data?.code ?? ""));
      return result === "busy" ? end(429) : result === "wrong" ? end(403) : end(200, { key: result, lang });
    }
    if (path === "/connect/next") {
      const closed = new AbortController();
      res.on("close", () => closed.abort());
      const job = await connect.next(key, closed.signal);
      return job === "denied" ? end(401) : end(200, { job });
    }
    if (path === "/connect/result") {
      const { id, result } = data ?? {};
      if (typeof id !== "string" || !["installed", "exists", "failed", "declined"].includes(result)) return end(400);
      return end((await connect.finish(key, id, result)) ? 204 : 401);
    }
    end(404);
  };
}
