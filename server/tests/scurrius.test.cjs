// Run after `yarn build`: node --test tests/scurrius.test.cjs
// Scurrius: the ids against the cache's gamevals, the lair's ways in and out, the fight's phases,
// rubble and rats, the food piles, the kill count and loot, and Historian Aldo's lamps, each
// against the captures and Wiki facts in docs/scurrius.md.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Gamevals, GamevalKind } = require("../dist/game/cache/Gamevals");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { Location } = require("../dist/game/model/Location");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { TaskManager } = require("../dist/game/task/TaskManager");
const Scurrius = require("../plugins/bosses/Scurrius.plugin");
const Common = require("../plugins/bosses/scurrius/Common.Scurrius");
const Fight = require("../plugins/bosses/scurrius/Fight.Scurrius");
const Lair = require("../plugins/bosses/scurrius/Lair.Scurrius");
const FoodPile = require("../plugins/bosses/scurrius/FoodPile.Scurrius");
const Kills = require("../plugins/bosses/scurrius/Kills.Scurrius");
const Aldo = require("../plugins/bosses/scurrius/Aldo.Scurrius");

const core = PluginManager.getCoreApi();
const objectHooks = new Map();
const npcHooks = new Map();
const events = [];
const customHooks = new Map();
const prompts = [];
let deathAnimationHandler = null;
const api = new Proxy({
  core,
  onObjectInteraction: (name, actions) => objectHooks.set(name, { ...(objectHooks.get(name) ?? {}), ...actions }),
  onNpcDeathAnimation: (handler) => { deathAnimationHandler = handler; },
  onNpcInteraction: (name, actions) => npcHooks.set(name, { ...(npcHooks.get(name) ?? {}), ...actions }),
  onCustomEvent(name, handler) {
    customHooks.set(name, [...(customHooks.get(name) ?? []), handler]);
  },
  emitCustomEvent: (name, payload) => {
    events.push({ name, payload });
    if (name.startsWith("rat-bone-weapons:") || name.startsWith("npc-dialogue:")) {
      for (const handler of customHooks.get(name) ?? []) handler(payload);
    }
    if (name === "combat-achievements:kill") payload.announce?.(7);
  },
  sendMultiChatboxPrompt: (player, title, ...pairs) => {
    prompts.push({ title, options: pairs.filter((value) => typeof value === "string"), pairs });
    return true;
  },
}, { get: (target, key) => target[key] ?? (() => {}) });

/** A fixture which moves must register and leave through the real world collision lifecycle. */
function registeredNpc(t, id, at) {
  const npc = core.NPC.create(id, at);
  assert.ok(core.World.getNpcs().add(npc, true));
  t.after(() => {
    TaskManager.cancelTasks(npc);
    core.World.getNpcs().remove(npc);
  });
  return npc;
}

let gamevals = null;
const runTicks = (n = 1) => { for (let i = 0; i < n; i++) TaskManager.process(); };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  new NpcDefinitionLoader().load();
  gamevals = new Gamevals();
  Scurrius.register(api);
  require("../plugins/items/RatBoneWeapons.plugin").register(api);
});

function createPlayer({ x = 3295, y = 9867, hp = 50, maxHp = 99, items = {} } = {}) {
  const log = [];
  const attributes = new Map();
  const inventory = new Map(Object.entries(items).map(([id, amount]) => [Number(id), amount]));
  let location = new Location(x, y, 0);
  let current = hp;
  const sender = new Proxy({}, {
    get: (_target, method) => (...args) => {
      if (method === "sendVarbit") log.push(`varbit ${args[0]} ${args[1]}`);
      if (method === "sendSound") log.push(`sound ${args[0]}`);
      if (method === "sendSong") log.push(`song ${args[0]}`);
      if (method === "sendSubInterface") log.push(`fade ${args[3]?.postScripts?.[0]?.args?.[1]}`);
      return sender;
    },
  });
  const player = {
    log,
    isPlayer: () => true,
    isRegistered: () => true,
    getLocation: () => location,
    moveTo: (to) => { location = to; log.push(`move ${to.getX()} ${to.getY()}`); },
    area: null,
    getArea: () => player.area,
    setArea: (area) => { player.area = area; },
    getPrivateArea: () => (player.area instanceof core.PrivateArea ? player.area : null),
    getIndex: () => 1,
    isNpc: () => false,
    getAsPlayer: () => player,
    getHitpoints: () => current,
    performAnimation: (animation) => log.push(`anim ${animation.getId?.() ?? animation.id}`),
    getMovementQueue: () => {
      const queue = { reset: () => queue, setBlockMovement: () => queue, isMovementBlocked: () => false };
      return queue;
    },
    getPacketSender: () => sender,
    sendMessage: (text) => log.push(`message ${text}`),
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getSkillManager: () => ({
      getCurrentLevel: () => current,
      getMaxLevel: () => maxHp,
      setCurrentLevel: (_skill, level) => { current = level; },
    }),
    getInventory: () => ({
      contains: (id) => (inventory.get(id) ?? 0) > 0,
      getAmount: (id) => inventory.get(id) ?? 0,
      delete: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) - amount),
      addItem: (item) => inventory.set(item.getId(), (inventory.get(item.getId()) ?? 0) + item.getAmount()),
      deleteNumber: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) - amount),
      adds: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) + amount),
    }),
    getDialogueManager: () => ({ startDialogues: () => log.push("dialogue") }),
    inventory,
  };
  return player;
}

// ------------------------------------------------------------------ the cache

test("the ids are the cache's rat_boss gamevals", () => {
  const npc = gamevals.namesOf(GamevalKind.NPC);
  assert.equal(npc.get(Common.PUBLIC_ID), "rat_boss_normal");
  assert.equal(npc.get(Common.SOLO_ID), "rat_boss_instance");
  assert.equal(npc.get(Common.RAT_ID), "rat_boss_giant_rat");
  assert.equal(npc.get(Common.ALDO_ID), "rat_boss_biologist");
  const seq = gamevals.namesOf(GamevalKind.SEQ);
  for (const [key, id] of Object.entries(Common.ANIM)) assert.match(seq.get(id), /^npc_rat_boss_/, key);
  assert.equal(seq.get(Common.ANIM.melee), "npc_rat_boss_attack_melee_02");
  assert.equal(seq.get(Common.ANIM.enragedSummon), "npc_rat_boss_enrage_02");
  const spotanim = gamevals.namesOf(GamevalKind.SPOTANIM);
  for (const [key, id] of Object.entries(Common.GFX)) assert.match(spotanim.get(id), /^vfx_rat_boss_/, key);
  const varbit = gamevals.namesOf(GamevalKind.VARBIT);
  assert.equal(varbit.get(Lair._test.WARNING_VARBIT), "rat_boss_enter_warning");
  assert.equal(varbit.get(FoodPile._test.COOLDOWN_VARBIT), "rat_boss_food_pile_player_eat_delay");
  assert.equal(varbit.get(Aldo._test.MET_VARBIT), "rat_boss_biologist_npc");
  const loc = gamevals.namesOf(GamevalKind.LOC);
  assert.equal(loc.get(14203), "rat_boss_entrance");
  assert.equal(loc.get(14204), "rat_boss_exit");
});

