// node --test tests/phantom-muspah.test.cjs
const previousBotsSetting = process.env.DISABLE_PLAYER_BOTS;
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { test } = require("node:test");

const Common = require("../plugins/bosses/phantommuspah/Common.PhantomMuspah");
require("../dist/Server").Server.installProductionPathResolver();
const { Bank } = require("../dist/game/model/container/impl/Bank");
const { Item } = require("../dist/game/model/Item");
const { Player } = require("../dist/game/entity/impl/player/Player");

const ITEMS = { FROZEN_CACHE: 27622, ANCIENT_ICON: 27627, VENATOR_SHARD: 27614, ANCIENT_ESSENCE: 27616, CHARGED_ICE: 27643, NATURE_TALISMAN: 1462, CHAOS_TALISMAN: 1452 };
const hooks = { custom: {} };
const fakeApi = {
  core: { Bank, ItemIdentifiers: new Proxy(ITEMS, { get: (items, name) => items[name] ?? 1000 + String(name).length }) },
  persistAttribute() {},
  onPlayerLogin() {},
  onNpcDeath() {},
  onItemAction() {},
  onCustomEvent(name, handler) {
    (hooks.custom[name] ??= []).push(handler);
  },
  emitCustomEvent(name, payload) {
    for (const handler of hooks.custom[name] ?? []) handler(payload);
  },
};
Common.init(fakeApi);

const Loot = require("../plugins/bosses/phantommuspah/Loot.PhantomMuspah");
const { SpikeField } = require("../plugins/bosses/phantommuspah/Spikes.PhantomMuspah");
Loot.attachLoot(fakeApi);

const key = ([x, y]) => `${x},${y}`;

test("the arena is every tile a captured shockwave reached, plus the centre", () => {
  const { tiles, kind } = Common.arena();
  assert.equal(kind.size, 433);
  assert.ok(Common.onArena(Common.data.boss.centre));
  assert.ok(tiles.length >= kind.size);
  // The open floor (the lair's collision adds nothing past what the shockwaves covered).
  assert.ok(Common.onArena([2858, 4265]));
  assert.ok(Common.onArena([2838, 4255]));
});

test("every teleport and shockwave tile puts the Muspah's centre on the arena", () => {
  for (const [x, y] of [...Common.data.clouds.loop, Common.data.shockwave.tile, Common.data.boss.tile]) {
    assert.ok(Common.onArena([x + 2, y + 2]), `${x},${y}`);
  }
  assert.deepEqual(Common.data.shockwave.tile.slice(0, 2).map((value, i) => value + 2), Common.data.boss.centre);
});

test("lair tiles map into the instance and back", () => {
  const area = {
    getBaseX: () => 6400, getBaseY: () => 1600,
    tile: (x, y, z) => ({ getX: () => 6400 + x, getY: () => 1600 + y, getZ: () => z }),
  };
  const at = Common.tileIn(area, [2859, 4259, 0]);
  assert.deepEqual([at.getX(), at.getY()], [6400 + 43, 1600 + 35]);
  assert.deepEqual(Common.lairTile(area, at), [2859, 4259, 0]);
});

test("fight durations print as m:ss.SS, as captured", () => {
  assert.equal(Loot.formatTicks(108), "1:04.80");
  assert.equal(Loot.formatTicks(32), "0:19.20");
  assert.equal(Loot.formatTicks(311), "3:06.60");
});

test("the frozen cache gives one of its Wiki rewards", () => {
  const essence = Common.data.frozenCache.entries.find((entry) => entry.essence).essence;
  for (let i = 0; i < 2000; i++) {
    const reward = Loot.rollCache();
    assert.ok(Number.isInteger(reward.itemId) && reward.amount >= 1);
    if (reward.itemId !== ITEMS.ANCIENT_ESSENCE) continue;
    assert.ok(essence.some(([min, max, step]) => reward.amount >= min && reward.amount <= max && (reward.amount - min) % step === 0));
  }
});

function fakePlayer({ ownsIce = false } = {}) {
  const messages = [];
  return {
    messages,
    sendMessage: (text) => messages.push(text),
    getInventory: () => ({ getAmount: (id) => (ownsIce && id === ITEMS.CHARGED_ICE ? 1 : 0) }),
    getBanks: () => [],
  };
}

test("a kill under 3:00 adds Charged ice, unless the player has one", () => {
  const roll = (player, lootTicks) => {
    const event = { npc: { __muspahFight: { lootTicks } }, player, drops: [] };
    fakeApi.emitCustomEvent("npc-drops:roll", event);
    return event.drops.map((drop) => drop.itemId);
  };
  const quick = fakePlayer();
  assert.deepEqual(roll(quick, 299), [ITEMS.CHARGED_ICE]);
  assert.deepEqual(quick.messages, [], "the loot drop notification announces it, not the Muspah");
  assert.deepEqual(roll(fakePlayer(), 300), []);
  assert.deepEqual(roll(fakePlayer({ ownsIce: true }), 100), []);
});

test("Charged ice held only in the bank search tab's copy does not count as owned; a real bank tab does", () => {
  const roll = (player) => {
    const event = { npc: { __muspahFight: { lootTicks: 100 } }, player, drops: [] };
    fakeApi.emitCustomEvent("npc-drops:roll", event);
    return event.drops.map((drop) => drop.itemId);
  };
  const player = new Player(null);
  player.sendMessage = () => {};
  player.getBank(Bank.BANK_SEARCH_TAB_INDEX).add(new Item(ITEMS.CHARGED_ICE, 1), false);
  assert.deepEqual(roll(player), [ITEMS.CHARGED_ICE], "a search-tab copy alone: the ice drops");
  player.getBank(2).add(new Item(ITEMS.CHARGED_ICE, 1), false);
  assert.deepEqual(roll(player), [], "in a bank tab: no second ice");
});

test("a Venator shard comes without regular loot or supplies", () => {
  const event = {
    npc: { __muspahFight: { lootTicks: 999 } },
    player: fakePlayer(),
    drops: [
      { itemId: ITEMS.VENATOR_SHARD, amount: 1 },
      { itemId: 1201, amount: 3, noted: true }, // Rune kiteshield, main table
      { itemId: 5321, amount: 49 }, // Watermelon seed, tree and herb seed table
      { itemId: 1462, amount: 1 }, // Nature talisman, gem table of the rare drop table
      { itemId: 217, amount: 6, noted: true }, // Grimy dwarf weed, combat herb table
      { itemId: 385, amount: 5 }, // Shark, supplies
      { itemId: 139, amount: 2 }, // Prayer potion(3), supplies
      { itemId: 2722, amount: 1 }, // hard clue, tertiary
    ],
  };
  fakeApi.emitCustomEvent("npc-drops:roll", event);
  assert.deepEqual(event.drops.map((drop) => drop.itemId), [ITEMS.VENATOR_SHARD, 2722]);
});

test("a spike shelters the tiles behind it from the centre, not those beside it", () => {
  const field = Object.create(SpikeField.prototype);
  field.spikes = new Map([[key([2845, 4263]), {}], [key([2846, 4263]), {}]]);
  const centre = Common.data.boss.centre;
  // Captured: (2845, 4267) behind the pair took no shockwave; (2848, 4264) beside it did.
  assert.equal(field.shelters(centre, [2845, 4267]), true);
  assert.equal(field.shelters(centre, [2844, 4266]), true);
  assert.equal(field.shelters(centre, [2848, 4264]), false);
  assert.equal(field.shelters(centre, [2838, 4258]), false);
});

