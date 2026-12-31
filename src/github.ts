import { SKILL_NAME } from "../connect/install.mjs";
import type { Candidate, ExtractedItem, RepoInfo, Risk, SkillRef } from "./types.ts";

const API = "https://api.github.com";
const MAX_SKILLS = 20;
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
type Tree = { truncated: boolean; tree: { path: string; type: string }[] };

export const isSuspicious = (text: string) => SUSPICIOUS.some((pattern) => pattern.test(text));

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

export class GitHubResolver {
  #token: string | null;
  #fetch: typeof fetch;
  #now: () => number;

  constructor(token: string | null, fetcher: typeof fetch = fetch, now: () => number = Date.now) {
    this.#token = token;
    this.#fetch = fetcher;
    this.#now = now;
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

  /** Repos that fit a description. These are guesses and are marked as such. */
  async suggest(query: string): Promise<Candidate | null> {
    const found = await this.#search(`${query} stars:>100`);
    if (!found.length) return null;
    const options = await this.#inspectAll(found.slice(0, 3));
    return options.length ? { status: "suggested", name: query, evidence: "", options } : null;
  }

  async #one({ name, owner, confidence, evidence }: ExtractedItem): Promise<Candidate> {
    if (owner && /^[\w.-]+$/.test(name) && !/^\.+$/.test(name)) {
      const repo = await this.#get<Repo>(`/repos/${owner}/${name}`);
      if (repo) return { status: "verified", name, evidence, repo: await this.#inspect(repo) };
    }
    const wanted = simple(name);
    const matches = wanted ? (await this.#search(`${name} in:name`)).filter((r) => core(r.name) === core(name)) : [];
    const [first, second] = matches;
    if (!first) return { status: "not_found", name: owner ? `${owner}/${name}` : name, evidence };
    const dominant = first.stargazers_count >= 100 && first.stargazers_count >= 10 * (second?.stargazers_count ?? 0);
    // A name with words added is a likely match, so it's offered but not confirmed.
    // Many projects share a short name like "ICM", so the popular one is not proof.
    const distinctive = wanted.length > 4;
    if (!owner && confidence === "high" && dominant && distinctive && simple(first.name) === wanted) return { status: "verified", name, evidence, repo: await this.#inspect(first) };
    const options = await this.#inspectAll(matches.slice(0, 3));
    return options.length ? { status: "ambiguous", name, evidence, options } : { status: "failed", name, evidence };
  }

  async #search(query: string): Promise<Repo[]> {
    const result = await this.#get<{ items: Repo[] }>(`/search/repositories?per_page=30&q=${encodeURIComponent(query)}`);
    return (result?.items ?? []).toSorted((a, b) => b.stargazers_count - a.stargazers_count);
  }

  /** Leaves out repos that can't be checked. */
  async #inspectAll(repos: Repo[]): Promise<RepoInfo[]> {
    const checked = await Promise.all(repos.map((repo) => this.#inspect(repo).catch((error) => {
      if (error instanceof RateLimitError) throw error;
      return null;
    })));
    return checked.filter((repo) => repo !== null);
  }

  async #inspect(repo: Repo): Promise<RepoInfo> {
    const commit = await this.#get<{ sha: string }>(`/repos/${repo.full_name}/commits/${encodeURIComponent(repo.default_branch)}`);
    if (!commit || !/^[0-9a-f]{40}$/.test(commit.sha)) throw new Error(`GitHub gave no commit for ${repo.full_name}`);
    const tree = await this.#get<Tree>(`/repos/${repo.full_name}/git/trees/${commit.sha}?recursive=1`);
    const files = (tree?.tree ?? []).filter((f) => f.type === "blob" && !f.path.includes("node_modules/")).map((f) => f.path);

    // Shallow, non-hidden folders first, so copies made for specific agents lose to the original.
    const hidden = (path: string) => Number(/(^|\/)\./.test(path));
    const manifests = files.filter((f) => /(^|\/)SKILL\.md$/.test(f))
      .toSorted((a, b) => hidden(a) - hidden(b) || a.split("/").length - b.split("/").length || a.localeCompare(b));
    const contents = await Promise.all(manifests.slice(0, MAX_SKILLS).map(async (path) => ({ path, text: await this.#raw(repo.full_name, commit.sha, path) })));

    const skills = new Map<string, SkillRef>();
    let automatic = false;
    for (const { path, text } of contents) {
      const header = text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
      if (runsCommands(header, text)) automatic = true;
      const dir = folder(path);
      const name = header.match(/^name:\s*["']?(.+?)["']?\s*$/m)?.[1] ?? (dir.split("/").at(-1) || repo.name);
      if (SKILL_NAME.test(name) && !skills.has(name.toLowerCase())) skills.set(name.toLowerCase(), { name, path: dir });
    }

    const dirs = contents.map(({ path }) => folder(path));
    const risks: Risk[] = [];
    if (repo.archived) risks.push("archived");
    if (this.#now() - Date.parse(repo.pushed_at) > 365 * 86_400_000) risks.push("stale");
    if (repo.stargazers_count < 50) risks.push("few_stars");
    if (files.some((f) => SCRIPT.test(f) && (dirs.length === 0 || dirs.some((dir) => inside(dir, f))))) risks.push("scripts");
    if (automatic || files.some((f) => HOOKS.test(f))) risks.push("hooks");
    if (contents.some(({ text }) => isSuspicious(text))) risks.push("suspicious_text");
    if (!tree || tree.truncated || manifests.length > MAX_SKILLS) risks.push("incomplete_scan");

    return {
      fullName: repo.full_name, description: repo.description ?? "", stars: repo.stargazers_count,
      pushedAt: repo.pushed_at, sha: commit.sha, skills: [...skills.values()], risks,
    };
  }

  async #get<T>(path: string): Promise<T | null> {
    const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "reel2repo" };
    if (this.#token) headers.Authorization = `Bearer ${this.#token}`;
    const res = await this.#fetch(`${API}${path}`, { headers, signal: AbortSignal.timeout(20_000) });
    if (res.status === 404) return null;
    if (res.status === 429 || (res.status === 403 && (res.headers.get("x-ratelimit-remaining") === "0" || res.headers.has("retry-after")))) {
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
