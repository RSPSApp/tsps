"use strict";

// The old PvP engine began as a server-side brain and reached the SDK through side doors no script may use
// (docs/agents/bot-scripts.md, "Building a new script"): requiring anything under plugins/player-sdk/ (any depth, with
// or without its extension: `plan/Plan.PlayerSdk`, `PlayerSdk.plugin` and `data/server.json` count too), the PvP
// engine's `pvp/Game.BotScripts` (its `server()` door) from anywhere, including `./Game.BotScripts` from inside `pvp/`,
// and `sdk.client.read.client(handle)`, which hands out an SDK for another player. This test grandfathers, by exact file,
// the files that did it (three lists, all empty now that the engine is gone) and fails any script that does. The lists only shrink:
// removing a file from a list is always fine, adding one is not allowed (a new script takes `sdk` from its context and
// passes it down).

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const SCRIPTS = path.join(__dirname, "..", "plugins", "bots", "bot-scripts");

const LEGACY_REQUIRES = new Set([]);

// The old PvP engine (pvp/) is gone: no file may reach a Game.server() door again.
const LEGACY_PVP_GAME = new Set([]);

const LEGACY_READ_CLIENT = new Set([]);

const INTERNALS = /require\(\s*["'](?:[^"']*player-sdk\/[^"']+|[^"']*pvp\/Game\.BotScripts(\.c?js)?)["']\s*\)/;
const PVP_GAME = /require\(\s*["'](?:\.\.?\/)+Game\.BotScripts(\.c?js)?["']\s*\)/;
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

test("no file requires ./Game.BotScripts (the Game.server() door)", () => {
  assert.deepEqual(offenders(PVP_GAME, LEGACY_PVP_GAME).found, []);
});

test("no script calls read.client(handle)", () => {
  assert.deepEqual(offenders(READ_CLIENT, LEGACY_READ_CLIENT).found, []);
});

test("the legacy lists only shrink: a file that no longer does it is removed from the list", () => {
  assert.deepEqual(offenders(INTERNALS, LEGACY_REQUIRES).stale, []);
  assert.deepEqual(offenders(PVP_GAME, LEGACY_PVP_GAME).stale, []);
  assert.deepEqual(offenders(READ_CLIENT, LEGACY_READ_CLIENT).stale, []);
});
