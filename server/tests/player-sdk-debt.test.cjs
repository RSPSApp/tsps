// Run: node --test tests/player-sdk-debt.test.cjs
//
// OPEN DEBT: every place the four client groups still touch a live server object, counted per file and per kind, each kind with the
// named blocker that stops it being rebuilt from packets, the cache or the map. A ceiling is the count today; it can only go DOWN
// (lower it when a site goes), and a file or kind not listed here has a ceiling of zero. This is a to-do list, not the design:
// docs/player-sdk.md ("Open debt") lists the same items. It complements player-sdk-no-server-reads (which holds the per-file reasons).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");

const DIR = path.join(__dirname, "../plugins/player-sdk");
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const KINDS = {
  entities: [/getNearbyPlayersForUpdate|getNpcsNear|World\.getPlayers\(\)|World\.getNpcs\(\)|World\.getItems\(\)|World\.getObjects|ObjectManager|GroundItemManager/g,
    "players, NPCs, objects and ground items in view are projected from the server's lists: the entity-update and loc/ground-item packets are not decoded into the mirror"],
  instance: [/getPrivateArea/g, "instance tiles come from the player's private area: the instance region packet's template chunks are not decoded"],
  boats: [/getWorldEntit/g, "boats are read from the server's world entities: the world-entity packets are not mirrored"],
  ownTile: [/getLocation\(\)/g, "the player's own tile is read from the live player; the client knows it from the movement packets (ClientScene steps) and the reads should use that"],
  liveMovement: [/getMovementQueue|getCombat\(\)|TaskManager/g, "own-player admin actions and fallback branches for the agent MCP and bot host reading another player"],
  liveSkills: [/getSkillManager|getHitpoints\(\)/g, "fallback branches for the agent MCP and bot host reading another player (a script's own player reads the mirror)"],
  lookup: [/World\.getPlayerByName/g, "finding the SDK's own player object: identity plumbing for the mirror, the scene and the transport"],
  botFlag: [/isPlayerBot|getAttribute/g, "admin isBot, the bot-only transport path, and the saved script attribute store (script notes)"],
  events: [/emitCustomEvent|\.ask\(/g, "admin ask (plugin questions) and the host client's event plumbing"],
};

// file -> kind -> ceiling today
const CEILINGS = {
  "Sdk.PlayerSdk.js": { instance: 2, boats: 2, ownTile: 1, lookup: 2, botFlag: 2 },
  "Queries.PlayerSdk.js": { entities: 9, instance: 3, liveMovement: 9, liveSkills: 7, lookup: 10, botFlag: 6, events: 2 },
  "PlayerActions.PlayerSdk.js": { boats: 1 },
  "Messages.PlayerSdk.js": { botFlag: 1 },
  "Movement.PlayerSdk.js": { ownTile: 1, liveMovement: 1 },
  "Travel.PlayerSdk.js": { entities: 1, ownTile: 2 },
  "ClientScene.PlayerSdk.js": { entities: 2, instance: 2, ownTile: 5, liveSkills: 2 },
  "ObjectIndex.PlayerSdk.js": { instance: 6, ownTile: 0 },
  "ObjectReach.PlayerSdk.js": { instance: 1, ownTile: 2 },
  "WorldLists.PlayerSdk.js": { entities: 2, instance: 4, ownTile: 11, liveSkills: 4 }, // admin views (agent MCP context); ClientWorld projects from them
  "ClientView.PlayerSdk.js": { liveSkills: 1 },
  "LongRoutes.PlayerSdk.js": { instance: 2, ownTile: 0 },
  "NpcClusters.PlayerSdk.js": { entities: 1, instance: 1, ownTile: 1 },
  "PlayerSdk.plugin.js": { events: 3 }, // the plugin's own event wiring (login/logout), not a read a script can make
  "ScriptRuntime.PlayerSdk.js": { liveSkills: 1, botFlag: 1 },
};

test("no file of the SDK touches more live server objects than its ceiling, and every file is counted", () => {
  const files = fs.readdirSync(DIR).filter((name) => name.endsWith(".js") && name !== "Reasons.PlayerSdk.js"); // the reasons are prose, not code
  const failures = [];
  for (const file of files) {
    const text = strip(fs.readFileSync(path.join(DIR, file), "utf8"));
    for (const [kind, [pattern]] of Object.entries(KINDS)) {
      const found = (text.match(pattern) ?? []).length;
      const ceiling = CEILINGS[file]?.[kind] ?? 0;
      if (found > ceiling) failures.push(`${file}: ${kind} ${found} > ceiling ${ceiling} (${KINDS[kind][1]})`);
    }
  }
  assert.deepEqual(failures, [], "a new server read: build it from packets, the cache or the map, or name the blocker");
});

test("a ceiling is the count today: lower it when a site goes", () => {
  const stale = [];
  for (const [file, kinds] of Object.entries(CEILINGS)) {
    const text = strip(fs.readFileSync(path.join(DIR, file), "utf8"));
    for (const [kind, ceiling] of Object.entries(kinds)) {
      assert.ok(KINDS[kind], `${kind} is not a known kind`);
      const found = (text.match(KINDS[kind][0]) ?? []).length;
      if (found < ceiling) stale.push(`${file}: ${kind} is ${found}, ceiling ${ceiling}: lower it`);
    }
  }
  assert.deepEqual(stale, []);
});
