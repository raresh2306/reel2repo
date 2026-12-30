export type Lang = "ro" | "en";

export type InboundMessage = {
  id: string;
  /** Meta's clock, in milliseconds. */
  createdAt: number;
  fromId: string;
  text: string;
  /** Set when a post or reel was shared. The caption is null when Meta sent none. */
  share: { caption: string | null } | null;
};

export type ExtractedItem = { name: string; owner: string | null; confidence: "high" | "low"; evidence: string };
export type Extraction = { items: ExtractedItem[]; searchQuery: string | null };

export type Risk = "archived" | "stale" | "few_stars" | "scripts" | "hooks" | "suspicious_text" | "incomplete_scan";
/**
 * Names the `skills` CLI installs unchanged. It rewrites others (`my--skill` becomes `my-skill`) and could
 * then replace a different skill, and it treats special characters as a glob.
 */
export const SKILL_NAME = /^(?=.{1,64}$)[a-z0-9_]+(?:[._-][a-z0-9_]+)*$/i;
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
};

export type Command =
  | { kind: "install"; labels: string[] }
  | { kind: "confirm" | "chat" | "details" | "save"; label: string }
  | { kind: "invite"; name: string }
  | { kind: "remove"; number: number }
  | { kind: "friends" }
  | { kind: "forget" }
  | { kind: "help" };
