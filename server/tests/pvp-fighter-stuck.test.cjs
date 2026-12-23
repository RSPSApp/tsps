// Run: node --test tests/pvp-fighter-stuck.test.cjs
// The pvp_fighter behaviours reported in issue 8420, played against a stand-in `sdk` (no server): it does not lock up on a staff
// that refuses its autocast, turns on whoever is hitting it, lets go of an opponent it may not attack, stays on (and returns to)
// PvP ground, and draws its KO weapon only once the opponent is at half health.
"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const dir = "../plugins/bots/bot-scripts/pvp-fighter/";
const Fighter = require(dir + "Fighter.BotScripts");
const Gear = require(dir + "Gear.BotScripts");
const Magic = require(dir + "Magic.BotScripts");
const Movement = require(dir + "Movement.BotScripts");
const Special = require(dir + "Special.BotScripts");
const { profileOf } = require(dir + "Profiles.BotScripts");

const ME = "me", FOE = "foe", OTHER = "other";
const WHIP = 4151, MAUL = 4153, BOW = 861, STAFF = 11791, SHARK = 385;
const WEAPON = 3, AMMO = 13;
const ITEMS = {
  [WHIP]: { weaponInterface: "WHIP", actions: ["Wield"] },
  [MAUL]: { weaponInterface: "WARHAMMER", actions: ["Wield"] },
  [BOW]: { weaponInterface: "SHORTBOW", actions: ["Wield"] },
  [STAFF]: { weaponInterface: "BLADED_STAFF", actions: ["Wield"] },
};
const COMBAT = { specWeapons: new Set([MAUL, BOW]), koWeapons: new Set([MAUL, BOW]), specAmmo: {}, startPotions: new Set() };
/** PvP ground is y >= 3525, as at the Edgeville ditch. */
const pvpTile = (tile) => tile.y >= 3525;

/** A game of one screen: `world` holds what the client shows; clicks are recorded in `writes`. */
function game(over = {}) {
  const world = {
    tick: 1, at: { [ME]: { x: 3100, y: 3530, z: 0 }, [FOE]: { x: 3101, y: 3530, z: 0 }, [OTHER]: { x: 3100, y: 3531, z: 0 } },
    health: {}, hp: 99, target: null, attacker: null, targets: {}, weapon: WHIP, inventory: [{ id: SHARK, amount: 1 }],
    nearby: [FOE], attackable: () => true, moving: false, ...over,
  };
  const writes = [];
  const answers = (table) => new Proxy({}, { get: (_, name) => (...args) => (typeof table[name] === "function" ? table[name](...args) : table[name]) });
  const worn = () => { const slots = []; if (world.weapon > 0) slots[WEAPON] = { id: world.weapon, amount: 1 }; return slots; };
  const sdk = {
    client: {
      read: answers({
        self: ME, tick: () => world.tick, name: (h) => h, index: (h) => [ME, FOE, OTHER].indexOf(h), isPlayer: (h) => !!h,
        hitpoints: () => world.hp, level: () => world.hp, maxLevel: 99, healthRatio: (h) => world.health[h] ?? 1,
        dying: false, teleporting: false, location: (h) => world.at[h], nearbyPlayers: () => world.nearby,
        target: (h) => (h === ME ? world.target : world.targets[h] ?? null), attacker: (h) => (h === ME ? world.attacker : null),
        inventory: () => world.inventory, equipment: (h) => (h === ME ? worn() : []), runEnergy: 0, runToggled: false, moving: () => world.moving,
        spellbook: () => world.spellbook ?? "normal", autocastSpell: () => world.autocast ?? null, specialEnergy: 100, specialActive: false,
        special: () => (world.weapon === MAUL || world.weapon === BOW ? special(world.weapon) : null),
      }),
      queries: answers({
        canAttack: (_me, h) => world.attackable(h), wildernessTile: pvpTile, inWilderness: (h) => pvpTile(world.at[h]), wildernessLevel: 1,
        staffEquipped: (h) => h === ME && world.weapon === STAFF, canCast: true, weaponInterface: (h) => (h === ME ? ITEMS[world.weapon]?.weaponInterface : "WHIP"),
        attackReadyIn: true, strengthBonus: 0, maxHit: 20, attackDelay: 4, attackReach: { style: "melee", distance: 1 }, worldCycle: () => world.tick,
        tileBlocked: false, canPray: false, inMulti: false, onCooldown: false,
      }),
      write: new Proxy({}, { get: (_, name) => (...args) => { writes.push([name, ...args]); } }),
      actions: { setAutocast: (spell) => { writes.push(["setAutocast", spell]); if (world.acceptsAutocast) world.autocast = spell; } },
    },
    data: {
      server: {
        slots: { weapon: WEAPON, ammunition: AMMO }, tickMs: 600, prayers: {}, overheadPrayers: [], protectionPrayers: [], protectingPrayer: () => null,
        isFood: (id) => id === SHARK, isComboFood: () => false, foodBite: () => ({ food: { heal: 20 }, bite: 0 }), eatDelay: () => 3, potionName: () => null,
        special: (id) => special(id),
      },
      cache: { items: {}, water: () => false },
      db: { item: (id) => ITEMS[id] ?? null, itemValue: () => null },
    },
  };
  return { sdk, world, writes, clicks: (name) => writes.filter(([write]) => write === name) };
}
function special(id) {
  return id === MAUL || id === BOW ? { style: id === BOW ? "ranged" : "melee", drain: 50, strengthMultiplier: 1, finisherDamageMultiplier: 1 } : null;
}

