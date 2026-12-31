// Run: node --test tests/pvp-fighter-stuck.test.cjs
// The pvp_fighter behaviours reported in issue 8420, played against a stand-in `sdk` (no server): it does not lock up on a staff
// that refuses its autocast, turns on whoever is hitting it, lets go of an opponent it may not attack, stays on (and returns to)
// PvP ground, draws its KO weapon only once the opponent is at half health, hits back before it drinks, fights on without runes,
// and teleports when it retreats.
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

const PROTECT_ITEM = 10;
const ME = "me", FOE = "foe", OTHER = "other";
const WHIP = 4151, MAUL = 4153, BOW = 861, STAFF = 11791, SHARK = 385, POTION = 2440, TABLET = 8007, CROSSBOW = 9185, BOLTS = 9244, GODSWORD = 11802, DEFENDER = 12954, RUNE_2H = 1319, KET_OM = 6528;
const WEAPON = 3, SHIELD = 5, AMMO = 13;
const ITEMS = {
  [WHIP]: { weaponInterface: "WHIP", actions: ["Wield"] },
  [MAUL]: { weaponInterface: "WARHAMMER", actions: ["Wield"] },
  [BOW]: { weaponInterface: "SHORTBOW", actions: ["Wield"] },
  [STAFF]: { weaponInterface: "BLADED_STAFF", actions: ["Wield"] },
  [CROSSBOW]: { weaponInterface: "CROSSBOW", actions: ["Wield"], ranged: { ammo: [BOLTS] } },
  [GODSWORD]: { weaponInterface: "GODSWORD", actions: ["Wield"], twoHanded: true },
  [DEFENDER]: { actions: ["Wield"] },
  [RUNE_2H]: { weaponInterface: "TWO_HANDED_SWORD", actions: ["Wield"], twoHanded: true, bonuses: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 70] },
  [KET_OM]: { weaponInterface: "MAUL", actions: ["Wield"], twoHanded: true, bonuses: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 85] },
  [TABLET]: { actions: ["Break", null, null, "Toggle", "Drop"] },
};
const COMBAT = { specWeapons: new Set([MAUL, BOW]), koWeapons: new Set([MAUL, BOW, RUNE_2H]), heavyWeapons: new Set([RUNE_2H]), specAmmo: {}, startPotions: new Set() };
/** PvP ground is y >= 3525, as at the Edgeville ditch. */
const pvpTile = (tile) => tile.y >= 3525;