test("corruption drains 3, 6 and 9 prayer at 11, 21 and 31 ticks, as captured", () => {
  const tasks = [];
  const core = fakeApi.core;
  core.Task = class {
    constructor(delay) { this.delay = delay; }
    stop() { this.stopped = true; }
  };
  core.TaskManager = { submit: (task) => tasks.push({ task, at: now + task.delay }) };
  core.Skill = { PRAYER: "prayer" };
  let now = 0;
  let prayer = 99;
  const varbits = {};
  const events = [];
  const player = {
    isRegistered: () => true,
    sendMessage: (text) => events.push([now, text]),
    getPacketSender: () => ({ sendVarbit: (id, value) => { varbits[id] = value; } }),
    getSkillManager: () => ({
      getCurrentLevel: () => prayer,
      setCurrentLevel: (_skill, level) => { prayer = level; },
    }),
    showHitsplat: (amount) => events.push([now, `drain ${amount}`]),
  };
  const Corruption = require("../plugins/bosses/phantommuspah/Corruption.PhantomMuspah");
  Corruption.corrupt(player, 3);
  assert.deepEqual([varbits[12142], varbits[12141], varbits[12140]], [3, 1, 3]);
  for (now = 1; now <= 40; now++) {
    for (const entry of tasks.filter((t) => t.at === now)) entry.task.execute();
  }
  assert.deepEqual(events.filter(([, text]) => text.startsWith("drain")), [[11, "drain 3"], [21, "drain 6"], [31, "drain 9"]]);
  assert.equal(prayer, 99 - 18);
  assert.equal(events.at(-2)[1], Common.data.corruption.end);
  assert.deepEqual([varbits[12142], varbits[12141], varbits[12140]], [0, 0, 0]);
});

test("the Muspah's attackable forms hold a freeze for 66% of its base duration", () => {
  fakeApi.core.CombatMethod = class {};
  fakeApi.core.CombatType = { RANGED: 0 };
  fakeApi.registerNpcCombatMethodProvider = () => {};
  fakeApi.onNpcHitModify = () => {};
  fakeApi.onNpcBeforeDeath = () => {};
  fakeApi.onPlayerProcess = () => {};
  const Fight = require("../plugins/bosses/phantommuspah/Fight.PhantomMuspah");
  Fight.attachFight(fakeApi);
  for (const form of ["ranged", "melee", "shielded", "final"]) {
    const freeze = { target: { getId: () => Common.data.npcs[form] }, ticks: 20 };
    fakeApi.emitCustomEvent("combat:freeze-duration", freeze);
    assert.equal(freeze.ticks, 20 * 0.66, form);
    assert.equal(freeze.resisted, true, form + ": CombatFactory must not apply the 33% a second time");
  }
  const teleport = { target: { getId: () => Common.data.npcs.teleport }, ticks: 20 };
  fakeApi.emitCustomEvent("combat:freeze-duration", teleport);
  assert.equal(teleport.ticks, 20);
});

// These integration cases use the real registered specials, NPC level state and hit queue.
// Fight's scene and tick scheduling are adapted; the test drives the actual scheduled callbacks.
const path = require("node:path");
const { before, after } = require("node:test");
after(() => {
  if (previousBotsSetting === undefined) delete process.env.DISABLE_PLAYER_BOTS;
  else process.env.DISABLE_PLAYER_BOTS = previousBotsSetting;
});
let nativeCore, nativeApi;
before(async () => {
  require("../dist/Server").Server.installProductionPathResolver();
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  nativeCore = PluginManager.getCoreApi();
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  nativeCore.RegionManager.init();
  nativeCore.RegionManager.loadMapFiles(3222, 3218);
  nativeApi = PluginManager.createApi("MuspahDefenceFloorTest");
  require("../plugins/items/TonalzticsOfRalos.plugin").register(nativeApi);
  for (const name of ["DragonWarhammer", "ElderMaul", "BandosGodsword", "TonalzticsOfRalos"]) {
    require(`../plugins/combat/specials/${name}.SpecialAttack`)(nativeApi);
  }
  Common.init(nativeApi);
  require("../plugins/bosses/phantommuspah/Fight.PhantomMuspah").attachFight(nativeApi);
  Common.init(fakeApi);
});

function nativeFight(t) {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  const tasks = [], errors = [], originalSubmit = nativeCore.TaskManager.submit, originalError = console.error;
  let fight, npc, session;
  const originalCycle = nativeCore.World.processCycle;
  console.error = function (...args) { errors.push(args.map(String).join(" ")); originalError.apply(console, args); };
  nativeCore.TaskManager.submit = (task) => { task.setRunning(true); tasks.push(task); };
  t.after(() => {
    try {
      for (const task of tasks) task.stop();
      try {
        (fight ?? session?.fight)?.stop();
      } finally {
        if (npc) { npc.getCombat().getHitQueue().clear(); PluginManager.removeNpc(npc); }
        try {
          if (player.isRegistered()) PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
        } finally {
          player.getMovementQueue().reset();
          nativeCore.TaskManager.cancelTasks(player.getIndex());
          player.setRegistered(false);
          Common.init(fakeApi);
        }
      }
    } finally {
      for (const task of tasks) task.stop();
      nativeCore.World.processCycle = originalCycle;
      nativeCore.TaskManager.submit = originalSubmit;
      console.error = originalError;
    }
    assert.ok(tasks.every((task) => !task.isRunning()), "all captured tasks stopped");
    assert.deepEqual(errors, [], "no swallowed hook, task or teardown errors");
  });
  player.setIndex(6401); player.setUsername("MuspahFloorTest"); player.setRights(nativeCore.PlayerRights.NONE);
  player.setRegistered(true); player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new nativeCore.Location(3222, 3218, 0)); player.setNeedsPlacement(false);
  for (const skill of [nativeCore.Skill.HITPOINTS, nativeCore.Skill.ATTACK, nativeCore.Skill.STRENGTH, nativeCore.Skill.DEFENCE, nativeCore.Skill.RANGED]) {
    player.getSkillManager().setMaxLevel(skill, 99); player.getSkillManager().setCurrentLevel(skill, 99);
  }
  player.setHitpoints(99);
  t.mock.method(SpikeField.prototype, "spawnWave", () => {}); // no instance map or spike placement
  t.mock.method(SpikeField.prototype, "switchWave", () => {});
  Common.init(nativeApi);
  session = { player, ended: false, fight: null,
    tile: () => new nativeCore.Location(3223, 3218, 0), area: { add() {} } };
  const originalSpawn = PluginManager.spawnNpc;
  t.mock.method(PluginManager, "spawnNpc", function (...args) {
    const spawned = originalSpawn.apply(this, args);
    npc ??= spawned;
    return spawned;
  });
  require("../plugins/bosses/phantommuspah/Fight.PhantomMuspah").start(session);
  fight = session.fight; npc = fight.muspah;
  assert.ok(npc?.isRegistered(), "real Fight.start spawns a registered NPC");
  npc.setNeedsPlacement(false);
  t.mock.method(npc.getCombat(), "attack", () => {}); // fight's attackability event, not an NPC attack
  const attackable = fight.events.find((entry) => entry.tick === Common.data.boss.attackableTicks);
  assert.ok(attackable); attackable.action();
  assert.equal(npc.isUntargetable(), false);
  t.mock.method(fight, "showHitpoints", () => {});
  t.mock.method(fight, "showShield", () => {});
  return { fight, npc, player, tasks };
}

