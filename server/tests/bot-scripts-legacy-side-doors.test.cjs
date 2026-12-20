"use strict";

// The PvP engine began as a server-side brain and still reaches the SDK through side doors a new script must not use
// (docs/agents/bot-scripts.md, "Building a new script"): requiring anything under plugins/player-sdk/ (any depth, with
// or without its extension: `plan/Plan.PlayerSdk`, `PlayerSdk.plugin` and `data/server.json` count too), the PvP
// engine's `pvp/Game.BotScripts` (its `server()` door) from anywhere, including `./Game.BotScripts` from inside `pvp/`,
// and `sdk.client.read.client(handle)`, which hands out an SDK for another player. This test grandfathers, by exact file,
// the files that do it today (three lists) and fails any other script, a new pvp/ file included. The lists only shrink:
// removing a file from a list is always fine, adding one is not allowed (a new script takes `sdk` from its context and
// passes it down).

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

// PvP engine files that reach Game.server() through a relative `./Game.BotScripts` require inside pvp/.
const LEGACY_PVP_GAME = new Set([
  "pvp/AvengeOpponentPolicy.BotScripts.js",
  "pvp/EatFoodActionNode.BotScripts.js",
  "pvp/FightObserver.BotScripts.js",
  "pvp/FreezeMemory.BotScripts.js",
  "pvp/NodeContext.BotScripts.js",
  "pvp/PvpAssignment.BotScripts.js",
  "pvp/PvpChatter.BotScripts.js",
  "pvp/PvpCombatExecutionNode.BotScripts.js",
  "pvp/PvpCombatRuntimeCache.BotScripts.js",
  "pvp/PvpController.BotScripts.js",
  "pvp/PvpDefensiveActionNode.BotScripts.js",
  "pvp/PvpEffects.BotScripts.js",
  "pvp/PvpFight.BotScripts.js",
  "pvp/PvpFreezeAndKiteNode.BotScripts.js",
  "pvp/PvpJumpKilledTargetNode.BotScripts.js",
  "pvp/PvpJumpOnKillPolicy.BotScripts.js",
  "pvp/PvpKits.BotScripts.js",
  "pvp/PvpLoadoutPolicy.BotScripts.js",
  "pvp/PvpPressureCombatPolicy.BotScripts.js",
  "pvp/PvpSeekIndex.BotScripts.js",
  "pvp/PvpSpecialAttackPolicy.BotScripts.js",
  "pvp/PvpTargetFilters.BotScripts.js",
  "pvp/PvpTargetSelectionPolicy.BotScripts.js",
  "pvp/PvpTimingPolicy.BotScripts.js",
  "pvp/PvpValidateEngagementNode.BotScripts.js",
  "pvp/PvpVengeanceNode.BotScripts.js",
  "pvp/ReplenishAfterKillNode.BotScripts.js",
  "pvp/WildernessHotspotRegistry.BotScripts.js",
]);

const LEGACY_READ_CLIENT = new Set([
  "pvp/PvpDefensiveActionNode.BotScripts.js",
  "pvp/PvpEffects.BotScripts.js",
  "pvp/PvpLoadoutPolicy.BotScripts.js",
  "pvp/PvpPressureCombatPolicy.BotScripts.js",
  "pvp/PvpSpecialAttackPolicy.BotScripts.js",
  "pvp/PvpValidateEngagementNode.BotScripts.js",
]);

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

test("no new pvp/ file requires ./Game.BotScripts (the Game.server() door); only today's engine files do", () => {
  assert.deepEqual(offenders(PVP_GAME, LEGACY_PVP_GAME).found, []);
});

test("a new script never calls read.client(handle); only the PvP engine still does", () => {
  assert.deepEqual(offenders(READ_CLIENT, LEGACY_READ_CLIENT).found, []);
});

test("the legacy lists only shrink: a file that no longer does it is removed from the list", () => {
  assert.deepEqual(offenders(INTERNALS, LEGACY_REQUIRES).stale, []);
  assert.deepEqual(offenders(PVP_GAME, LEGACY_PVP_GAME).stale, []);
  assert.deepEqual(offenders(READ_CLIENT, LEGACY_READ_CLIENT).stale, []);
});
