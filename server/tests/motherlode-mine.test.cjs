// Run after `yarn build`: node --test tests/motherlode-mine.test.cjs
const assert = require("node:assert/strict");
const { test, before, beforeEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { Animation } = require("../dist/game/model/Animation");
const { Location } = require("../dist/game/model/Location");
const { Skill } = require("../dist/game/model/Skill");
const { ItemIds } = require("../dist/util/IdEnums");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const { ChatType } = require("../dist/plugins/PluginManager").PluginManager.getCoreApi();

const Mine = require("../plugins/areas/motherlode/State.MotherlodeMine");
const Veins = require("../plugins/areas/motherlode/Veins.MotherlodeMine");
const Machine = require("../plugins/areas/motherlode/Machine.MotherlodeMine");
const Rockfalls = require("../plugins/areas/motherlode/Rockfalls.MotherlodeMine");

const hooks = { objects: {}, conditions: [], events: {} };
const spawned = [];
const MotherlodeMine = require("../plugins/areas/MotherlodeMine.plugin");
MotherlodeMine.register({
  core: require("../dist/plugins/PluginManager").PluginManager.getCoreApi(),
  persistAttribute() {},
  onServerStartup() {},
  onPlayerLogin() {},
  onPlayerLogout() {},
  onZoneEnter() {},
  onZoneExit() {},
  onCanBankItem() {},
  onObjectRoute() {},
  onObjectInteraction: (name, actions) => { hooks.objects[name] = { ...hooks.objects[name], ...actions }; },
  onNpcDialogueCondition: (handler) => hooks.conditions.push(handler),
  onCustomEvent: (name, handler) => { (hooks.events[name] ??= []).push(handler); },
  emitCustomEvent: (name, event) => { for (const handler of hooks.events[name] ?? []) handler(event); },
  registerCommand() {},
  spawnNpc: ({ id, x, y }) => {
    const npc = { id, location: new Location(x, y, 0), removed: false };
    // A plain moveTo drops an NPC from view for the tick it moves (World.staysInViewWhenPlaced), so
    // the pay-dirt moving every tick was never seen (#6420); live keeps it in view without the jump flag.
    npc.moveTo = () => { throw new Error("the pay-dirt moves by teleportInView, not a plain move"); };
    npc.telejump = () => { throw new Error("live floats the pay-dirt (teleport), it doesn't telejump"); };
    npc.teleportInView = (location) => { npc.location = location; npc.path.push([location.getX(), location.getY()]); };
    npc.path = [];
    npc.setScriptedMovement = () => {};
    spawned.push(npc);
    return npc;
  },
  removeNpc: (npc) => { npc.removed = true; },
});
const { tick, percyCondition } = MotherlodeMine._test;
// Mining isn't loaded here: this answers mining:roll-interval as it does (Wiki, Pickaxe: dragon "3 ticks by default,
// 1/6 chance to be 2 ticks").
(hooks.events["mining:roll-interval"] ??= []).push((request) => {
  const fast = request.pickaxe?.fastRollChance && Math.random() < request.pickaxe.fastRollChance;
  request.ticks ??= request.pickaxe.attemptIntervalTicks - (fast ? 1 : 0);
});
// Mining answers "mining:gem-roll" (its gem pre-roll); here a test switches the hit on.
let gemHits = false;
(hooks.events["mining:gem-roll"] ??= []).push((request) => { if (gemHits) request.gem = true; });
// The pet rolls each pay-dirt asks for (Pets answers "pets:skilling-roll").
const petRolls = [];
(hooks.events["pets:skilling-roll"] ??= []).push((request) => petRolls.push(request));
// The prospector outfit answers "mining:xp-multiplier" for the pay-dirt XP.
require("../plugins/skills/mining/ProspectorOutfit.Mining").attach({
  core: require("../dist/plugins/PluginManager").PluginManager.getCoreApi(),
  onCustomEvent: (name, handler) => { (hooks.events[name] ??= []).push(handler); },
});

before(() => {
  CachePipeline.initialize();
  RegionManager.init();
  Veins.spawnAll();
  Machine.start(0);
});

let now = 0;
function ticks(count) {
  for (let i = 0; i < count; i++) {
    now++;
    tick();
  }
}

function withRandom(value, run) {
  const random = Math.random;
  Math.random = typeof value === "function" ? value : () => value;
  try {
    return run();
  } finally {
    Math.random = random;
  }
}

function inventory(capacity = 28) {
  const items = [];
  return {
    items,
    getAmount: (id) => items.filter((item) => item.id === id).reduce((sum, item) => sum + item.amount, 0),
    contains: (id) => items.some((item) => item.id === id),
    getItems: () => items.map(({ id, amount }) => ({ getId: () => id, getAmount: () => amount })),
    isFull: () => items.length >= capacity,
    refreshItems() {},
    getAddableAmount(item) {
      if (item.getId() === Mine.GOLDEN_NUGGET && (this.contains(item.getId()) || this.getFreeSlots())) return item.getAmount();
      return Math.min(item.getAmount(), this.getFreeSlots());
    },
    getFreeSlots: () => capacity - items.length,
    add(item) {
      const stack = item.getId() === ItemIds.GOLDEN_NUGGET && items.find((entry) => entry.id === item.getId());
      if (stack) stack.amount += item.getAmount();
      else if (item.getId() === Mine.GOLDEN_NUGGET) items.push({ id: item.getId(), amount: item.getAmount() });
      else for (let i = 0; i < item.getAmount(); i++) items.push({ id: item.getId(), amount: 1 });
    },
    delete(id, amount) {
      for (let i = items.length - 1; i >= 0 && amount > 0; i--) {
        if (items[i].id !== id) continue;
        const taken = Math.min(amount, items[i].amount);
        items[i].amount -= taken;
        amount -= taken;
        if (!items[i].amount) items.splice(i, 1);
      }
    },
  };
}

function player(x, y, { mining = 99, smithing = 99, worn = {} } = {}) {
  const attributes = new Map();
  const p = {
    messages: [], spam: [], sounds: [], xp: [], animations: [], varbits: new Map(), dialogues: [], hits: [], graphics: [], scripts: [],
    location: new Location(x, y, 0),
    inventory: inventory(),
    getUsername: () => "miner",
    getLocation: () => p.location,
    moveTo(location) { p.location = location; },
    isRegistered: () => true,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => p.inventory,
    getEquipment: () => {
      const items = new Array(14).fill(null);
      for (const [slot, id] of Object.entries(worn)) items[slot] = { getId: () => id };
      return { getItems: () => items };
    },
    getMovementQueue: () => ({ size: () => 0, getBlockMovementGeneration: () => 0 }),
    getTeleportStarts: () => 0,
    getSkillManager: () => ({
      getCurrentLevel: (skill) => (skill === Skill.SMITHING ? smithing : mining),
      getMaxLevel: (skill) => (skill === Skill.SMITHING ? smithing : mining),
      addExperiences: (skill, amount) => p.xp.push([skill.getName(), amount]),
    }),
    getPacketSender() {
      const sender = new Proxy({}, { get: (_, name) => (...args) => {
        if (name === "sendVarbit") p.varbits.set(args[0], args[1]);
        if (name === "sendGraphic") p.graphics.push(args);
        if (name === "sendClientScript") p.scripts.push(args);
        if (name === "sendSound") p.sounds.push(args[0]);
        if (name === "sendTypedMessage" && args[0] === ChatType.SPAM) p.spam.push(args[1]);
        return sender;
      } });
      return sender;
    },
    getDialogueManager: () => ({ startDialogues: (chain) => p.dialogues.push(chain) }),
    getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: (hits) => p.hits.push(...hits.map((h) => h.getDamage())) }) }),
    sendMessage: (message) => p.messages.push(message),
    performAnimation: (animation) => p.animations.push(animation.getId()),
  };
  return p;
}