test("Scurrius' stats and the lair's locs are the cache's", () => {
  assert.equal(CacheDefinitions.getNpc(Common.PUBLIC_ID).hitpoints, 1500);
  assert.equal(CacheDefinitions.getNpc(Common.SOLO_ID).hitpoints, 500);
  assert.equal(CacheDefinitions.getNpc(Common.SOLO_ID).size, 3);
  // Talk-to only until he has told the player about his lamps (varbit 9586), then Trade too.
  const aldo = CacheDefinitions.getNpc(Common.ALDO_ID);
  assert.equal(aldo.transformVarbit, Aldo._test.MET_VARBIT);
  assert.deepEqual(aldo.transforms.slice(0, 2), [7226, 7615]);
  assert.deepEqual(CacheDefinitions.getNpc(7226).actions.filter(Boolean), ["Talk-to"]);
  assert.deepEqual(CacheDefinitions.getNpc(7615).actions.filter(Boolean), ["Talk-to", "Trade"]);
  assert.deepEqual(Object.keys(objectHooks.get("Broken bars")), ["Climb-through (normal)", "Climb-through (private)", "Peek (normal)"]);
  assert.deepEqual(Object.keys(objectHooks.get("Sewage water")), ["Cross", "Quick-escape"]);
  assert.deepEqual(Object.keys(objectHooks.get("Food Pile")), ["Eat"]);
  assert.ok(npcHooks.get("Historian Aldo").Trade);
  assert.equal(Scurrius.members, true);
});

test("the combat definitions use his own animations, with no block", () => {
  const defs = require("../data/definitions/npc-combat-defs.json").npcs;
  for (const id of [Common.PUBLIC_ID, Common.SOLO_ID]) {
    assert.deepEqual(defs[id].anims, { attack: Common.ANIM.melee, block: -1, death: Common.ANIM.death });
    assert.equal(defs[id].deathTicks, 5);
  }
});

test("the lair's floor, spawn, middle and feeding spots are walkable", () => {
  const free = ([x, y]) => !RegionManager.blocked(new Location(x, y, 0), null);
  assert.ok(free(Common.SPAWN_TILE));
  assert.ok(free(Common.CENTRE_TILE));
  assert.ok(free(Common.INSIDE_TILE));
  assert.ok(free(Common.OUTSIDE_TILE));
  for (const spot of Common.FEEDING_SPOTS) assert.ok(free(spot.stand), String(spot.stand));
  assert.ok(Common.inLair(new Location(...Common.INSIDE_TILE)));
  assert.ok(!Common.inLair(new Location(...Common.OUTSIDE_TILE)));
});

// ------------------------------------------------------------------ the lair

test("the bars ask first, and 'don't ask again' sets varbit 9589", () => {
  const player = createPlayer({ x: 3283, y: 9867 });
  prompts.length = 0;
  objectHooks.get("Broken bars")["Climb-through (private)"]({ player });
  assert.equal(prompts[0].title, "Are you sure you want to climb through the broken bars? (private)");
  assert.deepEqual(prompts[0].options, ["Yes.", "Yes, and don't ask again.", "No."]);
  const dontAsk = prompts[0].pairs[3];
  dontAsk();
  assert.equal(player.getAttribute(Lair._test.SKIP_WARNING_ATTRIBUTE), true);
  assert.ok(player.log.includes("varbit 9589 1"));
  // The instance claims the player with the move.
  runTicks(3);
  assert.ok(player.getArea() instanceof Lair._test.instanceClass());
  assert.equal(player.getAttribute(Lair._test.INSTANCE_ATTRIBUTE), true);
  runTicks(3);
});

test("climbing through fades, moves the player in on the captured tick, and plays Oh Rats!", () => {
  const player = createPlayer({ x: 3283, y: 9867 });
  player.setAttribute(Lair._test.SKIP_WARNING_ATTRIBUTE, true);
  objectHooks.get("Broken bars")["Climb-through (normal)"]({ player });
  assert.deepEqual(player.log.slice(0, 2), ["anim 828", "sound 7655"]);
  assert.ok(player.log.includes("fade 255"));
  runTicks(2);
  assert.ok(!player.log.some((line) => line.startsWith("move")));
  runTicks(1);
  assert.ok(player.log.includes("move 3290 9868"));
  runTicks(1);
  assert.ok(player.log.includes("song 777"));
  assert.ok(player.log.includes("fade 0"));
});

test("crossing the sewage water thinks first; the quick escape doesn't", () => {
  const crossing = createPlayer({ x: 3289, y: 9867 });
  objectHooks.get("Sewage water").Cross({ player: crossing });
  assert.equal(crossing.log[0], "anim 857");
  runTicks(4);
  assert.ok(crossing.log.includes("move 3279 9869"));
  assert.ok(crossing.log.includes("song 144"));
  const escaping = createPlayer({ x: 3289, y: 9867 });
  objectHooks.get("Sewage water")["Quick-escape"]({ player: escaping });
  assert.ok(!escaping.log.some((line) => line.startsWith("anim")));
  runTicks(4);
  assert.ok(escaping.log.includes("move 3279 9869"));
});

test("Peek counts the players inside", () => {
  assert.equal(Lair._test.peekText(0), "There are no adventurers through the broken bars.");
  assert.equal(Lair._test.peekText(1), "There is 1 adventurer through the broken bars.");
  assert.equal(Lair._test.peekText(3), "There are 3 adventurers through the broken bars.");
});

test("a player who logged out in a private instance logs in outside", () => {
  const player = createPlayer({ x: 3295, y: 9867 });
  player.setAttribute(Lair._test.INSTANCE_ATTRIBUTE, true);
  Lair._test.onLogin({ player });
  assert.ok(player.log.includes("move 3279 9869"));
  assert.equal(player.getAttribute(Lair._test.INSTANCE_ATTRIBUTE), false);
});

// ------------------------------------------------------------------ the fight

test("each phase picks only its captured attacks, and rats stop after twelve waves", () => {
  const { pickAction, RAT_WAVE_LIMIT } = Fight._test;
  const seen = (state) => new Set(Array.from({ length: 400 }, () => pickAction(state)));
  assert.deepEqual([...seen({ phase: "combat", ratWaves: 0 })].sort(), ["melee", "stomp"]);
  assert.deepEqual([...seen({ phase: "between", ratWaves: 0 })], ["melee"]);
  // Out of reach between rounds (rats in his way) he stomps instead of waiting for a swipe (#4061).
  assert.deepEqual([...new Set(Array.from({ length: 100 }, () => pickAction({ phase: "between", ratWaves: 0 }, 0, false)))], ["stomp"]);
  assert.deepEqual([...seen({ phase: "feeding", ratWaves: 0 })].sort(), ["magic", "ranged", "stomp", "summon"]);
  assert.deepEqual([...seen({ phase: "enraged", ratWaves: 0 })].sort(), ["magic", "ranged", "stomp", "summon"]);
  assert.ok(!seen({ phase: "enraged", ratWaves: RAT_WAVE_LIMIT }).has("summon"));
});

test("in phase one he stomps three attacks in ten beside his target, and only stomps out of reach", () => {
  const { pickAction, PHASE_ONE } = Fight._test;
  assert.deepEqual(PHASE_ONE, [["melee", 7], ["stomp", 3]]);
  const state = { phase: "combat", ratWaves: 0 };
  assert.deepEqual(new Set(Array.from({ length: 100 }, () => pickAction(state, 0, false))), new Set(["stomp"]));
});

