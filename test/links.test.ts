import { test } from "node:test";
import assert from "node:assert/strict";
import { commentKeyword, findGitHubRepos, hasOtherLink } from "../src/links.ts";

const names = (text: string) => findGitHubRepos(text).map((i) => `${i.owner}/${i.name}`);
test("descrierea reală", () =>
  assert.deepEqual(names("1. Ponytail (github.com/DietrichGebert/ponytail)\n→ x\n3. ICM (github.com/RinDig/icm-architect)\n→ y"),
    ["DietrichGebert/ponytail", "RinDig/icm-architect"]));
test("forme de link", () => {
  assert.deepEqual(names("https://github.com/a/b.git, http://www.github.com/c/d/tree/main?x=1 și GitHub.com/e/f."), ["a/b", "c/d", "e/f"]);
  assert.deepEqual(names("github.com/a/b github.com/A/B"), ["a/b"]);
});
test("ignoră ce nu e repo", () =>
  assert.deepEqual(names("github.com/topics/ai github.com/owner gist.github.com/a/b notgithub.com/a/b github.com.evil.com/a/b github.com/a/.. github.com/stars/u github.com/readme/x github.com/-x/y"), []));
test("dovada e linia din text", () => assert.equal(findGitHubRepos("x\n→ Tool: github.com/a/b\ny")[0]?.evidence, "→ Tool: github.com/a/b"));
test("cuvântul de comentat", () => {
  for (const [text, word] of [
    ['Comment "AI" to get it', "AI"], ["comment LINK and I'll send it", "LINK"], ["Comentează „repo” și ți-l trimit", "repo"],
    ["Comment the word SKILLS below", "SKILLS"], ["COMENTEAZĂ LINK", "LINK"], ["Comentează cu „LINK”", "LINK"], ["Comentați „LINK”", "LINK"], ["Comment with \"LINK\"", "LINK"], ["Comenteaza\u0306 LINK", "LINK"],
    ["COMMENT BELOW", null], ["Comment NOW", null], ["leave a comment below", null], ["Comment below!", null], ["comments are open", null],
  ] as const) assert.equal(commentKeyword(text), word, text);
});
test("alt link", () => {
  assert.equal(hasOtherLink("https://notion.so/x"), true);
  assert.equal(hasOtherLink("https://github.com/a/b"), false);
  assert.equal(hasOtherLink("superpowers de obra"), false);
});