/** A game of one screen: `world` holds what the client shows; clicks are recorded in `writes`. */
function game(over = {}) {
  const world = {
    tick: 1, at: { [ME]: { x: 3100, y: 3530, z: 0 }, [FOE]: { x: 3101, y: 3530, z: 0 }, [OTHER]: { x: 3100, y: 3531, z: 0 } },
    health: {}, hp: 99, target: null, attacker: null, targets: {}, weapon: WHIP, inventory: [{ id: SHARK, amount: 1 }],
    nearby: [FOE], delay: 4, retaliate: true, teleporting: false, frozen: false, canCast: true, cooldown: null, attackable: () => true, moving: false, chat: [], shield: null, ammo: null, ...over,
  };
  const writes = [];
  const answers = (table) => new Proxy({}, { get: (_, name) => (...args) => (typeof table[name] === "function" ? table[name](...args) : table[name]) });
  const worn = () => { const slots = []; if (world.weapon > 0) slots[WEAPON] = { id: world.weapon, amount: 1 }; if (world.shield) slots[SHIELD] = { id: world.shield, amount: 1 }; if (world.ammo) slots[AMMO] = { id: world.ammo, amount: 100 }; return slots; };
  const sdk = {
    client: {
      read: answers({
        self: ME, getChat: () => world.chat, tick: () => world.tick, name: (h) => h, index: (h) => [ME, FOE, OTHER].indexOf(h), isPlayer: (h) => !!h,
        hitpoints: () => world.hp, level: () => world.hp, maxLevel: 99, healthRatio: (h) => world.health[h] ?? 1,
        dying: () => world.hp <= 0, teleporting: () => world.teleporting, frozen: () => world.frozen, forceMoving: false, teleblocked: () => world.teleblocked ?? false, autoRetaliate: () => world.retaliate, casting: false, location: (h) => world.at[h], nearbyPlayers: () => world.nearby,
        target: (h) => (h === ME ? world.target : world.targets[h] ?? null), attacker: (h) => (h === ME ? world.attacker : null),
        inventory: () => world.inventory, equipment: (h) => (h === ME ? worn() : []), runEnergy: 0, runToggled: false, moving: () => world.moving,
        spellbook: () => world.spellbook ?? "normal", autocastSpell: () => world.autocast ?? null, specialEnergy: 100, specialActive: false, prayerActive: (h, prayer) => h === ME ? prayer === PROTECT_ITEM && world.protected : h === FOE && prayer === "melee" && world.praying === true,
        special: () => (world.weapon === MAUL || world.weapon === BOW ? special(world.weapon) : null),
      }),
      queries: answers({
        canAttack: (_me, h) => world.attackable(h), wildernessTile: pvpTile, inWilderness: (h) => pvpTile(world.at[h]), wildernessLevel: 1,
        staffEquipped: (h) => h === ME && world.weapon === STAFF, canCast: (_h, spell) => (typeof world.canCast === "function" ? world.canCast(spell) : world.canCast), canWear: true, canTeleport: () => !world.teleblocked, wildernessLevelAt: () => world.level ?? 1, movementBlocked: () => world.frozen, weaponInterface: (h) => (h === ME ? ITEMS[world.weapon]?.weaponInterface : "WHIP"),
        attackReadyIn: (_h, ticks) => world.delay <= ticks, strengthBonus: 0, maxHit: 20, attackDelay: () => world.delay, attackReach: { style: "melee", distance: 1 }, worldCycle: () => world.tick,
        tileBlocked: false, canPray: (_, id) => id === PROTECT_ITEM && world.canProtect, inMulti: false, onCooldown: (_h, kind) => world.cooldown === kind,
      }),
      write: new Proxy({}, { get: (_, name) => (...args) => { writes.push([name, ...args]); } }),
      actions: { setAutocast: (spell) => { writes.push(["setAutocast", spell]); if (world.acceptsAutocast) world.autocast = spell; } },
    },
    data: {
      server: {
        slots: { weapon: WEAPON, shield: SHIELD, ammunition: AMMO }, tickMs: 600, prayers: { PROTECT_ITEM }, overheadPrayers: [], protectionPrayers: [], protectingPrayer: (style) => style,
        isFood: (id) => id === SHARK, isComboFood: () => false, foodBite: () => ({ food: { heal: 20 }, bite: 0 }), eatDelay: () => 3, potionName: (id) => (id === POTION ? "Super strength" : null),
        special: (id) => special(id),
      },
      cache: { items: { VARROCK_TELEPORT: TABLET }, water: () => false },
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

test("Protect Item comes on when eligible, stays on through retreat and switches off in safety", () => {
  const { sdk, world, clicks } = game({ attacker: FOE, canProtect: false });
  const state = {};
  const turn = () => Fighter.turn(sdk, state, options({ nowMs: world.tick * 600, retreatChance: 0 }));
  rolling(0.99, turn);
  assert.deepEqual(clicks("togglePrayer"), []);

  world.tick++;
  world.canProtect = true;
  turn();
  assert.deepEqual(clicks("togglePrayer"), [["togglePrayer", PROTECT_ITEM]]);

  world.tick++;
  world.protected = true;
  world.inventory = [];
  assert.equal(turn(), "retreating");
  assert.equal(clicks("togglePrayer").length, 1);

  world.tick++;
  world.attacker = null;
  world.at[ME].y = 3520;
  assert.equal(turn(), "resting");
  assert.equal(clicks("togglePrayer").length, 2);
});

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
    const { sdk, clicks } = game({ delay: 0, target: FOE, inventory: [{ id: MAUL, amount: 1 }], health: { [FOE]: health } });
    rolling(0, () => Special.maybeSpec(sdk, { mainWeapon: WHIP }, FOE, profileOf("elite"), COMBAT, 1_000));
    return clicks("useItem").length;
  };
  assert.equal(draw(1), 0, "full health");
  assert.equal(draw(0.55), 0, "just over half");
  assert.equal(draw(0.5), 1, "half health");
});