test("he melees beside his target and stomps from range while closing in, but keeps his place eating", () => {
  const Method = Fight._test.defineCombatMethod();
  const flags = new Set();
  let target = null;
  const npc = {
    getSize: () => 3,
    getLocation: () => new Location(3298, 9866, 0),
    getCombat: () => ({ getTarget: () => target }),
    setFlag: (name) => flags.add(name),
    removeFlag: (name) => flags.delete(name),
  };
  const method = new Method();
  target = createPlayer({ x: 3301, y: 9867 });
  assert.equal(method.attackDistance(npc), 1);
  assert.equal(method.type(), core.CombatType.MELEE);
  assert.ok(flags.has("combat:close-in"));
  target = createPlayer({ x: 3305, y: 9867 });
  assert.equal(method.attackDistance(npc), 20);
  assert.equal(method.type(), core.CombatType.RANGED);
  Fight.stateOf(npc).phase = "feeding";
  assert.equal(method.attackDistance(npc), 20);
});

test("the rubble lands nine ticks after the stomp, on the players still on its tiles", () => {
  const players = [createPlayer({ x: 3293, y: 9864 }), createPlayer({ x: 3300, y: 9870 })];
  const hits = new Map(players.map((player) => [player, []]));
  for (const player of players) {
    player.getCombat = () => ({ getHitQueue: () => ({ addPendingDamage: (damage) => hits.get(player).push(damage[0].getDamage()) }) });
  }
  const boss = {
    getId: () => Common.SOLO_ID,
    getPrivateArea: () => null,
    getHitpoints: () => 500,
    isRegistered: () => true,
    getPlayersWithinDistance: () => players,
  };
  const rubble = new Set();
  const sender = players[0].getPacketSender();
  players[0].getPacketSender = () => new Proxy(sender, {
    get: (target, method) => (method === "sendGlobalGraphic"
      ? (_graphic, tile) => { rubble.add(`${tile.getX()},${tile.getY()}`); return target; }
      : target[method]),
  });
  Fight._test.stomp(boss);
  assert.equal(rubble.size, Fight._test.ROCKFALL_TILES);
  // The second player steps off onto a clear tile before it lands.
  let clear = null;
  for (let x = Common.FLOOR.minX; !clear && x <= Common.FLOOR.maxX; x++) {
    if (!rubble.has(`${x},9867`)) clear = new Location(x, 9867, 0);
  }
  players[1].moveTo(clear);
  runTicks(8);
  assert.deepEqual([...hits.values()].map((list) => list.length), [0, 0]);
  runTicks(1);
  assert.equal(hits.get(players[0]).length, 1);
  assert.ok(hits.get(players[0])[0] >= 15 && hits.get(players[0])[0] <= 22);
  assert.equal(hits.get(players[1]).length, 0);
  // Combat Achievements hear of it (Perfect Scurrius: no damage from Falling Bricks).
  const fell = events.filter((event) => event.name === "scurrius:rockfall-hit").map((event) => event.payload.player);
  assert.deepEqual(fell, [players[0]]);
});

test("the rubble covers twelve floor tiles, one under each player", () => {
  const boss = { getPrivateArea: () => null };
  const players = [createPlayer({ x: 3293, y: 9864 }), createPlayer({ x: 3300, y: 9870 })];
  const tiles = Fight._test.rockfallTiles(boss, players);
  assert.equal(tiles.length, Fight._test.ROCKFALL_TILES);
  assert.equal(new Set(tiles.map((tile) => `${tile.getX()},${tile.getY()}`)).size, tiles.length);
  for (const player of players) assert.ok(tiles.some((tile) => tile.equals(player.getLocation())));
  for (const tile of tiles) assert.ok(Common.within(Common.FLOOR, tile));
});

test("max hits follow the Wiki for each version", () => {
  assert.deepEqual(Fight._test.maxHitsFor({ getId: () => Common.SOLO_ID }), { melee: 13, magic: 8, ranged: 7, rockfall: 22 });
  assert.deepEqual(Fight._test.maxHitsFor({ getId: () => Common.PUBLIC_ID }), { melee: 13, magic: 14, ranged: 13, rockfall: 24 });
});

test("any player's hit kills a summoned rat", () => {
  const hits = [{ damage: 0, setDamage(value) { this.damage = value; } }];
  let updated = false;
  const hit = { getAttacker: () => ({ isPlayer: () => true }), getHits: () => hits, updateTotalDamage: () => { updated = true; } };
  Fight._test.oneShotRat({ npc: { getId: () => Common.RAT_ID, getHitpoints: () => 15 }, hit });
  assert.equal(hits[0].damage, 15);
  assert.ok(updated);
});

// ------------------------------------------------------------------ the food piles

test("a food pile heals to full once every ten minutes, out of combat", () => {
  const { MESSAGES, ATE_AT_ATTRIBUTE, minutesLeft } = FoodPile._test;
  const player = createPlayer({ hp: 20 });
  player.getCombat = () => ({ getTarget: () => null, ticksSinceAttacked: () => Infinity });
  const eat = objectHooks.get("Food Pile").Eat;
  eat({ player });
  assert.equal(player.log[0], "anim 827");
  runTicks(1);
  assert.ok(player.log.includes("anim 829"));
  assert.ok(player.log.includes(`message ${MESSAGES.eat}`));
  assert.equal(player.getHitpoints(), 99);
  assert.ok(player.log.includes("varbit 9581 10"));
  assert.equal(minutesLeft(player), 10);
  player.getSkillManager().setCurrentLevel(null, 50);
  eat({ player });
  assert.ok(player.log.includes(`message ${MESSAGES.cooldown(10)}`));
  player.setAttribute(ATE_AT_ATTRIBUTE, Date.now() - 10 * 60_000);
  assert.equal(minutesLeft(player), 0);
});

// ------------------------------------------------------------------ kills and loot

test("everyone who helped gets the kill count message", () => {
  events.length = 0;
  const killer = createPlayer();
  const helper = createPlayer();
  Kills._test.onDeath({ npc: { getId: () => Common.PUBLIC_ID }, killer, damagers: [helper, killer] });
  const kills = events.filter((event) => event.name === "combat-achievements:kill");
  assert.equal(kills.length, 2);
  assert.ok(kills.every((event) => event.payload.monster === "Scurrius"));
  assert.ok(killer.log.includes("message Your Scurrius kill count is: <col=ff0000>7</col>."));
  const monsters = require("../plugins/achievements/combatachievements/data/monsters.json");
  assert.ok(monsters.countedByEvent.includes("Scurrius"), "counted here, not by Combat Achievements' own death hook");
});

test("the loot lands on his middle tile", () => {
  const npc = { getId: () => Common.SOLO_ID, getLocation: () => new Location(3298, 9867, 0), getSize: () => 3 };
  const where = { npc, location: npc.getLocation() };
  Kills._test.onLocation(where);
  assert.equal(where.location.getX(), 3299);
  assert.equal(where.location.getY(), 9868);
});

// ------------------------------------------------------------------ Historian Aldo

