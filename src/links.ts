import type { ExtractedItem } from "./types.ts";

const REPO = /(?<![\w.-])(?:https?:\/\/)?(?:www\.)?github\.com\/([a-z\d](?:[a-z\d-]{0,38}))\/([\w.-]+)/gi;
/** First path segments on github.com that are site pages, not owners. */
const PAGES = new Set(["about", "apps", "collections", "customer-stories", "enterprise", "events", "explore", "features", "issues",
  "codespaces", "contact", "join", "login", "marketplace", "new", "notifications", "orgs", "pricing", "pulls", "readme", "search",
  "security", "settings", "signup", "site", "sponsors", "stars", "topics", "trending", "users"]);

export function findGitHubRepos(text: string): ExtractedItem[] {
  const items = new Map<string, ExtractedItem>();
  for (const line of text.split("\n")) {
    for (const [, owner = "", raw = ""] of line.matchAll(REPO)) {
      const name = raw.replace(/\.+$/, "").replace(/\.git$/i, "");
      const key = `${owner}/${name}`.toLowerCase();
      if (!name || PAGES.has(owner.toLowerCase()) || items.has(key)) continue;
      items.set(key, { owner, name, confidence: "high", evidence: [...line.trim()].slice(0, 300).join("") });
    }
  }
  return [...items.values()];
}

const ASK = /(?<!\p{L})(?:comment|comenteaz[ăa]|comenta[țt]i)(?!\p{L})(?:\s+(?:the word|cuv[âa]ntul|with|cu|me)(?!\p{L}))?\s*:?\s*/giu;
const NOT_KEYWORDS = new Set(["AND", "BELOW", "DOWN", "FOR", "HERE", "JOS", "ACUM", "NOW", "THIS", "TO", "YOUR"]);

/** The word a creator asks people to comment, when it is quoted or in capitals. */
export function commentKeyword(text: string): string | null {
  const plain = text.normalize("NFC");
  for (const ask of plain.matchAll(ASK)) {
    const rest = plain.slice(ask.index + ask[0].length);
    const quoted = rest.match(/^["“”„«]\s*([^"“”„«»\n]{1,30}?)\s*["“”»]/)?.[1] ?? rest.match(/^['‘]([^'’\n]{1,30})['’]/)?.[1];
    if (quoted) return quoted;
    const capitals = rest.match(/^\p{Lu}[\p{Lu}\d]{1,20}(?![\p{L}\d])/u)?.[0];
    if (capitals && !NOT_KEYWORDS.has(capitals)) return capitals;
  }
  return null;
}

export function hasOtherLink(text: string): boolean {
  return /https?:\/\/\S+/i.test(text) && findGitHubRepos(text).length === 0;
}
