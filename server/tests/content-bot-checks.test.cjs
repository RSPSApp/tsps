// node --test tests/content-bot-checks.test.cjs
//
// Bots are players: content never asks whether a player is a bot. Bot behaviour lives in
// plugins/bot-scripts on the player SDK (plugins/player-sdk), and the agent MCP is its own tool.
// What remains below is listed on purpose, each with its reason; anything else fails here.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const ROOT = path.resolve(__dirname, "../plugins");
const OWNERS = ["bot-scripts/", "player-sdk/", "agent/"];
const ALLOWED = {
  // Server tooling: admin views count, list or watch bots; staff and player lists show people.
  "tools/WorldAdmin.plugin.js": "admin bot counts",
  "tools/adminpanel/Controller.AdminPanel.js": "admin panel actors",
  "tools/worldadmin/Players.WorldAdmin.js": "admin player list",
  "tools/worldadmin/BotScripts.WorldAdmin.js": "admin bot panel",
  "commands/PlayerCommands.plugin.js": "::players and ::staff list connected people",
  "interface/WorldMapPlayers.plugin.js": "admin world map marks bots",
  "persistence/SqlitePlayerPersistence.plugin.js": "no save history rows for bots (storage)",
  // PvP fairness: what killing a server-run account is worth (world-configurable), left as is.
  "combat/PvpStatistics.plugin.js": "bot kills and deaths counted apart",
  "combat/KillStreaks.plugin.js": "bot kill streaks",
  "areas/wilderness/Statistics.Wilderness.js": "Wilderness statistics count people",
  "items/LootKeys.plugin.js": "a bot's kill gives no loot key",
  "achievements/diaries/ArdougneIceBarrageDiary.AchievementDiaries.js": "the diary task needs a real opponent",
  // Random events would stop every bot script that doesn't answer them.
  "npcs/random-events/Common.RandomEvents.js": "bots get no random events",
};

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return files(full);
    return entry.name.endsWith(".js") ? [full] : [];
  });
}

test("content plugins don't ask whether a player is a bot", () => {
  const found = files(ROOT)
    .map((file) => path.relative(ROOT, file).split(path.sep).join("/"))
    .filter((rel) => !OWNERS.some((owner) => rel.startsWith(owner)))
    .filter((rel) => /isPlayerBot|isUnwatchedBot/.test(fs.readFileSync(path.join(ROOT, rel), "utf8")));
  assert.deepEqual(found.filter((rel) => !ALLOWED[rel]), [], "remove the bot check, or list the file here with its reason");
  assert.deepEqual(Object.keys(ALLOWED).filter((rel) => !found.includes(rel)), [], "a listed file no longer checks: take it off the list");
});

test("content exports no bot entry points", () => {
  const found = files(ROOT)
    .map((file) => path.relative(ROOT, file).split(path.sep).join("/"))
    .filter((rel) => !OWNERS.some((owner) => rel.startsWith(owner)) && !rel.startsWith("tools/"))
    .filter((rel) => /function start[A-Z]\w*Bot|function \w*ForBot\b|startBot[A-Z]/.test(fs.readFileSync(path.join(ROOT, rel), "utf8")));
  assert.deepEqual(found, []);
});