test("Aldo swaps every spine for an antique lamp", () => {
  const { ItemIdentifiers } = core;
  const player = createPlayer({ items: { [ItemIdentifiers.SCURRIUS_SPINE]: 3 } });
  prompts.length = 0;
  npcHooks.get("Historian Aldo").Trade({ player, npc: { getId: () => Common.ALDO_ID } });
  assert.equal(prompts[0].title, "Trade ALL your Scurrius spines for combat lamps?");
  prompts[0].pairs[1]();
  assert.equal(player.inventory.get(ItemIdentifiers.SCURRIUS_SPINE), 0);
  assert.equal(player.inventory.get(ItemIdentifiers.ANTIQUE_LAMP_35), 3);
  const single = createPlayer({ items: { [ItemIdentifiers.SCURRIUS_SPINE]: 1 } });
  prompts.length = 0;
  npcHooks.get("Historian Aldo").Trade({ player: single, npc: { getId: () => Common.ALDO_ID } });
  assert.equal(prompts[0].title, "Trade Scurrius' spine for a combat lamp?");

  prompts.length = 0;
  const lines = [];
  single.getDialogueManager = () => ({
    startDialogues(chain) { lines.push(...chain.getDialogues().values()); },
  });
  const use = {
    player: single, itemId: ItemIdentifiers.SCURRIUS_SPINE,
    target: { getId: () => Common.ALDO_ID }, definition: { getName: () => "Historian Aldo" },
  };
  Aldo._test.useSpine(use);
  assert.equal(use.handled, true);
  assert.equal(lines[0].getText(), "Ah, a Scurrius spine! A captivating subject indeed. I'll eagerly take them off your hands, and rest assured, you will be well rewarded.");
  lines[1].send(single);
  assert.equal(prompts[0].title, "Trade Scurrius' spine for a combat lamp?");
  prompts[0].pairs[1]();
  assert.equal(single.inventory.get(ItemIdentifiers.SCURRIUS_SPINE), 0);
  assert.equal(single.inventory.get(ItemIdentifiers.ANTIQUE_LAMP_35), 1);
  assert.equal(lines[2].getText(), "Aldo gives you an Antique lamp for Scurrius' spine.");
});

test("the lamp offers its seven skills over two pages", () => {
  const pages = Aldo._test.lampSkills().map((page) => page.map(([name]) => name));
  assert.deepEqual(pages, [["Attack", "Strength", "Defence", "Prayer"], ["Ranged", "Magic", "Hitpoints"]]);
  assert.equal(Aldo._test.LAMP_XP, 5000);
  assert.equal(Aldo._test.PRAYER_LAMP_XP, 3500);
});

// ------------------------------------------------------------------ follow-ups

test("leaving keeps the player out for 26 ticks, counted down as captured", () => {
  const { exhaustedText, LEFT_AT_ATTRIBUTE, REENTRY_TICKS } = Lair._test;
  assert.equal(REENTRY_TICKS, 26);
  // Recording 83: 14, 9, 4 and 1 ticks left gave 8, 5, 2 seconds and "another second".
  assert.equal(exhaustedText(14), "You are exhausted after climbing over the broken bars. Please wait for another 8 seconds.");
  assert.equal(exhaustedText(9), "You are exhausted after climbing over the broken bars. Please wait for another 5 seconds.");
  assert.equal(exhaustedText(4), "You are exhausted after climbing over the broken bars. Please wait for another 2 seconds.");
  assert.equal(exhaustedText(1), "You are exhausted after climbing over the broken bars. Please wait for another second.");
  const player = createPlayer({ x: 3279, y: 9869 });
  player.setAttribute(LEFT_AT_ATTRIBUTE, core.World.getProcessCycle());
  prompts.length = 0;
  objectHooks.get("Broken bars")["Climb-through (normal)"]({ player });
  assert.equal(prompts.length, 0);
  assert.ok(player.log.some((line) => line.startsWith("message You are exhausted")));
});

test("no fires in the lair, and its deaths' graves go beside Aldo", () => {
  const fire = { location: new Location(3295, 9867, 0), allowed: true, message: null };
  Lair._test.refuseFire(fire);
  assert.equal(fire.allowed, false);
  assert.equal(fire.message, "It's far too damp for you to light a fire here.");
  const outside = { location: new Location(3279, 9869, 0), allowed: true, message: null };
  Lair._test.refuseFire(outside);
  assert.equal(outside.allowed, true);
  const grave = { location: new Location(3300, 9866, 0), tile: null };
  Lair._test.graveBesideAldo(grave);
  assert.deepEqual(grave.tile, { x: 3276, y: 9871, z: 0 });
});

test("only one player gets a spine per kill", () => {
  const spine = core.ItemIdentifiers.SCURRIUS_SPINE;
  const killer = [{ itemId: 532, amount: 1 }, { itemId: spine, amount: 1 }];
  const helper = [{ itemId: spine, amount: 1 }, { itemId: 532, amount: 1 }];
  Kills._test.oneSpine([killer, helper]);
  assert.ok(killer.some((drop) => drop.itemId === spine));
  assert.ok(!helper.some((drop) => drop.itemId === spine));
});