function queuedSpecial(fixture, id, amount, miss = false) {
  const { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
  const method = CombatSpecial.getById(id).getCombatMethod();
  const hit = new nativeCore.PendingHit(fixture.player, fixture.npc, method,
    { damage: amount, rollAccuracy: miss, experience: false });
  assert.equal(hit.isAccurate(), !miss);
  assert.equal(hit.getTotalDamage(), miss ? 0 : amount);
  nativeCore.CombatFactory.addPendingHit(hit);
  const queue = fixture.npc.getCombat().getHitQueue();
  assert.equal(queue.hasPendingHitFrom(fixture.player), true, "the real special was queued");
  const due = nativeCore.World.getProcessCycle() + hit.getDelay() + nativeCore.CombatFactory.hitProcessingDelay(hit);
  nativeCore.World.processCycle = due;
  queue.process(due);
  assert.equal(queue.hasPendingHitFrom(fixture.player), false, "the queue resolved the special");
}

test("active cache names the five actual Muspah forms", () => {
  const cache = require("../dist/game/cache/CacheDefinitions").CacheDefinitions;
  for (const [name, form] of [["muspah", "ranged"], ["muspah_melee", "melee"],
    ["muspah_teleport", "teleport"], ["muspah_soulsplit", "shielded"], ["muspah_final", "final"]]) {
    assert.equal(cache.getNpcId(name), Common.data.npcs[form], name);
  }
});

test("a real ordinary NPC still drains below 125 through queued warhammer hits", t => {
  const f = nativeFight(t), { PluginManager } = require("../dist/plugins/PluginManager");
  const cache = require("../dist/game/cache/CacheDefinitions").CacheDefinitions;
  assert.equal(cache.getNpcId("slayer_basilisk"), 417, "active cache agrees with the pinned symbol");
  const ordinary = PluginManager.spawnNpc({ id: 417, x: 3223, y: 3219, z: 0, wanderRadius: 0 });
  t.after(() => { if (ordinary) { ordinary.getCombat().getHitQueue().clear(); PluginManager.removeNpc(ordinary); } });
  assert.ok(ordinary?.isRegistered()); ordinary.setNeedsPlacement(false);
  assert.equal(ordinary.getDefenceLevel(), 75, "loaded ordinary NPC definition");
  const target = { ...f, npc: ordinary };
  queuedSpecial(target, "dragon_warhammer", 20); assert.equal(ordinary.getDefenceLevel(), 53);
  queuedSpecial(target, "dragon_warhammer", 20); assert.equal(ordinary.getDefenceLevel(), 38);
  queuedSpecial(target, "dragon_warhammer", 1); assert.equal(ordinary.getDefenceLevel(), 27);
});

test("real queued warhammer hits respect the Muspah floor and report the effective drain", t => {
  const f = nativeFight(t), defence = nativeCore.Skill.DEFENCE;
  const messages = [];
  t.mock.method(f.player, "sendMessage", (message) => messages.push(message));
  assert.equal(f.npc.getMaxLevel(defence), 200);
  queuedSpecial(f, "dragon_warhammer", 20);
  assert.equal(f.npc.getDefenceLevel(), 140);
  queuedSpecial(f, "dragon_warhammer", 20);
  assert.equal(f.npc.getDefenceLevel(), 125);
  assert.match(messages.at(-1), /by 15, from 140 to 125/);
  queuedSpecial(f, "dragon_warhammer", 20);
  assert.equal(f.npc.getDefenceLevel(), 125);
  assert.match(messages.at(-1), /by 0, from 125 to 125/);
});

test("real queued maul and Ralos hits use the same floor", t => {
  const f = nativeFight(t), defence = nativeCore.Skill.DEFENCE;
  queuedSpecial(f, "elder_maul", 20);
  assert.equal(f.npc.getDefenceLevel(), 130);
  queuedSpecial(f, "tonalztics_of_ralos", 20);
  assert.equal(f.npc.getDefenceLevel(), 125);
  queuedSpecial(f, "elder_maul", 20);
  assert.equal(f.npc.getDefenceLevel(), 125, "a further accurate maul hit cannot pass the floor");
  assert.equal(f.npc.previewCurrentLevel(defence, 100), 125, "charged Ralos predicts the same floor");
});

test("charged Ralos second accuracy uses the projected Muspah floor", t => {
  const f = nativeFight(t), { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
  queuedSpecial(f, "dragon_warhammer", 20);
  queuedSpecial(f, "bandos_godsword", 15);
  assert.equal(f.npc.getDefenceLevel(), 125, "a legal producer sequence reaches the floor");
  const weapon = new nativeCore.Item(nativeCore.ItemIdentifiers.TONALZTICS_OF_RALOS, 1);
  weapon.setMetaValue("tonalztics-of-ralos:charges", 5);
  f.player.getEquipment().setItem(nativeCore.Equipment.WEAPON_SLOT, weapon);
  const charged = { player: f.player, action: "read", charged: false };
  nativeApi.emitCustomEvent("tonalztics:shot", charged);
  assert.equal(charged.charged, true, "the registered item plugin reads the equipped charge");
  require("../dist/game/content/combat/WeaponInterfaceManager").WeaponInterfaceManager.assign(f.player);
  const special = CombatSpecial.getById("tonalztics_of_ralos");
  f.player.setCombatSpecial(special); f.player.setSpecialPercentage(100); f.player.setSpecialActivated(true);
  const accuracy = nativeCore.AccuracyFormulasDpsCalc, projected = [];
  const originalAccuracy = accuracy.rollAccuracy;
  t.mock.method(accuracy, "rollAccuracy", function (...args) {
    if (args[0] === f.player && args[1] === f.npc) { projected.push(args[5]); return true; }
    return originalAccuracy.apply(this, args);
  });
  const originalDamage = nativeCore.CombatFactory.getHitDamage;
  t.mock.method(nativeCore.CombatFactory, "getHitDamage", function (...args) {
    if (args[0] === f.player && args[1] === f.npc) return new nativeCore.HitDamage(20, nativeCore.HitMask.RED);
    return originalDamage.apply(this, args);
  });
  // The item plugin reads real equipped charge metadata. Calling the registered method directly
  // supplies the attack; energy consumption, projectile launch and the full combat turn are not modeled.
  const hits = special.getCombatMethod().hits(f.player, f.npc);
  assert.equal(hits.length, 1); assert.equal(hits[0].getHits().length, 2);
  assert.deepEqual(projected, [undefined, 134], "the second roll sees 125 + 9, not a sub-floor drain");
  assert.equal(f.npc.getDefenceLevel(), 125, "projecting is non-mutating");
  nativeCore.CombatFactory.addPendingHit(hits[0]);
  const queue = f.npc.getCombat().getHitQueue();
  assert.equal(queue.hasPendingHitFrom(f.player), true);
  const due = nativeCore.World.getProcessCycle() + hits[0].getDelay() + nativeCore.CombatFactory.hitProcessingDelay(hits[0]);
  nativeCore.World.processCycle = due;
  queue.process(due);
  assert.equal(queue.hasPendingHitFrom(f.player), false);
  assert.equal(f.npc.getDefenceLevel(), 125, "both damaging impacts respect the same floor");
});

test("the actual queued weapon eligibility distinguishes a miss from accurate zero", t => {
  const f = nativeFight(t);
  queuedSpecial(f, "dragon_warhammer", 0);
  assert.equal(f.npc.getDefenceLevel(), 200, "an accurate zero does not trigger DWH");
  queuedSpecial(f, "elder_maul", 0);
  assert.equal(f.npc.getDefenceLevel(), 130, "Elder maul accepts an accurate zero");
  t.mock.method(nativeCore.AccuracyFormulasDpsCalc, "rollAccuracy", () => false);
  queuedSpecial(f, "elder_maul", 20, true);
  assert.equal(f.npc.getDefenceLevel(), 130, "a miss does not drain");
});

test("Warstrike cannot spill to Strength while Defence remains at its floor", t => {
  const f = nativeFight(t), defence = nativeCore.Skill.DEFENCE, strength = nativeCore.Skill.STRENGTH;
  queuedSpecial(f, "dragon_warhammer", 20);
  queuedSpecial(f, "bandos_godsword", 15);
  assert.equal(f.npc.getDefenceLevel(), 125);
  const previousStrength = f.npc.getCurrentLevel(strength);
  queuedSpecial(f, "bandos_godsword", 150);
  assert.equal(f.npc.getCurrentLevel(strength), previousStrength, "no secondary spill while Defence cannot reach zero");
  assert.equal(f.npc.getCurrentLevel(defence), 125);
});

test("the actual form and shield callbacks preserve then reset the drained Defence", t => {
  const f = nativeFight(t), defence = nativeCore.Skill.DEFENCE;
  queuedSpecial(f, "dragon_warhammer", 20);
  assert.equal(f.npc.getDefenceLevel(), 140);
  f.fight.events.length = 0;
  f.fight.switchForm();
  assert.equal(f.fight.events.length, 1);
  f.fight.events[0].action();
  assert.equal(f.npc.getDefenceLevel(), 140, "ranged/melee switch preserves Defence");
  const returnForm = f.fight.form;
  f.fight.setForm("teleport");
  assert.equal(f.npc.getDefenceLevel(), 140, "teleport form preserves Defence");
  f.fight.setForm(returnForm);
  const wave = Common.data.shockwave;
  f.npc.setHitpoints(wave.hitpoints - 1);
  assert.ok(f.npc.getHitpoints() < wave.hitpoints);
  assert.equal(f.fight.pendingSkip, null);
  f.fight.events.length = 0;
  f.fight.specialsDone = Common.data.specials.thresholds.length; // both specials come first
  f.fight.lastActionTick = -Infinity; // past the switch's own pause
  f.fight.turn(); // actual below-threshold branch schedules the shockwave sequence
  assert.equal(f.fight.shockwaveStarted, true);
  const due = f.fight.tick + wave.teleportTicks + wave.windupTicks + wave.releaseTicks + wave.shieldTicks;
  const shieldEvent = f.fight.events.find((event) => event.tick === due);
  assert.ok(shieldEvent); shieldEvent.action(); // real scheduled raise; earlier scene phases are adapted
  assert.equal(f.fight.form, "shielded");
  assert.equal(f.npc.getMaxLevel(defence), 200, "loaded shield-form base Defence");
  assert.equal(f.npc.getDefenceLevel(), 200, "raising the shield restores Defence");
});

test("the lair plays Secrets of the North, and More Than Meets the Eye only while the Muspah is fought", (t) => {
  fakeApi.core.TemplatedInstanceArea ??= require("../dist/game/model/areas/impl/TemplatedInstanceArea").TemplatedInstanceArea;
  const { Music } = require("../dist/game/Music");
  const Lair = require("../plugins/bosses/phantommuspah/Lair.PhantomMuspah");
  t.mock.method(Common, "travel", () => {});
  const player = new Player(null);
  t.mock.method(player.getMovementQueue(), "reset", () => {});
  Lair.enter(player);
  const { area } = Lair.sessionOf(player);
  const { arrival, fight } = Common.data.lair.music;
  const source = Music.instanceSourceTile(area, area.getBaseX() + 27, area.getBaseY() + 35, 0);
  assert.deepEqual(Music.tracksAt(source.x, source.y, 0, false), [fight], "the copied map's own track, which the lair would play");
  assert.equal(area.getMusicTrack(player), 743, "Secrets of the North, as on arrival");
  assert.equal(area.getMusicTrack(player), arrival);
  const session = Lair.sessionOf(player);
  session.fight = {};
  assert.equal(area.getMusicTrack(player), 742, "More Than Meets the Eye during the fight");
  session.fight = null;
  assert.equal(area.getMusicTrack(player), arrival, "Secrets of the North again after the kill");
});

function entryFixture(t, { complete = true, saved = {} } = {}) {
  const Lair = require("../plugins/bosses/phantommuspah/Lair.PhantomMuspah");
  const listeners = new Map();
  const persisted = new Map();
  const dialogue = [], prompts = [], wire = [], spawns = [], trips = [];
  let startup, login, entry, talk;
  const api = {
    core: {
      ...nativeCore,
      TemplatedInstanceArea: class {
        setChunk() {}
        isDestroyed() { return true; }
      },
    },
    persistAttribute(key, fallback) { persisted.set(key, fallback); },
    onPlayerLogin(handler) { login = handler; },
    onServerStartup(handler) { startup = handler; },
    spawnNpc(options) { spawns.push(options); return null; },
    onObjectInteraction(_name, actions) { entry = actions.Enter; },
    onNpcInteraction(_name, actions) { talk = actions["Talk-to"]; },
    onPlayerDefeated() {},
    onPlayerDeath() {},
    onCustomEvent(name, handler) { listeners.set(name, handler); },
    emitCustomEvent(name, request) {
      if (name === "quest:is-complete") request.complete = complete;
      if (name === "npc-dialogue:start") {
        dialogue.push([request.npcId, request.variant]);
        request.handled = true;
      }
      listeners.get(name)?.(request);
    },
    sendMultiChatboxPrompt(_player, title, ...options) {
      prompts.push({ title, options });
      return true;
    },
  };
  const attributes = new Map(Object.entries(saved));
  const player = {
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => ({
      sendVarbit: (id, value) => wire.push([id, value]),
      sendInterfaceRemoval() {},
      closeSubInterface() {},
      sendCameraReset() {},
    }),
    getMovementQueue: () => ({ reset() {} }),
    getLocation: () => new nativeCore.Location(2909, 10316, 0),
    setPositionToFace() {},
  };
  Common.init(api);
  t.mock.method(Common, "travel", (_player, message) => trips.push(message));
  Lair.attachLair(api);
  t.after(() => {
    Lair.sessionOf(player)?.end();
    Common.init(fakeApi);
  });
  return {
    dialogue, prompts, wire, trips, spawns,
    start: () => startup?.(),
    login: () => login?.({ player }),
    enter: () => entry({ player, objectId: 46597 }),
    hasSession: () => !!Lair.sessionOf(player),
    talk: () => talk?.({ player, npc: { getId: () => 11970 } }),
    line(text) {
      const request = { player, npcId: 12071, text, playing: { page: "Sergeant Raymond", variant: "standard-dialogue" } };
      api.emitCustomEvent("npc-dialogue:line", request);
      return request;
    },
    save: () => Object.fromEntries([...attributes].filter(([key]) => persisted.has(key))),
  };
}

test("the completed quest lets Raymond warn on Enter without opening an instance", t => {
  const f = entryFixture(t);
  assert.equal(f.enter(), true);
  assert.deepEqual(f.dialogue, [[12071, "standard-dialogue"]]);
  assert.equal(f.hasSession(), false);
  assert.deepEqual(f.trips, []);
});

test("the final warning line marks the introduction, which returns on login", t => {
  const f = entryFixture(t);
  assert.equal(f.enter(), true);
  f.line("I won't stop you, but if it all goes wrong, don't expect me to come and save you either.").before?.();
  assert.deepEqual(f.wire, [], "closing before the final page leaves it unset");
  const final = f.line("I'll keep that in mind. Thanks for the information.");
  assert.deepEqual(f.wire, [], "building the chain alone does not mark the introduction");
  final.before?.();
  assert.deepEqual(f.wire, [[14748, 1]]);
  const saved = f.save();
  assert.equal(Object.values(saved).filter(value => value === true).length, 1);
  const relog = entryFixture(t, { saved });
  relog.login();
  assert.deepEqual(relog.wire.filter(([id]) => id === 14748), [[14748, 1]]);
});

test("later Enters offer all three captured choices in their captured order", t => {
  const f = entryFixture(t);
  f.line("I'll keep that in mind. Thanks for the information.").before?.();
  assert.equal(f.enter(), true);
  assert.equal(f.hasSession(), false);
  assert.equal(f.prompts[0]?.title, "Are you sure you wish to enter?");
  assert.deepEqual(f.prompts[0].options.filter((_, index) => index % 2 === 0),
    ["Yes.", "Yes, and don't ask again.", "No."]);
});

test("only the second choice opts out, and No leaves the player outside", t => {
  const f = entryFixture(t);
  f.line("I'll keep that in mind. Thanks for the information.").before?.();
  f.enter();
  assert.ok(f.prompts[0]);
  f.prompts[0].options[5]();
  assert.equal(f.hasSession(), false);
  assert.deepEqual(f.trips, []);
  f.enter();
  f.prompts[1].options[3]();
  assert.deepEqual(f.wire.slice(-1), [[14751, 1]]);
  assert.deepEqual(f.trips, ["You enter the icy cavern."]);
  const relog = entryFixture(t, { saved: f.save() });
  relog.login();
  assert.deepEqual(relog.wire.filter(([id]) => id === 14751), [[14751, 1]]);
  assert.equal(relog.enter(), true);
  assert.deepEqual(relog.prompts, []);
  assert.deepEqual(relog.dialogue, []);
  assert.deepEqual(relog.trips, ["You enter the icy cavern."]);
});

test("Yes enters without opting out of future confirmations", t => {
  const f = entryFixture(t);
  f.line("I'll keep that in mind. Thanks for the information.").before?.();
  f.enter();
  assert.ok(f.prompts[0]);
  f.prompts[0].options[1]();
  assert.equal(f.hasSession(), true);
  assert.deepEqual(f.wire, [[14748, 1]]);
  assert.deepEqual(f.trips, ["You enter the icy cavern."]);
});

test("the quest retains control of the crevice before completion", t => {
  const f = entryFixture(t, { complete: false });
  assert.equal(f.enter(), false);
  assert.deepEqual([...f.dialogue, ...f.prompts, ...f.trips], []);
});

test("the north-facing Raymond spawn offers the first and subsequent transcripts", t => {
  const f = entryFixture(t);
  f.start();
  assert.deepEqual(f.spawns.map(({ id, x, y, z, face }) => [id, x, y, z, face]), [[11970, 2910, 10315, 0, nativeCore.Direction.NORTH.getId()]]);
  f.talk();
  f.line("I'll keep that in mind. Thanks for the information.").before?.();
  f.talk();
  assert.deepEqual(f.dialogue, [[12071, "standard-dialogue"], [12071, "standard-dialogue-subsequent-dialogue"]]);
});

test("the live cache pins the Muspah access bits and Raymond's forms", () => {
  const { CacheDefinitions: cache } = require("../dist/game/cache/CacheDefinitions");
  for (const [id, bit] of [[14748, 2], [14751, 5]]) {
    const { baseVar, startBit, endBit } = cache.getVarbit(id);
    assert.deepEqual([baseVar, startBit, endBit], [3743, bit, bit]);
  }
  assert.ok(cache.getNpc(11970).transforms.includes(12071));
  assert.equal(cache.getNpc(12071).name, "Sergeant Raymond");
});

test("a landed Clear Mind drains the prayer shield, including its last points, in that form only", t => {
  const { fight, npc, player } = nativeFight(t);
  const bolts = require("../plugins/combat/EnchantedBolts.plugin")._test;
  bolts.attach(nativeApi);
  t.mock.method(npc, "showHitsplat", () => {});
  const growthWave = t.mock.method(fight.spikes, "growthWave", () => {});
  player.getSkillManager().setMaxLevel(nativeCore.Skill.PRAYER, 99);
  const proc = () => bolts.EFFECTS["clear-mind"].land({ player, target: npc, pvp: false }, 0);
  fight.shield = 75;
  for (const form of ["ranged", "melee", "final"]) {
    fight.setForm(form);
    proc();
    assert.equal(fight.shield, 75, form);
  }
  fight.setForm("shielded");
  proc();
  assert.equal(fight.shield, 42);
  fight.shield = 30;
  proc();
  assert.equal(fight.shield, 0);
  const nextTick = fight.events.filter(entry => entry.tick === fight.tick + 1);
  for (const entry of nextTick) entry.action();
  assert.equal(fight.form, "final");
  assert.equal(growthWave.mock.callCount(), 1);
});

test("a corruption spell drains the prayer shield 2/4/6 every 10 ticks (1/2/3 every 5 with the Mark), in that form only", t => {
  const { fight, npc, player } = nativeFight(t);
  t.mock.method(npc, "showHitsplat", () => {});
  fight.shield = 75;
  const runDue = (offsets) => {
    for (const offset of offsets) {
      fight.tick += offset === offsets[0] ? offsets[0] : offset - offsets[offsets.indexOf(offset) - 1];
      for (const entry of fight.events.filter((e) => e.tick === fight.tick)) entry.action();
    }
  };
  // Outside the shielded form nothing drains.
  for (const form of ["ranged", "melee", "final"]) {
    fight.setForm(form);
    fight.events.length = 0;
    nativeApi.emitCustomEvent("combat:corrupted-npc", { player, npc, total: 12, marked: false });
    runDue([10, 20, 30]);
    assert.equal(fight.shield, 75, form);
  }
  fight.setForm("shielded");
  fight.events.length = 0;
  nativeApi.emitCustomEvent("combat:corrupted-npc", { player, npc, total: 12, marked: false });
  runDue([10, 20, 30]);
  assert.equal(fight.shield, 75 - 2 - 4 - 6, "greater corruption, unmarked");
  assert.ok(fight.achievements.drains.has("corruption spells"), "Versatile Drainer source");
  fight.shield = 75;
  fight.events.length = 0;
  nativeApi.emitCustomEvent("combat:corrupted-npc", { player, npc, total: 6, marked: true });
  runDue([5, 10, 15]);
  assert.equal(fight.shield, 75 - 1 - 2 - 3, "lesser corruption with the Mark");
});

test("a real queued hit through PendingHit spends a primed corruption only against the shielded form", t => {
  const f = nativeFight(t);
  const { fight, npc, player } = f;
  t.mock.method(npc, "showHitsplat", () => {});
  const prime = () => {
    player.setAttribute("arceuus:corruption", 12);
    player.setAttribute("arceuus:corruption-marked", true);
  };
  const runDue = (offsets) => {
    for (let i = 0; i < offsets.length; i++) {
      fight.tick += i === 0 ? offsets[0] : offsets[i] - offsets[i - 1];
      for (const entry of fight.events.filter((e) => e.tick === fight.tick)) entry.action();
    }
  };
  // Ranged form: the accurate hit lands but no plugin accepts the target, so the prime stays.
  fight.setForm("ranged");
  fight.shield = 75;
  fight.events.length = 0;
  prime();
  queuedSpecial(f, "dragon_warhammer", 10);
  assert.equal(player.getAttribute("arceuus:corruption"), 12, "unaccepted form keeps the prime");
  assert.equal(fight.shield, 75);
  // Shielded form: PendingHit spends the prime and the drains land 2/4/6 at +5/+10/+15
  // (the prime carries the Mark, which halves the interval).
  fight.setForm("shielded");
  fight.shield = 75;
  fight.events.length = 0;
  queuedSpecial(f, "dragon_warhammer", 10);
  assert.ok(!player.getAttribute("arceuus:corruption"), "PendingHit spent the prime");
  assert.ok(!player.getAttribute("arceuus:corruption-marked"));
  assert.equal(fight.shield, 75, "the hit itself drains nothing with Smite off");
  runDue([5, 10, 15]);
  assert.equal(fight.shield, 75 - 2 - 4 - 6, "greater corruption drains through the real hit");
  assert.ok(fight.achievements.drains.has("corruption spells"));
});

test("the unused special still comes before the shockwave, even far below 127 hitpoints", t => {
  const { fight, npc } = nativeFight(t);
  fight.startForm = "ranged"; // clouds first, so the second special is Homing spikes
  fight.specialsDone = 1;
  t.mock.method(fight.spikes, "playerTile", () => Common.data.boss.centre.slice());
  t.mock.method(fight, "underBoss", () => false);
  npc.setHitpoints(9);
  fight.turn();
  assert.equal(fight.specialsDone, 2, "the second special ran");
  assert.equal(fight.shockwaveStarted, false);
  fight.tick += 2;
  fight.turn();
  assert.equal(fight.shockwaveStarted, true, "then the shockwave");
});

test("after Lightning clouds lands, nothing else starts for six ticks", t => {
  const { fight } = nativeFight(t);
  fight.startForm = "ranged";
  fight.muspah.setHitpoints(600);
  const form = fight.form;
  fight.events.length = 0;
  fight.turn();
  assert.equal(fight.specialsDone, 1);
  const { clouds } = Common.data;
  const landing = fight.events.find((event) => event.tick === fight.tick + clouds.transformTicks + clouds.jumps);
  assert.ok(landing);
  fight.events.length = 0;
  fight.tick = landing.tick;
  landing.action();
  assert.equal(fight.form, form, "back in the form it left");
  t.mock.method(fight.spikes, "playerTile", () => Common.data.boss.centre.slice());
  t.mock.method(fight, "underBoss", () => false);
  fight.muspah.setHitpoints(400);
  fight.specialReadyTick = 0;
  fight.nextAttackTick = Infinity; // only the special's own wait is under test
  for (let i = 1; i < 6; i++) {
    fight.tick++;
    fight.turn();
    assert.equal(fight.specialsDone, 1, `still waiting ${i} ticks after landing`);
  }
  fight.tick++;
  fight.turn();
  assert.equal(fight.specialsDone, 2, "Homing spikes six ticks after landing");
});

test("the first form switch needs only the damage; later ones also four hits", t => {
  const { fight } = nativeFight(t);
  fight.form = "ranged";
  fight.switchDamage = Common.data.switch.rangedDamage;
  fight.switchHits = 1;
  assert.equal(fight.switchDue(), true);
  fight.switches = 1;
  assert.equal(fight.switchDue(), false);
  fight.switchHits = Common.data.switch.minHits;
  assert.equal(fight.switchDue(), true);
});

test("homing spikes sink one a tick and each comes back two ticks after its sink", t => {
  const { fight } = nativeFight(t);
  const spikes = fight.spikes;
  const tiles = [[2840, 4250], [2850, 4250], [2840, 4265], [2855, 4262]];
  for (const tile of tiles) spikes.spikes.set(`${tile[0]},${tile[1]}`, { tile, state: "up", object: null, rotation: 0 });
  t.mock.method(spikes, "playerTile", () => [2847, 4258]);
  t.mock.method(fight, "underBoss", () => false);
  t.mock.method(Math, "random", () => 0.999); // four of them
  const sunk = [], followed = [];
  t.mock.method(spikes, "sink", (tile) => {
    sunk.push(fight.tick);
    spikes.spikes.delete(`${tile[0]},${tile[1]}`);
  });
  t.mock.method(spikes, "follow", () => followed.push(fight.tick));
  fight.events.length = 0;
  const start = fight.tick;
  spikes.startHoming();
  for (let i = 0; i < 8; i++) {
    fight.tick++;
    const due = fight.events.filter((event) => event.tick <= fight.tick);
    fight.events = fight.events.filter((event) => event.tick > fight.tick);
    for (const event of due) event.action();
  }
  assert.deepEqual(sunk.map((tick) => tick - start), [1, 2, 3, 4]);
  assert.deepEqual(followed.map((tick) => tick - start), [3, 4, 5, 6]);
});

/** The fixture's session on the real map: lair tiles are world tiles. */
function realSpikes(t, fight) {
  const { Location } = nativeCore;
  fight.session.tile = ([x, y, z = 0]) => new Location(x, y, z);
  fight.session.lairTile = (location) => [location.getX(), location.getY(), location.getZ()];
  const placed = [];
  t.mock.method(fight.spikes, "place", (tile, locId) => {
    placed.push([key(tile), locId]);
    return null;
  });
  t.mock.method(Common, "onArena", () => true);
  const stand = (tile) => fight.spikes.spikes.set(key(tile), { tile, state: "up", object: null, rotation: 0 });
  return { placed, stand };
}

test("spikes block nothing: the player runs over one and the Muspah walks over it (recordings 1762, 3282)", t => {
  const { fight, npc, player } = nativeFight(t);
  const { Location, RegionManager } = nativeCore;
  const { stand } = realSpikes(t, fight);
  npc.setLocation(new Location(3232, 3218, 0)); // open ground east of Lumbridge, wide enough for it
  npc.setNeedsPlacement(false);
  const from = npc.getLocation().clone();
  const next = from.transform(1, 0);
  // A spike in the column it steps into (its footprint is 5x5 from its south-west tile), raised as a
  // wave raises one; and a homing spike coming back and stepping.
  const spikes = fight.spikes;
  t.mock.method(fight, "underBoss", () => false);
  const spike = [from.getX() + 5, from.getY() + 2];
  spikes.spikes.set(key(spike), { tile: spike, state: "warned", object: null, rotation: 0 });
  spikes.rise(spike);
  assert.equal(RegionManager.blocked(new Location(spike[0], spike[1], 0), null), false, "rising: no collision");
  spikes.stand(spike);
  const homing = [from.getX() + 7, from.getY() + 2];
  spikes.follow(homing);
  const follower = spikes.spikes.get(key(homing));
  const stepped = [homing[0], homing[1] + 1];
  spikes.moveFollower(follower, stepped, false);
  for (const tile of [homing, stepped]) {
    assert.equal(RegionManager.blocked(new Location(tile[0], tile[1], 0), null), false, `homing spike tile ${key(tile)}: no collision`);
  }
  const spikeTile = new Location(spike[0], spike[1], 0);
  assert.equal(RegionManager.blocked(spikeTile, null), false, "standing: no collision on its tile (none in the cache)");
  assert.equal(RegionManager.canMovestart(spikeTile.transform(-1, 0), spikeTile, 1, 1, player.getWalkClipArea()), true,
    "a run's first step goes over it");
  assert.equal(RegionManager.canMovestart(spikeTile, spikeTile.transform(1, 0), 1, 1, player.getWalkClipArea()), true,
    "and on past it");
  assert.ok(npc.getMovementQueue().canWalkTo(next), "the Muspah steps onto it");
  npc.getMovementQueue().walkStep(1, 0);
  npc.getMovementQueue().process();
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], [next.getX(), next.getY()], "it stepped onto the spike's column");
});

