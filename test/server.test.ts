import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createWebhookServer } from "../src/server.ts";

const received: unknown[] = [];
let failing = false;
const server = createWebhookServer({
  appSecret: "s", verifyToken: "v",
  onEvent: async (event) => { if (failing) throw new Error("disk"); received.push(event); },
});
let base = "";
before(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/webhook`;
});
after(() => server.close());
const sign = (body: string) => "sha256=" + createHmac("sha256", "s").update(body).digest("hex");
const post = (body: string, signature = sign(body)) => fetch(base, { method: "POST", body, headers: { "x-hub-signature-256": signature } });

test("verificarea Meta", async () => {
  const ask = (token: string) => fetch(`${base}?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=77`);
  const ok = await ask("v");
  assert.deepEqual([ok.status, await ok.text(), (await ask("x")).status], [200, "77", 403]);
});
test("acceptă doar mesaje semnate", async () => {
  assert.equal((await post('{"a":1}')).status, 200);
  assert.deepEqual(received, [{ a: 1 }]);
  for (const bad of ["", "sha256=00", sign("alt text"), "x".repeat(71)]) assert.equal((await post('{"a":2}', bad)).status, 401);
  assert.equal(received.length, 1);
});
test("dacă salvarea eșuează, Meta trebuie să reîncerce", async () => {
  failing = true;
  assert.equal((await post('{"a":3}')).status, 500);
  failing = false;
});
test("respinge JSON invalid, corp prea mare și alte căi", async () => {
  assert.equal((await post("{")).status, 400);
  assert.equal((await post("x".repeat(1_100_000))).status, 413);
  assert.equal((await fetch(base.replace("/webhook", "/"))).status, 404);
  assert.equal((await fetch(base, { method: "PUT" })).status, 405);
});