test("Ironmen keep only medium clues from a group kill", () => {
  const Loot = require("../plugins/modes/ironman/Loot.Ironman");
  const IronCommon = require("../plugins/modes/ironman/Common.Ironman");
  const handlers = new Map();
  const ironApi = new Proxy({
    core,
    onCustomEvent: (name, handler) => handlers.set(name, handler),
    emitCustomEvent: (name, payload) => { if (name === "ironman:shared-kill-keeps") Kills._test.ironmanKeeps(payload); },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  IronCommon.init(ironApi);
  Loot(ironApi);
  const iron = createPlayer();
  iron.setAttribute(IronCommon.MODE_ATTRIBUTE, "ironman");
  const drops = [{ itemId: 532, amount: 1 }, { itemId: core.ItemIdentifiers.CLUE_SCROLL_MEDIUM_, amount: 1 }];
  handlers.get("npc-drops:roll")({ player: iron, npc: { getId: () => Common.PUBLIC_ID }, npcId: Common.PUBLIC_ID, drops, damagers: [iron, createPlayer()] });
  assert.deepEqual(drops.map((drop) => drop.itemId), [core.ItemIdentifiers.CLUE_SCROLL_MEDIUM_]);
});

test("rat calls are at least 41 ticks apart, as captured", () => {
  const { pickAction, RAT_CALL_COOLDOWN_TICKS } = Fight._test;
  assert.equal(RAT_CALL_COOLDOWN_TICKS, 41);
  const seen = (state, now) => new Set(Array.from({ length: 300 }, () => pickAction(state, now)));
  assert.ok(!seen({ phase: "enraged", ratWaves: 1, lastCallAt: 100 }, 140).has("summon"));
  assert.ok(seen({ phase: "enraged", ratWaves: 1, lastCallAt: 100 }, 141).has("summon"));
});

test("he eats in rounds of three to five heals, swipes three to five times, and goes back for more", (t) => {
  const { startFeeding, feedingTurn, FEED_HEALS, MELEE_BETWEEN_ROUNDS } = Fight._test;
  const npc = registeredNpc(t, Common.SOLO_ID, Common.location(Common.FEEDING_SPOTS[1].stand));
  npc.setHitpoints(300);
  const state = Fight.stateOf(npc);
  const spot = Common.FEEDING_SPOTS[1];
  const Method = Fight._test.defineCombatMethod();
  const method = new Method();
  const target = createPlayer({ x: 3303, y: 9867 });
  for (let round = 1; round <= 3; round++) {
    startFeeding(npc, state, spot);
    assert.equal(state.phase, "feeding");
    assert.deepEqual(npc.getBaseAnimationsForUpdate(), [{ slot: 0, seqId: Common.ANIM.feedingIdle }]);
    // A heal on each turn until the round's last, then he gets up.
    let heals = 0;
    while (state.phase === "feeding") {
      const before = npc.getHitpoints();
      const action = feedingTurn(npc, state);
      if (state.phase === "feeding") {
        heals++;
        assert.ok([5, 10].includes(npc.getHitpoints() - before), `round ${round} heal ${heals}`);
        assert.notEqual(action, "none");
      } else {
        assert.ok(action === "none" || action === "stomp");
      }
    }
    assert.ok(heals >= FEED_HEALS[0] && heals <= FEED_HEALS[1], `round ${round}: ${heals} heals`);
    assert.equal(state.phase, "between");
    assert.ok(state.swingsLeft >= MELEE_BETWEEN_ROUNDS[0] && state.swingsLeft <= MELEE_BETWEEN_ROUNDS[1]);
    // Between rounds he only swipes; the last swing sends him back to a pile.
    const swings = state.swingsLeft;
    for (let i = 0; i < swings; i++) {
      method.start(npc, target);
      assert.equal(method.action, "melee");
    }
    npc.setHitpoints(300);
    runTicks(2);
    assert.equal(state.phase, "walking", `round ${round}`);
    state.walking = null;
    npc.setScriptedMovement(false);
  }
});

test("he runs to the food and the middle", () => {
  const npc = core.NPC.create(Common.SOLO_ID, Common.location(Common.SPAWN_TILE));
  npc.setHitpoints(140);
  Fight.advancePhase(npc);
  assert.equal(Fight.stateOf(npc).phase, "walking-centre");
  assert.equal(npc.getMovementSteps(), 2);
});

test("his bolts and fur balls fly at the captured heights, from a back corner of his body", () => {
  const { handTile, PROJECTILE } = Fight._test;
  // rsprox prints map_projanim_v2 heights four times over (200 and 100).
  assert.equal(PROJECTILE.startHeight, 50);
  assert.equal(PROJECTILE.endHeight, 25);
  const offset = (spot, kind) => {
    const npc = { getLocation: () => Common.location(spot.stand), getSize: () => 3 };
    const tile = handTile(npc, Common.location(spot.face), kind);
    return [tile.getX() - spot.stand[0], tile.getY() - spot.stand[1]];
  };
  const [north, east, south] = Common.FEEDING_SPOTS;
  // Captured at each pile: ranged from his left, magic from his right, both behind him.
  assert.deepEqual(offset(east, "ranged"), [0, 2]);
  assert.deepEqual(offset(east, "magic"), [0, 0]);
  assert.deepEqual(offset(south, "ranged"), [2, 2]);
  assert.deepEqual(offset(south, "magic"), [0, 2]);
  assert.deepEqual(offset(north, "ranged"), [0, 0]);
  assert.deepEqual(offset(north, "magic"), [2, 0]);
});

test("Aldo offers Trade once he has told the player about his lamps", () => {
  const { toldOfLamps, onLogin, MET_VARBIT } = Aldo._test;
  const player = createPlayer();
  const definition = { getName: () => "Historian Aldo" };
  const other = { player, definition, text: "Of course! Scurrius spines are invaluable for my research." };
  toldOfLamps(other);
  assert.equal(other.after, undefined);
  const line = { player, definition, text: "If you don't want a bone weapon, I can also trade you a lamp I found during my research expedition - one for every Scurrius spine you bring to me." };
  toldOfLamps(line);
  assert.ok(!player.log.includes(`varbit ${MET_VARBIT} 1`));
  line.after();
  assert.ok(player.log.includes(`varbit ${MET_VARBIT} 1`));
  const back = createPlayer();
  back.setAttribute(Aldo._test.MET_ATTRIBUTE, true);
  onLogin({ player: back });
  assert.ok(back.log.includes(`varbit ${MET_VARBIT} 1`));
});

test("he calls no rats while any of his last ones live", () => {
  const { pickAction, ratsAlive } = Fight._test;
  const rat = (hp, registered = true) => ({ getHitpoints: () => hp, isRegistered: () => registered });
  const seen = (rats) => new Set(Array.from({ length: 300 }, () => pickAction({ phase: "enraged", ratWaves: 1, rats }, 1000)));
  assert.ok(ratsAlive({ rats: [rat(0), rat(15)] }));
  assert.ok(!seen([rat(0), rat(15)]).has("summon"));
  assert.ok(!ratsAlive({ rats: [rat(0), rat(15, false)] }));
  assert.ok(seen([rat(0), rat(15, false)]).has("summon"));
});

test("getting up, he walks two tiles off the pile, never towards it", () => {
  const { stepOff } = Fight._test;
  for (const spot of Common.FEEDING_SPOTS) {
    const ends = new Set();
    for (let i = 0; i < 60; i++) {
      const npc = core.NPC.create(Common.SOLO_ID, Common.location(spot.stand));
      const state = Fight.stateOf(npc);
      stepOff(npc, state, spot);
      assert.equal(npc.getMovementSteps(), 1);
      const route = npc.getMovementQueue().getDestination?.() ?? null;
      ends.add(route ? `${route.getX() - spot.stand[0]},${route.getY() - spot.stand[1]}` : "?");
      state.walking = null;
    }
    const towards = `${spot.pile[0] * 2},${spot.pile[1] * 2}`;
    assert.ok(!ends.has(towards), `${spot.stand}: ${[...ends]}`);
    assert.equal(ends.size, 3, `${spot.stand}: ${[...ends]}`);
  }
});

test("in the middle he turns only to stomp, at his target's tile, and casts from the way he faces", (t) => {
  const { facingFor, handTile } = Fight._test;
  const npc = registeredNpc(t, Common.SOLO_ID, Common.location(Common.CENTRE_TILE));
  npc.setHitpoints(100);
  const state = Fight.stateOf(npc);
  state.phase = "enraged";
  state.ratWaves = 12;
  npc.setFlag("combat:keep-facing", true);
  const Method = Fight._test.defineCombatMethod();
  const method = new Method();
  const target = createPlayer({ x: 3302, y: 9870 });
  const seen = new Set();
  for (let i = 0; i < 60 && seen.size < 3; i++) {
    method.start(npc, target);
    seen.add(method.action);
    assert.equal(npc.getInteractingMobile() ?? null, null, method.action);
    if (method.action === "stomp") assert.ok(npc.getPositionToFace().equals(target.getLocation()));
  }
  assert.ok(seen.has("stomp") && seen.has("magic") && seen.has("ranged"));
  // Live (kill 3): after a stomp turned him to (3302, 9870), magic left from his tile (1, 0)
  // and ranged from (0, 1).
  state.facing = new Location(3302, 9870, 0);
  const offset = (kind) => {
    const tile = handTile(npc, facingFor(state, target), kind);
    return [tile.getX() - 3298, tile.getY() - 9867];
  };
  assert.deepEqual(offset("magic"), [1, 0]);
  assert.deepEqual(offset("ranged"), [0, 1]);
});

test("he heals 10 about twice as often as 5, and only 5 while his rats live", () => {
  const { heal, FEED_HEAL_AMOUNTS } = Fight._test;
  assert.deepEqual(FEED_HEAL_AMOUNTS, [[10, 2], [5, 1]]);
  const npc = core.NPC.create(Common.SOLO_ID, Common.location(Common.FEEDING_SPOTS[1].stand));
  const state = Fight.stateOf(npc);
  const amounts = () => {
    const seen = [];
    for (let i = 0; i < 300; i++) {
      npc.setHitpoints(100);
      heal(npc);
      seen.push(npc.getHitpoints() - 100);
    }
    return seen;
  };
  const free = amounts();
  const tens = free.filter((amount) => amount === 10).length;
  assert.ok(free.every((amount) => amount === 5 || amount === 10));
  assert.ok(tens > 150 && tens < 250, `${tens} of 300 were 10`);
  state.rats = [{ getHitpoints: () => 15, isRegistered: () => true }];
  assert.deepEqual([...new Set(amounts())], [5]);
});

test("his bolts and fur balls land four ticks after the cast, as the flight ends", () => {
  // The hit lands on the attack's tick plus its delay (melee, 0, on the swing's tick).
  assert.equal(Fight._test.DISTANT_HIT_DELAY, 4);
  const { start, end } = Fight._test.PROJECTILE;
  assert.equal(Math.round((end * 20) / 600), 4);
  assert.equal(start, 30);
});

test("his bolts and fur balls are rolled as they land, after the player's prayer click that tick", (t) => {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PrayerHandler, CombatType, CombatFactory } = core;
  const npc = registeredNpc(t, Common.SOLO_ID, Common.location(Common.FEEDING_SPOTS[1].stand));
  npc.setHitpoints(500);
  const player = new Player(null);
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.setRegistered(true);
  player.setLocation(new Location(3295, 9867, 0));
  player.setHitpoints(99);
  const queued = [];
  t.mock.method(CombatFactory, "addPendingHit", (hit) => queued.push(hit));
  const Method = Fight._test.defineCombatMethod();
  const method = new Method();
  const prayers = player.getPrayerActive();
  // The landing tick: the task queues it (world phase), then the player's click, then it lands.
  const land = (action, stance, prayerAtImpact) => {
    queued.length = 0;
    method.action = action;
    method.stance = stance;
    assert.deepEqual(method.hits(npc, player), []);
    // He moves on to a swipe before it lands; the hit keeps its own style.
    method.action = "melee";
    method.stance = CombatType.MELEE;
    runTicks(Fight._test.DISTANT_HIT_DELAY - 1);
    assert.equal(queued.length, 0);
    runTicks(1);
    assert.equal(queued.length, 1, action);
    prayerAtImpact();
    const event = { player, hit: queued[0] };
    Fight._test.distantHitLands(event);
    assert.notEqual(event.hit, queued[0], "rolled as it lands");
    assert.equal(event.hit.getCombatType(), stance);
    CombatFactory.applyHitTimeDefences(event.hit);
    return event.hit.getTotalDamage();
  };
  for (const [action, stance, prayer] of [
    ["magic", CombatType.MAGIC, PrayerHandler.PROTECT_FROM_MAGIC],
    ["ranged", CombatType.RANGED, PrayerHandler.PROTECT_FROM_MISSILES],
  ]) {
    let unprotected = 0;
    for (let i = 0; i < 20; i++) {
      prayers.fill(false);
      assert.equal(land(action, stance, () => { prayers[prayer] = true; }), 0, `${action}: prayer clicked on the landing tick`);
      prayers[prayer] = true;
      unprotected += land(action, stance, () => { prayers[prayer] = false; });
    }
    assert.ok(unprotected > 0, `${action}: prayer turned off on the landing tick`);
  }
});

test("his bolts and fur balls are thrown at every player in the room at once (#4192)", (t) => {
  // Captured (recording 84, public lair): each cast sends one projectile per player in the room,
  // all from the same tile, and each lands on its own player; a player outside gets none.
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const npc = registeredNpc(t, Common.PUBLIC_ID, Common.location(Common.CENTRE_TILE));
  npc.setHitpoints(300);
  const state = Fight.stateOf(npc);
  state.phase = "enraged";
  state.facing = new Location(3302, 9870, 0);
  const sounds = [];
  const makePlayer = (x, y) => {
    const player = new Player(null);
    const sender = new Proxy({}, { get: (_t, method) => (...args) => {
      if (method === "sendSound") sounds.push([player, args[0]]);
      return sender;
    } });
    player.getPacketSender = () => sender;
    player.setRegistered(true);
    player.setLocation(new Location(x, y, 0));
    player.setHitpoints(99);
    return player;
  };
  const target = makePlayer(3295, 9867);
  const other = makePlayer(3292, 9871);
  const outside = makePlayer(3276, 9871);
  npc.getPlayersWithinDistance = () => [target, other, outside];
  const thrown = [];
  t.mock.method(core.Projectile.prototype, "sendProjectile", function sendProjectile() {
    thrown.push({ to: this.lockon, from: `${this.start.getX()},${this.start.getY()}` });
  });
  const queued = [];
  t.mock.method(core.CombatFactory, "addPendingHit", (hit) => queued.push(hit));
  const Method = Fight._test.defineCombatMethod();
  const method = new Method();
  // ENRAGED weighs magic 2, ranged 2: a roll of 1 is magic, 3 ranged.
  for (const [action, roll, sound] of [["magic", 1, Common.SOUND.magic], ["ranged", 3, Common.SOUND.ranged]]) {
    thrown.length = 0;
    sounds.length = 0;
    queued.length = 0;
    const random = t.mock.method(core.Misc, "randomInclusive", () => roll);
    method.start(npc, target);
    random.mock.restore();
    assert.equal(method.action, action);
    assert.deepEqual(thrown.map(({ to }) => to), [target, other], `${action}: one projectile per player in the room`);
    assert.equal(new Set(thrown.map(({ from }) => from)).size, 1, `${action}: all from one tile`);
    assert.deepEqual(sounds.filter(([, id]) => id === sound).map(([player]) => player), [target, other]);
    assert.deepEqual(method.hits(npc, target), []);
    runTicks(Fight._test.DISTANT_HIT_DELAY);
    assert.deepEqual(queued.map((hit) => hit.getTarget()), [target, other], `${action}: each lands on its own player`);
  }
});

/** Scurrius off a round at the east pile, between rounds, with `target` as his target and the world clock in `clock`. */
function betweenRounds(t, target) {
  const { startFeeding, feedingTurn } = Fight._test;
  const clock = { now: 5000 };
  t.mock.method(core.World, "getProcessCycle", () => clock.now);
  const npc = registeredNpc(t, Common.SOLO_ID, Common.location(Common.FEEDING_SPOTS[1].stand));
  npc.setHitpoints(300);
  const state = Fight.stateOf(npc);
  startFeeding(npc, state, Common.FEEDING_SPOTS[1]);
  while (state.phase === "feeding") feedingTurn(npc, state);
  assert.equal(state.phase, "between");
  npc.getCombat().getTarget = () => target;
  const Method = Fight._test.defineCombatMethod();
  return { npc, state, method: new Method(), clock };
}

test("between rounds he walks in to swipe a player he can reach, as captured (#4068 review)", (t) => {
  // Two tiles west of him on open floor: live, he walks in and swipes (recordings 2160, 2183).
  const target = createPlayer({ x: 3302, y: 9867 });
  const { npc, state, method, clock } = betweenRounds(t, target);
  for (let tick = 0; tick < Fight._test.STUCK_TICKS; tick++) {
    assert.equal(method.attackDistance(npc), 1, `tick ${tick}`);
    assert.equal(method.type(), core.CombatType.MELEE);
    clock.now++;
    // He takes a step towards them each tick, so he is never stuck.
    npc.setLocation(npc.getLocation().transform(tick % 2 === 0 ? -1 : 0, 0));
  }
  assert.equal(method.attackDistance(npc), 1, "still walking in");
  state.walking = null;
});

test("between rounds, stuck out of reach, he stomps from range and still goes back to eat (#4061)", (t) => {
  // A player he can't reach: walled off by his rats, five tiles away, and he takes no step.
  const target = createPlayer({ x: 3296, y: 9867 });
  const { npc, state, method, clock } = betweenRounds(t, target);
  assert.equal(method.attackDistance(npc), 1, "first he tries to walk in");
  clock.now += Fight._test.STUCK_TICKS - 1;
  assert.equal(method.attackDistance(npc), 1, "not stuck yet");
  clock.now++;
  assert.equal(method.attackDistance(npc), 20, "an attack cycle without a step: he attacks from range");
  assert.equal(method.type(), core.CombatType.RANGED);
  const turns = state.swingsLeft;
  for (let i = 0; i < turns; i++) {
    method.start(npc, target);
    assert.equal(method.action, "stomp");
  }
  npc.setHitpoints(300);
  runTicks(2);
  assert.equal(state.phase, "walking", "the stomps count toward his turns between rounds");
  state.walking = null;
  npc.setScriptedMovement(false);
});

test("a wave's rats each get a tile of their own, with room for their 2x2 bodies (#4061)", () => {
  const { ratTile } = Fight._test;
  const npc = core.NPC.create(Common.SOLO_ID, Common.location(Common.CENTRE_TILE));
  for (let wave = 0; wave < 200; wave++) {
    const taken = new Set();
    const tiles = Array.from({ length: 6 }, () => ratTile(npc, taken));
    assert.equal(new Set(tiles.map((tile) => `${tile.getX()},${tile.getY()}`)).size, 6, `wave ${wave}`);
    for (const tile of tiles) {
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const at = tile.transform(dx, dy);
        assert.ok(Common.within(Common.FLOOR, at) && !RegionManager.blocked(at, null), `wave ${wave}: ${at.getX()},${at.getY()}`);
      }
    }
  }
});