test("a player who ends a move on a spike is knocked off it the next tick, even straight after a throw", t => {
  const { fight, player, tasks } = nativeFight(t);
  const { stand } = realSpikes(t, fight);
  const { Location } = nativeCore;
  const spikes = fight.spikes;
  t.mock.method(fight, "underBoss", () => false);
  const knocked = [];
  const knock = spikes.knock;
  t.mock.method(spikes, "knock", function (tile) {
    knocked.push([fight.tick, key(tile)]);
    return knock.call(this, tile);
  });
  const here = () => [player.getLocation().getX(), player.getLocation().getY()];
  // One tick as the world runs it: the fight's tick task, then the throws submitted on earlier ticks.
  const tick = () => {
    const earlier = tasks.filter((task) => task.constructor.name === "ForceMovementTask" && task.isRunning());
    fight.tick++;
    spikes.process();
    for (const task of earlier) task.tick();
  };
  const first = here();
  stand(first);
  tick();
  assert.deepEqual(knocked, [[fight.tick, key(first)]], "landed on it (1762 tick 9445): knocked the tick after");
  const thrownAt = fight.tick;
  tick();
  assert.equal(knocked.length, 1, "not again while being thrown");
  assert.notDeepEqual(here(), first, "thrown off on the next tick");
  // Its own move that tick ends on another spike.
  const second = [here()[0] + 1, here()[1]];
  stand(second);
  player.setLocation(new Location(second[0], second[1], 0));
  tick();
  assert.deepEqual(knocked[1], [thrownAt + 2, key(second)], "the tick after landing again");
  tick();
  player.setLocation(new Location(first[0] + 5, first[1], 0));
  tick();
  spikes.spikes.set(key([first[0] + 6, first[1]]), { tile: [first[0] + 6, first[1]], state: "warned", object: null, rotation: 0 });
  player.setLocation(new Location(first[0] + 6, first[1], 0));
  tick();
  assert.equal(knocked.length, 2, "open ground and a spike only warned of are safe");
});

