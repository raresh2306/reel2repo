import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCommand } from "../src/commands.ts";
import type { Command } from "../src/types.ts";

const cases: [string, Command | null][] = [
  ["instalează 1", { kind: "install", labels: ["1"] }],
  ["Instaleaza 1 și 3a", { kind: "install", labels: ["1", "3a"] }],
  ["install 1, 2", { kind: "install", labels: ["1", "2"] }],
  ["install 1 and 2", { kind: "install", labels: ["1", "2"] }],
  ["instalează 1.2", { kind: "install", labels: ["1.2"] }],
  ["instalează 1 1", { kind: "install", labels: ["1"] }],
  ["Instalează tot", { kind: "install", labels: [], all: true }], ["install all", { kind: "install", labels: [], all: true }],
  ["instalează toate", { kind: "install", labels: [], all: true }], ["instalează tot 1", { kind: "install", labels: ["1"], all: true }],
  ["install 1 all", { kind: "install", labels: ["1"], all: true }], ["install all 1 and 2", { kind: "install", labels: ["1", "2"], all: true }],
  ["confirm tot 1a", { kind: "confirm", label: "1a", all: true }],
  ["instalează tot 1.2", null], ["instalează tot ce vezi", null], ["confirm tot", null], ["chat tot", null], ["salvează tot", null],
  ["confirm 1a", { kind: "confirm", label: "1a" }],
  ["Confirm 1a.3", { kind: "confirm", label: "1a.3" }],
  ["chat 2", { kind: "chat", label: "2" }],
  ["detalii 3A", { kind: "details", label: "3a" }],
  ["details 1", { kind: "details", label: "1" }],
  ["Salvează 1", { kind: "save", label: "1" }],
  ["save 1", { kind: "save", label: "1" }],
  ["Invită Ana Maria", { kind: "invite", name: "Ana Maria" }], ["invite Ana", { kind: "invite", name: "Ana" }],
  ["invită ana_maria_15", { kind: "invite", name: "ana_maria_15" }], ["invită @_ana.m", { kind: "invite", name: "@_ana.m" }],
  ["invită", null], ["invită a\nb", null], ["invită " + "x".repeat(31), null],
  ["prieteni", { kind: "friends" }], ["friends", { kind: "friends" }],
  ["scoate 2", { kind: "remove", number: 2 }], ["remove 2", { kind: "remove", number: 2 }], ["scoate 1a", null], ["scoate", null],
  ["Șterge datele mele!", { kind: "forget" }], ["delete my data", { kind: "forget" }], ["șterge", null], ["șterge datele", null],
  ["conectează", { kind: "connect" }], ["connect", { kind: "connect" }], ["deconectează", { kind: "disconnect" }], ["disconnect", { kind: "disconnect" }],
  ["ajutor", { kind: "help" }],
  ["Help!", { kind: "help" }],
  ["instalează", null], ["chat 1 2", null], ["confirm 1 2", null],
  ["nu instala 1", null], ["nu instalează 1", null], ["poți să instalezi 1?", null], ["instalează 1 mâine", null], ["", null],
];
for (const [input, expected] of cases)
  test(`comanda ${JSON.stringify(input)}`, () => assert.deepEqual(parseCommand(input), expected));