test("a special that could finish the opponent is drawn above half health too", () => {
  const { sdk, clicks } = game({ delay: 0, target: FOE, inventory: [{ id: MAUL, amount: 1 }], health: { [FOE]: 0.6 } });
  const queries = sdk.client.queries;
  sdk.client.queries = new Proxy(queries, { get: (target, name) => (name === "maxHit" ? () => 90 : target[name]) });
  rolling(0, () => Special.maybeSpec(sdk, { mainWeapon: WHIP }, FOE, profileOf("elite"), COMBAT, 1_000));
  assert.equal(clicks("useItem").length, 1);
});

test("a kit whose own weapon has a special remembers it, and goes back to it after the KO weapon", () => {
  const { sdk, world, writes } = game({ delay: 0, weapon: BOW, target: FOE, inventory: [{ id: MAUL, amount: 1 }] });
  const state = {};
  Gear.rememberMainWeapon(sdk, state, COMBAT);
  world.weapon = MAUL;
  world.inventory = [{ id: BOW, amount: 1 }];
  Gear.rememberMainWeapon(sdk, state, COMBAT);
  assert.equal(state.mainWeapon, BOW);
  assert.equal(Special.switchBack(sdk, state, COMBAT, 1_000), true);
  assert.deepEqual(writes, [["useItem", 0, "Wield"]]);
});

/** One look at a fight with a rune two-handed sword in the bag (it has no special): its max hit works out at 41, a strong hit at 30. */
function heavy(over = {}, state = { mainWeapon: WHIP }) {
  const it = game({ delay: 0, target: FOE, inventory: [{ id: RUNE_2H, amount: 1 }, null], health: { [FOE]: 0.3 }, ...over });
  rolling(over.roll ?? 0, () => Special.maybeSpec(it.sdk, state, FOE, profileOf("standard"), COMBAT, 1_000));
  return { ...it, state };
}

test("a heavy weapon without a special is drawn, and swung on the same turn, when a strong hit could finish the opponent", () => {
  const { writes, state } = heavy();
  assert.deepEqual(writes, [["useItem", 0, "Wield"], ["interactPlayer", 1, "attack"]]);
  assert.ok(state.switchBackAt > 1_000);
});

test("it stays in the bag when a strong hit could not finish them, they are out of reach or pray against melee, or its attack is not ready", () => {
  assert.equal(heavy({ health: { [FOE]: 0.4 } }).writes.length, 0, "too healthy, though below half");
  assert.equal(heavy({ at: { [ME]: { x: 3100, y: 3530, z: 0 }, [FOE]: { x: 3105, y: 3530, z: 0 } } }).writes.length, 0, "out of reach");
  assert.equal(heavy({ praying: true }).writes.length, 0, "protected from melee");
  assert.equal(heavy({ delay: 3 }).writes.length, 0, "attack not ready");
  assert.equal(heavy({ attackable: () => false }).writes.length, 0, "may not be attacked");
  assert.equal(heavy({ roll: 0.999 }).writes.length, 0, "not every time");
});

const CLAWS = 13652, ELDER_MAUL = 21003;
/** The fighter's own lists (data/combat.json), by item id. */
const LISTS = Gear.combatIds({ data: { cache: { items: { RUNE_2H_SWORD: RUNE_2H, TZHAAR_KET_OM: KET_OM, ARMADYL_GODSWORD: GODSWORD, ELDER_MAUL, DRAGON_CLAWS: CLAWS } } } });
/** One look at a fight next to an opponent at 30% health, with these weapons in the bag and this much special energy; the item ids clicked. */
function plainSwing(bag, { energy = 0, weapon = WHIP, strength = {} } = {}) {
  const it = game({ delay: 0, weapon, target: FOE, inventory: [...bag.map((id) => ({ id, amount: 1 })), null], health: { [FOE]: 0.3 } });
  const { sdk } = it, { read } = sdk.client, { server, db } = sdk.data;
  const specials = { [GODSWORD]: 50, [CLAWS]: 50, [ELDER_MAUL]: 50 };
  sdk.client.read = new Proxy(read, { get: (target, name) => (name === "specialEnergy" ? () => energy : target[name]) });
  server.special = (id) => (specials[id] ? { style: "melee", drain: specials[id], strengthMultiplier: 1, finisherDamageMultiplier: 1 } : null);
  db.item = (id) => ({ weaponInterface: "GODSWORD", actions: ["Wield"], twoHanded: true, ...ITEMS[id], bonuses: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, strength[id] ?? STRENGTH[id] ?? 0] });
  const state = { mainWeapon: weapon };
  rolling(0, () => Special.maybeSpec(sdk, state, FOE, profileOf("standard"), LISTS, 1_000));
  return { drawn: it.clicks("useItem").map(([, slot]) => bag[slot]), swung: it.clicks("interactPlayer").length, state };
}
const STRENGTH = { [RUNE_2H]: 70, [KET_OM]: 85, [GODSWORD]: 132, [ELDER_MAUL]: 147, [CLAWS]: 56 };

