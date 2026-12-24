// Run: node --test tests/pvp-fighter-smarter-prayer.test.cjs
// The pvp_fighter's "smarter prayer" option (issue 8212), on the real prayer review against a stand-in `sdk` (no server).
"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const Prayers = require("../plugins/bots/bot-scripts/pvp-fighter/Prayers.BotScripts");
const { profileOf } = require("../plugins/bots/bot-scripts/pvp-fighter/Profiles.BotScripts");

const P = { PROTECT_ITEM: 1, PROTECT_FROM_MELEE: 2, PROTECT_FROM_MISSILES: 3, PROTECT_FROM_MAGIC: 4, SMITE: 5, PIETY: 6 };
const PROTECTIONS = [P.PROTECT_FROM_MELEE, P.PROTECT_FROM_MISSILES, P.PROTECT_FROM_MAGIC];

/** A bot in a fight with a whip user; `foePrays` is the prayer over that player's head. */
function fight({ canSmite = true } = {}) {
  const world = { on: new Set(), foePrays: null, tick: 0, state: {} };
  const read = {
    self: () => "me", tick: () => world.tick, name: (h) => h, equipment: () => [], inventory: () => [], prayerActive: (h, id) => h === "me" && world.on.has(id),
    target: (h) => (h === "me" ? "foe" : "me"), attacker: () => null, casting: () => false, autocastSpell: () => null,
    overheadPrayers: () => { const shown = []; if (world.foePrays) shown[world.foePrays] = true; return shown; },
  };
  const sdk = {
    client: {
      read,
      queries: { canPray: (_h, id) => id !== P.SMITE || canSmite, staffEquipped: () => false, weaponInterface: () => "WHIP", attackReadyIn: () => true },
      write: { togglePrayer: (id) => { if (!world.on.delete(id)) world.on.add(id); } },
    },
    data: {
      server: { prayers: P, overheadPrayers: [...PROTECTIONS, P.SMITE], protectionPrayers: PROTECTIONS, protectingPrayer: (style) => ({ melee: 2, ranged: 3, magic: 4 })[style], tickMs: 600 },
      db: { itemValue: () => null },
    },
  };
  /** One review; the overhead that is on afterwards. */
  world.look = (options = {}) => {
    world.tick++;
    Prayers.review(sdk, world.state, "foe", profileOf("veteran"), { nowMs: world.tick * 600, force: true, ...options });
    return [...PROTECTIONS, P.SMITE].filter((id) => world.on.has(id));
  };
  return world;
}

test("off: it protects against its opponent's style whether or not the opponent prays", () => {
  assert.deepEqual(fight().look(), [P.PROTECT_FROM_MELEE]);
});

test("on: it smites a player who uses no protection prayer, and keeps its offensive prayer", () => {
  const world = fight();
  assert.deepEqual(world.look({ smarter: true }), [P.SMITE]);
  assert.ok(world.on.has(P.PIETY));
});

test("on: once the player protects, it protects for the rest of the fight", () => {
  const world = fight();
  world.look({ smarter: true });
  world.foePrays = P.PROTECT_FROM_MAGIC;
  assert.deepEqual(world.look({ smarter: true }), [P.PROTECT_FROM_MELEE]);
  world.foePrays = null;
  assert.deepEqual(world.look({ smarter: true }), [P.PROTECT_FROM_MELEE], "a flicked prayer still counts");
});

test("on: a protection seen between two reviews counts", () => {
  const world = fight();
  world.look({ smarter: true });
  world.state.nextPrayerAt = Infinity;
  world.foePrays = P.PROTECT_FROM_MELEE;
  world.look({ smarter: true, force: false });
  world.foePrays = null;
  assert.deepEqual(world.look({ smarter: true }), [P.PROTECT_FROM_MELEE]);
});

test("on: the opponent's Smite is not a protection prayer", () => {
  const world = fight();
  world.foePrays = P.SMITE;
  assert.deepEqual(world.look({ smarter: true }), [P.SMITE]);
});

test("on, without the level for Smite: no overhead against a player who does not protect", () => {
  assert.deepEqual(fight({ canSmite: false }).look({ smarter: true }), []);
});

test("a Smite-only site stays Smite only, whatever the opponent prays", () => {
  const world = fight();
  world.foePrays = P.PROTECT_FROM_MELEE;
  assert.deepEqual(world.look({ smarter: true, smiteOnly: true }), [P.SMITE]);
});
