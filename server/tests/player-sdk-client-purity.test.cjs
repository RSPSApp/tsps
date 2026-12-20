// Run: node --test tests/player-sdk-client-purity.test.cjs
//
// `sdk.client` is what a client sees and does: read = server-sent state and the script's own notes; queries = derived only from
// `client.read` and constants; write = one client message, no server lookups; actions = the other three plus waits. Static facts
// (the cache's definitions, the map's collision) are `sdk.data.cache|db`, not `sdk.client`.
//
// This ratchet counts, per method of `read`, `queries` and `write`, the direct uses of a static-definition accessor in the
// implementation: CacheDefinitions, ItemDefinition, NpcDefinition, ObjectDefinition, RegionManager and the collision map. A method
// not listed has a ceiling of ZERO. A ceiling is the count today and can only go DOWN (never raise one): move the fact to
// `sdk.data` (docs/player-sdk.md, "Moving an entry"), or build it from packets. The reasons say why each one stays today.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
require("../dist/Server").Server.installProductionPathResolver();
const Groups = require("../plugins/player-sdk/Groups.PlayerSdk");
const { PlayerSDK } = require("../plugins/player-sdk/Sdk.PlayerSdk");
const { PlayerActions } = require("../plugins/player-sdk/PlayerActions.PlayerSdk");

const DIR = path.join(__dirname, "../plugins/player-sdk");
const ACCESSORS = /CacheDefinitions|ItemDefinition|NpcDefinition|ObjectDefinition|RegionManager|CollisionMap|\bCollision\b/g;
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

function bodies(file, className) {
  const out = new Map();
  for (const path of require("./helpers/sdk-files.cjs").byOwner().get(file)) {
    const lines = fs.readFileSync(path, "utf8").split("\n");
    // the core's class, or a topic file's mixin class (any `class` at the left margin)
    for (let c = 0; c < lines.length; c++) {
      if (!/^class \w+/.test(lines[c]) || (path.endsWith(file) && !lines[c].startsWith(`class ${className}`))) continue;
      const start = c;
      const end = lines.findIndex((line, i) => i > start && line === "}");
      for (let i = start + 1; i < end; i++) {
        const match = /^ {2}(?:static )?(?:async )?(?:get )?([a-zA-Z_#]\w*)\(.*\) \{$/.exec(lines[i]);
        if (!match || ["if", "for", "while", "switch", "catch"].includes(match[1])) continue;
        let j = i + 1;
        while (j < end && lines[j] !== "  }") j++;
        out.set(match[1], strip(lines.slice(i + 1, j).join("\n")));
        i = j;
      }
    }
  }
  return out;
}

const sdkBodies = bodies("Sdk.PlayerSdk.js", "PlayerSDK");
const queryBodies = bodies("Queries.PlayerSdk.js", "ClientQueries");
const layout = Groups.layout(PlayerSDK, PlayerActions);

const ITEM_RULE = "an item's stat or requirement read from its definition, combined with the player's own packet-built worn gear; to go to sdk.data.db's item stats";
const MAP_RULE = "a map fact in the player's own map layer (an instance's template map the client's region rebuild loaded): per player, so not a static sdk.data entry";
const CEILINGS = {
  read: {},
  queries: {
    weaponInterface: [1, ITEM_RULE], staffEquipped: [1, ITEM_RULE], onCooldown: [1, ITEM_RULE], getCombatStyle: [1, ITEM_RULE],
    getWorldEntities: [1, "the cache's name for a world entity (boat) the client's frame names by id"],
    maxHit: [1, ITEM_RULE], strengthBonus: [1, ITEM_RULE], attackReach: [1, ITEM_RULE], canWear: [1, ITEM_RULE],
    tileBlocked: [1, MAP_RULE], projectileClear: [1, MAP_RULE], fireTileClear: [2, MAP_RULE],
    canReachEntity: [1, "an NPC's size from its definition (the client's cache has the same)"],
    fishingOption: [1, "a fishing spot's options from the NPC definition (the client's cache has the same)"],
    bestTool: [1, "tool tiers from the item cache"],
  },
  write: {
    sendInteractLoc: [2, "a loc's actions and size from the cache, to pick the option index a client would click"],
    sendInteractNpc: [1, "an NPC's actions from the cache, to pick the option index a client would click"],
    sendBankWear: [1, "the item cache, to find the slot a wear click names"],
  },
};
const MESSAGES_CEILING = [9, "the message builders read the cache for ids and option indexes (a client has the same cache); builders only"];

const count = (body) => (body.match(ACCESSORS) ?? []).length;

for (const group of ["read", "queries", "write"]) {
  test(`sdk.client.${group}: no method reaches for a static-definition accessor beyond its ceiling (only down)`, () => {
    const over = [];
    for (const entry of layout[group].values()) {
      if (entry.owner !== "sdk") continue;
      const body = sdkBodies.get(entry.name) ?? queryBodies.get(entry.name) ?? "";
      const ceiling = CEILINGS[group][entry.name]?.[0] ?? 0;
      if (count(body) > ceiling) over.push(`${group}.${entry.name}: ${count(body)} > ${ceiling}`);
    }
    assert.deepEqual(over, []);
  });

  test(`sdk.client.${group}: every ceiling names a method that still exists and still needs it (the list only shrinks)`, () => {
    const stale = [];
    for (const [name, [ceiling, reason]] of Object.entries(CEILINGS[group])) {
      const entry = [...layout[group].values()].find((candidate) => candidate.name === name);
      const body = entry && (sdkBodies.get(name) ?? queryBodies.get(name) ?? "");
      if (!entry || count(body) < ceiling) stale.push(`${group}.${name}: now ${entry ? count(body) : "gone"}, ceiling ${ceiling}: lower it`);
      assert.ok(reason.length > 20, `${name} needs a reason`);
    }
    assert.deepEqual(stale, []);
  });
}

test("the message builders' accessor uses only go down", () => {
  const text = strip(fs.readFileSync(path.join(DIR, "Messages.PlayerSdk.js"), "utf8"));
  assert.ok(count(text) <= MESSAGES_CEILING[0], `Messages.PlayerSdk.js: ${count(text)} > ${MESSAGES_CEILING[0]}`);
  assert.ok(count(text) >= MESSAGES_CEILING[0], `lower MESSAGES_CEILING to ${count(text)}`);
});

test("the pure map and definition facts a script asks for live in sdk.data, not sdk.client", () => {
  const { entriesOf } = require("../plugins/player-sdk/DataBuckets.PlayerSdk");
  assert.ok(entriesOf().cache.includes("water"), "water is a map fact: sdk.data.cache.water");
  assert.ok(![...layout.queries.values()].some((entry) => entry.name === "water"), "and not a client query");
});