function locAt(id, [x, y]) {
  return MapObjects.get(id, new Location(x, y, 0), null);
}

function interact(name, option, event) {
  return hooks.objects[name][option]({ clickType: 1, ...event });
}

beforeEach(() => {
  spawned.length = 0;
  Machine.batches.clear();
  // Both wheels turning, and not breaking on their own mid-test.
  Machine.start(now);
  for (const strut of Machine.struts) strut.breaksAt = Infinity;
});

test("pay-dirt is a nugget 1 in 32 at any level, and coal falls from 96.9% at 30 to 24.6% at 99 (Wiki)", () => {
  const chances = (level) => {
    let left = 1;
    const out = {};
    for (const ore of Mine.ORES) {
      const chance = ore.low === undefined ? 1 : level >= ore.level ? Mine.successChance(ore.low, ore.high, level) : 0;
      out[ore.key] = left * chance;
      left -= out[ore.key];
    }
    return out;
  };
  for (const level of [30, 60, 99]) assert.equal(chances(level).nugget, 1 / 32);
  assert.equal(chances(30).coal.toFixed(3), "0.969");
  assert.equal(chances(99).coal.toFixed(3), "0.246");
  assert.equal(chances(84).runite, 0, "runite needs 85");
  assert.equal(withRandom(0.99, () => Mine.rollOre(99)).key, "coal");
});

test("the elite Falador Diary adds about 1% runite, 2% adamantite and 1% mithril to each roll (Wiki, Mod Ash 27 January 2022)", () => {
  // The first draw that is asked for `key`: every earlier ore fails its roll.
  const rolled = (level, key, value, elite) => {
    const order = Mine.ORES.filter((ore) => ore.low !== undefined && level >= ore.level).map((ore) => ore.key);
    let at = 0;
    return Mine.rollOre(level, () => (order[at++] === key ? value : 0.9999), 1, elite).key;
  };
  for (const [key, added] of [["runite", 0.01], ["adamantite", 0.02], ["mithril", 0.01], ["gold", 0], ["nugget", 0]]) {
    const ore = Mine.ORES.find((entry) => entry.key === key);
    const usual = Mine.successChance(ore.low, ore.high, 90);
    assert.equal(rolled(90, key, usual - 0.0001, false), key, `${key}: inside its usual chance`);
    assert.notEqual(rolled(90, key, usual + 0.0001, false), key, `${key}: and not past it`);
    assert.equal(rolled(90, key, usual + added - 0.0001, true), key, `${key}: ${added} more with the diary`);
    assert.notEqual(rolled(90, key, usual + added + 0.0001, true), key, `${key}: and no more than that`);
  }
  assert.notEqual(rolled(84, "runite", 0, true), "runite", "still 85 Mining for runite");
});

test("a vein and the hopper ask for the elite Falador Diary: the same roll is adamantite with it and coal without", () => {
  const adamantite = Mine.ORES.find((ore) => ore.key === "adamantite");
  const draw = Mine.successChance(adamantite.low, adamantite.high, 99) + 0.01;
  const rolledWith = (complete, roll) => {
    const p = player(3730, 5669);
    const asked = [];
    const answer = (event) => {
      asked.push([event.diary, event.tier]);
      event.complete = complete;
    };
    (hooks.events["diary:is-complete"] ??= []).push(answer);
    // Nugget and runite fail, adamantite is drawn between its two chances, the rest fail.
    const draws = [0.9999, 0.9999, draw];
    const real = Math.random;
    Math.random = () => draws.shift() ?? 0.9999;
    try {
      roll(p);
    } finally {
      Math.random = real;
      hooks.events["diary:is-complete"].splice(hooks.events["diary:is-complete"].indexOf(answer), 1);
    }
    assert.deepEqual(asked, [["falador", "elite"]], "only the elite tier");
    return Mine.stateOf(p);
  };
  const mine = (p) => Veins._test.awardPayDirt(p, {}, 0);
  assert.deepEqual(rolledWith(true, mine).held, ["adamantite"]);
  assert.deepEqual(rolledWith(false, mine).held, ["coal"]);
  // Pay-dirt that was never mined (a command's) is rolled as it goes in.
  const deposit = (p) => {
    p.inventory.add({ getId: () => Mine.PAY_DIRT, getAmount: () => 1 });
    interact("Hopper", "Deposit", { player: p, objectId: Machine.HOPPER, location: { x: 3748, y: 5672, z: 0 } });
  };
  assert.deepEqual(rolledWith(true, deposit).machine, ["adamantite"]);
  assert.deepEqual(rolledWith(false, deposit).machine, ["coal"]);
});

test("the live veins are spawned over the map's depleted ones", () => {
  assert.equal(Veins.veins.size, 266);
  const vein = Veins.veins.get("3729,5650") ?? [...Veins.veins.values()][0];
  assert.ok(locAt(vein.oreId, vein.tile), "the ore vein is there");
  assert.equal(locAt(vein.depletedId, vein.tile), null, "and not the depleted one");
  assert.equal(Mine.isUpperLevel(3754, 5682), true, "a captured upper-level vein");
  assert.equal(Mine.isUpperLevel(3729, 5650), false);
  assert.equal(Veins.veins.get("3764,5660")?.inner, true, "captured lower inner-ring vein (242/912181)");
});

test("mining a lower inner-ring vein gives pay-dirt with its ore rolled then, expires to a live 5474 timer (176), and depletes on the next pay-dirt", () => {
  const vein = Veins.veins.get("3729,5669");
  assert.ok(vein && !vein.upper && vein.inner, "captured lower inner-ring vein (d6cfc3ea)");
  const p = player(vein.tile[0] + 1, vein.tile[1]);
  p.inventory.add({ getId: () => ItemIds.DRAGON_PICKAXE, getAmount: () => 1 });
  const { World } = require("../dist/game/World");
  const players = World.getPlayers;
  World.getPlayers = () => [p];
  try {
    withRandom(0, () => interact("Ore vein", "Mine", { player: p, objectId: vein.oreId, location: { x: vein.tile[0], y: vein.tile[1], z: 0 } }));
    assert.deepEqual(p.spam, ["You swing your pick at the rock."]);
    assert.equal(p.animations.at(-1), 6758, "the dragon pickaxe's wall animation, as captured");
    withRandom(0, () => ticks(3));
    assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 1);
    assert.deepEqual(p.spam.slice(1), ["You manage to mine some pay-dirt."]);
    assert.deepEqual(p.messages, [], "neither is a game message (rev 241-243)");
    assert.deepEqual(p.xp.at(-1), ["Mining", 60]);
    assert.deepEqual(Mine.stateOf(p).held, ["nugget"], "its ore is rolled as it is mined");
    // Wiki (Rock golem): Motherlode Mine 247,200, a roll per pay-dirt.
    assert.deepEqual(petRolls.filter((r) => r.player === p).map((r) => [r.skill, r.petBase]), [[Skill.MINING, 247200]]);
    assert.ok(vein.depletesAt > now, "its first pay-dirt starts its timer");

    Veins.stopMining(p);
    const coord = (vein.tile[0] << 14) | vein.tile[1];
    ticks(vein.depletesAt - now);
    // Rev 241 d6cfc3ea t3505 / t3745: lifespan expiry keeps the vein live and sends 5474 with 176 ticks on oreId.
    assert.ok(locAt(vein.oreId, vein.tile), "still live until the next pay-dirt is mined");
    assert.equal(vein.depleted, false);
    assert.equal(vein.respawnsAt, now + 175, "lower-level 175-tick respawn starts at expiry");
    assert.deepEqual(p.scripts.at(-1), [5474, coord, vein.oreId, 0, 1, 176, 16765184, 0], "live-loc 5474 sent on expiry");

    // 12 ticks later, mining one more pay-dirt depletes the vein with remaining + 1 = 164 ticks (d6cfc3ea t3745 -> t3757).
    ticks(10);
    withRandom(0, () => interact("Ore vein", "Mine", { player: p, objectId: vein.oreId, location: { x: vein.tile[0], y: vein.tile[1], z: 0 } }));
    withRandom(0, () => ticks(2));
    assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 2, "final pay-dirt awarded on depletion");
    assert.ok(locAt(vein.depletedId, vein.tile), "depleted on the post-expiry pay-dirt");
    assert.equal(locAt(vein.oreId, vein.tile), null);
    assert.equal(p.animations.at(-1), 65535, "miner animation resets on the depletion tick (d6cfc3ea t3757)");
    assert.equal(Veins.miners.has(p), false, "miner stopped immediately on depletion");
    assert.deepEqual(p.scripts.at(-1), [5474, coord, vein.depletedId, 0, 1, 164, 16765184, 0], "depleted-loc 5474 sent with remaining + 1");

    ticks(vein.respawnsAt - now - 1);
    assert.ok(locAt(vein.depletedId, vein.tile), "still depleted 1 tick before respawn");
    ticks(1);
    assert.ok(locAt(vein.oreId, vein.tile), "respawned exactly 175 ticks after expiry");
    assert.equal(vein.depleted, false);
    assert.equal(vein.respawnsAt, -1);
  } finally {
    World.getPlayers = players;
  }
});