test("the rats bite 0-1 through Protect from Melee, and their full roll without (#4061)", () => {
  const { ratHitRoll, ratHitLands, RAT_PROTECTED_MAX_HIT } = Fight._test;
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PrayerHandler, CombatType } = core;
  const rat = core.NPC.create(Common.RAT_ID, new Location(3296, 9866, 0));
  const player = new Player(null);
  const roll = { attacker: rat, target: player, combatType: CombatType.MELEE, forceAccurate: false, bypassProtectionPrayer: false };
  ratHitRoll(roll);
  assert.equal(roll.bypassProtectionPrayer, true, "the prayer doesn't block the bite");
  const other = { ...roll, attacker: core.NPC.create(Common.SOLO_ID, new Location(3298, 9866, 0)), bypassProtectionPrayer: false };
  ratHitRoll(other);
  assert.equal(other.bypassProtectionPrayer, false, "Scurrius' own melee is still blocked");
  const melee = new (class extends core.CombatMethod { type() { return CombatType.MELEE; } hits() { return []; } })();
  const bite = (damage) => new core.PendingHit(rat, player, melee, { delay: 0, damage, rollAccuracy: false });
  const prayers = player.getPrayerActive();
  prayers.fill(false);
  prayers[PrayerHandler.PROTECT_FROM_MELEE] = true;
  for (const damage of [0, 1, 4]) {
    const event = { player, hit: bite(damage) };
    ratHitLands(event);
    assert.equal(event.hit.getTotalDamage(), Math.min(damage, RAT_PROTECTED_MAX_HIT), `${damage} through the prayer`);
  }
  prayers[PrayerHandler.PROTECT_FROM_MELEE] = false;
  const event = { player, hit: bite(4) };
  ratHitLands(event);
  assert.equal(event.hit.getTotalDamage(), 4, "no prayer: the full roll");
});

