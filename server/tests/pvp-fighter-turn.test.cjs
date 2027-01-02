// Run: node --test tests/pvp-fighter-turn.test.cjs
// Two properties of one pvp_fighter turn, played against a stand-in `sdk` (no server): a bot with no food that is safe stays
// put and does not flip Auto Retaliate every turn, and a monster that attacks the bot is fought (a player's way back).
"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const dir = "../plugins/bots/bot-scripts/pvp-fighter/";
// The gear, food, autocast and chat helpers are not what is under test: they answer "nothing to do".
const Gear = require(dir + "Gear.BotScripts");
const Eat = require(dir + "Eat.BotScripts");
const Magic = require(dir + "Magic.BotScripts");
const Chatter = require(dir + "Chatter.BotScripts");
const Prayers = require(dir + "Prayers.BotScripts");
Gear.kitStyle = () => "melee";
Gear.rememberMainWeapon = () => {};
Eat.eat = () => false;
Magic.keepAutocast = () => false;
Chatter.tick = () => {};
Prayers.allOff = () => {};
Prayers.restore = () => false;
Prayers.review = () => {};
const Fighter = require(dir + "Fighter.BotScripts");
const { profileOf } = require("../plugins/bots/bot-scripts/pvp-fighter/Profiles.BotScripts");

const ME = "me";
const MONSTER = "monster";

/** An sdk whose reads answer from `world`; any read it does not name answers "nothing" (undefined, 0 for numbers asked of it). */
function stubSdk(world) {
  const writes = [];
  const read = new Proxy({}, {
    get: (_, name) => (...args) => {
      if (name in world.read) return typeof world.read[name] === "function" ? world.read[name](...args) : world.read[name];
      return undefined;
    },
  });
  const queries = new Proxy({}, {
    get: (_, name) => (...args) => (name in world.queries ? (typeof world.queries[name] === "function" ? world.queries[name](...args) : world.queries[name]) : undefined),
  });
  const write = new Proxy({}, { get: (_, name) => (...args) => { writes.push([name, ...args]); } });
  const sdk = { client: { read, queries, write, actions: {} }, data: { server: { isFood: () => false, slots: { weapon: 3, ammunition: 13 } }, cache: {} } };
  return { sdk, writes };
}

const baseRead = {
  self: ME, hitpoints: 99, dying: false, healthRatio: 1, teleporting: false, runEnergy: 0, runToggled: true,
  location: { x: 3100, y: 3800, z: 0 }, inventory: [], nearbyPlayers: [], target: null, attacker: null, autoRetaliate: true,
  isPlayer: (handle) => handle !== MONSTER, index: (handle) => (handle === MONSTER ? 7 : 1), name: (handle) => String(handle),
  frozen: false, teleblocked: false, equipment: [], prayers: [], activePrayers: [], skills: [], specialEnergy: 0, headIcons: [],
};

test("no food and safe: it rests without switching Auto Retaliate off and on every turn", () => {
  const { sdk, writes } = stubSdk({
    read: { ...baseRead }, // at home (state.home is its own spot), nobody on it
    queries: { inWilderness: true, wildernessLevelAt: 3, movementBlocked: false, canAttack: true },
  });
  const state = {};
  const options = { profile: profileOf("standard"), combat: {}, nowMs: 1_000 };
  const results = [];
  for (let i = 0; i < 8; i++) results.push(Fighter.turn(sdk, state, { ...options, nowMs: 1_000 + i * 600 }));
  const toggles = writes.filter(([name]) => name === "setAutoRetaliate");
  assert.ok(toggles.length <= 2, `at most one off and one on in 8 turns, saw ${toggles.length}`);
  assert.equal(results.at(-1), "resting");
});

test("a monster that attacks it is fought, as a player fights back", () => {
  const { sdk, writes } = stubSdk({
    read: { ...baseRead, attacker: MONSTER, inventory: [{ id: 1 }] },
    // The real query answers false for a non-player (it is the player rules: range, combat level).
    queries: { inWilderness: false, canAttack: (_me, target) => target !== MONSTER },
  });
  sdk.data.server.isFood = () => true;
  const result = Fighter.turn(sdk, {}, { profile: profileOf("standard"), combat: {}, nowMs: 1_000 });
  assert.equal(result, "fighting");
  assert.ok(writes.some(([name, index]) => name === "interactNpc" && index === 7), "clicks Attack on the monster");
});

test("a monster with no Attack option (a banker that faces it) is not clicked again and does not throw", () => {
  const { sdk, writes } = stubSdk({
    read: { ...baseRead, attacker: MONSTER, inventory: [{ id: 1 }] },
    queries: { inWilderness: false, canAttack: false },
  });
  sdk.data.server.isFood = () => true;
  sdk.client.write = new Proxy({}, { get: (_, name) => (...args) => {
    writes.push([name, ...args]);
    if (name === "interactNpc") throw new Error('NPC has no "Attack" option; options: Talk-to, Bank');
  } });
  const state = {};
  for (let i = 0; i < 4; i++) Fighter.turn(sdk, state, { profile: profileOf("standard"), combat: {}, nowMs: 1_000 + i * 600 });
  assert.equal(writes.filter(([name]) => name === "interactNpc").length, 1, "tried once, then left alone");
});

