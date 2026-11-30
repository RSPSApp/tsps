// The Guardian horn and its thrall (Wiki "Guardian thrall"; looks and lines from Grid Master recordings).
// Run after `yarn build`: node --test tests/league-relics-guardian.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, beforeEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Location } = require("../dist/game/model/Location");
const DATA = require("../plugins/modes/data/league-guardian.json");

let core;
let Guardian;
let Minion;
let itemActions;
let tasks = [];
let multi = false;
let shots = [];
const prompts = [];
const spawned = [];
const removed = [];
const refusals = { thrall: null };

/** A target's defence rolls by style: the stance picked is the lowest. */
let defence = { melee: 100, ranged: 100, magic: 10 };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const real = PluginManager.getCoreApi();
  const fakes = {
    TaskManager: { submit: (task) => tasks.push(task) },
    CombatFactory: { canAttackPermission: () => real.CanAttackResponse.CAN_ATTACK, canAttackSecondaryTarget: (player, primary, npc) => !npc.protected },
    AccuracyFormulasDpsCalc: { defenseMeleeRoll: () => defence.melee, defenseRangedRoll: () => defence.ranged, defenseMagicRoll: () => defence.magic },
    CombatRange: { overlapsEntities: () => false, rangedDestination: () => null },
    Sounds: { playAreaSound() {} },
    Projectile: { createProjectile: (...args) => { const shot = { args, withAngle: () => shot, withProgress: () => shot, sendProjectile: () => shots.push(args) }; return shot; } },
  };
  // A fake may stand in only for something plugins really get: one made up here once hid a crash.
  for (const name of Object.keys(fakes)) assert.ok(real[name], `core.${name} is not part of the plugin API`);
  core = { ...real, ...fakes };
  const api = {
    core,
    getAreaManager: () => ({ inMulti: () => multi }),
    persistAttribute() {},
    onItemAction: (name, actions) => { if (name === DATA.horn) itemActions = actions; },
    onItemOnItem() {}, onCustomEvent() {}, onPlayerLogout() {}, onPlayerDealtDamage() {},
    emitCustomEvent: (name, payload) => {
      if (name === "league:profile") payload.league = 5;
      if (name === "magic:can-resurrect-thrall") payload.refusal = refusals.thrall;
    },
    sendMultiChatboxPrompt: (player, title, ...flat) => prompts.push({ title, flat }),
    spawnNpc: (options) => { const npc = fakeNpc(options.id, options.x, options.y); spawned.push(npc); return npc; },
    removeNpc: (npc) => { removed.push(npc); npc.registered = false; },
  };
  const Common = require("../plugins/modes/leaguerelics/Common.LeagueRelics");
  Common.init(api);
  Minion = require("../plugins/modes/leaguerelics/Minion.LeagueRelics");
  Minion(api);
  Guardian = require("../plugins/modes/leaguerelics/Guardian.LeagueRelics");
  Guardian(api);
});

beforeEach(() => {
  tasks = [];
  shots = [];
  prompts.length = spawned.length = removed.length = 0;
  multi = false;
  refusals.thrall = null;
  defence = { melee: 100, ranged: 100, magic: 10 };
  Guardian.guardians.clear();
});

function fakeNpc(id, x = 3000, y = 3000) {
  const hits = [];
  const npc = {
    id, hits, animations: [], graphics: [], registered: true, location: new Location(x, y, 0),
    isNpc: () => true, isPlayer: () => false, isRegistered: () => npc.registered, isUntargetable: () => false,
    getHitpoints: () => 100, getLocation: () => npc.location, getDefinition: () => ({ getName: () => "Goblin" }),
    setNpcTransformationId: (next) => { npc.id = next; },
    setPet() {}, setUntargetable() {}, setFollowing() {}, getFollowing: () => null, getAttribute: () => null, setAttribute() {},
    getInteractingMobile: () => null, setMobileInteraction() {}, calculateDistance: () => 1,
    getMovementQueue: () => ({ reset() {}, setPursuitCheckpoint() {} }),
    performAnimation: (animation) => npc.animations.push(animation.getId()),
    performGraphic: (graphic) => npc.graphics.push(graphic.getId()),
    getCombat: () => ({
      getHitQueue: () => ({ addPendingDamage: (added) => hits.push(...added) }),
      addDamage() {}, getLastAttack: () => ({ reset() {} }),
    }),
  };
  return npc;
}