test("lower outer-ring and upper-level veins use 100-tick respawn (5474 101 -> remaining), same-tick depletion sends 5474 once, untouched veins reset, scene viewers receive 5474 via session.isTileInScene and fallback while private areas do not, and second miners stop cleanly", () => {
  const { World } = require("../dist/game/World");
  const players = World.getPlayers;

  // 0) Lower outer-ring vein (3729, 5677): expiry sends 101, depletion 3 ticks later sends 98, respawns 100 ticks after expiry (rev 242 3e1b1cf9 / rev 243 b064973b).
  {
    const vein = Veins.veins.get("3729,5677");
    assert.ok(vein && !vein.upper && !vein.inner, "captured lower outer-ring vein");
    const p = player(3728, 5677);
    p.inventory.add({ getId: () => ItemIds.DRAGON_PICKAXE, getAmount: () => 1 });
    World.getPlayers = () => [p];
    try {
      withRandom(0, () => interact("Ore vein", "Mine", { player: p, objectId: vein.oreId, location: { x: 3729, y: 5677, z: 0 } }));
      withRandom(0, () => ticks(2));
      Veins.stopMining(p);
      const coord = (3729 << 14) | 5677;
      ticks(vein.depletesAt - now);
      assert.equal(vein.respawnsAt, now + 100, "lower outer-ring vein uses 100-tick respawn");
      assert.deepEqual(p.scripts.at(-1), [5474, coord, vein.oreId, 0, 1, 101, 16765184, 0]);
      ticks(1);
      withRandom(0, () => interact("Ore vein", "Mine", { player: p, objectId: vein.oreId, location: { x: 3729, y: 5677, z: 0 } }));
      withRandom(0, () => ticks(2)); // 3 ticks after expiry
      assert.ok(locAt(vein.depletedId, vein.tile));
      assert.deepEqual(p.scripts.at(-1), [5474, coord, vein.depletedId, 0, 1, 98, 16765184, 0]);
      ticks(vein.respawnsAt - now);
      assert.ok(locAt(vein.oreId, vein.tile), "lower outer-ring vein back 100 ticks after expiry");
    } finally {
      World.getPlayers = players;
    }
  }

  // 1) Upper-level vein (3754, 5683): expiry sends 101 to scene viewers via session.isTileInScene and 24-tile fallback (d6cfc3ea t3508), excludes out-of-scene and private-area players, depletion 3 ticks later sends 98.
  {
    const vein = Veins.veins.get("3754,5683");
    assert.ok(vein && vein.upper, "captured upper-level vein");
    const p = player(3753, 5683);
    const farViewer = player(3730, 5669); // 24 tiles away, sessionless fallback matching d6cfc3ea t3508
    const sessionCalls = [];
    const inSceneSessionViewer = player(3710, 5683); // 44 tiles away (>32 fallback), allowed via session.isTileInScene
    inSceneSessionViewer.getSession = () => ({
      isTileInScene: (x, y, z) => {
        sessionCalls.push([x, y, z]);
        return true;
      },
    });
    const outOfSceneSessionViewer = player(3753, 5683); // 1 tile away (<32 fallback), rejected by session.isTileInScene
    outOfSceneSessionViewer.getSession = () => ({ isTileInScene: () => false });
    const instancedViewer = player(3753, 5683);
    instancedViewer.getPrivateArea = () => ({ id: "other-instance" });
    p.inventory.add({ getId: () => ItemIds.DRAGON_PICKAXE, getAmount: () => 1 });
    World.getPlayers = () => [p, farViewer, inSceneSessionViewer, outOfSceneSessionViewer, instancedViewer];
    try {
      withRandom(0, () => interact("Ore vein", "Mine", { player: p, objectId: vein.oreId, location: { x: 3754, y: 5683, z: 0 } }));
      withRandom(0, () => ticks(2));
      Veins.stopMining(p);
      const coord = (3754 << 14) | 5683;
      ticks(vein.depletesAt - now);
      assert.deepEqual(p.scripts.at(-1), [5474, coord, vein.oreId, 0, 1, 101, 16765184, 0]);
      assert.deepEqual(farViewer.scripts.at(-1), [5474, coord, vein.oreId, 0, 1, 101, 16765184, 0], "viewer 24 tiles away receives 5474 (d6cfc3ea t3508)");
      assert.deepEqual(inSceneSessionViewer.scripts.at(-1), [5474, coord, vein.oreId, 0, 1, 101, 16765184, 0], "sessioned in-scene viewer beyond 32 tiles receives 5474");
      assert.deepEqual(sessionCalls.at(-1), [3754, 5683, 0], "scenePlayers queries session.isTileInScene(x, y, 0)");
      assert.equal(outOfSceneSessionViewer.scripts.length, 0, "sessioned out-of-scene viewer within 32 tiles does not receive 5474");
      assert.equal(instancedViewer.scripts.length, 0, "private-area player does not receive main-world 5474");
      ticks(1);
      withRandom(0, () => interact("Ore vein", "Mine", { player: p, objectId: vein.oreId, location: { x: 3754, y: 5683, z: 0 } }));
      withRandom(0, () => ticks(2)); // 3 ticks after expiry
      assert.ok(locAt(vein.depletedId, vein.tile));
      assert.deepEqual(p.scripts.at(-1), [5474, coord, vein.depletedId, 0, 1, 98, 16765184, 0]);
      assert.deepEqual(farViewer.scripts.at(-1), [5474, coord, vein.depletedId, 0, 1, 98, 16765184, 0]);
      assert.deepEqual(inSceneSessionViewer.scripts.at(-1), [5474, coord, vein.depletedId, 0, 1, 98, 16765184, 0]);
      assert.equal(outOfSceneSessionViewer.scripts.length, 0);
      assert.equal(instancedViewer.scripts.length, 0);
      ticks(vein.respawnsAt - now);
      assert.ok(locAt(vein.oreId, vein.tile), "upper vein back 100 ticks after expiry");
    } finally {
      World.getPlayers = players;
    }
  }

  // 2) Same-tick expiry + pay-dirt sends only one depleted 5474 (101 above), never a duplicate live 5474 (d6cfc3ea t3765).
  {
    const vein = Veins.veins.get("3754,5682");
    assert.ok(vein && vein.upper);
    const p = player(3753, 5682);
    p.inventory.add({ getId: () => ItemIds.DRAGON_PICKAXE, getAmount: () => 1 });
    World.getPlayers = () => [p];
    try {
      withRandom(0, () => interact("Ore vein", "Mine", { player: p, objectId: vein.oreId, location: { x: 3754, y: 5682, z: 0 } }));
      withRandom(0, () => ticks(2));
      Veins.stopMining(p);
      ticks(vein.depletesAt - now - 2);
      p.scripts.length = 0;
      withRandom(0, () => interact("Ore vein", "Mine", { player: p, objectId: vein.oreId, location: { x: 3754, y: 5682, z: 0 } }));
      withRandom(0, () => ticks(2)); // pay-dirt lands on exact vein.depletesAt
      const coord = (3754 << 14) | 5682;
      assert.ok(locAt(vein.depletedId, vein.tile));
      assert.deepEqual(p.scripts, [[5474, coord, vein.depletedId, 0, 1, 101, 16765184, 0]], "single depleted 5474 on same-tick depletion");
      ticks(vein.respawnsAt - now);
      assert.ok(locAt(vein.oreId, vein.tile));
    } finally {
      World.getPlayers = players;
    }
  }

  // 3) Untouched expiring vein resets cleanly at respawnsAt without ever depleting; two miners on an expiring vein both stop when the first depletes it.
  {
    const vein = [...Veins.veins.values()].find((c) => c.upper && !c.depleted && c.respawnsAt < 0 && c.depletesAt < 0);
    const p1 = player(vein.tile[0] - 1, vein.tile[1]);
    const p2 = player(vein.tile[0] - 1, vein.tile[1]);
    p1.inventory.add({ getId: () => ItemIds.DRAGON_PICKAXE, getAmount: () => 1 });
    p2.inventory.add({ getId: () => ItemIds.DRAGON_PICKAXE, getAmount: () => 1 });
    World.getPlayers = () => [p1, p2];
    try {
      withRandom(0, () => interact("Ore vein", "Mine", { player: p1, objectId: vein.oreId, location: { x: vein.tile[0], y: vein.tile[1], z: 0 } }));
      withRandom(0, () => ticks(2));
      Veins.stopMining(p1);
      ticks(vein.depletesAt - now);
      assert.equal(vein.depleted, false);
      assert.ok(vein.respawnsAt > now);
      // Leave untouched through the full 100-tick window -> resets cleanly without depleting.
      ticks(vein.respawnsAt - now);
      assert.equal(vein.respawnsAt, -1);
      assert.equal(vein.depleted, false);
      assert.ok(locAt(vein.oreId, vein.tile));

      // Now expire it again and put two miners on it so both roll on the same tick.
      withRandom(0, () => interact("Ore vein", "Mine", { player: p1, objectId: vein.oreId, location: { x: vein.tile[0], y: vein.tile[1], z: 0 } }));
      withRandom(0, () => ticks(2));
      Veins.stopMining(p1);
      ticks(vein.depletesAt - now);
      const p1Before = p1.inventory.getAmount(Mine.PAY_DIRT);
      const p2Before = p2.inventory.getAmount(Mine.PAY_DIRT);
      withRandom(0, () => {
        interact("Ore vein", "Mine", { player: p1, objectId: vein.oreId, location: { x: vein.tile[0], y: vein.tile[1], z: 0 } });
        interact("Ore vein", "Mine", { player: p2, objectId: vein.oreId, location: { x: vein.tile[0], y: vein.tile[1], z: 0 } });
        ticks(2);
      });
      assert.equal(vein.depleted, true);
      assert.equal(p1.inventory.getAmount(Mine.PAY_DIRT) - p1Before, 1, "first miner receives final pay-dirt");
      assert.equal(p2.inventory.getAmount(Mine.PAY_DIRT) - p2Before, 0, "second miner does not also mine already-depleted vein");
      assert.equal(Veins.miners.has(p1), false);
      assert.equal(Veins.miners.has(p2), false);
      assert.equal(p2.animations.at(-1), 65535, "second miner animation also resets on depletion tick");
      ticks(vein.respawnsAt - now);
    } finally {
      World.getPlayers = players;
    }
  }
});

