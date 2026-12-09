// The two bot frameworks stay apart: the PlayerBots plugin (plugins/bots, the brain and its
// activities) and the player SDK with its ScriptBots (plugins/sdk, plugins/scriptbots) never
// require each other's files, so each runs, changes and can be removed without the other.
// node --test tests/bot-frameworks-disjoint.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");

const PLUGINS = path.join(__dirname, "..", "plugins");

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : files(full);
    return /\.(c?js)$/.test(entry.name) ? [full] : [];
  });
}

/** Every relative require of a file, resolved to a path under plugins/. */
function requiresOf(file) {
  const source = fs.readFileSync(file, "utf8");
  const found = [];
  for (const match of source.matchAll(/require\(\s*["'`](\.{1,2}\/[^"'`]+)["'`]\s*\)/g)) {
    found.push(path.relative(PLUGINS, path.resolve(path.dirname(file), match[1])));
  }
  return found;
}

function crossings(from, forbidden) {
  const bad = [];
  for (const file of files(path.join(PLUGINS, from))) {
    for (const target of requiresOf(file)) {
      if (forbidden.some((dir) => target === dir || target.startsWith(`${dir}${path.sep}`))) {
        bad.push(`${path.relative(PLUGINS, file)} -> ${target}`);
      }
    }
  }
  return bad;
}

test("the PlayerBots plugin requires nothing of the player SDK or ScriptBots", () => {
  assert.deepEqual(crossings("bots", ["sdk", "scriptbots"]), []);
});

test("the player SDK and ScriptBots require nothing of the PlayerBots plugin", () => {
  assert.deepEqual(crossings("sdk", ["bots"]), []);
  assert.deepEqual(crossings("scriptbots", ["bots"]), []);
});

test("the player SDK requires nothing of ScriptBots: scripts build on the SDK, not the reverse", () => {
  assert.deepEqual(crossings("sdk", ["scriptbots"]), []);
});

test("the minigames require nothing of the PlayerBots plugin: their bots are ScriptBots bots", () => {
  assert.deepEqual(crossings("minigames", ["bots"]), []);
});
