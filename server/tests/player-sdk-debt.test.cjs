// Run: node --test tests/player-sdk-debt.test.cjs
//
// Every place the player SDK still touches a live server object, counted per file and per kind, each count with the true reason it
// stays. A script's reads are built from what its client was sent (the mirror: packets decoded into the scene, its widgets and
// varps) and from what a client has locally (the cache and the map). What is left here is not a client read: the SDK's handles
// (server objects found by the index the client was sent), the one map layer of an instance, the static NPC map, and the reads made
// for the plan, the agent MCP and the bot host about another player. A ceiling is the count today and can only go DOWN; a file or a
// kind not listed has a ceiling of zero, so a new server read fails here: build it from packets, the cache or the map instead.
// docs/player-sdk.md ("What is left: no open debt, the remaining server reads and their reasons") lists the same items.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");

const DIR = path.join(__dirname, "../plugins/player-sdk");
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const KINDS = {
  // the server's lists of players, NPCs, objects and ground items (a client has its decoded scene instead)
  entities: /World\.(?:getPlayers|getNpcs)\(\)(?!\.(?:get|forEach)\()|World\.getItems\(\)|World\.getObjects|ObjectManager|GroundItemManager|getNearbyPlayersForUpdate|getNpcsNear|getLocalPlayers|getLocalNpcs/g,
  // a player's instance (a client has its region rebuild's palette instead)
  instance: /getPrivateArea\s*\??\.?\s*\(|getTemplateObjects|\.getChunk\(/g,
  // the server's boats (a client has its world-entity frames instead)
  boats: /getBoatAboard|BoatManager\.(?:all|getBoat|getSpec|getDeck|rootLocation)\b/g,
  // a live player's or NPC's tile (a client has its player and NPC sync instead; a map object's tile is the map's)
  ownTile: /(?<!\bobject\??)\.getLocation\??\.?\(\)/g,
  // the server object behind an index or a name
  handles: /World\.(?:getPlayers|getNpcs)\(\)\.get\(|getPlayerByName/g,
  // every player in the world
  planReads: /World\.getPlayers\(\)\.forEach/g,
  liveMovement: /getMovementQueue|getCombat\(\)|TaskManager/g,
  liveSkills: /getSkillManager|getHitpoints\(\)/g,
  botFlag: /isPlayerBot|getAttribute/g,
  events: /emitCustomEvent|\.ask\(/g,
};

// The reasons, shared by the files they apply to.
const HANDLES = "a handle: the SDK's handles and its own player are server objects, found by the index or name the client knows; identity only, nothing is read from them";
const ELSEWHERE = "the agent MCP's, the plan's and the bot host's reads of a player that is not the script's own (sdk.client.read's 'self' reads are the decoded scene; a script never reaches these branches)";

// file -> kind -> [ceiling today, why it stays]
const CEILINGS = {
  "ClientScene.PlayerSdk.js": { handles: [2, HANDLES] },
  "ClientView.PlayerSdk.js": {
    ownTile: [1, "the event log's copy of a sender call's argument: a loc's tile as its packet carries it"],
    liveSkills: [1, "a stat packet's values, recorded as the sender sends them (what the packet carries), and the snapshot the client got at login before the mirror started"],
  },
  "Messages.PlayerSdk.js": { botFlag: [1, "a stand-in for the prayer table's Ruinous Powers book lookup, answered from the client's own varbit: no server read"] },
  "Movement.PlayerSdk.js": { liveMovement: [1, "an own-player admin action for the agent MCP (HACKS: it throws for a script)"] },
  "NpcClusters.PlayerSdk.js": Object.fromEntries(["entities", "instance", "ownTile"].map((kind) => [kind, [1,
    "the NPC map: where the world's NPCs spawn (the content plugins' startup spawns are not in the spawn files), read once as static world knowledge, like the wiki's; never an NPC's live state"]])),
  "ObjectReach.PlayerSdk.js": { instance: [1,
    "mapLayer: the instance whose template map the client's region rebuild loaded, taken for its collision and locs (a static copy a client builds the same from the palette), and only when the client was told it is in one"] },
  "PlayerSdk.plugin.js": { events: [3, "the plugin's own event wiring (login, logout), not a read a script can make"] },
  "Queries.PlayerSdk.js": {
    entities: [3, ELSEWHERE], boats: [3, ELSEWHERE], ownTile: [4, ELSEWHERE], liveMovement: [9, ELSEWHERE], liveSkills: [7, ELSEWHERE],
    handles: [11, HANDLES],
    instance: [1, "which instance a player is in (PLAN_READS, the plan's trigger and briefing; never on a script's sdk): Pest Control's area is on the real map, so its client is not told of one"],
    planReads: [3, "the plan's rosters (realPlayers, realPlayersInWilderness, allPlayers): PLAN_READS, never on a script's sdk"],
    botFlag: [6, "isBot, online and a bot's owner (PLAN_READS, the plan's), the plan's rosters, and the saved script-attribute store (script notes)"],
    events: [2, "the agent MCP's ask (plugin questions) and the bot host's immediate client's event plumbing"],
  },
  "ScriptRuntime.PlayerSdk.js": {
    ownTile: [1, "the bot host's progress watchdog (is a deployed bot moving), not a script read"],
    liveSkills: [1, "the bot host's progress watchdog (is a deployed bot gaining experience), not a script read"],
    botFlag: [1, "the bot host deploys a script with its saved parameters (a persisted attribute)"],
  },
  "Sdk.PlayerSdk.js": {
    handles: [2, HANDLES],
    botFlag: [1, "attach a server bot's input queue, read at its turn as a client's is"],
  },
};

const count = (file, kind) => (strip(fs.readFileSync(path.join(DIR, file), "utf8")).match(KINDS[kind]) ?? []).length;

test("no file of the SDK touches more live server objects than its ceiling, and every file is counted", () => {
  const files = fs.readdirSync(DIR).filter((name) => name.endsWith(".js") && name !== "Reasons.PlayerSdk.js"); // the reasons are prose
  const failures = [];
  for (const file of files) {
    for (const kind of Object.keys(KINDS)) {
      const found = count(file, kind);
      const ceiling = CEILINGS[file]?.[kind]?.[0] ?? 0;
      if (found > ceiling) failures.push(`${file}: ${kind} ${found} > ceiling ${ceiling}`);
    }
  }
  assert.deepEqual(failures, [], "a new server read: build it from packets, the cache or the map");
});

test("a ceiling is the count today, with its reason: lower it when a site goes", () => {
  const stale = [];
  for (const [file, kinds] of Object.entries(CEILINGS)) {
    for (const [kind, [ceiling, reason]] of Object.entries(kinds)) {
      assert.ok(KINDS[kind], `${kind} is not a known kind`);
      assert.ok(typeof reason === "string" && reason.length > 20, `${file}: ${kind} names why it stays`);
      const found = count(file, kind);
      if (found < ceiling) stale.push(`${file}: ${kind} is ${found}, ceiling ${ceiling}: lower it`);
    }
  }
  assert.deepEqual(stale, []);
});

test("what a client is sent is never read from the server: players, NPCs, locs, boats and instances come from packets", () => {
  // The script-facing modules: their only server touches are handles (identity) and the one map layer.
  for (const file of ["ClientScene.PlayerSdk.js", "ClientWorld.PlayerSdk.js", "Scene.PlayerSdk.js", "Sync.PlayerSdk.js", "Frames.PlayerSdk.js",
    "Travel.PlayerSdk.js", "LongRoutes.PlayerSdk.js", "ObjectIndex.PlayerSdk.js", "Movement.PlayerSdk.js", "PlayerActions.PlayerSdk.js"]) {
    for (const kind of ["entities", "instance", "boats", "ownTile"]) assert.equal(count(file, kind), 0, `${file}: ${kind}`);
  }
});