function fakePlayer(perks = ["guardian"]) {
  // Raging Echoes' tier 8, its second choice, when the character has the relic.
  const attributes = new Map([[Guardian.AREA_ATTRIBUTE, 1], [Guardian.AUTO_ATTRIBUTE, 1], ["league:relics", perks.includes("guardian") ? { 7: 2 } : {}]]);
  const player = {
    perks, messages: [], target: null, nearby: [], horn: true, location: new Location(2999, 3000, 0),
    isPlayer: () => true, isRegistered: () => true, getLocation: () => player.location,
    sendMessage: (message) => player.messages.push(message),
    getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getCombat: () => ({ getTarget: () => player.target, getAttacker: () => null }),
    getLocalNpcs: () => player.nearby,
    getInventory: () => ({ contains: (id) => player.horn && id === DATA.hornId }),
    getEquipment: () => ({ contains: () => false }),
  };
  return player;
}

const npcId = (style) => core.CacheDefinitions.getNpcId(DATA.styles[style].npc);
const seq = (name) => core.CacheDefinitions.getSeqId(name);
/** Runs every queued task (the guardian's next tick queues itself again). */
const gameTick = () => { const due = tasks; tasks = []; for (const task of due) task.execute(); };
/** One guardian tick without waiting on the task queue. */
const step = (player, times = 1) => { for (let i = 0; i < times; i++) Guardian.tick(player, Guardian.guardians.get(player)); };

test("every look in the data is in the cache", () => {
  const { CacheDefinitions } = core;
  for (const [style, look] of Object.entries(DATA.styles)) {
    assert.ok(Number.isInteger(npcId(style)), style);
    for (const name of look.attacks) assert.ok(Number.isInteger(seq(name)), name);
    for (const name of [look.graphic, look.impact, look.projectile?.id].filter(Boolean)) assert.ok(Number.isInteger(CacheDefinitions.getSpotanimId(name)), name);
  }
  for (const part of [DATA.spawn, DATA.despawn]) {
    assert.ok(Number.isInteger(seq(part.animation)));
    assert.ok(Number.isInteger(CacheDefinitions.getSpotanimId(part.graphic)));
  }
  // Each stance's NPC idles in the ready animation the recordings show for it.
  for (const [style, ready] of [["melee", 808], ["magic", 813], ["ranged", 9161]]) assert.equal(CacheDefinitions.getNpc(npcId(style)).idleSeqId, ready, style);
});

test("Summon calls one guardian with live's line; again too soon is refused, later replaces it", () => {
  const player = fakePlayer();
  const event = { player, handled: false };
  assert.equal(itemActions.Summon(event), true);
  assert.equal(spawned.length, 1);
  assert.deepEqual(player.messages, [DATA.summoned]);
  itemActions.Summon({ player });
  assert.equal(spawned.length, 1);
  assert.equal(player.messages.at(-1), "You must wait a moment before summoning your guardian again.");
  step(player, 2);
  itemActions["Change-outfit"]({ player });
  assert.equal(spawned.length, 2);
  assert.deepEqual(spawned[0].animations.at(-1), seq(DATA.despawn.animation), "the first plays its leaving");
  gameTick();
  assert.deepEqual(removed, [spawned[0]]);
});

test("the horn does nothing without the perk, and is refused where no thrall may rise", () => {
  assert.equal(itemActions.Summon({ player: fakePlayer([]) }), false);
  refusals.thrall = "no";
  const player = fakePlayer();
  itemActions.Summon({ player });
  assert.equal(spawned.length, 0);
  assert.deepEqual(player.messages, ["You can't summon your guardian here."]);
});

