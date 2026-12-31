import { REPO, SKILL_NAME } from "../connect/install.mjs";
import type { Candidate, ExtractedItem, RepoInfo, Risk, SkillRef } from "./types.ts";

const API = "https://api.github.com";
/** The public catalog behind `npx skills find`. It knows skills that sit inside bigger repos. */
const CATALOG = "https://skills.sh/api/search?limit=20&q=";
const MAX_RESULTS = 3;
const MAX_SKILLS = 20;
/** Smaller repos are never offered: many only share a name with what the post is about. */
export const MIN_STARS = 250;
/** Searches are limited per minute, so a short wait is enough. The hourly limit is not worth waiting for. */
const MAX_WAIT = 65_000;
const MAX_WAITS = 2;
const SCRIPT = /\.(sh|ps1|bat|cmd|exe|py|js|mjs|cjs|ts)$/i;
const HOOKS = /(^|\/)(hooks\.json|\.claude\/settings[^/]*\.json)$/;
const SUSPICIOUS = [
  /\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba|z)?sh\b/i,
  /\b(iex|invoke-expression)\b/i,
  /base64\s+(-d|--decode)/i,
  /\brm\s+-(rf|fr)\b/i,
  /\.ssh\b/,
  /ignore (all |any )?previous instructions/i,
];

type Repo = {
  full_name: string; name: string; description: string | null; stargazers_count: number;
  pushed_at: string; archived: boolean; default_branch: string;
};
type Hit = { source: string; skillId: string; installs: number };
type Tree = { truncated: boolean; tree: { path: string; type: string }[] };

export const isSuspicious = (text: string) => SUSPICIOUS.some((pattern) => pattern.test(text));

const frontmatter = (text: string) => text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";