test("a player boxed in by spikes is knocked every third tick, not every tick", t => {
  const { fight, player } = nativeFight(t);
  const { stand } = realSpikes(t, fight);
  t.mock.method(fight, "underBoss", () => false);
  t.mock.method(fight.spikes, "knockTile", () => null);
  const knocked = [];
  const knock = fight.spikes.knock;
  t.mock.method(fight.spikes, "knock", function (tile) {
    knocked.push(fight.tick);
    return knock.call(this, tile);
  });
  stand([player.getLocation().getX(), player.getLocation().getY()]);
  const start = fight.tick;
  for (let i = 0; i < 7; i++) {
    fight.tick++;
    fight.spikes.process();
  }
  assert.deepEqual(knocked.map((tick) => tick - start), [1, 4, 7]);
});

test("a spike the Muspah walks onto hides two ticks after; it shows on the tick it walks off (1762: 8 of 8, 15 of 15)", t => {
  const { fight, npc } = nativeFight(t);
  const { placed, stand } = realSpikes(t, fight);
  const { locs } = Common.data;
  const at = npc.getLocation();
  const under = [at.getX() + 3, at.getY() + 1];
  stand(under);
  // It walked onto it last tick (the NPC phase); this tick task is the first to see it there.
  const stepped = fight.tick - 1;
  const tick = () => {
    fight.tick++;
    fight.spikes.process();
  };
  fight.spikes.process();
  assert.deepEqual(placed, [], "the tick after the step: still 46695");
  tick();
  assert.equal(fight.tick - stepped, 2);
  assert.deepEqual(placed, [[key(under), locs.spikeHidden]], "two ticks after the step: 46698");
  tick();
  assert.equal(placed.length, 1, "sent once, not every tick");
  // It walks off in this tick's NPC phase; the player's process, after it, shows the spike.
  npc.setLocation(at.transform(-10, 0));
  fight.spikes.uncoverLeft();
  assert.deepEqual(placed[1], [key(under), locs.spike], "back on the tick it walks off");
  tick();
  assert.equal(placed.length, 2);
});