test("a ket-om, and a godsword or elder maul with the special energy used up, get a plain finishing swing too", () => {
  for (const weapon of [KET_OM, GODSWORD, ELDER_MAUL]) {
    const { drawn, swung, state } = plainSwing([weapon], { energy: 40 });
    assert.deepEqual(drawn, [weapon]);
    assert.equal(swung, 1, "attacks on the same turn");
    assert.equal(state.pendingSpec ?? null, null, "no special waits for it");
  }
});

test("with the energy for its special, a godsword is drawn for the special", () => {
  const { drawn, swung, state } = plainSwing([GODSWORD], { energy: 50 });
  assert.deepEqual([drawn, swung, state.pendingSpec?.weaponId], [[GODSWORD], 0, GODSWORD]);
});

test("a fast special weapon with no energy stays in the bag, and so does a heavy one that hits no harder than its own", () => {
  assert.deepEqual(plainSwing([CLAWS]).drawn, [], "claws");
  assert.deepEqual(plainSwing([RUNE_2H], { strength: { [WHIP]: 82 } }).drawn, [], "a rune two-handed sword next to a whip");
});

test("of several heavy weapons it draws the hardest hitting one, and never its own", () => {
  assert.deepEqual(plainSwing([RUNE_2H, GODSWORD, KET_OM]).drawn, [GODSWORD]);
  assert.deepEqual(plainSwing([RUNE_2H, KET_OM], { weapon: KET_OM }).drawn, [], "a ket-om fighter keeps its ket-om");
});

test("after the swing it goes back to its own weapon and the shield it put away", () => {
  const { sdk, world, writes, state } = heavy({ shield: DEFENDER });
  world.weapon = RUNE_2H; world.shield = null; world.inventory = [{ id: WHIP, amount: 1 }, { id: DEFENDER, amount: 1 }];
  writes.length = 0;
  Gear.rememberMainWeapon(sdk, state, COMBAT);
  assert.equal(state.mainWeapon, WHIP);
  assert.equal(Special.switchBack(sdk, state, COMBAT, 1_600), false, "not before the swing");
  assert.equal(Special.switchBack(sdk, state, COMBAT, 2_600), true);
  assert.deepEqual(writes, [["useItem", 0, "Wield"], ["useItem", 1, "Wield"]]);
});

test("its opponent gone after the swing, it goes back to its own weapon and shield on its own turns, idle or resting", () => {
  for (const [food, result] of [[{ id: SHARK, amount: 1 }, "idle"], [null, "resting"]]) {
    const { sdk, world, writes, state } = heavy({ shield: DEFENDER });
    Object.assign(world, { weapon: RUNE_2H, shield: null, inventory: [{ id: WHIP, amount: 1 }, { id: DEFENDER, amount: 1 }, food], nearby: [], target: null });
    Object.assign(state, { nextWanderAt: 1e9, restingSafe: true });
    writes.length = 0;
    assert.equal(Fighter.turn(sdk, state, options({ nowMs: 1_600 })), result);
    assert.deepEqual(writes.filter(([name]) => name === "useItem"), [], "not before the swing");
    assert.equal(Fighter.turn(sdk, state, options({ nowMs: 2_600 })), result);
    assert.deepEqual(writes.filter(([name]) => name === "useItem"), [["useItem", 0, "Wield"], ["useItem", 1, "Wield"]], result);
  }
});

test("a heavy weapon it drew never becomes its main weapon, also when its own has a special", () => {
  const { sdk, world, state } = heavy({ weapon: BOW }, { mainWeapon: BOW });
  world.weapon = RUNE_2H;
  Gear.rememberMainWeapon(sdk, state, COMBAT);
  assert.equal(state.mainWeapon, BOW);
});

