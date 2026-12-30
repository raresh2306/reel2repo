import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig, removeSecrets } from "../src/config.ts";

const base = { IG_ACCESS_TOKEN: "secret-x", META_APP_SECRET: "y", WEBHOOK_VERIFY_TOKEN: "z" };
test("valorile implicite", () => {
  const c = loadConfig(base);
  assert.deepEqual([c.lang, c.geminiKey, c.installCodex, c.port, c.funnel], ["ro", null, false, 8787, true]);
});
test("eroarea numește cheia lipsă, nu valorile", () =>
  assert.throws(() => loadConfig({ ...base, META_APP_SECRET: " " }),
    (e: Error) => e.message.includes("META_APP_SECRET") && !e.message.includes("secret-x")));
test("respinge valori greșite", () => {
  assert.throws(() => loadConfig({ ...base, BOT_LANG: "fr" }), /BOT_LANG/);
  assert.throws(() => loadConfig({ ...base, PORT: "abc" }), /PORT/);
});
test("cheile sunt scoase din mediu, ca subprocesele să nu le primească", () => {
  const env = { ...base, GEMINI_API_KEY: "g", GITHUB_TOKEN: "h", PATH: "p" };
  removeSecrets(env);
  assert.deepEqual(env, { PATH: "p" });
});
