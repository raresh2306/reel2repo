import { test } from "node:test";
import assert from "node:assert/strict";
import { formatList, splitMessage, texts, toEntries } from "../src/messages.ts";
import type { Candidate } from "../src/types.ts";
import { found, repo } from "./helpers.ts";

const now = new Date("2026-12-30T00:00:00Z");
const options = (status: "ambiguous" | "suggested"): Candidate =>
  ({ status, name: "superagent", evidence: "", options: [repo("x/superagent"), repo("y/super-agent")] });
const missing: Candidate = { status: "not_found", name: "Ghost Tool", evidence: "" };

test("împarte fără să rupă caractere", () => {
  const text = "ășț🚀".repeat(400);
  const parts = splitMessage(text);
  assert.ok(parts.every((p) => Buffer.byteLength(p) <= 1000 && !p.includes("\uFFFD") && p.isWellFormed()));
  assert.equal(parts.join(""), text);
});
test("preferă linia nouă", () =>
  assert.deepEqual(splitMessage("a".repeat(600) + "\n" + "b".repeat(600)), ["a".repeat(600), "b".repeat(600)]));
test("mesajul scurt rămâne întreg", () => assert.deepEqual(splitMessage("a\nb"), ["a\nb"]));
test("etichete stabile, negăsitele sunt sărite", () => {
  const entries = toEntries([found(), options("ambiguous"), missing, options("suggested")]);
  assert.deepEqual(entries.map((e) => [e.label, e.guess]), [["1", false], ["2a", false], ["2b", false], ["3a", true], ["3b", true]]);
});
test("lista arată riscuri, negăsite și presupuneri", () => {
  const out = formatList([found(repo("owner/skill-a", { risks: ["scripts"] })), missing, options("suggested")], "ro", now);
  assert.match(out, /1\. owner\/skill-a · skill/);
  assert.match(out, /⚠/);
  assert.match(out, /Ghost Tool.*niciun repo pe GitHub cu minimum 250 de stele/);
  assert.match(out, /presupunere/i);
  assert.match(out, /confirm 2a/);
  assert.doesNotMatch(out, /\bsigur\b/i);
});
test("ro și en au aceleași chei", () => {
  const keys = (o: object): string[] => Object.entries(o).flatMap(([k, v]) => v && typeof v === "object" ? keys(v).map((x) => `${k}.${x}`) : [k]);
  assert.deepEqual(keys(texts.ro).sort(), keys(texts.en).sort());
});