test("canAttack: never across the edge of PvP ground, also on a PvP world or with the Attack option shown", () => {
  const { ClientQueries } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
  const ask = ({ me, foe, pvpWorld = true, option = false }) => ClientQueries.prototype.canAttack.call({
    isPlayer: () => true, dying: () => false, healthRatio: () => 1, inMulti: () => false, attacker: () => null, inLevelRange: () => true,
    _clientState: () => ({ playerOptions: new Map(option ? [[2, option]] : []) }),
    location: (h) => ({ x: 3100, y: h === ME ? me : foe, z: 0 }), wildernessTile: pvpTile,
    core: { WorldDefinition: { hasGlobalWorldTag: () => pvpWorld } },
  }, ME, FOE);
  assert.equal(ask({ me: 3530, foe: 3530 }), true, "both on PvP ground");
  assert.equal(ask({ me: 3520, foe: 3520 }), false, "both in a bank");
  assert.equal(ask({ me: 3520, foe: 3530 }), false, "it stands in a bank");
  assert.equal(ask({ me: 3530, foe: 3520, option: "Attack" }), false, "its opponent stepped into the bank");
  assert.equal(ask({ me: 3520, foe: 3520, pvpWorld: false, option: "Attack" }), true, "a minigame off PvP ground that offers Attack");
  assert.equal(ask({ me: 3520, foe: 3520, pvpWorld: false, option: "Fight" }), true, "Last Man Standing and the PvP Arena call it Fight");
  assert.equal(ask({ me: 3520, foe: 3520, option: "Challenge" }), false, "any other option is no attack");
});

const POTIONS = { ...COMBAT, startPotions: new Set(["Super strength"]) };
const potion = { id: POTION, amount: 1 };

test("attacked with its potions still in the bag, it hits back on that very turn", () => {
  const { sdk, clicks } = game({ delay: 0, attacker: FOE, inventory: [{ id: SHARK, amount: 1 }, potion] });
  Fighter.turn(sdk, {}, options({ combat: POTIONS }));
  assert.deepEqual(clicks("interactPlayer"), [["interactPlayer", 1, "attack"]]);
  assert.equal(clicks("useItem").length, 0, "no potion before the first hit");
});

test("it drinks between hits, and clicks Attack again on the same turn (a drink drops the attack)", () => {
  const { sdk, writes } = game({ delay: 3, target: FOE, attacker: FOE, inventory: [{ id: SHARK, amount: 1 }, potion] });
  rolling(0.999, () => Fighter.turn(sdk, { foeName: FOE, fightEndsAt: 1e9 }, options({ combat: POTIONS })));
  assert.deepEqual(writes.filter(([name]) => name !== "togglePrayer"), [["useItem", 1, 1], ["interactPlayer", 1, "attack"]]);
});

test("a potion's cooldown never holds up its attack", () => {
  const { sdk, clicks } = game({ delay: 0, cooldown: "potion", attacker: FOE, inventory: [{ id: SHARK, amount: 1 }, potion] });
  Fighter.turn(sdk, {}, options({ combat: POTIONS }));
  assert.equal(clicks("interactPlayer").length, 1);
});

test("it eats and attacks on the same turn", () => {
  const { sdk, writes } = game({ delay: 2, hp: 20, target: FOE, attacker: FOE });
  rolling(0.999, () => Fighter.turn(sdk, { foeName: FOE, fightEndsAt: 1e9, startPotionsDone: true }, options()));
  assert.deepEqual(writes, [["useItem", 0, 1], ["interactPlayer", 1, "attack"]]);
});

test("Auto Retaliate off (as a bot logs in, or after a death in a retreat) is switched on", () => {
  const { sdk, world, clicks } = game({ retaliate: false, nearby: [] });
  const state = {};
  Fighter.turn(sdk, state, options());
  assert.deepEqual(clicks("setAutoRetaliate"), [["setAutoRetaliate", true]]);
  world.retaliate = true;
  Fighter.turn(sdk, state, options({ nowMs: 9_000 }));
  assert.equal(clicks("setAutoRetaliate").length, 1, "on: nothing to click");
});

