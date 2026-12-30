import { test } from "node:test";
import assert from "node:assert/strict";
import { Pairing } from "../src/pairing.ts";

test("codul se schimbă după 5 încercări greșite sau 10 minute", () => {
  let now = 0;
  const shown: string[] = [];
  const pairing = new Pairing((code) => shown.push(code), () => now);
  const first = pairing.check("x")!;
  assert.match(first, /^\d{6}$/);
  for (let i = 0; i < 4; i++) pairing.check("x");
  assert.equal(shown.length, 1);
  pairing.check("x");
  assert.equal(shown.length, 2);
  now = 10 * 60_000 + 1;
  pairing.check(shown[1]!);
  assert.equal(shown.length, 3);
  assert.equal(pairing.check(shown[2]!), shown[2]);
});
