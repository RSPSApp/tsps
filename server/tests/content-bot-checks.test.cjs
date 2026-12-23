// node --test tests/content-bot-checks.test.cjs
//
// Bots are players: content never asks whether a player is a bot. Bot behaviour lives in
// plugins/bots on the player SDK (plugins/player-sdk), and the agent MCP is its own tool.
// What remains below is listed on purpose, each with its reason; anything else fails here.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const ROOT = path.resolve(__dirname, "../plugins");
const OWNERS = ["bots/", "player-sdk/", "agent/"];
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
  "areas/wilderness/Statistics.Wilderness.js": "Wilderness statistics count people",
  "achievements/diaries/ArdougneIceBarrageDiary.AchievementDiaries.js": "the diary task needs a real opponent",
  // Random events would stop every bot script that doesn't answer them.
  "npcs/random-events/Common.RandomEvents.js": "bots get no random events unless their plan asks (randomEvents)",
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

// The engine: how many times each file may ask, and why. A count only goes down; a rule of the game for bots belongs in a plan option.
const ENGINE = path.resolve(__dirname, "../src/main/typescript/elvarg");
const ENGINE_ALLOWED = {
  "game/Sounds.ts": [2, "no sounds for a bot nobody watches"],
  "game/World.ts": [11, "update packets, regions and turns of bots nobody watches (fullSpeed), the login cap, bot counts"],
  "game/content/combat/Combat.ts": [1, "debug trace"],
  "game/entity/impl/Mobile.ts": [2, "no messages to a bot nobody watches"],
  "game/entity/impl/grounditem/ItemOnGroundManager.ts": [1, "no ground item packets to a bot nobody watches"],
  "game/entity/impl/player/Player.ts": [8, "the label itself, client-only packets, logging, area checks (fullSpeed), no wait for rewards on logout"],
  "game/model/container/shop/ShopManager.ts": [1, "no shop refresh to a bot nobody watches"],
  "game/model/movement/MovementQueue.ts": [5, "client-only packets, repath throttle, logging"],
  "game/model/movement/path/PathFinder.ts": [1, "how often a blocked path is reported"],
  "game/task/impl/PlayerDeath.ts": [1, "a bot's kill of a bot stays private unless its plan says otherwise (publicBotLoot)"],
  "net/NetworkBuilder.ts": [1, "connection handling"],
  "net/packet/PacketSender.ts": [1, "no packets to a bot nobody watches"],
};

test("the engine asks whether a player is a bot only where listed, and never more often", () => {
  const sources = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? sources(full) : /\.[jt]s$/.test(entry.name) ? [full] : [];
  });
  const wrong = [];
  const seen = new Set();
  for (const file of sources(ENGINE)) {
    const rel = path.relative(ENGINE, file).split(path.sep).join("/");
    const count = fs.readFileSync(file, "utf8").split("\n").filter((line) => /isPlayerBot|isUnwatchedBot/.test(line)).length;
    if (!count) continue;
    seen.add(rel);
    const limit = ENGINE_ALLOWED[rel]?.[0] ?? 0;
    if (count > limit) wrong.push(`${rel}: ${count} > ${limit}: remove the bot check (a game rule for bots is a plan option, docs/agents/bot-deployment.md)`);
    if (count < limit) wrong.push(`${rel}: ${count} < ${limit}: lower its number here`);
  }
  assert.deepEqual(wrong, []);
  assert.deepEqual(Object.keys(ENGINE_ALLOWED).filter((rel) => !seen.has(rel)), [], "a listed file no longer checks: take it off the list");
});

test("content exports no bot entry points", () => {
  const found = files(ROOT)
    .map((file) => path.relative(ROOT, file).split(path.sep).join("/"))
    .filter((rel) => !OWNERS.some((owner) => rel.startsWith(owner)) && !rel.startsWith("tools/"))
    .filter((rel) => /function start[A-Z]\w*Bot|function \w*ForBot\b|startBot[A-Z]/.test(fs.readFileSync(path.join(ROOT, rel), "utf8")));
  assert.deepEqual(found, []);
});
