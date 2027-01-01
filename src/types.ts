export type Lang = "ro" | "en";

export type InboundMessage = {
  id: string;
  /** Meta's clock, in milliseconds. */
  createdAt: number;
  /** This computer's clock. Set when the message is queued. */
  receivedAt?: number;
  fromId: string;
  text: string;
  /** Set when a post or reel was shared. The caption is null when Meta sent none. */
  share: { caption: string | null } | null;
};

export type ExtractedItem = { name: string; owner: string | null; confidence: "high" | "low"; evidence: string };
export type Extraction = { items: ExtractedItem[]; searchQuery: string | null };

export type Risk = "archived" | "stale" | "scripts" | "hooks" | "suspicious_text" | "incomplete_scan";
export type SkillRef = { name: string; path: string };
export type RepoInfo = {
  fullName: string;
  description: string;
  stars: number;
  pushedAt: string;
  sha: string;
  skills: SkillRef[];
  risks: Risk[];
};

export type Candidate =
  | { status: "verified"; name: string; evidence: string; repo: RepoInfo }
  | { status: "ambiguous" | "suggested"; name: string; evidence: string; options: RepoInfo[] }
  | { status: "not_found"; name: string; evidence: string } | { status: "failed"; name: string; evidence: string };

export type ListEntry = { label: string; repo: RepoInfo; evidence: string; guess: boolean };

/** Text from a public document that can be saved as a skill. */
export type Prompt = { label: string; name: string; title: string; url: string; text: string };

export type Friend = {
  id: string;
  /** Shown in the owner's list. Never reused, so "remove 2" can't hit someone else. */
  number: number;
  /** Given by the owner. */
  name: string;
  /** Posts read on `day`, and whether the friend was told about the limit. */
  day: string;
  count: number;
  told: boolean;
  /** Hash of the key held by the friend's connected computer. */
  pc?: string;
};

export type Command =
  /** With `all`, every skill of those repos. No labels means the only repo in the list. */
  | { kind: "install"; labels: string[]; all?: true }
  | { kind: "confirm"; label: string; all?: true }
  | { kind: "details"; label: string }
  | { kind: "chat" | "save"; label: string }
  | { kind: "invite"; name: string }
  | { kind: "remove"; number: number }
  | { kind: "friends" }
  | { kind: "forget" }
  | { kind: "connect" }
  | { kind: "disconnect" }
  | { kind: "help" };