test("out of runes, it draws another weapon it carries and fights on", () => {
  const { sdk, world, writes, clicks } = game({ delay: 0, weapon: STAFF, autocast: "Ice Barrage", spellbook: "ancient", canCast: false, attacker: FOE, target: FOE,
    inventory: [{ id: SHARK, amount: 1 }, { id: WHIP, amount: 1 }] });
  const state = { foeName: FOE, fightEndsAt: 1e9, mainWeapon: STAFF, startPotionsDone: true };
  Fighter.turn(sdk, state, options());
  assert.deepEqual(clicks("useItem"), [["useItem", 1, "Wield"]]);
  assert.deepEqual(writes.at(-1), ["interactPlayer", 1, "attack"]);
  assert.equal(state.mainWeapon, WHIP, "a special's switch back does not draw the empty staff again");
  world.weapon = WHIP; world.inventory = [{ id: SHARK, amount: 1 }, { id: STAFF, amount: 1 }];
  Fighter.turn(sdk, state, options({ nowMs: 1_600 }));
  assert.equal(clicks("useItem").length, 1);
});

test("out of runes with no other weapon, its autocast goes off and it hits with the staff", () => {
  const { sdk, world, clicks, writes } = game({ delay: 0, weapon: STAFF, autocast: "Fire Blast", canCast: false, attacker: FOE, target: FOE });
  const state = { foeName: FOE, fightEndsAt: 1e9, startPotionsDone: true };
  Fighter.turn(sdk, state, options());
  assert.equal(clicks("autocastOff").length, 1);
  assert.deepEqual(writes.at(-1), ["interactPlayer", 1, "attack"]);
  world.autocast = null;
  for (let i = 1; i < 5; i++) Fighter.turn(sdk, state, options({ nowMs: 1_000 + i * 600 }));
  assert.equal(clicks("autocastOff").length, 1);
  assert.equal(clicks("setAutocast").length, 0, "it does not ask for a spell it cannot cast");
});

test("facing its opponent with its attack ready for several ticks and no hit, it clicks Attack again", () => {
  const { sdk, world, clicks } = game({ delay: 0, target: FOE, attacker: FOE });
  const state = { foeName: FOE, fightEndsAt: 1e9, startPotionsDone: true, nextSpecAt: 1e9 };
  for (let i = 0; i < 6; i++) { world.tick++; Fighter.turn(sdk, state, options({ nowMs: 1_000 + i * 600 })); }
  assert.equal(clicks("interactPlayer").length, 1);
});

/** Plays a retreat turn by turn from the moment the food is gone. */
function retreating(over, turns, optionsOver = {}, each = () => {}) {
  const g = game({ attacker: FOE, target: FOE, inventory: [{ id: TABLET, amount: 1 }], level: 10, canCast: false, ...over });
  const state = {};
  const results = [];
  for (let i = 0; i < turns; i++) {
    g.world.tick++;
    g.world.at[ME] = { ...g.world.at[ME], y: g.world.at[ME].y + 1 };
    each(g, i);
    results.push(Fighter.turn(g.sdk, state, options({ retreatChance: 100, nowMs: 1_000 + i * 600, ...optionsOver })));
  }
  return { ...g, state, results, breaks: g.clicks("useItem").filter(([, , option]) => option === "Break") };
}

test("out of food at 100% it breaks its teleport tablet: on the spot, or after a few seconds' run", () => {
  const spot = rolling(0, () => retreating({}, 1));
  assert.equal(spot.breaks.length, 1, "on the spot");
  const counts = Array.from({ length: 12 }, (_, turns) => rolling(0.99, () => retreating({}, turns + 1)).breaks.length);
  const first = counts.findIndex((count) => count > 0) * 600;
  assert.ok(first >= 3000 && first <= 5400, "after " + first + " ms");
});

test("at 0% it never teleports", () => assert.equal(retreating({}, 30, { retreatChance: 0 }).breaks.length, 0));

test("a frozen bot teleports too; a teleblocked one does not", () => {
  assert.equal(rolling(0, () => retreating({ frozen: true }, 1)).breaks.length, 1);
  assert.equal(rolling(0, () => retreating({ teleblocked: true }, 10)).breaks.length, 0);
});