function rangedWorld(inventory) {
  const { sdk, writes } = stubSdk({
    read: { ...baseRead, attacker: MONSTER, inventory: [{ id: 1 }, ...inventory], equipment: [] },
    queries: { inWilderness: false, canAttack: false },
  });
  const WEAPON = 3, AMMO = 13, CROSSBOW = 9185, BOLTS = 9242;
  sdk.data.server.slots = { weapon: WEAPON, ammunition: AMMO };
  sdk.data.server.isFood = (id) => id === 1;
  sdk.data.db = { item: (id) => (id === CROSSBOW ? { ranged: { ammo: [BOLTS], selfAmmo: false } } : null) };
  const worn = [];
  worn[WEAPON] = { id: CROSSBOW };
  const read = sdk.client.read;
  sdk.client.read = new Proxy(read, { get: (target, name) => (name === "equipment" ? () => worn : target[name]) });
  return { sdk, writes, BOLTS, WEAPON };
}

test("a ranged bot with an empty quiver wields the bolts it carries before it clicks Attack", () => {
  const { sdk, writes, BOLTS } = rangedWorld([{ id: 9242, amount: 50 }]);
  Gear.equip = (s, id) => { writes.push(["wield", id]); return true; };
  assert.equal(Fighter.turn(sdk, {}, { profile: profileOf("standard"), combat: {}, nowMs: 1_000 }), "fighting");
  assert.deepEqual(writes.filter(([name]) => name === "wield"), [["wield", BOLTS]]);
  assert.ok(!writes.some(([name]) => name === "interactNpc"), "no Attack click the server would refuse");
});

test("a ranged bot with no ammunition at all takes the weapon off and fights unarmed", () => {
  const { sdk, writes, WEAPON } = rangedWorld([]);
  Fighter.turn(sdk, {}, { profile: profileOf("standard"), combat: {}, nowMs: 1_000 });
  assert.deepEqual(writes.find(([name]) => name === "useEquipmentItem"), ["useEquipmentItem", WEAPON]);
});

test("a hybrid without runes keeps its attack turn instead of opening with an impossible freeze", () => {
  const { sdk, writes } = stubSdk({
    read: { ...baseRead, spellbook: "normal", autocastSpell: null, frozen: false, target: null, attacker: null },
    queries: { staffEquipped: (handle) => handle === ME, canCast: false, weaponInterface: "WHIP" },
  });
  sdk.data.db = { item: () => null };
  const Magic = require(dir + "Magic.BotScripts");
  // Elite opens with Entangle on a melee foe; with no runes (canCast false) it must not click the spell.
  const profile = profileOf("elite");
  const cast = Magic.maybeFreeze(sdk, { kitStyle: "ranged" }, "foe", profile, { f2p: false, nowMs: 1_000 });
  assert.equal(cast, false);
  assert.ok(!writes.some(([name]) => name === "spellOnPlayer"), "no freeze click without the runes");
  const stocked = stubSdk({
    read: { ...baseRead, spellbook: "normal", autocastSpell: null, frozen: false, target: null, attacker: null },
    queries: { staffEquipped: (handle) => handle === ME, canCast: true, weaponInterface: "WHIP" },
  });
  stocked.sdk.data.db = { item: () => null };
  assert.equal(Magic.maybeFreeze(stocked.sdk, { kitStyle: "ranged" }, "foe", profile, { f2p: false, nowMs: 1_000 }), true, "with the runes it opens with the freeze");
});

test("the plan's Bounty Hunter draw tells the fighter to use smite only, and the minigame passes it on", () => {
  require("./helpers/sdk-core.cjs");
  const fs = require("node:fs");
  const minigame = fs.readFileSync(require("node:path").join(__dirname, "..", dir.replace("../", ""), "..", "minigames", "Minigame.BotScripts.js"), "utf8");
  assert.match(minigame, /smiteOnly: ctx\.params\.fighter\?\.smiteOnly === true/);
  const planSource = fs.readFileSync(require("node:path").join(__dirname, "..", "plugins/player-sdk/plan/pvp/Minigames.PlanPvp.js"), "utf8");
  assert.match(planSource, /bounty_hunter[\s\S]*?fighter: \{ smiteOnly: true \}/);
});

test("waiting fighters hold their post beside an available opponent and retaliate when attacked", () => {
  const read = { ...baseRead, getChat: [], nearbyPlayers: ["rival"] };
  const { sdk, writes } = stubSdk({ read, queries: { canAttack: true, wildernessTile: true } });
  const state = {};
  const options = { profile: profileOf("standard"), combat: {}, nowMs: 1000, retreat: false, seek: false, wander: false,
    bounds: { minX: 3095, maxX: 3105, minY: 3795, maxY: 3805, z: 0, wilderness: true } };
  assert.equal(Fighter.turn(sdk, state, options), "idle");
  assert.equal(state.nextWanderAt, undefined);
  assert.equal(state.nextSeekAt, undefined);
  assert.ok(!writes.some(([action]) => action === "walk" || action === "interactPlayer"));
  read.attacker = "rival";
  assert.equal(Fighter.turn(sdk, state, { ...options, nowMs: 1600 }), "fighting");
});

test("stationed fighters return after a fight and break off a long chase even without food", () => {
  const home = { x: 3183, y: 3489, z: 0 };
  for (const [offset, target, expected] of [[3, null, true], [10, "foe", true], [0, null, false]]) {
    const { sdk, writes } = stubSdk({
      read: { ...baseRead, location: { ...home, x: home.x + offset }, target },
      queries: { inWilderness: false, canAttack: true },
    });
    Fighter.turn(sdk, { home }, { profile: profileOf("standard"), combat: {}, wander: false, nowMs: 1000 });
    assert.deepEqual(writes.filter(([action]) => action === "walk"), expected ? [["walk", home.x, home.y]] : []);
  }
});