const BOUNDS = { minX: 3090, maxX: 3110, minY: 3525, maxY: 3545, z: 0, wilderness: true };
const options = (over = {}) => ({ profile: profileOf("standard"), combat: COMBAT, chatter: false, bounds: BOUNDS, nowMs: 1_000, ...over });

/** Runs `fn` with Math.random answering `value`. */
function rolling(value, fn) {
  const random = Math.random;
  Math.random = () => value;
  try { return fn(); } finally { Math.random = random; }
}

test("a staff that refuses the autocast: it still eats, stops asking after a few clicks, and fights", () => {
  const { sdk, world, writes, clicks } = game({ weapon: STAFF, spellbook: "ancient", hp: 20, attacker: FOE });
  const state = {};
  Fighter.turn(sdk, state, options());
  assert.deepEqual(writes[0], ["useItem", 0, 1], "eats first, on the very turn it asks for the autocast");
  world.hp = 99;
  for (let i = 1; i < 12; i++) { world.tick++; Fighter.turn(sdk, state, options({ nowMs: 1_000 + i * 600 })); }
  assert.equal(clicks("setAutocast").length, 3, "three tries, then the staff is left alone");
  assert.ok(clicks("interactPlayer").length > 0, "attacks its opponent");
});

test("an autocast a switch dropped is put back every time the staff takes it", () => {
  const { sdk, world, clicks } = game({ weapon: STAFF, spellbook: "ancient", acceptsAutocast: true });
  const state = {};
  for (let i = 0; i < 6; i++) {
    world.autocast = null;
    assert.equal(Magic.keepAutocast(sdk, state), true);
    assert.equal(Magic.keepAutocast(sdk, state), false, "on: nothing to click");
  }
  assert.equal(clicks("setAutocast").length, 6);
});

test("hit by someone else while its own target cannot be attacked, it turns on who is hitting it", () => {
  const { sdk, writes } = game({ target: FOE, attacker: OTHER, nearby: [FOE, OTHER], attackable: (h) => h === OTHER });
  const result = Fighter.turn(sdk, { foeName: FOE, fightEndsAt: 1e9 }, options());
  assert.equal(result, "fighting");
  assert.deepEqual(writes.filter(([name]) => name === "interactPlayer"), [["interactPlayer", 2, "attack"]]);
});

test("in a fight it can go on with, a second attacker does not pull it off its target", () => {
  const { sdk } = game({ target: FOE, attacker: OTHER, nearby: [FOE, OTHER] });
  assert.equal(Fighter.currentFoe(sdk, {}), FOE);
});

test("an opponent it may not attack is let go after a few seconds, and it walks on", () => {
  const { sdk, world, clicks } = game({ target: FOE, attackable: () => false });
  const state = {};
  const results = [];
  for (let i = 0; i < 12; i++) { world.tick++; results.push(Fighter.turn(sdk, state, options({ nowMs: 1_000 + i * 600 }))); if (clicks("walk").length && results.at(-1) === "idle") world.target = null; }
  assert.equal(results[0], "fighting", "not at once");
  assert.ok(results.includes("idle"), "lets go");
  assert.ok(clicks("walk").length > 0, "moves about");
});