test("with runes and no tablet it casts the teleport", () => {
  const { clicks } = rolling(0, () => retreating({ inventory: [], canCast: (spell) => spell === "Varrock Teleport" }, 1));
  assert.deepEqual(clicks("spellOnTarget"), [["spellOnTarget", "Varrock Teleport", null]]);
});

test("a teleport that did not happen is tried again, three times at most; then it runs on foot", () => {
  const { breaks, results } = rolling(0, () => retreating({}, 40));
  assert.equal(breaks.length, 3);
  assert.equal(results.at(-1), "retreating");
});

test("above level 20 it runs south first, and teleports once below", () => {
  const { breaks, clicks } = rolling(0, () => retreating({}, 6, {}, ({ world }, i) => { world.level = i < 4 ? 30 : 20; }));
  assert.equal(breaks.length, 1);
  assert.equal(clicks("walk").length, 4);
});

test("home, in the Wilderness, is no escape for a bot that can teleport", () => {
  const { breaks } = rolling(0.99, () => retreating({}, 14, {}, ({ world }, i) => { if (i > 1) { world.attacker = null; world.target = null; world.at[ME] = { x: 3100, y: 3531, z: 0 }; } }));
  assert.equal(breaks.length > 0, true);
});

test("a restock after losing the pursuer also ends Protect Item", () => {
  const { clicks } = retreating({ protected: true }, 2, { retreatChance: 0, seek: false }, ({ world }, i) => {
    if (i === 1) {
      world.attacker = world.target = null;
      world.inventory = [{ id: SHARK, amount: 1 }];
    }
  });
  assert.deepEqual(clicks("togglePrayer"), [["togglePrayer", PROTECT_ITEM]]);
});

test("food in its bag again ends the retreat", () => {
  const { state, results } = retreating({ inventory: [] }, 4, {}, ({ world }, i) => { if (i === 3) world.inventory = [{ id: SHARK, amount: 1 }]; });
  assert.equal(results[2], "retreating");
  assert.equal(results[3], "fighting");
  assert.equal(state.retreat, null);
});

test("told someone else is fighting its opponent, it lets go at once and walks on instead of clicking again; later it may try again", () => {
  const { sdk, world, clicks } = game({ attacker: FOE });
  const state = {};
  const play = (turns) => Array.from({ length: turns }, () => { world.tick++; return Fighter.turn(sdk, state, options({ nowMs: world.tick * 600 })); });
  play(1);
  assert.equal(clicks("interactPlayer").length, 1);
  world.chat.push({ serial: 1, tick: world.tick, type: "game", from: "", text: `Someone else is already fighting ${FOE}.` });
  assert.deepEqual(play(6), Array(6).fill("idle"));
  assert.equal(clicks("interactPlayer").length, 1, "no click that would be refused again");
  assert.ok(clicks("walk").length > 0, "it does not stand there");
  play(10);
  assert.ok(clicks("interactPlayer").length > 1, "its attacker may be free again");
});

test("told so about one player, it looks for another", () => {
  const { sdk, world, writes } = game({ attacker: FOE, nearby: [FOE, OTHER], chat: [{ serial: 1, tick: 1, type: "game", from: "", text: `Someone else is already fighting ${FOE}.` }] });
  world.tick = 2;
  Fighter.turn(sdk, { foeName: FOE, fightEndsAt: 1e9 }, options());
  assert.deepEqual(writes.filter(([name]) => name === "interactPlayer"), [["interactPlayer", 2, "attack"]]);
});

test("frozen out of reach with a melee weapon, it draws the crossbow it carries, and its own weapon again once it can move", () => {
  const { sdk, world, writes } = game({ frozen: true, target: FOE, attacker: FOE, inventory: [{ id: SHARK, amount: 1 }, { id: CROSSBOW, amount: 1 }], ammo: BOLTS });
  world.at[FOE] = { x: 3106, y: 3530, z: 0 };
  const state = { foeName: FOE, fightEndsAt: 1e9, startPotionsDone: true, nextSpecAt: 1e9 };
  const turn = () => { world.tick++; return Fighter.turn(sdk, state, options({ nowMs: world.tick * 600 })); };
  turn();
  assert.deepEqual(writes.filter(([name]) => name === "useItem"), [["useItem", 1, "Wield"]]);
  assert.equal(writes.filter(([name]) => name === "interactPlayer").length, 1, "and shoots");
  world.weapon = CROSSBOW; world.inventory = [{ id: SHARK, amount: 1 }, { id: WHIP, amount: 1 }]; writes.length = 0;
  turn();
  assert.equal(writes.filter(([name]) => name === "useItem").length, 0, "it keeps it while frozen");
  world.frozen = false;
  turn();
  assert.deepEqual(writes.filter(([name]) => name === "useItem"), [["useItem", 1, "Wield"]]);
  assert.equal(state.mainWeapon, WHIP);
});