test("a spike the Muspah jumps onto hides two ticks after; one it jumps off shows the tick after (1762: 14 of 15, 92 of 92)", t => {
  const { fight, npc } = nativeFight(t);
  const { placed, stand } = realSpikes(t, fight);
  const { locs } = Common.data;
  const at = npc.getLocation();
  const under = [at.getX() + 3, at.getY() + 1];
  stand(under);
  const tick = () => {
    fight.tick++;
    fight.spikes.process();
  };
  fight.jumpedTick = fight.tick; // moveMuspah, before the spikes' turn this tick
  fight.spikes.process();
  fight.spikes.uncoverLeft();
  tick();
  assert.deepEqual(placed, [], "a tick after the jump: still 46695");
  tick();
  assert.deepEqual(placed, [[key(under), locs.spikeHidden]], "two ticks after: 46698");
  npc.setLocation(at.transform(-10, 0));
  fight.tick++;
  fight.jumpedTick = fight.tick;
  fight.spikes.process();
  fight.spikes.uncoverLeft();
  assert.equal(placed.length, 1, "not on the jump's tick");
  tick();
  assert.deepEqual(placed[1], [key(under), locs.spike], "the tick after the jump");
});

test("a spike rising under the Muspah stands visible for a tick before it hides (1762: 47 of 47)", t => {
  const { fight, npc } = nativeFight(t);
  const { placed } = realSpikes(t, fight);
  const { locs } = Common.data;
  const at = npc.getLocation();
  const under = [at.getX() + 2, at.getY() + 2];
  const spikes = fight.spikes;
  spikes.spikes.set(key(under), { tile: under, state: "warned", object: null, rotation: 0 });
  spikes.rise(under);
  fight.tick++;
  spikes.stand(under);
  spikes.process();
  assert.deepEqual(placed.slice(1), [[key(under), locs.spike]], "46695 on its standing tick");
  fight.tick++;
  spikes.process();
  assert.deepEqual(placed.slice(2), [[key(under), locs.spikeHidden]], "46698 the tick after");
});