test("the first roll comes 2 ticks after the click whatever the pickaxe; later rolls follow the pickaxe", () => {
  const vein = [...Veins.veins.values()].find((candidate) => !candidate.upper && candidate.respawnsAt < 0 && candidate.depletesAt < 0);
  const p = player(vein.tile[0] - 1, vein.tile[1]);
  p.inventory.add({ getId: () => ItemIds.MITHRIL_PICKAXE, getAmount: () => 1 });
  const payDirt = () => p.inventory.getAmount(Mine.PAY_DIRT);
  try {
    withRandom(0, () => interact("Ore vein", "Mine", { player: p, objectId: vein.oreId, location: { x: vein.tile[0], y: vein.tile[1], z: 0 } }));
    withRandom(0, () => ticks(1));
    assert.equal(payDirt(), 0, "1 tick on: no roll yet");
    withRandom(0, () => ticks(1));
    assert.equal(payDirt(), 1, "2 ticks on: the first roll (rsprox_transcripts/241/900036.txt), not the mithril pickaxe's 5");
    withRandom(0, () => ticks(4));
    assert.equal(payDirt(), 1, "the next roll waits the pickaxe's 5 ticks");
    withRandom(0, () => ticks(1));
    assert.equal(payDirt(), 2);
  } finally { Veins.stopMining(p); }
});

test("the pay-dirt that fills the inventory opens the message box and stops the mining on its own tick (rsprox)", () => {
  const FULL = "Your inventory is too full to hold any more pay-dirt.";
  const boxes = (p) => p.dialogues.map((chain) => {
    const box = chain.getDialogues().get(0);
    assert.equal(box.constructor.name, "StatementDialogue");
    return box.text;
  });
  const free = () => [...Veins.veins.values()].find((candidate) => !candidate.upper && candidate.respawnsAt < 0 && candidate.depletesAt < 0);
  const start = (vein) => {
    const p = player(vein.tile[0] - 1, vein.tile[1]);
    p.inventory = inventory(2);
    p.inventory.add({ getId: () => ItemIds.DRAGON_PICKAXE, getAmount: () => 1 });
    const mine = () => withRandom(0, () => interact("Ore vein", "Mine", { player: p, objectId: vein.oreId, location: { x: vein.tile[0], y: vein.tile[1], z: 0 } }));
    mine();
    return { p, mine };
  };

  const { p, mine } = start(free());
  withRandom(0, () => ticks(1));
  assert.deepEqual(boxes(p), []);
  withRandom(0, () => ticks(1)); // d6cfc3ea t3867: the pay-dirt, the box and the animation's end together
  assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 1);
  assert.deepEqual(boxes(p), [FULL]);
  assert.deepEqual(p.sounds, [3600, 2277], "the pay-dirt's sound, then the box's");
  assert.equal(p.animations.at(-1), 65535);
  assert.equal(Veins.miners.has(p), false);
  ticks(3);
  assert.deepEqual(boxes(p), [FULL], "once");
  mine();
  assert.deepEqual(boxes(p), [FULL, FULL], "a click with no room opens it too");
  assert.equal(Veins.miners.has(p), false);
  assert.deepEqual(p.messages, []);

  // The same pay-dirt can also use the vein up (not recorded): the box still opens.
  const vein = free();
  const last = start(vein).p;
  vein.depletesAt = now + 1;
  withRandom(0, () => ticks(2));
  assert.equal(vein.depleted, true);
  assert.deepEqual(boxes(last), [FULL]);
});