test("frozen beside its opponent, or with nothing that shoots, it keeps its weapon", () => {
  const near = game({ frozen: true, target: FOE, attacker: FOE, inventory: [{ id: SHARK, amount: 1 }, { id: CROSSBOW, amount: 1 }], ammo: BOLTS });
  Fighter.turn(near.sdk, { startPotionsDone: true }, options());
  assert.equal(near.clicks("useItem").length, 0);
  const none = game({ frozen: true, target: FOE, attacker: FOE, inventory: [{ id: SHARK, amount: 1 }, { id: CROSSBOW, amount: 1 }] });
  none.world.at[FOE] = { x: 3106, y: 3530, z: 0 };
  Fighter.turn(none.sdk, { startPotionsDone: true }, options());
  assert.equal(none.clicks("useItem").length, 0, "a crossbow without bolts");
});

test("the moment a freeze ends it clicks Attack again (the server dropped an attack that could not reach)", () => {
  const { sdk, world, clicks } = game({ frozen: true, target: FOE, attacker: FOE });
  world.at[FOE] = { x: 3106, y: 3530, z: 0 };
  const state = { foeName: FOE, fightEndsAt: 1e9, startPotionsDone: true, nextSpecAt: 1e9 };
  Fighter.turn(sdk, state, options());
  assert.equal(clicks("interactPlayer").length, 0);
  world.tick++; world.frozen = false;
  Fighter.turn(sdk, state, options({ nowMs: 1_600 }));
  assert.equal(clicks("interactPlayer").length, 1);
});

test("a two-handed weapon is not drawn with a shield on and a full bag (the game refuses it)", () => {
  const bag = (free) => Array.from({ length: 28 }, (_, i) => (i === 0 ? { id: GODSWORD, amount: 1 } : i === 27 && free ? null : { id: SHARK, amount: 1 }));
  const full = game({ inventory: bag(false), shield: DEFENDER });
  assert.equal(Gear.equip(full.sdk, GODSWORD), false);
  assert.equal(full.clicks("useItem").length, 0);
  assert.equal(Gear.equip(game({ inventory: bag(true), shield: DEFENDER }).sdk, GODSWORD), true, "one free slot is enough");
  assert.equal(Gear.equip(game({ inventory: bag(false) }).sdk, GODSWORD), true, "no shield to put away");
});

test("a death gives it its own weapon back: what it drew in the last fight is not its main weapon in the next", () => {
  const { sdk, world } = game({ frozen: true, target: FOE, attacker: FOE, inventory: [{ id: SHARK, amount: 1 }, { id: CROSSBOW, amount: 1 }], ammo: BOLTS });
  world.at[FOE] = { x: 3106, y: 3530, z: 0 };
  const state = { startPotionsDone: true, nextSpecAt: 1e9 };
  Fighter.turn(sdk, state, options());
  assert.equal(state.mainWeapon, CROSSBOW);
  world.hp = 0; world.weapon = -1; world.frozen = false;
  Fighter.turn(sdk, state, options());
  world.hp = 99; world.weapon = WHIP; world.target = world.attacker = null; world.nearby = [];
  Fighter.turn(sdk, state, options());
  assert.equal(state.mainWeapon, WHIP);
});

test("restocked with runes, a mage that had drawn another weapon has its staff for its main weapon again", () => {
  const { sdk, world } = game({ weapon: STAFF, autocast: "Fire Blast", canCast: false, inventory: [{ id: SHARK, amount: 1 }, { id: WHIP, amount: 1 }] });
  const state = {};
  Magic.keepAutocast(sdk, state, COMBAT);
  assert.equal(state.mainWeapon, WHIP);
  world.canCast = true;
  Magic.keepAutocast(sdk, state, COMBAT);
  assert.equal(state.mainWeapon, STAFF);
});
