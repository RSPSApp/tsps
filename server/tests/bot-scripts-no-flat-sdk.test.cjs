// Run: node --test tests/bot-scripts-no-flat-sdk.test.cjs
//
// A script's `sdk` shows `client`, `data` and `llm` and nothing else (SCRIPT_SHOWN in Script.PlayerSdk.js); reading any other name
// throws, even behind `?.`. A call such as `sdk.getPrompt?.()` therefore breaks the script at run time (the Bounty Hunter bots stood in
// the fort for it). This fails on any such name in a script file.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const ROOT = path.join(__dirname, "..", "plugins", "bots", "bot-scripts");
const FLAT = /(?<![\w.])(?:sdk|S)\??\.(?!client\b|data\b|llm\b|allowAnyPlayer\b)([A-Za-z_]\w*)/g;

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? files(file) : entry.name.endsWith(".js") ? [file] : [];
  });
}

test("no script names a flat sdk method: it is sdk.client.* or sdk.data.*", () => {
  const found = [];
  for (const file of files(ROOT)) {
    fs.readFileSync(file, "utf8").split("\n").forEach((line, index) => {
      if (/^\s*(\/\/|\/?\*)/.test(line)) return;
      for (const match of line.matchAll(FLAT)) found.push(`${path.relative(ROOT, file)}:${index + 1} sdk.${match[1]}`);
    });
  }
  assert.deepEqual(found, []);
});