test("a gem pre-roll hit (Wiki, Ore vein: 'can not receive an ore') gives no pay-dirt, no XP and leaves the vein", () => {
  const vein = [...Veins.veins.values()].find((candidate) => !candidate.upper && candidate.respawnsAt < 0 && candidate.depletesAt < 0);
  const p = player(vein.tile[0] - 1, vein.tile[1]);
  p.inventory.add({ getId: () => ItemIds.DRAGON_PICKAXE, getAmount: () => 1 });
  withRandom(0, () => interact("Ore vein", "Mine", { player: p, objectId: vein.oreId, location: { x: vein.tile[0], y: vein.tile[1], z: 0 } }));
  gemHits = true;
  try { withRandom(0, () => ticks(3)); } finally { gemHits = false; Veins.stopMining(p); }
  assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 0);
  assert.equal(p.xp.length, 0);
  assert.equal(vein.depletesAt, -1, "the vein's timer isn't started");
});

test("the full prospector outfit raises the pay-dirt's 60 Mining XP to 61.5 (Wiki Prospector_outfit, 2.5%)", () => {
  const vein = [...Veins.veins.values()].find((candidate) => !candidate.upper && candidate.respawnsAt < 0 && candidate.depletesAt < 0);
  const { ItemIdentifiers: I, Equipment: E } = require("../dist/plugins/PluginManager").PluginManager.getCoreApi();
  const worn = { [E.HEAD_SLOT]: I.GOLDEN_PROSPECTOR_HELMET, [E.BODY_SLOT]: I.PROSPECTOR_JACKET,
    [E.LEG_SLOT]: I.PROSPECTOR_LEGS, [E.FEET_SLOT]: I.PROSPECTOR_BOOTS };
  const p = player(vein.tile[0] - 1, vein.tile[1], { worn });
  p.inventory.add({ getId: () => ItemIds.DRAGON_PICKAXE, getAmount: () => 1 });
  withRandom(0, () => interact("Ore vein", "Mine", { player: p, objectId: vein.oreId, location: { x: vein.tile[0], y: vein.tile[1], z: 0 } }));
  withRandom(0, () => ticks(3));
  assert.equal(p.xp.at(-1)[0], "Mining");
  assert.ok(Math.abs(p.xp.at(-1)[1] - 61.5) < 1e-9);
  Veins.stopMining(p);
});

test("deposited pay-dirt floats down the channel and washes into ore in the sack 12 ticks later", () => {
  const p = player(3748, 5673);
  p.inventory.add({ getId: () => Mine.PAY_DIRT, getAmount: () => 1 });
  p.inventory.add({ getId: () => Mine.PAY_DIRT, getAmount: () => 1 });
  Mine.stateOf(p).held.push("runite");
  withRandom(0.99, () => interact("Hopper", "Deposit", { player: p, objectId: Machine.HOPPER, location: { x: 3748, y: 5672, z: 0 } }));
  assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 0);
  assert.deepEqual(Mine.stateOf(p).machine, ["runite", "coal"], "the mined one's ore, then a roll for the other");
  assert.deepEqual(Mine.stateOf(p).held, []);
  assert.equal(p.animations.at(-1), 832);

  ticks(1);
  assert.deepEqual([spawned[0].id, spawned[0].location.getX(), spawned[0].location.getY()], [6564, 3748, 5671]);
  ticks(10);
  assert.equal(Mine.sackTotal(Mine.stateOf(p)), 0);
  ticks(1);
  assert.equal(spawned[0].removed, true);
  // rsprox (local recording mlm-loop, ticks 556-566): one tile south a tick, kept in view.
  assert.deepEqual(spawned[0].path, Array.from({ length: 11 }, (_, i) => [3748, 5670 - i]));
  assert.deepEqual(Mine.stateOf(p).sack, { runite: 1, coal: 1 });
  assert.equal(p.varbits.get(Mine.VARBIT_SACK), 2);
  assert.deepEqual(p.xp.at(-1), ["Mining", 90], "75 for the runite and 15 for the coal");
  assert.equal(p.messages.at(-1), "Some ore is ready to be collected from the sack.");
});

test("the pay-dirt stops in the channel while both wheels are broken", () => {
  const p = player(3748, 5673);
  p.inventory.add({ getId: () => Mine.PAY_DIRT, getAmount: () => 1 });
  interact("Hopper", "Deposit", { player: p, objectId: Machine.HOPPER, location: { x: 3748, y: 5672, z: 0 } });
  ticks(3);
  Machine.forceBreak({ player: p });
  Machine.forceBreak({ player: p });
  assert.equal(Machine.isFlowing(), false);
  assert.ok(locAt(Machine.BROKEN_STRUT, Machine.struts[0].strut), "the broken strut is back");
  ticks(20);
  assert.equal(Mine.sackTotal(Mine.stateOf(p)), 0, "nothing reaches the sack");

  const smith = player(3741, 5669);
  smith.inventory.add({ getId: () => ItemIdentifiers.HAMMER, getAmount: () => 1 });
  interact("Broken strut", "Hammer", { player: smith, objectId: Machine.BROKEN_STRUT, location: { x: 3742, y: 5669, z: 0 } });
  withRandom(0, () => ticks(1));
  assert.deepEqual(smith.animations, [3971, Animation.DEFAULT_RESET_ANIMATION.getId()], "the swing ends on the tick of the repair (rsprox)");
  assert.equal(Machine.struts[0].broken, false, "repaired");
  assert.deepEqual(smith.xp.at(-1), ["Smithing", 148.5], "1.5 XP per Smithing level");
  ticks(12);
  assert.equal(Mine.sackTotal(Mine.stateOf(p)), 1, "and it flows again");
});

test("the channel's water stops the tick after both wheels jam, and runs again after a repair (rsprox)", () => {
  const p = player(3748, 5673);
  const water = () => [
    locAt(Machine.WATER_OVERLAY, [3743, 5660]),
    locAt(Machine.WATER_OVERLAY, [3748, 5672]),
    locAt(Machine.WATER_FOAM, [3744, 5672]),
  ];
  assert.ok(water().every(Boolean), "flowing from the start");
  Machine.forceBreak({ player: p });
  ticks(1);
  assert.ok(water().every(Boolean), "one wheel still turns it");

  Machine.forceBreak({ player: p });
  assert.ok(water().every(Boolean), "removed only on the next tick");
  ticks(1);
  assert.ok(water().every((found) => !found), "all of it is gone");
  ticks(6);
  assert.ok(water().every((found) => !found), "and not re-sent while both are jammed");

  const smith = player(3741, 5669);
  smith.inventory.add({ getId: () => ItemIdentifiers.HAMMER, getAmount: () => 1 });
  interact("Broken strut", "Hammer", { player: smith, objectId: Machine.BROKEN_STRUT, location: { x: 3742, y: 5669, z: 0 } });
  withRandom(0, () => ticks(1));
  ticks(3);
  assert.ok(water().every(Boolean), "back on the next re-send");
});

test("Percy calls out a line every 6 ticks while a wheel is jammed, for one wheel or both (rsprox)", () => {
  const p = player(3748, 5673);
  const quiet = [1, 2, 3, 4, 5, 6].map((offset) => Machine.percyLines(60 + offset));
  assert.deepEqual(quiet, [null, null, null, null, null, null], "silent while both wheels turn");

  Machine.forceBreak({ player: p });
  assert.equal(Machine.percyLines(61), null, "a break doesn't start the cycle");
  assert.equal(Machine.percyLines(66), Machine.PERCY_ONE_BROKEN);
  Machine.forceBreak({ player: p });
  assert.equal(Machine.percyLines(72), Machine.PERCY_BOTH_BROKEN);
  assert.equal(Machine.percyLines(73), null);
});