test("the player's process uncovers the spikes of that player's fight only while it runs", t => {
  const hooks = [];
  const api = { ...fakeApi, core: { ...fakeApi.core, CombatMethod: class {}, CombatType: { RANGED: 0 } },
    registerNpcCombatMethodProvider() {}, onNpcHitModify() {}, onNpcBeforeDeath() {},
    onPlayerProcess: (fn) => hooks.push(fn) };
  const Fight = require("../plugins/bosses/phantommuspah/Fight.PhantomMuspah");
  Fight.attachFight(api);
  const { fight, player } = nativeFight(t);
  const uncovered = [];
  t.mock.method(fight.spikes, "uncoverLeft", () => uncovered.push(fight.tick));
  const other = {};
  for (const hook of hooks) hook({ player: other });
  for (const hook of hooks) hook({ player });
  assert.equal(uncovered.length, 1, "its own player's process only");
  fight.stop();
  for (const hook of hooks) hook({ player });
  assert.equal(uncovered.length, 1, "nothing once the fight has stopped");
});

test("a fight only marked stopped (the Strange Creature's defeat) is let go by its tick task", t => {
  const Fight = require("../plugins/bosses/phantommuspah/Fight.PhantomMuspah");
  const { fight, player, tasks } = nativeFight(t);
  assert.equal(Fight.activeFight(player), fight);
  fight.stopped = true; // as Encounter.beforeDeath does, without stop() or finished()
  const task = tasks.find((entry) => entry.constructor.name !== "ForceMovementTask" && entry.isRunning());
  task.execute();
  assert.equal(Fight.activeFight(player), null);
  assert.equal(task.isRunning(), false);
});

