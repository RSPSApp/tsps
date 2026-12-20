"use strict";

// The PvP engine began as a server-side brain and still reaches the SDK through side doors a new script must not use
// (docs/agents/bot-scripts.md, "Building a new script"): requiring any module under plugins/player-sdk/ (with or without
// its extension) or the PvP engine's `pvp/Game.BotScripts` (its `server()` door), and `sdk.client.read.client(handle)`,
// which hands out an SDK for another player. This test grandfathers the files that
// do it today and fails any other script. The lists only shrink: removing a file from a list is always fine, adding one
// is not allowed (a new script takes `sdk` from its context and passes it down).

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const SCRIPTS = path.join(__dirname, "..", "plugins", "bots", "bot-scripts");

const LEGACY_REQUIRES = new Set([
  "BotState.BotScripts.js",
  "pvp/Game.BotScripts.js",
  "pvp/MovementRules.BotScripts.js",
  "pvp/PvpChatter.BotScripts.js",
  "pvp/PvpEffects.BotScripts.js",
  "pvp/PvpRuntime.BotScripts.js",
]);

const LEGACY_READ_CLIENT = new Set([
  "pvp/PvpDefensiveActionNode.BotScripts.js",
  "pvp/PvpEffects.BotScripts.js",
  "pvp/PvpLoadoutPolicy.BotScripts.js",
  "pvp/PvpPressureCombatPolicy.BotScripts.js",
  "pvp/PvpSpecialAttackPolicy.BotScripts.js",
  "pvp/PvpValidateEngagementNode.BotScripts.js",
]);

const INTERNALS = /require\(\s*["'](?:[^"']*player-sdk\/\w+\.PlayerSdk|[^"']*pvp\/Game\.BotScripts)(\.c?js)?["']\s*\)/;
const READ_CLIENT = /\bread\.client\s*\(/;
const COMMENT = /^\s*(\/\/|\/?\*)/;

function filesUnder(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(full);
    return /\.(c?js)$/.test(entry.name) ? [full] : [];
  });
}

function offenders(pattern, allowed) {
  const found = [];
  const seen = new Set();
  for (const file of filesUnder(SCRIPTS)) {
    const rel = path.relative(SCRIPTS, file).split(path.sep).join("/");
    const hit = fs.readFileSync(file, "utf8").split("\n").some((line) => !COMMENT.test(line) && pattern.test(line));
    if (!hit) continue;
    seen.add(rel);
    if (!allowed.has(rel)) found.push(rel);
  }
  return { found, stale: [...allowed].filter((rel) => !seen.has(rel)) };
}

test("a new script requires no SDK module and not pvp/Game.BotScripts; it takes sdk from its context", () => {
  assert.deepEqual(offenders(INTERNALS, LEGACY_REQUIRES).found, []);
});

test("a new script never calls read.client(handle); only the PvP engine still does", () => {
  assert.deepEqual(offenders(READ_CLIENT, LEGACY_READ_CLIENT).found, []);
});

test("the legacy lists only shrink: a file that no longer does it is removed from the list", () => {
  assert.deepEqual(offenders(INTERNALS, LEGACY_REQUIRES).stale, []);
  assert.deepEqual(offenders(READ_CLIENT, LEGACY_READ_CLIENT).stale, []);
});