test("a step between hits never leaves PvP ground", () => {
  for (let i = 0; i < 40; i++) {
    const { sdk, clicks } = game({ target: FOE, at: { [ME]: { x: 3100, y: 3525, z: 0 }, [FOE]: { x: 3101, y: 3525, z: 0 } } });
    rolling(i / 40, () => Movement.stepBetweenHits(sdk, {}, FOE, { combatMoveChance: 1 }));
    const [[, , y]] = clicks("walk");
    assert.ok(y >= 3525, `stepped to y ${y}`);
  }
});

test("on safe ground with food left it walks back to where it last stood on PvP ground", () => {
  const { sdk, world, writes } = game({ nearby: [] });
  const state = { nextWanderAt: 1e9 };
  Fighter.turn(sdk, state, options());
  world.at[ME] = { x: 3100, y: 3520, z: 0 };
  Fighter.turn(sdk, state, options({ nowMs: 1_600 }));
  assert.deepEqual(writes, [["walk", 3100, 3530]]);
});

test("a way back that is shut is given up on after five clicks", () => {
  const { sdk, clicks } = game({ at: { [ME]: { x: 3100, y: 3520, z: 0 } } });
  const state = { pvpTile: { x: 3100, y: 3530, z: 0 } };
  const going = Array.from({ length: 8 }, () => Movement.backToPvpGround(sdk, state));
  assert.equal(clicks("walk").length, 5);
  assert.equal(going.at(-1), false);
});

test("the KO weapon stays in the bag until the opponent is at half health, whatever the roll", () => {
  const draw = (health) => {
    const { sdk, clicks } = game({ target: FOE, inventory: [{ id: MAUL, amount: 1 }], health: { [FOE]: health } });
    rolling(0, () => Special.maybeSpec(sdk, { mainWeapon: WHIP }, FOE, profileOf("elite"), COMBAT, 1_000));
    return clicks("useItem").length;
  };
  assert.equal(draw(1), 0, "full health");
  assert.equal(draw(0.55), 0, "just over half");
  assert.equal(draw(0.5), 1, "half health");
});

test("a special that could finish the opponent is drawn above half health too", () => {
  const { sdk, clicks } = game({ target: FOE, inventory: [{ id: MAUL, amount: 1 }], health: { [FOE]: 0.6 } });
  const queries = sdk.client.queries;
  sdk.client.queries = new Proxy(queries, { get: (target, name) => (name === "maxHit" ? () => 90 : target[name]) });
  rolling(0, () => Special.maybeSpec(sdk, { mainWeapon: WHIP }, FOE, profileOf("elite"), COMBAT, 1_000));
  assert.equal(clicks("useItem").length, 1);
});

test("a kit whose own weapon has a special remembers it, and goes back to it after the KO weapon", () => {
  const { sdk, world, writes } = game({ weapon: BOW, target: FOE, inventory: [{ id: MAUL, amount: 1 }] });
  const state = {};
  Gear.rememberMainWeapon(sdk, state, COMBAT);
  world.weapon = MAUL;
  world.inventory = [{ id: BOW, amount: 1 }];
  Gear.rememberMainWeapon(sdk, state, COMBAT);
  assert.equal(state.mainWeapon, BOW);
  assert.equal(Special.switchBack(sdk, state, COMBAT, 1_000), true);
  assert.deepEqual(writes, [["useItem", 0, "Wield"]]);
});

test("canAttack: never across the edge of PvP ground, also on a PvP world or with the Attack option shown", () => {
  const { ClientQueries } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
  const ask = ({ me, foe, pvpWorld = true, option = false }) => ClientQueries.prototype.canAttack.call({
    isPlayer: () => true, dying: () => false, healthRatio: () => 1, inMulti: () => false, attacker: () => null, inLevelRange: () => true,
    _clientState: () => ({ playerOptions: new Map(option ? [[2, "Attack"]] : []) }),
    location: (h) => ({ x: 3100, y: h === ME ? me : foe, z: 0 }), wildernessTile: pvpTile,
    core: { WorldDefinition: { hasGlobalWorldTag: () => pvpWorld } },
  }, ME, FOE);
  assert.equal(ask({ me: 3530, foe: 3530 }), true, "both on PvP ground");
  assert.equal(ask({ me: 3520, foe: 3520 }), false, "both in a bank");
  assert.equal(ask({ me: 3520, foe: 3530 }), false, "it stands in a bank");
  assert.equal(ask({ me: 3530, foe: 3520, option: true }), false, "its opponent stepped into the bank");
  assert.equal(ask({ me: 3520, foe: 3520, pvpWorld: false, option: true }), true, "a minigame off PvP ground that offers Attack");
});