test("it takes the stance the target is weakest to and attacks every 4 ticks, hitting 5-13", () => {
  const player = fakePlayer();
  itemActions.Summon({ player });
  const npc = spawned[0];
  player.target = fakeNpc(1);
  const random = Math.random;
  Math.random = () => 0;
  try {
    step(player);
    assert.equal(npc.id, npcId("magic"));
    step(player, 3);
    assert.equal(shots.length, 1, "one attack in the first 4 ticks");
    step(player);
    assert.equal(shots.length, 2);
    defence = { melee: 10, ranged: 100, magic: 100 };
    step(player, 4);
    assert.equal(npc.id, npcId("melee"));
    assert.equal(shots.length, 2, "melee throws nothing");
    for (let i = 0; i < 3; i++) gameTick();
  } finally {
    Math.random = random;
  }
  assert.ok(player.target.hits.length >= 2);
  assert.ok(player.target.hits.every((hit) => hit.getDamage() === 5), "the lowest sure hit is 5");
  assert.ok(player.target.hits.every((hit) => hit.getOrigin() === "thrall"));
});

test("the highest hit is 13, and a miss does nothing", () => {
  const player = fakePlayer();
  itemActions.Summon({ player });
  const guardian = Guardian.guardians.get(player);
  const damage = (random) => {
    defence = { melee: 10, ranged: 100, magic: 100 };
    const target = fakeNpc(1);
    Guardian.attack(player, guardian, target, random);
    return target.hits[0].getDamage();
  };
  assert.equal(damage(() => 0), 5);
  const rolls = [0, 0, 0.999999];
  assert.equal(damage(() => rolls.shift()), 13);
  assert.equal(damage(() => 0.999999), 0);
});

test("in multi-combat, ranged and magic also hit the attackable NPCs within a tile; melee and a toggled-off area do not", () => {
  const player = fakePlayer();
  itemActions.Summon({ player });
  const guardian = Guardian.guardians.get(player);
  const target = fakeNpc(1, 3005, 3005);
  const beside = fakeNpc(2, 3006, 3004);
  const far = fakeNpc(3, 3007, 3005);
  const guarded = Object.assign(fakeNpc(4, 3004, 3005), { protected: true });
  player.nearby = [target, beside, far, guarded];
  guardian.style = "magic";
  assert.deepEqual(Guardian.volley(player, guardian, target), [target], "single-way");
  multi = true;
  assert.deepEqual(Guardian.volley(player, guardian, target), [target, beside]);
  guardian.style = "melee";
  assert.deepEqual(Guardian.volley(player, guardian, target), [target]);
  guardian.style = "ranged";
  player.setAttribute(Guardian.AREA_ATTRIBUTE, 0);
  assert.deepEqual(Guardian.volley(player, guardian, target), [target]);
});

test("Toggle-modes asks live's question and flips each mode", () => {
  const player = fakePlayer();
  itemActions["Toggle-modes"]({ player });
  const [{ title, flat }] = prompts;
  assert.equal(title, "What do you want to toggle?");
  assert.equal(flat[0], "Magic/Ranged Area of effect: <col=229628>(Enabled)");
  assert.equal(flat[2], "Automatic summon: <col=229628>(Enabled)");
  flat[1]();
  flat[3]();
  assert.deepEqual([player.getAttribute(Guardian.AREA_ATTRIBUTE), player.getAttribute(Guardian.AUTO_ATTRIBUTE)], [0, 0]);
});

test("an automatic summon follows the owner's hit on an NPC: not its own shot, not without the horn or when off", () => {
  const own = { getOrigin: () => "thrall" };
  const hit = { getOrigin: () => null };
  const target = fakeNpc(1);
  const player = fakePlayer();
  Guardian.autoSummon({ player, target, hit: own });
  player.horn = false;
  Guardian.autoSummon({ player, target, hit });
  player.horn = true;
  player.setAttribute(Guardian.AUTO_ATTRIBUTE, 0);
  Guardian.autoSummon({ player, target, hit });
  assert.equal(spawned.length, 0);
  player.setAttribute(Guardian.AUTO_ATTRIBUTE, 1);
  Guardian.autoSummon({ player, target, hit });
  Guardian.autoSummon({ player, target, hit });
  assert.equal(spawned.length, 1);
});

test("Dismiss sends it away, and its 30 minutes run out", () => {
  const player = fakePlayer();
  itemActions.Summon({ player });
  itemActions.Dismiss({ player });
  assert.equal(Guardian.guardians.has(player), false);
  itemActions.Summon({ player });
  const guardian = Guardian.guardians.get(player);
  assert.equal(guardian.ticksLeft, 3000);
  guardian.ticksLeft = 1;
  assert.equal(Guardian.tick(player, guardian), false);
  assert.equal(Guardian.guardians.has(player), false);
});