test("pay-dirt deposited while both wheels are jammed waits at the top of the channel (rsprox)", () => {
  const p = player(3748, 5673);
  Machine.forceBreak({ player: p });
  Machine.forceBreak({ player: p });
  p.inventory.add({ getId: () => Mine.PAY_DIRT, getAmount: () => 1 });
  interact("Hopper", "Deposit", { player: p, objectId: Machine.HOPPER, location: { x: 3748, y: 5672, z: 0 } });
  assert.equal(spawned.length, 0);
  ticks(1);
  assert.deepEqual([spawned[0].id, spawned[0].location.getX(), spawned[0].location.getY()], [6564, 3748, 5671],
    "it appears the tick after the deposit");
  ticks(20);
  assert.deepEqual([spawned[0].location.getX(), spawned[0].location.getY()], [3748, 5671], "and stays put");
  assert.equal(Mine.sackTotal(Mine.stateOf(p)), 0);

  const smith = player(3741, 5669);
  smith.inventory.add({ getId: () => ItemIdentifiers.HAMMER, getAmount: () => 1 });
  interact("Broken strut", "Hammer", { player: smith, objectId: Machine.BROKEN_STRUT, location: { x: 3742, y: 5669, z: 0 } });
  withRandom(0, () => ticks(1));
  assert.equal(spawned[0].location.getY(), 5670, "it floats on once the water runs");
  ticks(10);
  assert.equal(spawned[0].removed, true);
  assert.equal(Mine.sackTotal(Mine.stateOf(p)), 1);
  assert.equal(spawned.length, 1, "the same pay-dirt, not a second one");
});

test("searching the sack gives the nuggets, then ore into the free slots", () => {
  const p = player(3748, 5660);
  const state = Mine.stateOf(p);
  state.sack = { nugget: 3, mithril: 30, coal: 5 };
  p.inventory = inventory(28);
  withRandom(0.99, () => interact("Sack", "Search", { player: p, objectId: Machine.SACK, location: { x: 3748, y: 5659, z: 0 } }));
  assert.equal(p.inventory.getAmount(ItemIds.GOLDEN_NUGGET), 3);
  assert.equal(p.inventory.getAmount(ItemIds.MITHRIL_ORE), 27, "the nuggets' stack takes one slot");
  assert.deepEqual(state.sack, { nugget: 0, mithril: 3, coal: 5 });
  assert.equal(p.varbits.get(Mine.VARBIT_SACK), 8);
  assert.equal(p.dialogues.length, 1, "You collect your ore from the sack.");
});

test("the upper hopper is Mercy's until Percy is paid, and Percy sells the unlocks", () => {
  const p = player(3755, 5678, { mining: 60 });
  p.inventory.add({ getId: () => Mine.PAY_DIRT, getAmount: () => 1 });
  interact("Hopper", "Deposit", { player: p, objectId: Machine.HOPPER, location: { x: 3755, y: 5677, z: 0 } });
  assert.equal(p.dialogues.length, 1);
  assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 1, "nothing deposited");

  const ask = (text) => percyCondition({ player: p, npcId: 6562, text });
  assert.equal(ask("If the player has none of the three upgrades unlocked:"), true);
  assert.equal(ask("If the player does not have 100 nuggets:"), true);
  p.inventory.add({ getId: () => ItemIds.GOLDEN_NUGGET, getAmount: () => 400 });
  assert.equal(ask("If the player has 100 nuggets and is at least level 54 Mining:"), true);
  const pay = (stepId) => hooks.events["npc-dialogue:action"].forEach((handler) => handler({ player: p, npcId: 6562, stepId, kind: "message" }));
  pay("oc01u6");
  assert.equal(Mine.stateOf(p).upperLevel, true);
  assert.equal(p.inventory.getAmount(ItemIds.GOLDEN_NUGGET), 300);
  pay("percyBiggerSack");
  assert.equal(Mine.stateOf(p).biggerSack, true);
  assert.equal(p.varbits.get(Mine.VARBIT_BIGGER_SACK), 1);
  assert.equal(ask("If the player has both the upper level and bigger sack unlocked without the super hopper unlocked:"), true);
  pay("gj_wc0");
  assert.equal(Mine.stateOf(p).upperHopper, true);
  assert.equal(p.inventory.getAmount(ItemIds.GOLDEN_NUGGET), 50);
  assert.equal(Mine.capacity(Mine.stateOf(p)), 189);
});

test("the upper hopper is used across its railings, from the walkway in front of it", () => {
  const hopper = (x, y) => ({ objectId: Machine.HOPPER, object: { getLocation: () => new Location(x, y, 0) } });
  const upper = hopper(3755, 5677);
  Machine.routeToHopper(upper);
  assert.deepEqual(upper.destination, { x: 3755, y: 5676, z: 0 });
  const lower = hopper(3748, 5672);
  Machine.routeToHopper(lower);
  assert.equal(lower.destination, undefined, "the lower hopper is walked to as usual");
});

test("a rockfall is mined away for 10 XP, then comes down again on whoever stands there", () => {
  const tile = [3728, 5688];
  const rock = locAt(26679, tile);
  assert.ok(rock);
  const p = player(3728, 5687);
  p.inventory.add({ getId: () => ItemIds.DRAGON_PICKAXE, getAmount: () => 1 });
  interact("Rockfall", "Mine", { player: p, object: rock, objectId: 26679, location: { x: tile[0], y: tile[1], z: 0 } });
  ticks(2);
  assert.equal(locAt(26679, tile), null, "gone 2 ticks after the swing");
  assert.deepEqual(p.xp.at(-1), ["Mining", 10]);

  const entry = Rockfalls.cleared[0];
  const under = player(...tile);
  const farViewer = player(tile[0] + 29, tile[1] - 19); // 29 tiles away (d6cfc3ea t5304)
  const outOfSceneViewer = player(tile[0] + 1, tile[1]);
  outOfSceneViewer.getSession = () => ({ isTileInScene: () => false });
  const instancedViewer = player(...tile);
  instancedViewer.getPrivateArea = () => ({ id: "other-instance" });
  const { World } = require("../dist/game/World");
  const players = World.getPlayers;
  World.getPlayers = () => [under, farViewer, outOfSceneViewer, instancedViewer];
  try {
    ticks(entry.collapsesAt - now);
    assert.equal(under.graphics.length, 1, "rockfall collapse plays tile splash graphic (d6cfc3ea t3518/t3880/t5304)");
    assert.equal(under.graphics[0][0].getId(), 305, "spotanim castlewars_catapult_splash (305)");
    assert.equal(under.graphics[0][0].getDelay(), 30, "delay 30 cycles matching projectile endtime");
    assert.equal(under.graphics[0][0].getHeight(), 0, "ground height 0");
    assert.deepEqual(
      [under.graphics[0][1].getX(), under.graphics[0][1].getY(), under.graphics[0][1].getZ()],
      [tile[0], tile[1], 0],
      "splash sent on the collapsing rockfall tile",
    );
    assert.equal(farViewer.graphics.length, 1, "scene viewer 29 tiles away receives rockfall splash 305 (d6cfc3ea t5304)");
    assert.equal(outOfSceneViewer.graphics.length, 0, "out-of-scene sessioned viewer does not receive rockfall splash");
    assert.equal(instancedViewer.graphics.length, 0, "private-area player does not receive main-world rockfall splash");
    ticks(1);
  } finally {
    World.getPlayers = players;
  }
  assert.ok(locAt(26679, tile), "back");
  assert.equal(under.hits.length, 1);
  assert.ok(under.hits[0] >= 1 && under.hits[0] <= 4, "1-4 damage");
  assert.equal(instancedViewer.hits.length, 0, "private-area player on same tile is not hit by main-world rockfall");
});