function tradeForBow(coins = 50000) {
  const I = core.ItemIdentifiers;
  const player = createPlayer({ items: { [I.SCURRIUS_SPINE]: 1, [I.YEW_SHORTBOW]: 1, [I.COINS]: coins } });
  const npc = { getId: () => Common.ALDO_ID };
  prompts.length = 0;
  npcHooks.get("Historian Aldo").Trade({ player, npc });
  return player;
}

test("Aldo's Trade offers a weapon or a lamp when he can make the weapon", () => {
  tradeForBow();
  assert.equal(prompts[0].title, "Trade your Scurrius spines for a bone weapon or combat lamp?");
  assert.deepEqual(prompts[0].options, ["Weapon.", "Combat lamp."]);
});

test("Combat lamp branches to the lamp confirmation and leaves the bow and money", () => {
  const I = core.ItemIdentifiers;
  const player = tradeForBow();
  assert.equal(prompts[0].options[1], "Combat lamp.");
  prompts[0].pairs[3]();
  assert.equal(prompts[1].title, "Trade Scurrius' spine for a combat lamp?");
  assert.deepEqual(prompts[1].options, ["Yes.", "No."]);
  prompts[1].pairs[1]();
  assert.equal(player.inventory.get(I.ANTIQUE_LAMP_35), 1);
  assert.equal(player.inventory.get(I.SCURRIUS_SPINE), 0);
  assert.equal(player.inventory.get(I.YEW_SHORTBOW), 1);
  assert.equal(player.inventory.get(I.COINS), 50000);
});

test("Weapon reaches the captured line and item box for the only makeable weapon", () => {
  const I = core.ItemIdentifiers;
  const player = tradeForBow();
  assert.equal(prompts[0].options[0], "Weapon.");
  const displayed = [];
  const manager = {
    reset() {},
    startDialogues(chain) {
      for (const entry of chain.getDialogues().values()) {
        if (entry instanceof core.ActionDialogue) entry.send(player);
        else displayed.push(entry);
      }
    },
  };
  player.getDialogueManager = () => manager;
  // Resolve the existing named variant as the production plugin does, then use its real renderer.
  const steps = require("../data/definitions/npc-dialogues.json")["Historian Aldo"].variants["standard-dialogue"];
  const definition = { getId: () => 7615, getName: () => "Historian Aldo" };
  const start = request => {
    assert.equal(request.variant, "standard-dialogue");
    const { startDialogue } = require("../plugins/npcs/NpcDialogues.plugin");
    startDialogue(api, { player, npc: request.npc, npcId: request.npcId, definition }, request.select(steps));
    request.handled = true;
  };
  api.onCustomEvent("npc-dialogue:start", start);
  try { prompts[0].pairs[1](); }
  finally { customHooks.get("npc-dialogue:start").pop(); }
  assert.equal(prompts.length, 1, "the weapon selection was skipped");
  assert.deepEqual(displayed.map(dialogue => dialogue.getText()), [
    "Okay, I'll make you the Bone shortbow.", "Aldo handed the Bone shortbow to you.",
  ]);
  assert.equal(displayed[1].getItemId(), I.BONE_SHORTBOW);
  for (const id of [I.SCURRIUS_SPINE, I.YEW_SHORTBOW, I.COINS]) assert.equal(player.inventory.get(id), 0);
  assert.equal(player.inventory.get(I.BONE_SHORTBOW), 1);
});