test("a wave's spike rises under the Muspah; a knock-back never lands there", t => {
  const { fight, npc } = nativeFight(t);
  realSpikes(t, fight);
  const at = npc.getLocation();
  const under = [at.getX() + 2, at.getY() + 2];
  fight.spikes.spikes.set(key(under), { tile: under, state: "warned", object: null, rotation: 0 });
  fight.spikes.rise(under);
  assert.equal(fight.spikes.spikes.get(key(under))?.state, "rising", "captured: 63 rose under it in recordings 1762 and 3282");
  assert.equal(fight.spikes.open(under.map((v, i) => v + (i === 0 ? 1 : 0))), false, "not a knock-back's tile");
  assert.equal(fight.spikes.open([at.getX() + 1, at.getY() + 1], { underBoss: true }), true, "a wave's tile");
});

test("the shockwave hits and corrupts on its release tick", t => {
  const { fight, player } = nativeFight(t);
  const Hits = require("../plugins/bosses/phantommuspah/Hits.PhantomMuspah");
  const Corruption = require("../plugins/bosses/phantommuspah/Corruption.PhantomMuspah");
  const Shield = require("../plugins/bosses/phantommuspah/Shield.PhantomMuspah");
  const [cx, cy] = Common.data.boss.centre;
  t.mock.method(fight.spikes, "playerTile", () => [cx + 4, cy]);
  t.mock.method(fight, "moveMuspah", () => {});
  const damage = t.mock.method(Hits, "damage", () => 0);
  const corrupt = t.mock.method(Corruption, "corrupt", () => {});
  t.mock.method(Common, "tileGraphic", () => {});
  fight.events.length = 0;
  Shield.shockwave(fight);
  const wave = Common.data.shockwave;
  const releaseTick = fight.tick + wave.teleportTicks + wave.windupTicks + wave.releaseTicks;
  const release = fight.events.find((event) => event.tick === releaseTick);
  assert.ok(release);
  release.action();
  assert.equal(damage.mock.callCount(), 1);
  assert.equal(damage.mock.calls[0].arguments[0], player);
  assert.equal(corrupt.mock.callCount(), 1);
  assert.equal(corrupt.mock.calls[0].arguments[1], Common.data.corruption.shockwaveBase);
});

test("fight durations follow the precise timing setting", () => {
  assert.equal(Loot.formatTicks(58, false), "0:35");
  assert.equal(Loot.formatTicks(108, false), "1:05");
  assert.equal(Loot.formatTicks(108, true), "1:04.80");
});

test("the teleport special's jumps and its clouds' steps stay in view, as captured", (t) => {
  // Captures 1762 and 3282: every Muspah jump (the teleporting form's included) is a telejump,
  // every cloud step a teleport with the jump flag clear; none drops the NPC from view. A plain
  // moveTo removes it from the player's NPCs for the tick, so it flickers through the special.
  const { fight, npc, player } = nativeFight(t);
  const Clouds = require("../plugins/bosses/phantommuspah/Clouds.PhantomMuspah");
  const [cx, cy] = Common.data.boss.centre;
  fight.session.tile = ([x, y]) => new nativeCore.Location(3222 + x - cx, 3218 + y - cy, 0);
  const inView = (target) => {
    nativeCore.World.updateLocalNpcs(player, [target]);
    return player.getLocalNpcs().includes(target);
  };
  assert.ok(inView(npc), "in view before the special");
  fight.setForm("teleport");
  for (const tile of Common.data.clouds.loop) {
    npc.resetUpdating();
    npc.setNeedsPlacement(false);
    fight.moveMuspah(tile);
    assert.ok(npc.getLocation().equals(fight.session.tile(tile)), "it jumped");
    assert.ok(inView(npc), `still in view after the jump to ${tile}`);
    assert.equal(npc.isTelejumping(), true, "a telejump");
    assert.equal(npc.isTeleportingWithoutJump(), false, "with the jump flag set");
  }

  const cloud = new nativeCore.NPC(Common.data.npcs.cloud, fight.session.tile([cx, cy]));
  assert.equal(nativeCore.World.getNpcs().add(cloud), true);
  t.after(() => { if (cloud.isRegistered()) nativeCore.World.getNpcs().remove(cloud); });
  cloud.setNeedsPlacement(false);
  assert.ok(inView(cloud), "the cloud in view before its step");
  fight.session.lairTile = () => [cx - 10, cy - 10]; // the player is well away from it
  fight.clouds = [{ npc: cloud, tile: [cx, cy], dir: [1, 0], gone: false }];
  Clouds.process(fight);
  assert.ok(cloud.getLocation().equals(fight.session.tile([cx + 1, cy])), "the cloud stepped");
  assert.ok(inView(cloud), "the cloud stays in view on its step");
  assert.equal(cloud.isTeleportingWithoutJump(), true, "the step goes out with the jump flag clear");
  fight.clouds = [];
});

test("the kill's late HUD hide leaves a boss HUD the player opened meanwhile alone", t => {
  const { fight, player, tasks } = nativeFight(t);
  const log = [];
  const sender = new Proxy({}, { get: (_, name) => (...args) => { log.push([name, ...args]); return sender; } });
  t.mock.method(player, "getPacketSender", () => sender);
  const hud = new Map();
  require("../plugins/interface/BossHud.plugin").register({ core: nativeCore, onCustomEvent: (name, handler) => hud.set(name, handler), onPlayerLogout() {} });
  const emitted = [];
  t.mock.method(Common.api, "emitCustomEvent", (name, payload) => emitted.push([name, payload]));
  const { npcs, boss } = Common.data;
  hud.get("boss-hud:show")({ player, npcId: npcs.final, current: 0, maximum: boss.hitpoints });
  fight.hud = { npcId: npcs.final, current: 0, maximum: boss.hitpoints };
  fight.session.spawnMuspah = () => {};
  const before = tasks.length;
  fight.finished();
  hud.get("boss-hud:show")({ player, npcId: 16305, current: 755, maximum: 755 }); // another boss, inside the 4 ticks
  log.length = 0;
  for (const task of tasks.slice(before)) if (task.isRunning()) task.execute();
  const hides = emitted.filter(([name]) => name === "boss-hud:hide");
  assert.equal(hides.length, 1, "the delayed hide still fires");
  for (const [, payload] of hides) hud.get("boss-hud:hide")(payload);
  assert.equal(log.some(([, id]) => id === 2889), false, "no fade-out of the other boss's HUD");
  assert.equal(log.some(([name, id, value]) => name === "sendConfig" && id === 1683 && value === -1), false, "its npc is not cleared");
});