/** The header, or a line in the body, makes Claude Code run something without being asked. */
function runsCommands(header: string, text: string): boolean {
  const tools = header.match(/^allowed-tools:[\s\S]*/m)?.[0] ?? "";
  return /^hooks:/m.test(header) || /!`[^`]/.test(text) || /\bBash(?!\()|\bBash\(\*/.test(tools);
}

/** Affects every request, so the whole list has to wait. */
class RateLimitError extends Error {}

const simple = (name: string) => name.toLowerCase().replace(/[^\p{L}\d]/gu, "");
/** "Logo Design" and "logo-design-skill" are the same thing said two ways. */
const core = (name: string) =>
  simple(name.toLowerCase().replace(/[_.-]/g, " ").replace(/\bclaude code\b|\b(skills?|claude|codex|plugin)\b/g, " ")) || simple(name);
const folder = (path: string) => path.split("/").slice(0, -1).join("/");
const inside = (dir: string, path: string) => dir === "" || path.startsWith(`${dir}/`);

/** A repo, and the one skill in it that was asked for. */
type Match = { repo: Repo; skill?: string };
const whole = (repo: Repo): Match => ({ repo });
const unique = (matches: Match[]) =>
  matches.filter((m, i) => matches.findIndex((other) => other.repo.full_name.toLowerCase() === m.repo.full_name.toLowerCase()) === i);

export class GitHubResolver {
  #token: string | null;
  #fetch: typeof fetch;
  #now: () => number;
  #sleep: (ms: number) => Promise<void>;

  constructor(token: string | null, fetcher: typeof fetch = fetch, now: () => number = Date.now, sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))) {
    this.#token = token;
    this.#fetch = fetcher;
    this.#now = now;
    this.#sleep = sleep;
  }

  async resolve(items: ExtractedItem[]): Promise<Candidate[]> {
    const candidates = await Promise.all(items.map((item) => this.#one(item).catch((error): Candidate => {
      if (error instanceof RateLimitError) throw error;
      return { status: "failed", name: item.owner ? `${item.owner}/${item.name}` : item.name, evidence: item.evidence };
    })));
    const seen = new Set<string>();
    return candidates.filter((c) => {
      const key = c.status === "verified" ? c.repo.fullName.toLowerCase() : `?${simple(c.name)}`;
      return !seen.has(key) && seen.add(key);
    });
  }

  /** Skills and repos with exactly this name, the most used first. Empty when there are none. */
  async find(name: string): Promise<Candidate[]> {
    if (!simple(name)) return [];
    const same = (other: string) => core(other) === core(name);
    const [hits, repos] = await Promise.all([this.#catalog(name), this.#search(`${name} in:name`)]);
    const skills = await this.#skills(hits.filter((h) => same(h.skillId)).toSorted((a, b) => b.installs - a.installs));
    const [popular, ...rest] = repos.filter((r) => same(r.name) && r.stargazers_count >= MIN_STARS);
    // A repo with that name is often what is meant, so it never drops off behind copies of a skill.
    const found = unique([...skills.slice(0, 1), ...(popular ? [popular] : []).map(whole), ...skills.slice(1), ...rest.map(whole)]);
    return (await this.#inspectAll(found.slice(0, MAX_RESULTS))).map((repo) => ({ status: "verified", name, evidence: "", repo }));
  }

  /** Skills and repos that fit a description. These are guesses and are marked as such. */
  async suggest(query: string): Promise<Candidate | null> {
    const [hits, repos] = await Promise.all([this.#catalog(query), this.#search(`${query} stars:>=${MIN_STARS}`)]);
    const found = unique([...(await this.#skills(hits)).slice(0, 2), ...repos.map(whole)]);
    const options = await this.#inspectAll(found.slice(0, MAX_RESULTS));
    return options.length ? { status: "suggested", name: query, evidence: "", options } : null;
  }

  async #one({ name, owner, confidence, evidence }: ExtractedItem): Promise<Candidate> {
    const notFound: Candidate = { status: "not_found", name: owner ? `${owner}/${name}` : name, evidence };
    if (owner && /^[\w.-]+$/.test(name) && !/^\.+$/.test(name)) {
      const repo = await this.#get<Repo>(`/repos/${owner}/${name}`);
      if (repo && repo.stargazers_count < MIN_STARS) return notFound;
      if (repo) return { status: "verified", name, evidence, repo: await this.#inspect(repo) };
    }
    const wanted = simple(name);
    const matches = wanted ? (await this.#search(`${name} in:name`)).filter((r) => core(r.name) === core(name)) : [];
    const [first, second] = matches;
    if (!first || first.stargazers_count < MIN_STARS) return (owner ? null : await this.#described(name)) ?? notFound;
    const dominant = first.stargazers_count >= 10 * (second?.stargazers_count ?? 0);
    // A name with words added is a likely match, so it's offered but not confirmed.
    // Many projects share a short name like "ICM", so the popular one is not proof.
    const distinctive = wanted.length > 4;
    if (!owner && confidence === "high" && dominant && distinctive && simple(first.name) === wanted) return { status: "verified", name, evidence, repo: await this.#inspect(first) };
    const options = await this.#inspectAll(matches.filter((r) => r.stargazers_count >= MIN_STARS).slice(0, MAX_RESULTS).map(whole));
    return options.length ? { status: "ambiguous", name, evidence, options } : { status: "failed", name, evidence };
  }

  /** "n8n starter kit" is really called self-hosted-ai-starter-kit. Three words that all fit only a few repos are worth a guess. */
  async #described(name: string): Promise<Candidate | null> {
    const words = name.match(/[\p{L}\d]+/gu) ?? [];
    if (words.length < 3) return null;
    const found = await this.#search(`${words.join(" ")} stars:>=${MIN_STARS}`);
    if (!found.length || found.length > MAX_RESULTS) return null;
    const options = await this.#inspectAll(found.map(whole));
    return options.length ? { status: "suggested", name, evidence: "", options } : null;
  }

  async #search(query: string): Promise<Repo[]> {
    const result = await this.#get<{ items: Repo[] }>(`/search/repositories?per_page=30&q=${encodeURIComponent(query)}`);
    return (result?.items ?? []).toSorted((a, b) => b.stargazers_count - a.stargazers_count);
  }

  /** Only a help for finding names: without it, the GitHub search still answers. */
  async #catalog(query: string): Promise<Hit[]> {
    try {
      const res = await this.#fetch(CATALOG + encodeURIComponent(query), { headers: { "User-Agent": "reel2repo" }, signal: AbortSignal.timeout(10_000) });
      const { skills } = (await res.json()) as { skills: Hit[] };
      return skills.filter((h) => REPO.test(h?.source) && SKILL_NAME.test(h.skillId));
    } catch {
      return [];
    }
  }

  /** The repos behind catalog entries. The catalog has no stars, so GitHub is asked about the first few. */
  async #skills(hits: Hit[]): Promise<Match[]> {
    const first = hits.filter((h, i) => hits.findIndex((other) => other.source === h.source) === i).slice(0, MAX_RESULTS);
    const matches = await Promise.all(first.map(async ({ source, skillId }): Promise<Match[]> => {
      const repo = await this.#get<Repo>(`/repos/${source}`);
      return repo && repo.stargazers_count >= MIN_STARS ? [{ repo, skill: skillId }] : [];
    }));
    return matches.flat();
  }

  /** Leaves out repos that can't be checked, and those that no longer have the skill. */
  async #inspectAll(matches: Match[]): Promise<RepoInfo[]> {
    const checked = await Promise.all(matches.map(({ repo, skill }) => this.#inspect(repo, skill).then((info) => (skill && !info.skills.length ? null : info)).catch((error) => {
      if (error instanceof RateLimitError) throw error;
      return null;
    })));
    return checked.filter((repo) => repo !== null);
  }

  /** With `only`, just that skill is read and listed, so "install 1" needs no further choice. */
  async #inspect(repo: Repo, only?: string): Promise<RepoInfo> {
    const commit = await this.#get<{ sha: string }>(`/repos/${repo.full_name}/commits/${encodeURIComponent(repo.default_branch)}`);
    if (!commit || !/^[0-9a-f]{40}$/.test(commit.sha)) throw new Error(`GitHub gave no commit for ${repo.full_name}`);
    const tree = await this.#get<Tree>(`/repos/${repo.full_name}/git/trees/${commit.sha}?recursive=1`);
    const files = (tree?.tree ?? []).filter((f) => f.type === "blob" && !f.path.includes("node_modules/")).map((f) => f.path);

    // Shallow, non-hidden folders first, so copies made for specific agents lose to the original.
    const hidden = (path: string) => Number(/(^|\/)\./.test(path));
    const all = files.filter((f) => /(^|\/)SKILL\.md$/.test(f))
      .toSorted((a, b) => hidden(a) - hidden(b) || a.split("/").length - b.split("/").length || a.localeCompare(b));
    const named = only ? all.filter((path) => simple(folder(path).split("/").at(-1)!) === simple(only)) : [];
    const manifests = named.length ? named : all;
    const read = await Promise.all(manifests.slice(0, MAX_SKILLS).map(async (path) => ({ path, text: await this.#raw(repo.full_name, commit.sha, path) })));

    const nameOf = (path: string, text: string) => frontmatter(text).match(/^name:\s*["']?(.+?)["']?\s*$/m)?.[1] ?? (folder(path).split("/").at(-1) || repo.name);
    const contents = only && !named.length ? read.filter(({ path, text }) => simple(nameOf(path, text)) === simple(only)) : read;

    const skills = new Map<string, SkillRef>();
    let automatic = false;
    for (const { path, text } of contents) {
      if (runsCommands(frontmatter(text), text)) automatic = true;
      const name = nameOf(path, text);
      if (SKILL_NAME.test(name) && !skills.has(name.toLowerCase())) skills.set(name.toLowerCase(), { name, path: folder(path) });
    }

    const dirs = contents.map(({ path }) => folder(path));
    const risks: Risk[] = [];
    if (repo.archived) risks.push("archived");
    if (this.#now() - Date.parse(repo.pushed_at) > 365 * 86_400_000) risks.push("stale");
    if (files.some((f) => SCRIPT.test(f) && (dirs.length === 0 || dirs.some((dir) => inside(dir, f))))) risks.push("scripts");
    if (automatic || files.some((f) => HOOKS.test(f))) risks.push("hooks");
    if (contents.some(({ text }) => isSuspicious(text))) risks.push("suspicious_text");
    if (!tree || tree.truncated || manifests.length > MAX_SKILLS) risks.push("incomplete_scan");

    return {
      fullName: repo.full_name, description: repo.description ?? "", stars: repo.stargazers_count,
      pushedAt: repo.pushed_at, sha: commit.sha, skills: [...skills.values()], risks,
    };
  }

  async #get<T>(path: string, waits = 0): Promise<T | null> {
    const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "reel2repo" };
    if (this.#token) headers.Authorization = `Bearer ${this.#token}`;
    const res = await this.#fetch(`${API}${path}`, { headers, signal: AbortSignal.timeout(20_000) });
    if (res.status === 404) return null;
    if (res.status === 429 || (res.status === 403 && (res.headers.get("x-ratelimit-remaining") === "0" || res.headers.has("retry-after")))) {
      const after = res.headers.get("retry-after");
      const reset = res.headers.get("x-ratelimit-reset");
      const wait = after ? Number(after) * 1000 : reset ? Number(reset) * 1000 - this.#now() : NaN;
      if (waits < MAX_WAITS && wait <= MAX_WAIT) {
        await this.#sleep(Math.max(wait, 0) + 1000);
        return this.#get(path, waits + 1);
      }
      throw new RateLimitError("GitHub rate limit reached. Try later or set GITHUB_TOKEN");
    }
    if (!res.ok) throw new Error(`GitHub API ${res.status}`);
    return (await res.json()) as T;
  }

  async #raw(fullName: string, sha: string, path: string): Promise<string> {
    const url = `https://raw.githubusercontent.com/${fullName}/${sha}/${path.split("/").map(encodeURIComponent).join("/")}`;
    const res = await this.#fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`GitHub file ${res.status}`);
    return res.text();
  }
}