test("Aldo still offers only a lamp when one coin short of the fee", () => {
  tradeForBow(49999);
  assert.equal(prompts[0].title, "Trade Scurrius' spine for a combat lamp?");
  assert.deepEqual(prompts[0].options, ["Yes.", "No."]);
});

test("the gamevals identify the Scurrius patrol controller and actor", () => {
  const names = gamevals.namesOf(GamevalKind.NPC);
  assert.equal(names.get(7224), "rat_boss_giant_rat_patrol_control");
  assert.equal(names.get(7225), "rat_boss_giant_rat_patrol");
});

test("the patrol route has 49 adjacent tiles from the sewer to the bars", () => {
  const { ROUTE } = require("../plugins/bosses/scurrius/Patrol.Scurrius")._test;
  assert.equal(ROUTE.length, 49);
  assert.deepEqual(ROUTE[0], [3234, 9864]);
  assert.deepEqual(ROUTE.at(-1), [3281, 9868]);
  for (let step = 1; step < ROUTE.length; step++) {
    const [x, y] = ROUTE[step], [oldX, oldY] = ROUTE[step - 1];
    assert.equal(Math.max(Math.abs(x - oldX), Math.abs(y - oldY)), 1);
  }
});

test("the controller stays put and patrol rats take 48 steps, linger for three ticks and spawn 50 ticks apart", () => {
  const Patrol = require("../plugins/bosses/scurrius/Patrol.Scurrius");
  const spawned = [], active = new Set();
  let start, task;
  Patrol.attach({
    core: {
      ...core, TaskManager: { submit(value) { task = value; } },
    },
    onServerStartup(handler) { start = handler; },
    onServerShutdown() {},
    spawnNpc({ id, x, y, z, face }) {
      let at = new Location(x, y, z);
      const npc = {
        id, face, getLocation: () => at, isRegistered: () => active.has(npc),
        setScriptedMovement() {}, setMovementSteps() {}, setUntargetable() {}, setFlag() {}, setNeedsPlacement() {},
        getMovementQueue: () => ({ addCheckpoint(location) { at = location; } }),
      };
      spawned.push(npc);
      active.add(npc);
      return npc;
    },
    removeNpc(npc) { active.delete(npc); },
  });
  start();
  assert.equal(spawned[0].id, 7224);
  assert.deepEqual(spawned[0].getLocation(), new Location(3267, 9869, 0));
  assert.equal(spawned[0].face, core.Direction.SOUTH.getId());
  const rats = () => [...active].filter(npc => npc.id === 7225);
  const { ROUTE } = Patrol._test;
  for (let tick = 0; tick <= 51; tick++) {
    task.execute();
    const tiles = tick <= 48 ? [ROUTE[tick]]
      : tick === 49 ? [ROUTE.at(-1)]
        : tick === 50 ? [ROUTE.at(-1), ROUTE[0]]
          : [ROUTE[1]];
    assert.deepEqual(rats().map(npc => npc.getLocation()), tiles.map(tile => new Location(...tile, 0)), "tick " + tick);
  }
  assert.equal(spawned.filter(npc => npc.id === 7225).length, 2);
  assert.deepEqual(spawned[0].getLocation(), new Location(3267, 9869, 0));
});

test("walking in, he steps over a rat standing in his way, as captured (local 20261210T011657 ticks 168-177)", (t) => {
  // The capture's layout: off the south pile he walks north to a player at (3299, 9870); a rat
  // stands at (3299, 9868) and he ends on (3299, 9867) over its whole 2x2 body.
  const { NPC, World, PathFinder } = core;
  const spawn = (id, x, y) => {
    const npc = new NPC(id, new Location(x, y, 0));
    assert.ok(World.getNpcs().add(npc, true));
    t.after(() => World.getNpcs().remove(npc));
    return npc;
  };
  const rat = spawn(Common.RAT_ID, 3299, 9868);
  const xy = (npc) => `${npc.getLocation().getX()},${npc.getLocation().getY()}`;
  const walkIn = (boss) => {
    PathFinder.calculateWalkRoute(boss, 3299, 9867);
    for (let i = 0; i < 8; i++) World.process();
    return xy(boss);
  };
  // The revert check first: an ordinary NPC his size on the same walk is held off by the rat.
  const ordinary = spawn(Common.SOLO_ID, 3300, 9862);
  assert.notEqual(walkIn(ordinary), "3299,9867", "an ordinary NPC is held off by the rat");
  World.getNpcs().remove(ordinary);

  const boss = spawn(Common.SOLO_ID, 3300, 9862);
  Fight.stateOf(boss);
  assert.equal(walkIn(boss), "3299,9867", "over the rat");
  assert.equal(xy(rat), "3299,9868", "the rat stood still");
  assert.equal(World.isNpcOccupyingTile(new Location(3301, 9869, 0), rat, 1, null, true, null), true,
    "he still holds his own tiles against the rats");
});

test("his rats are still held behind him where he stands, as recorded (1845 ticks 6486-6502)", (t) => {
  // Recording 1845: eating at the east pile on (3304, 9866), he holds off a rat on (3303, 9864)
  // whose only step towards the player is north, onto his tile (3304, 9866).
  const { NPC, World, PathFinder } = core;
  const spawn = (id, x, y) => {
    const npc = new NPC(id, new Location(x, y, 0));
    assert.ok(World.getNpcs().add(npc, true));
    t.after(() => World.getNpcs().remove(npc));
    return npc;
  };
  const boss = spawn(Common.SOLO_ID, 3304, 9866);
  Fight.stateOf(boss);
  const rat = spawn(Common.RAT_ID, 3303, 9864);
  const xy = (npc) => `${npc.getLocation().getX()},${npc.getLocation().getY()}`;
  for (let i = 0; i < 4; i++) {
    PathFinder.calculateWalkRoute(rat, 3303, 9865);
    World.process();
  }
  assert.equal(xy(rat), "3303,9864", "held off his tile");
  assert.equal(xy(boss), "3304,9866");
  // Once his walk off west clears the column (1845 tick 6502, him on (3299, 9866)), it steps north.
  boss.setLocation(new Location(3299, 9866, 0));
  PathFinder.calculateWalkRoute(rat, 3303, 9865);
  World.process();
  assert.equal(xy(rat), "3303,9865");
});

test("his menu options hide (mask 0) on his death-animation tick, and only his", () => {
  const masks = new Map();
  const boss = { getId: () => Common.SOLO_ID, setEnabledOps(mask) { masks.set("boss", mask); } };
  const other = { getId: () => Common.RAT_ID, setEnabledOps(mask) { masks.set("other", mask); } };
  assert.equal(typeof deathAnimationHandler, "function", "the death-animation hook is registered");
  deathAnimationHandler({ npc: boss });
  deathAnimationHandler({ npc: other });
  assert.equal(masks.get("boss"), 0, "enabled_ops 0 on the death animation tick (docs/scurrius.md)");
  assert.equal(masks.has("other"), false);
});
