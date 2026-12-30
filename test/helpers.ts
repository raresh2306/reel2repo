import type { Candidate, InboundMessage, RepoInfo } from "../src/types.ts";

export const SHA = "9f31c2e".padEnd(40, "0");
export const repo = (fullName = "owner/skill-a", over: Partial<RepoInfo> = {}): RepoInfo => ({
  fullName, description: "Generates tests", stars: 4200, pushedAt: "2026-12-27T00:00:00Z", sha: SHA,
  skills: [{ name: fullName.split("/")[1]!, path: "skills/x" }], risks: [], ...over,
});
export const found = (r = repo()): Candidate => ({ status: "verified", name: r.fullName, evidence: "caption", repo: r });
let n = 0;
export const msg = (text: string, over: Partial<InboundMessage> = {}): InboundMessage =>
  ({ id: `m${++n}`, createdAt: Date.now() + n, fromId: "42", text, share: null, ...over });
export const share = (caption: string | null, over: Partial<InboundMessage> = {}): InboundMessage =>
  msg("", { share: { caption }, ...over });