test("Percy's real transcript reaches his unlock menu whatever has been bought", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { pickVariant, startDialogue } = require("../plugins/npcs/NpcDialogues.plugin");
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/definitions/npc-dialogues.json"), "utf8"));
  const steps = pickVariant(data["Prospector Percy"]);
  const hook = { pluginName: "MotherlodeMine", handler: hooks.conditions[0] };
  PluginManager.npcDialogueConditionHooks.unshift(hook);
  const menuAfterAsking = (owned) => {
    const p = player(3756, 5665);
    Object.assign(Mine.stateOf(p), owned);
    p.getDialogueManager = () => ({
      reset() {},
      startDialogues(chain) {
        for (const entry of [...chain.getDialogues().values()].sort((a, b) => a.getIndex() - b.getIndex())) {
          try { entry.send(p); } catch { /* unwired dialogue entries are fine here */ }
        }
      },
    });
    const menus = [];
    const api = {
      emitCustomEvent() {},
      sendMultiChatboxPrompt(_player, _title, ...pairs) {
        const options = [];
        for (let i = 0; i < pairs.length; i += 2) options.push({ text: pairs[i], cb: pairs[i + 1] });
        menus.push(options.map((option) => option.text));
        if (menus.length === 1) options.find((option) => option.text === "Is there anything else I can unlock here?").cb();
        return true;
      },
    };
    const definition = { getName: () => "Prospector Percy", getId: () => 6562 };
    const event = { player: p, npc: { getId: () => 6562 }, npcId: 6562, definition };
    startDialogue(api, event, steps, {}, { player: p, npc: event.npc, npcId: 6562, definition, pages: [] });
    return menus[1];
  };
  try {
    assert.deepEqual(menuAfterAsking({}), ["Restricted mine access: 100 nuggets", "Bigger sack: 200 nuggets", "Cancel"]);
    assert.deepEqual(menuAfterAsking({ biggerSack: true }), ["Restricted mine access: 100 nuggets", "Cancel"],
      "the Wiki has no lines for this one; npc-dialogues.json fills them from Percy's others");
    assert.deepEqual(menuAfterAsking({ upperLevel: true }), ["Bigger sack: 200 nuggets", "Cancel"]);
    assert.deepEqual(menuAfterAsking({ upperLevel: true, biggerSack: true }), ["Restricted hopper: 50 nuggets", "Cancel"]);
  } finally {
    PluginManager.npcDialogueConditionHooks.splice(PluginManager.npcDialogueConditionHooks.indexOf(hook), 1);
  }
});

test("the crates give a hammer or a bronze pickaxe, unless one is carried (rsprox, Wiki)", () => {
  const search = hooks.objects.Crate.Search;
  const searcher = player(3752, 5673);
  assert.equal(search({ player: searcher, location: { x: 3752, y: 5674, z: 0 } }), true);
  assert.deepEqual(searcher.inventory.items, [{ id: ItemIdentifiers.HAMMER, amount: 1 }]);
  const box = [...searcher.dialogues[0].getDialogues().values()][0];
  assert.equal(box.getText(), "You've found a hammer. How handy.");

  search({ player: searcher, location: { x: 3752, y: 5664, z: 0 } });
  assert.deepEqual(searcher.inventory.items, [{ id: ItemIdentifiers.HAMMER, amount: 1 }]);
  assert.deepEqual(searcher.messages, ["You search the crate but find nothing."]);

  search({ player: searcher, location: { x: 3753, y: 5659, z: 0 } });
  assert.deepEqual(searcher.inventory.items.map((item) => item.id), [ItemIdentifiers.HAMMER, ItemIdentifiers.BRONZE_PICKAXE]);
  assert.equal([...searcher.dialogues[1].getDialogues().values()][0].getText(), "You've found a bronze pickaxe. How handy.");

  // Every other crate is left to the other "Crate" handlers.
  assert.equal(search({ player: searcher, location: { x: 3200, y: 3200, z: 0 } }), false);
});

test("a dragon pickaxe's 1/6 quick roll mines pay-dirt on the second tick, as Mining rolls anywhere (Wiki, Pickaxe)", () => {
  const vein = [...Veins.veins.values()].find((candidate) => !candidate.upper && candidate.respawnsAt < 0);
  const p = player(vein.tile[0] - 1, vein.tile[1]);
  p.inventory.add({ getId: () => ItemIds.DRAGON_PICKAXE, getAmount: () => 1 });
  withRandom(0, () => interact("Ore vein", "Mine", { player: p, objectId: vein.oreId, location: { x: vein.tile[0], y: vein.tile[1], z: 0 } }));
  withRandom(0, () => ticks(2));
  assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 1, "the quick roll lands on tick 2");
  Veins.stopMining(p);
});

test("without the quick roll a dragon pickaxe waits its full 3 ticks between rolls", () => {
  const vein = [...Veins.veins.values()].find((candidate) => !candidate.upper && candidate.respawnsAt < 0);
  const p = player(vein.tile[0] - 1, vein.tile[1]);
  p.inventory.add({ getId: () => ItemIds.DRAGON_PICKAXE, getAmount: () => 1 });
  // 0.2 misses the 1/6 quick roll but still passes the pay-dirt chance at this level.
  withRandom(0.2, () => interact("Ore vein", "Mine", { player: p, objectId: vein.oreId, location: { x: vein.tile[0], y: vein.tile[1], z: 0 } }));
  withRandom(0.2, () => ticks(2));
  assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 1, "the first roll lands on tick 2");
  withRandom(0.2, () => ticks(2));
  assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 1, "no roll yet 2 ticks later");
  withRandom(0.2, () => ticks(1));
  assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 2, "the next roll lands 3 ticks after the first");
  Veins.stopMining(p);
});

test("the sack's nuggets are asked as minigame:points: unanswered the sack's, an answer replaces them, one that won't fit stays", () => {
  const asked = [];
  let multiplier = 1;
  const answer = (request) => { asked.push({ ...request }); request.points *= multiplier; };
  const listeners = (hooks.events["minigame:points"] ??= []);
  listeners.push(answer);
  try {
    for (const [times, room, held, left] of [[1, Infinity, 3, 0], [2, Infinity, 6, 0], [2, 5, 0, 3]]) {
      multiplier = times;
      asked.length = 0;
      const p = player(3748, 5660);
      const state = Mine.stateOf(p);
      state.sack = { nugget: 3 };
      p.inventory = inventory(28);
      p.inventory.getAddableAmount = (item) => Math.min(room, item.getAmount());
      interact("Sack", "Search", { player: p, objectId: Machine.SACK, location: { x: 3748, y: 5659, z: 0 } });
      assert.deepEqual(asked, [{ player: p, minigame: "motherlode-mine", points: 3 }]);
      assert.equal(p.inventory.getAmount(ItemIds.GOLDEN_NUGGET), held, `x${times}`);
      assert.equal(state.sack.nugget, left);
    }
  } finally {
    listeners.splice(listeners.indexOf(answer), 1);
  }
});

// The hopper's and the sack's pay-dirt objectbox lines (rsprox captures, local 1000521, 1002095, 1002196).
const LOWER_HOPPER = { x: 3748, y: 5672, z: 0 };
const boxText = (p) => p.dialogues.at(-1)?.getDialogues().get(0)?.getText?.();
const payDirt = (p, count) => {
  for (let i = 0; i < count; i++) p.inventory.add({ getId: () => Mine.PAY_DIRT, getAmount: () => 1 });
};
const depositAt = (p) => interact("Hopper", "Deposit", { player: p, objectId: Machine.HOPPER, location: LOWER_HOPPER });

test("a deposit with no pay-dirt shows the captured objectbox line", () => {
  const p = player(3748, 5673);
  depositAt(p);
  assert.equal(boxText(p), "You don't have any pay-dirt to put in the hopper.");
  assert.equal(p.dialogues.at(-1).getDialogues().get(0).getItemId(), Mine.PAY_DIRT);
  assert.deepEqual(p.messages, []);
});

test("pay-dirt still in the machine refuses the next deposit until the batch comes out (rsprox)", () => {
  const p = player(3748, 5673);
  payDirt(p, 2);
  depositAt(p);
  assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 0);
  payDirt(p, 3);
  depositAt(p);
  assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 3, "nothing deposited");
  assert.equal(boxText(p),
    "You've already got some pay-dirt in the machine.<br>You can put more in once the last batch comes out.");
  assert.equal(p.animations.filter((id) => id === 832).length, 1, "no second deposit animation");

  ticks(12);
  assert.equal(Mine.sackTotal(Mine.stateOf(p)), 2, "the first batch reached the sack");
  depositAt(p);
  assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 0, "and the next one goes in");
});

test("a full sack refuses the deposit with the captured line (rsprox)", () => {
  const p = player(3748, 5673);
  Mine.stateOf(p).sack = { coal: Mine.capacity(Mine.stateOf(p)) };
  payDirt(p, 1);
  depositAt(p);
  assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 1);
  assert.equal(boxText(p),
    "The sack is getting full. You should empty it before<br>putting any more pay-dirt into the machine.");
});

test("pay-dirt the sack has no room for stays in the inventory, with no line (rsprox)", () => {
  const p = player(3748, 5673);
  const state = Mine.stateOf(p);
  state.sack = { coal: Mine.capacity(state) - 2 };
  payDirt(p, 5);
  depositAt(p);
  assert.equal(p.inventory.getAmount(Mine.PAY_DIRT), 3);
  assert.equal(state.machine.length, 2);
  assert.deepEqual([p.dialogues.length, p.messages.length], [0, 0]);
});

test("with both wheels jammed the pay-dirt still goes in, with the repair warning; one jammed wheel says nothing (rsprox)", () => {
  const one = player(3748, 5673);
  Machine.forceBreak({ player: one });
  payDirt(one, 1);
  depositAt(one);
  assert.equal(one.inventory.getAmount(Mine.PAY_DIRT), 0);
  assert.equal(one.dialogues.length, 0, "the water still runs");

  const both = player(3748, 5673);
  Machine.forceBreak({ player: both });
  payDirt(both, 2);
  depositAt(both);
  assert.equal(both.inventory.getAmount(Mine.PAY_DIRT), 0, "deposited");
  assert.equal(both.animations.at(-1), 832);
  assert.equal(boxText(both), "The machine will need to be repaired before your pay-<br>dirt can be cleaned.");
});

test("the batch that fills the sack says the sack is now full (rsprox)", () => {
  const p = player(3748, 5673);
  const state = Mine.stateOf(p);
  state.sack = { coal: Mine.capacity(state) - 1 };
  payDirt(p, 1);
  depositAt(p);
  ticks(12);
  assert.equal(p.messages.at(-1), "Some ore is ready to be collected from the sack. The sack is now full.");
});

test("searching the sack with a full inventory opens the message box and takes nothing (rsprox)", () => {
  const p = player(3748, 5660);
  Mine.stateOf(p).sack = { coal: 5 };
  p.inventory = inventory(1);
  payDirt(p, 1);
  interact("Sack", "Search", { player: p, objectId: Machine.SACK, location: { x: 3748, y: 5659, z: 0 } });
  const box = p.dialogues.at(-1).getDialogues().get(0);
  assert.equal(box.constructor.name, "StatementDialogue");
  assert.equal(box.text, "You don't have space to collect any ore.");
  assert.deepEqual([p.messages, p.sounds], [[], []]);
  assert.deepEqual(Mine.stateOf(p).sack, { coal: 5 });
});

test("Percy asks for his 100 nuggets at the upper level's ladder until he is paid (rsprox)", () => {
  const p = player(3755, 5672);
  const climb = () => interact("Ladder", "Climb", { player: p, objectId: 19044 });
  climb();
  assert.equal(boxText(p), "Ye wants to go up there, eh? Gimme 100 golden<br>nuggets first. Then ye can go up as many times as ye<br>pleases - I won't charge ye again.");
  const line = p.dialogues[0].getDialogues().get(0);
  assert.deepEqual([line.getNpcId(), line.expression], [6562, 556]);
  assert.deepEqual([p.messages, p.animations], [[], []]);
  Mine.stateOf(p).upperLevel = true;
  climb();
  assert.equal(p.dialogues.length, 1);
  assert.equal(p.animations.length, 1, "paid: the climb");
});

test("collecting the last ore from the sack says it is now empty (rsprox)", () => {
  const p = player(3748, 5660);
  Mine.stateOf(p).sack = { coal: 5 };
  p.inventory = inventory(28);
  interact("Sack", "Search", { player: p, objectId: Machine.SACK, location: { x: 3748, y: 5659, z: 0 } });
  assert.equal(boxText(p), "You collect your ore from the sack.<br>The sack is now empty.");

  const left = player(3748, 5660);
  Mine.stateOf(left).sack = { coal: 30 };
  left.inventory = inventory(28);
  interact("Sack", "Search", { player: left, objectId: Machine.SACK, location: { x: 3748, y: 5659, z: 0 } });
  assert.equal(boxText(left), "You collect your ore from the sack.");
});

// #6420: the plugin's own "Dark tunnel" handler ran before Agility's and skipped the eastern
// tunnel's medium Falador Diary gate; the tunnels are Agility shortcut data now.
test("the dark tunnels are left to the Agility shortcuts", () => {
  assert.equal(hooks.objects["Dark tunnel"], undefined);
});

test("A search revisits higher tiers, skips occupied slots and reports one total per item", () => {
  const p = player(3748, 5660);
  const state = Mine.stateOf(p);
  state.sack = { nugget: 1, gold: 14, coal: 68 };
  p.inventory.add({ getId: () => ItemIds.HAMMER, getAmount: () => 1 });
  const draws = [0.45, 0.21, 0.5]; // seven gold, fifteen coal, four more gold
  const counts = [], entries = [];
  const sender = p.getPacketSender();
  p.getPacketSender = () => ({
    ...sender, sendVarbit: (id, value) => { if (id === Mine.VARBIT_SACK) counts.push(value); },
  });
  const events = (hooks.events["loot-tracker:add-loc"] ??= []);
  const record = ({ locId, category, items }) => entries.push({ locId, category, items });
  events.push(record);
  try {
    withRandom(() => draws.shift() ?? 0, () => interact("Sack", "Search", { player: p, objectId: Machine.SACK }));
  } finally {
    events.splice(events.indexOf(record), 1);
  }
  assert.deepEqual(p.inventory.items.map(({ id }) => id), [
    ItemIds.HAMMER, Mine.GOLDEN_NUGGET, ...Array(7).fill(ItemIds.GOLD_ORE),
    ...Array(15).fill(ItemIds.COAL), ...Array(4).fill(ItemIds.GOLD_ORE),
  ]);
  assert.deepEqual(counts, [83, 82, 60, 56]);
  assert.deepEqual(state.sack, { nugget: 0, gold: 3, coal: 53 });
  assert.deepEqual(entries, [{ locId: 26678, category: 8, items: [
    [Mine.GOLDEN_NUGGET, 1], [ItemIds.COAL, 15], [ItemIds.GOLD_ORE, 11],
  ] }]);
});
