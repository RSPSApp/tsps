// Run after `yarn build`: node --test tests/maggot-king.test.cjs
// Access, solo-instance setup and the cache-backed lair entrance/exit for the Maggot King.
const assert = require("node:assert/strict");
const { test, before, after, mock } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { readTemplateRegion, templateChunkKey } = require("../dist/game/collision/TemplateRegionData");
const { World } = require("../dist/game/World");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");
const { NPCRespawnTask } = require("../dist/game/task/impl/NPCRespawnTask");
const { MAX_STACK_AMOUNT } = require("../dist/game/model/container/StackType");
const { PluginManager } = require("../dist/plugins/PluginManager");
const MaggotKing = require("../plugins/bosses/MaggotKing.plugin");
const Common = require("../plugins/bosses/maggotking/Common.MaggotKing");
const Instance = require("../plugins/bosses/maggotking/Instance.MaggotKing");
const Rewards = require("../plugins/bosses/maggotking/Rewards.MaggotKing");
const Entrance = require("../plugins/bosses/maggotking/Entrance.MaggotKing");
const Resupply = require("../plugins/bosses/maggotking/Resupply.MaggotKing");
const Scoreboard = require("../plugins/bosses/maggotking/Scoreboard.MaggotKing");
const fs = require("node:fs");
const os = require("node:os");
/** The scoreboard's world figures: this file's kill would otherwise write the real records in data/saves. */
const SCOREBOARD_FILE = path.join(os.tmpdir(), `maggot-scoreboard-hybrid-${process.pid}.json`);

const core = PluginManager.getCoreApi();
const handlers = new Map();
const interactions = new Map();
const ground = [];
const rollRequests = [];
const beforeObjectHandlers = [];
const loginHandlers = [];
const logoutHandlers = [];
const disconnectHandlers = [];
const deathHandlers = [];
const shutdownHandlers = [];
const spawned = [];
const removed = [];
const persisted = [];

const firstClicks = new Map();
const api = {
  core,
  persistAttribute: (...args) => persisted.push(args),
  onObjectInteraction: (name, actions) => handlers.set(name, actions),
  onObjectFirstClick: (id, handler) => firstClicks.set(id, handler),
  onNpcInteraction: (name, actions) => interactions.set(name, actions),
  getItemOnGroundManager: () => ({ registerLocation: (...args) => ground.push(args) }),
  onBeforeObjectInteraction: handler => beforeObjectHandlers.push(handler),
  onPlayerLogin: handler => loginHandlers.push(handler),
  onNpcDeath: handler => deathHandlers.push(handler),
  onNpcDeathAnimation() {}, onObjectRoute() {}, onPlayerBeforeDeath() {},
  onPlayerLogout: handler => logoutHandlers.push(handler),
  onPlayerDisconnect: handler => disconnectHandlers.push(handler),
  onPlayerDeath() {}, onServerShutdown: handler => shutdownHandlers.push(handler), onCustomEvent() {}, onNpcAttackOption() {}, onItemAction() {},
  onAttackTiming() {}, onPlayerProcess() {}, onCombatAttackDistance() {}, onPlayerHitModify() {}, onCombatHitDamage() {}, onCombatHitResolved() {},
  registerCombatMethodResolver() {},
  emitCustomEvent(name, event) {
    if (name === "quest:is-complete" && event.key === Common.data.questKey) {
      event.complete = event.player.questComplete === true;
    }
    if (name === "npc-drops:roll-table") {
      rollRequests.push(event);
      if (event.drops.length === 0) event.drops.push({ itemId: core.ItemIdentifiers.MAGGOT_EGG, amount: 1 });
    }
  },
  spawnNpc(definition) {
    const npc = {
      definition,
      id: definition.id,
      index: spawned.length,
      location: new core.Location(definition.x, definition.y, definition.z),
      area: null,
      getId() { return this.id; },
      getLocation() { return this.location; },
      getSize() { return 5; },
      getIndex() { return this.index; },
      isPlayer() { return false; },
      isNpc() { return true; },
      isRegistered() { return false; },
      getAsNpc() { return this; },
      setArea(area) { this.area = area; },
      getArea() { return this.area; },
      getPrivateArea() { return this.area; },
      getOwner() { return definition.owner ?? null; },
      getDefinition() { return { getRespawn: () => 3 }; },
      setDying(value) { this.dying = value; },
      setNpcTransformationId(value) { this.transformationId = value; },
      performAnimation() {},
      setHealthBar(bar) { this.healthBar = bar; },
    };
    spawned.push(npc);
    return npc;
  },
  removeNpc(npc) { removed.push(npc); },
};

before(async () => {
  Scoreboard._useFile(SCOREBOARD_FILE);
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  // This legacy hybrid fixture tests setup/respawn only; native combat lives in maggot-king-combat.test.cjs.
  mock.method(require("../plugins/bosses/maggotking/Fight.MaggotKing").Fight.prototype, "start", () => {});
  MaggotKing.register(api);
});

function player(index, questComplete = false) {
  const attributes = new Map();
  const messages = [];
  let location = new core.Location(2677, 7851, 0);
  let area = null;
  const items = [];
  const sounds = [];
  const songs = [];
  const varbits = [];
  const instance = {
    index,
    questComplete,
    messages,
    getIndex: () => index,
    isPlayer: () => true,
    isRegistered: () => true,
    sounds, songs, varbits,
    getPacketSender: () => ({
      sendVarbit: (id, value) => varbits.push([id, value]), sendSubInterface() {}, closeSubInterface() {},
      sendSong: id => songs.push(id), sendSound: id => sounds.push(id),
    }),
    getAsPlayer() { return this; },
    performAnimation() {},
    getArea: () => area,
    setArea(value) { area = value; },
    getLocation: () => location,
    moveTo(value) { location = value; },
    getAttribute: key => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: value => messages.push(value),
    getPrivateArea: () => area,
    getInventory: () => ({
      contains: (id) => items.some((item) => item.id === id),
      getFreeSlots: () => 28 - items.length,
      getAddableAmount: (item) => {
        const held = items.filter((entry) => entry.id === item.getId()).reduce((sum, entry) => sum + entry.amount, 0);
        return Math.max(0, Math.min(item.getAmount(), MAX_STACK_AMOUNT - held));
      },
      adds: (id, amount) => {
        const held = items.find((entry) => entry.id === id);
        if (held) held.amount += amount;
        else items.push({ id, amount });
      },
      refreshItems() {},
    }),
    items,
  };
  return instance;
}

/** Runs the scheduled cutscene/respawn tasks (the fake server ticks the real TaskManager). */
/** The cutscene places the player three ticks after the click and the boss one tick later. */
const ENTRY_TICKS = 4;

function advance(ticks = 1) {
  for (let tick = 0; tick < ticks; tick++) TaskManager.process();
}

after(() => fs.rmSync(SCOREBOARD_FILE, { force: true }));

function sourceObjectsAt([x, y, z = 0]) {
  const regionId = RegionManager.regionIdForTile(x, y);
  const region = readTemplateRegion(regionId);
  assert.ok(region, `cache region ${regionId} exists`);
  const key = templateChunkKey(z, (x >> 3) & 7, (y >> 3) & 7);
  return region.chunks[key].filter(loc => loc.localX === (x & 63) && loc.localY === (y & 63));
}

test("the entrance, exit and exact options match the live cache", () => {
  const entranceId = core.ObjectIdentifiers.DARKWOOD_TREES_4;
  const entrance = sourceObjectsAt(Common.data.entrance).find(loc => loc.id === entranceId);
  assert.ok(entrance, "Darkwood trees are placed on the configured entrance tile");
  const entranceDefinition = ObjectDefinition.forId(entranceId);
  assert.equal(entranceDefinition.getName(), "Darkwood trees");
  assert.ok(entranceDefinition.getActions().includes("Enter"));

  // The lair's exit is the map's own Darkwood trees doorway at (2910, 8028), copied with the 8x8 chunks.
  const exitId = Entrance.EXIT_ID;
  const exit = readTemplateRegion(RegionManager.regionIdForTile(2910, 8028));
  const exitLocs = exit.chunks[templateChunkKey(0, (2910 >> 3) & 7, (8028 >> 3) & 7)]
    .filter(loc => loc.id === exitId && loc.localX === (2910 & 63) && loc.localY === (8028 & 63));
  assert.ok(exitLocs.length > 0, "the lair's own exit loc is in the copied region");
  const exitDefinition = ObjectDefinition.forId(exitId);
  assert.equal(exitDefinition.getName(), "Darkwood trees");
  assert.deepEqual(exitDefinition.getActions().filter(Boolean), ["Exit", "Quick-exit"]);
  assert.equal(exitDefinition.getSizeX(), 3);
  assert.equal(exitDefinition.getSizeY(), 3);
  assert.deepEqual(Common.data.sourceMin, [2880, 8000, 0]);
  assert.deepEqual(Common.data.instanceChunks, [8, 8]);
});

test("Blood Moon access opens a private solo lair and cleans it up on escape and logout", () => {
  assert.deepEqual(persisted, [["maggot-king:kills", 0], ["maggot-king:best-ticks", 0], ["maggot-king:deaths", 0], [Instance.INSTANCE_ATTRIBUTE, false, { boundToPlace: true }], [Instance.ENTERED_ATTRIBUTE, false], [Resupply.BUILT_ATTRIBUTE, 0]]);
  assert.deepEqual(beforeObjectHandlers.map(handler => handler.name), ["refuseStaleBuild"],
    "the hybrid API retains the required production before-object registration");
  const enter = handlers.get("Darkwood trees").Enter;
  const locked = player(1, false);
  assert.equal(enter({ player: locked, objectId: core.ObjectIdentifiers.DARKWOOD_TREES_4 }), true);
  assert.equal(Instance.sessionOf(locked), null);
  assert.match(locked.messages[0], /complete The Blood Moon Rises/);
  assert.equal(spawned.length, 0);

  const first = player(2, true);
  const second = player(3, true);
  assert.equal(enter({ player: first, objectId: core.ObjectIdentifiers.DARKWOOD_TREES_4 }), true);
  assert.equal(enter({ player: second, objectId: core.ObjectIdentifiers.DARKWOOD_TREES_4 }), true);
  const firstSession = Instance.sessionOf(first);
  const secondSession = Instance.sessionOf(second);
  assert.ok(firstSession && secondSession);
  // The cutscene places the player and the boss four ticks after the click (rebuild at three, the boss a tick later).
  advance(ENTRY_TICKS);
  assert.notEqual(firstSession.area, secondSession.area);
  assert.equal(first.getAttribute(Instance.INSTANCE_ATTRIBUTE), true);
  assert.equal(firstSession.area.isMulti(), true);
  assert.equal(first.getLocation().equals(firstSession.tile(Common.data.arrival)), true);
  assert.deepEqual(Common.data.arrival.slice(0, 2), [2911, 8033]);

  const boss = firstSession.boss;
  assert.equal(boss.getId(), core.NpcIdentifiers.MAGGOT_KING);
  assert.equal(boss.definition.owner, first);
  assert.equal(boss.definition.ownerOnly, true);
  assert.equal(boss.getLocation().equals(firstSession.tile(Common.data.bossSpawn)), true);
  assert.deepEqual(Common.data.bossSpawn.slice(0, 2), [2909, 8039]);
  assert.equal(firstSession.area.canAttack(first, boss), true);
  assert.equal(firstSession.area.canAttack(second, boss), false);
  assert.equal(firstSession.area.canAttack(first, secondSession.boss), false);
  assert.equal(firstSession.exit, undefined, "no dynamic escape prop is placed: the exit is the map's own loc");

  // The lair's own Darkwood trees loc (61049) is part of the copied map and takes Exit / Quick-exit.
  const exitLocs = sourceObjectsAt([2910, 8028]).filter(loc => loc.id === Entrance.EXIT_ID);
  assert.ok(exitLocs.length > 0);
  assert.equal(firstSession.area.contains(firstSession.tile(Common.data.arrival)), true);
  const [spawnX, spawnY, plane] = Common.data.bossSpawn;
  for (let x = spawnX; x < spawnX + 5; x++) {
    for (let y = spawnY; y < spawnY + 5; y++) {
      const clip = firstSession.area.getClip(firstSession.tile([x, y, plane]));
      assert.equal(clip & RegionManager.BLOCKED_MASK, 0, `Maggot King footprint tile ${x},${y} is clear`);
    }
  }

  const exitHandler = handlers.get("Darkwood trees").Exit;
  assert.equal(handlers.get("Darkwood trees")["Quick-exit"], exitHandler);
  assert.equal(exitHandler({ player: first, objectId: Entrance.EXIT_ID }), true);
  advance(2);
  assert.equal(first.getLocation().equals(Common.loc(Common.data.outside)), true);
  assert.equal(Instance.sessionOf(first), null);
  assert.equal(firstSession.area.isDestroyed(), true);
  assert.ok(removed.includes(boss));
  assert.equal(Instance.sessionOf(second), secondSession, "another player's lair stays active");

  secondSession.area.leave(second, true);
  assert.equal(second.getLocation().equals(Common.loc(Common.data.outside)), true);
  assert.equal(Instance.sessionOf(second), null);
  assert.equal(secondSession.area.isDestroyed(), true);

  const recovered = player(4, true);
  recovered.setAttribute(Instance.INSTANCE_ATTRIBUTE, true);
  recovered.moveTo(new core.Location(9000, 2000, 0));
  loginHandlers[0]({ player: recovered });
  assert.equal(recovered.getLocation().equals(Common.loc(Common.data.outside)), true);
  assert.equal(recovered.getAttribute(Instance.INSTANCE_ATTRIBUTE), null);
});

test("a logout or a dropped socket during the entry cutscene closes the session and its map copy", () => {
  const start = Instance.sessions.size;
  for (const [label, hook] of [["logout", logoutHandlers[0]], ["disconnect", disconnectHandlers[0]]]) {
    const owner = player(30, true);
    assert.equal(handlers.get("Darkwood trees").Enter({ player: owner, objectId: core.ObjectIdentifiers.DARKWOOD_TREES_4 }), true);
    const session = Instance.sessionOf(owner);
    assert.ok(session, `${label}: the click opens a session`);
    // The rebuild, and with it the area the player would stand in, is at t+3: before it there is no area to leave,
    // so the area's own postLeave never runs and the session would keep its 8x8-chunk map copy for good.
    owner.isRegistered = () => false;
    hook({ player: owner, username: `maggot${label}`, source: label });
    assert.equal(Instance.sessionOf(owner), null, `${label}: the session is gone from the map`);
    assert.equal(session.ended, true, `${label}: the session ended`);
    assert.equal(session.area.isDestroyed(), true, `${label}: the copied map is destroyed`);
    advance(ENTRY_TICKS);
    assert.equal(session.boss, null, `${label}: no boss spawns for a player who has gone`);
    assert.equal(Instance.sessions.size, start, `${label}: nothing is left behind`);
  }
});

test("the entry and exit hold the area music a tick, the boss has the wide bar", () => {
  const hold = "music:hold";
  const owner = player(20, true);
  assert.equal(Instance.enter(owner), true);
  advance(2);
  assert.notEqual(owner.getAttribute(hold), true, "nothing held before the rebuild");
  advance(1);
  assert.equal(owner.getAttribute(hold), true, "the rebuild tick: the lair's song waits (live sends it at rebuild+1)");
  assert.deepEqual(owner.songs, []);
  advance(1);
  assert.equal(owner.getAttribute(hold), false, "released on the boss's tick, the engine sends the song with it");
  assert.deepEqual(owner.songs, [Instance.MUSIC_TRACK], "one explicit send beside the engine's: two on that tick, as live");
  const session = Instance.sessionOf(owner);
  assert.deepEqual(session.boss.healthBar, { id: 20, width: 120 }, "headbar 20, 120 wide (live: 1,207 of 1,207)");

  assert.equal(handlers.get("Darkwood trees").Exit({ player: owner, objectId: Entrance.EXIT_ID }), true);
  advance(1);
  assert.equal(owner.getAttribute(hold), false);
  advance(1);
  assert.equal(owner.getAttribute(hold), true, "moved outside: the surface song waits a tick");
  advance(1);
  assert.equal(owner.getAttribute(hold), false);
});

test("the first entry in the lair unlocks the entrance board's Read, once", () => {
  const owner = player(21, true);
  const flag = Common.SCOREBOARD_READ_VARBIT;
  const sent = () => owner.varbits.filter(([id]) => id === flag);
  assert.equal(Instance.enter(owner), true);
  advance(2);
  assert.deepEqual(sent(), [], "nothing before the rebuild");
  advance(1);
  assert.deepEqual(sent(), [[flag, 1]], "on the rebuild tick, where the player stands in the lair (cache 243 blanks the op while 0)");
  assert.equal(owner.getAttribute(Instance.ENTERED_ATTRIBUTE), true, "remembered for the next login");

  assert.equal(handlers.get("Darkwood trees").Exit({ player: owner, objectId: Entrance.EXIT_ID }), true);
  advance(8);
  assert.equal(Instance.sessionOf(owner), null, "back outside");
  assert.equal(Instance.enter(owner), true);
  advance(ENTRY_TICKS);
  assert.deepEqual(sent(), [[flag, 1]], "one send, the first time only: live sends nothing after it");

  owner.varbits.length = 0;
  for (const hook of loginHandlers) hook({ player: owner, username: "maggot21", source: "scoreboard" });
  assert.deepEqual(sent(), [[flag, 1]], "a client's varbits start empty: login sends it again");
});

test("a killed Maggot King leaves a corpse, respawns after it is used, and closing the session cancels the next respawn", t => {
  const submitted = [];
  const submit = TaskManager.submit.bind(TaskManager);
  t.mock.method(TaskManager, "submit", task => {
    submitted.push(task);
    return submit(task);
  });
  const owner = player(5, true);
  const firstSpawnIndex = spawned.length;
  assert.equal(Instance.enter(owner), true);
  advance(ENTRY_TICKS);
  const session = Instance.sessionOf(owner);
  const firstBoss = session.boss;
  const area = session.area;
  const corpseHandler = interactions.get("Maggot King Corpse");

  deathHandlers.find(handler => handler === Instance.onBossDeath)({ npc: firstBoss, killer: owner });
  assert.equal(session.boss, null);
  assert.equal(firstBoss.__skipDefaultRespawn, true);
  assert.ok(session.corpse, "the corpse waits for Open-stomach or Take-eggs");
  assert.equal(session.corpse.getId(), core.NpcIdentifiers.MAGGOT_KING_CORPSE);
  assert.equal(session.corpse.definition.owner, owner);
  assert.equal(session.corpse.definition.ownerOnly, true);
  assert.ok(!session.respawnTask, "the boss does not respawn while the corpse is waiting");
  new NPCDeathTask(firstBoss).remove();
  const removeQueue = World.getRemoveNPCQueue();
  const firstRemoveIndex = removeQueue.indexOf(firstBoss);
  assert.notEqual(firstRemoveIndex, -1, "the native death removal queues the old boss");
  removeQueue.splice(firstRemoveIndex, 1);
  assert.equal(submitted.some(task => task instanceof NPCRespawnTask), false, "the engine default respawn remains suppressed");

  advance(2);
  assert.equal(session.boss, null, "the lair stays empty until the corpse is used");
  assert.equal(corpseHandler["Take-eggs"]({ player: owner, npc: session.corpse }), true);
  advance(Rewards.LOOT_DELAY_TICKS - 1);
  assert.equal(owner.items.length, 0, "the loot is not there a tick early (live: two ticks after the animation)");
  assert.deepEqual(owner.sounds, [], "nor its sound");
  advance(1);
  assert.equal(Rewards.LOOT_DELAY_TICKS, 2);
  assert.deepEqual(owner.sounds, [Rewards.LOOT_SOUND], "araxxor_death_loot_player_01 (9485) plays once, on the loot tick");
  assert.equal(Rewards.LOOT_SOUND, 9485);
  assert.equal(owner.items.some((item) => item.id === core.ItemIdentifiers.MAGGOT_EGG), true, "take-eggs gives its roll");
  assert.ok(session.corpse, "the claimed corpse plays its animation for four ticks");
  assert.ok(!session.respawnTask, "the respawn starts when the corpse is removed");
  advance(4 - Rewards.LOOT_DELAY_TICKS);
  assert.equal(session.corpse, null);
  assert.equal(session.respawnTask.getDelay(), 6);

  advance(5);
  assert.equal(session.boss, null, "the respawn delay is still running");
  advance(1);
  const replacement = session.boss;
  assert.notEqual(replacement, firstBoss);
  assert.equal(replacement.getArea(), area);
  assert.equal(replacement.getLocation().equals(session.tile(Common.data.bossSpawn)), true);
  assert.equal(replacement.definition.owner, owner);
  assert.equal(replacement.definition.ownerOnly, true);
  assert.equal(replacement.__skipDefaultRespawn, true);
  assert.equal(area.entities.includes(replacement), true);

  deathHandlers.find(handler => handler === Instance.onBossDeath)({ npc: replacement, killer: owner });
  assert.equal(session.boss, null);
  new NPCDeathTask(replacement).remove();
  const replacementRemoveIndex = removeQueue.indexOf(replacement);
  assert.notEqual(replacementRemoveIndex, -1, "the native death removal queues the replacement");
  removeQueue.splice(replacementRemoveIndex, 1);
  const spawnCountBeforeClose = spawned.length;
  assert.ok(session.corpse, "the replacement leaves its own corpse");
  const waitingCorpse = session.corpse;
  assert.ok(!session.respawnTask);

  area.leave(owner, false);
  assert.equal(session.ended, true);
  assert.equal(removed.includes(waitingCorpse), true, "leaving removes the waiting corpse");
  for (let tick = 0; tick < 8; tick++) TaskManager.process();
  assert.equal(spawned.length, spawnCountBeforeClose, "a closed instance does not receive a queued boss");
  assert.equal(area.isDestroyed(), true);
});

test("Camping callback negatives preserve death cleanup for wrong and missing killers", t => {
  const awards = [];
  const emit = api.emitCustomEvent.bind(api);
  t.mock.method(api, "emitCustomEvent", (name, event) => {
    if (name === "combat-achievements:complete") awards.push(event);
    return emit(name, event);
  });
  for (const [index, mode] of [[6, "wrong"], [7, "missing"]]) {
    const owner = player(index, true);
    assert.equal(Instance.enter(owner), true);
    advance(ENTRY_TICKS);
    const session = Instance.sessionOf(owner), boss = session.boss, fight = session.fight;
    try {
      session.campingKills = 11; // supplied boundary; these are callback-only robustness negatives
      const impostor = { __maggotKingSession: session };
      Instance.onBossDeath({ npc: impostor, killer: owner });
      assert.equal(session.boss, boss, "foreign/stale/larva-like identity cannot retire the current boss");
      assert.equal(session.campingKills, 11);
      const event = mode === "missing" ? { npc: boss } : { npc: boss, killer: player(8, true) };
      // NPCDeathTask emits only when killer!=null: missing-killer cleanup is NOT native-path proof.
      Instance.onBossDeath(event);
      assert.equal(fight.stopped, true);
      assert.equal(session.fight, null);
      assert.equal(session.boss, null);
      assert.equal(boss.__maggotKingSession, null);
      assert.equal(boss.__skipDefaultRespawn, true);
      assert.ok(session.corpse, "the corpse is left waiting");
      assert.ok(!session.respawnTask, "no respawn is scheduled before the corpse is used");
      assert.equal(session.campingKills, 11, `${mode} killer does not count`);
      Instance.onBossDeath({ npc: boss, killer: owner });
      assert.equal(session.campingKills, 11, "consumed callback cannot count later");
      assert.deepEqual(awards, []);
    } finally { session.area.leave(owner, false); }
  }
});

test("the corpse chooses one table once and then starts the respawn", () => {
  const owner = player(11, true);
  assert.equal(Instance.enter(owner), true);
  advance(ENTRY_TICKS);
  const session = Instance.sessionOf(owner);
  const boss = session.boss;
  const corpseHandler = interactions.get("Maggot King Corpse");
  Instance.onBossDeath({ npc: boss, killer: owner });
  const corpse = session.corpse;
  assert.ok(corpse);
  const before = rollRequests.length;
  assert.equal(corpseHandler["Open-stomach"]({ player: owner, npc: corpse }), true);
  assert.equal(rollRequests[before].npcId, core.NpcIdentifiers.MAGGOT_KING_CORPSE, "Open-stomach rolls the corpse's open-stomach table");
  assert.equal(rollRequests[before].boss, true, "the corpse's uniques take the boss multiplier");
  assert.equal(corpseHandler["Take-eggs"]({ player: owner, npc: corpse }), false, "the same corpse cannot be used twice");
  assert.ok(session.corpse, "the claimed corpse stays for its animation");
  advance(4);
  assert.equal(session.corpse, null);
  assert.equal(session.respawnTask.getDelay(), 6);
  session.area.leave(owner, false);
});

test("Take-eggs rolls the take-eggs table and an empty roll says the eggs pop", () => {
  const owner = player(12, true);
  assert.equal(Instance.enter(owner), true);
  advance(ENTRY_TICKS);
  const session = Instance.sessionOf(owner);
  Instance.onBossDeath({ npc: session.boss, killer: owner });
  const corpse = session.corpse;
  const corpseHandler = interactions.get("Maggot King Corpse");
  const before = rollRequests.length;
  const emit = api.emitCustomEvent;
  api.emitCustomEvent = (name, event) => {
    if (name === "npc-drops:roll-table") {
      rollRequests.push(event);
      return; // the empty take-eggs outcome
    }
    return emit(name, event);
  };
  try {
    assert.equal(corpseHandler["Take-eggs"]({ player: owner, npc: corpse }), true);
    advance(Rewards.LOOT_DELAY_TICKS);
    assert.equal(rollRequests[before].npcId, core.NpcIdentifiers.MAGGOT_KING, "Take-eggs rolls the boss's take-eggs table");
    assert.equal(owner.messages.at(-1), "The eggs pop as you try to take them.");
  } finally {
    api.emitCustomEvent = emit;
    session.area.leave(owner, false);
  }
});

test("the scoreboard answers Read on its own loc only: another boss's board named Scoreboard is left to its own hook", () => {
  const owner = player(31, true);
  const interfaces = [];
  const sender = owner.getPacketSender();
  owner.getPacketSender = () => ({ ...sender, sendInterface: id => interfaces.push(id), sendInterfaceScript() {}, sendString() {} });
  const read = handlers.get("Scoreboard").Read;
  const mine = core.CacheDefinitions.getLocId(Scoreboard.SCOREBOARD_LOC);
  const nightmare = core.CacheDefinitions.getLocId("nightmare_scoreboard");
  assert.ok(nightmare > 0 && nightmare !== mine, "the Nightmare's board has the same name and its own loc");
  assert.equal(read({ player: owner, objectId: nightmare }), false, "not handled: its own hook follows");
  assert.deepEqual(interfaces, []);
  assert.equal(read({ player: owner, objectId: mine }), true);
  assert.deepEqual(interfaces, [core.CacheDefinitions.getInterfaceId(Scoreboard.INTERFACE_NAME)]);
});

test("the busy varbit runs from the tick after the corpse click to the loot tick, and a logout or shutdown between them still delivers the harvest once", () => {
  const eggs = player => player.items.filter(item => item.id === core.ItemIdentifiers.MAGGOT_EGG).length;
  const claimed = () => {
    const owner = player(30, true);
    assert.equal(Instance.enter(owner), true);
    advance(ENTRY_TICKS);
    const session = Instance.sessionOf(owner);
    deathHandlers.find(handler => handler === Instance.onBossDeath)({ npc: session.boss, killer: owner });
    const rollsBefore = rollRequests.length;
    assert.equal(interactions.get("Maggot King Corpse")["Take-eggs"]({ player: owner, npc: session.corpse }), true);
    owner.varbits.length = 0;
    return { owner, session, rollsBefore };
  };
  const busy = owner => owner.varbits.filter(([id]) => id === Common.BUSY_VARBIT);

  // On time: busy on a tick after the click, off with the loot.
  let { owner, session } = claimed();
  advance(1);
  assert.deepEqual(busy(owner), [[Common.BUSY_VARBIT, 1]]);
  assert.equal(eggs(owner), 0);
  advance(1);
  assert.deepEqual(busy(owner), [[Common.BUSY_VARBIT, 1], [Common.BUSY_VARBIT, 0]]);
  assert.equal(eggs(owner), 1);
  session.area.leave(owner, false);

  // A Logout click on the click's tick, in the server's own order (Player.onLogout): the area's leave first, which closes
  // the session, then the logout hooks, then the save. The harvest is in the pack by the save, and only once.
  ({ owner, session } = claimed());
  assert.equal(typeof session.pendingLoot, "function");
  session.area.postLeave(owner, true);
  assert.equal(Instance.sessionOf(owner), null, "the area's leave has closed the session");
  logoutHandlers[0]({ player: owner });
  assert.equal(eggs(owner), 1, "the harvest reaches the pack before the character is saved");
  assert.equal(session.pendingLoot, null);
  advance(4);
  assert.equal(eggs(owner), 1, "the scheduled delivery does not give it twice");

  // A dropped socket: the disconnect hook runs with the session still open.
  ({ owner, session } = claimed());
  disconnectHandlers[0]({ player: owner });
  assert.equal(eggs(owner), 1, "a dropped socket delivers it too");
  advance(4);
  assert.equal(eggs(owner), 1);

  // A shutdown between the click and the loot tick.
  ({ owner, session } = claimed());
  advance(1);
  shutdownHandlers.forEach(handler => handler());
  assert.equal(eggs(owner), 1, "shutdown delivers it too");
  advance(4);
  assert.equal(eggs(owner), 1);
});

test("a full stack receives only the room left and sends the excess to the floor", () => {
  const owner = player(14, true);
  const noteId = core.ItemDefinition.forId(core.ItemIdentifiers.UNCUT_RUBY).getNoteId();
  assert.ok(noteId > 0, "uncut ruby has a noted form");
  owner.items.push({ id: noteId, amount: MAX_STACK_AMOUNT - 2 });
  const before = ground.length;
  owner.getLocation = () => new core.Location(2677, 7851, 0);
  Rewards._test.give(owner, [{ itemId: core.ItemIdentifiers.UNCUT_RUBY, amount: 11, noted: true }]);
  assert.equal(owner.items.find((item) => item.id === noteId).amount, MAX_STACK_AMOUNT, "the stack stops at the cap");
  const [, placed] = ground[before];
  assert.equal(placed.getId(), noteId);
  assert.equal(placed.getAmount(), 9, "the nine that did not fit land at the player's feet");
  assert.deepEqual([ground[before][2].getX(), ground[before][2].getY()], [2677, 7851], "on the player's tile, not the corpse's");
});

test("Camping completion failure occurs after authoritative death retirement and scheduled respawn", t => {
  const owner = player(9, true);
  assert.equal(Instance.enter(owner), true);
  advance(ENTRY_TICKS);
  const session = Instance.sessionOf(owner), boss = session.boss, fight = session.fight;
  session.campingKills = 11; // supplied callback-only final-kill checkpoint
  const failure = new Error("injected Camping completion failure");
  const emit = api.emitCustomEvent.bind(api);
  t.mock.method(api, "emitCustomEvent", (name, event) => {
    if (name === "combat-achievements:complete" && event.task === "Camping the King") throw failure;
    return emit(name, event);
  });
  try {
    assert.throws(() => Instance.onBossDeath({ npc: boss, killer: owner }), error => error === failure);
    assert.equal(fight.stopped, true);
    assert.equal(session.fight, null);
    assert.equal(session.boss, null);
    assert.equal(boss.__maggotKingSession, null);
    assert.equal(boss.__skipDefaultRespawn, true);
    assert.ok(session.corpse, "the corpse is left waiting");
    assert.ok(!session.respawnTask, "no respawn is scheduled before the corpse is used");
    assert.equal(session.campingKills, 12, "accepted kill is committed before optional notification");
    Instance.onBossDeath({ npc: boss, killer: owner });
    assert.equal(session.campingKills, 12, "duplicate callback cannot replay failed notification");
  } finally { session.area.leave(owner, false); }
});

test("Camping shutdown callback retires the run instead of saving it for a new entry", () => {
  const owner = player(10, true);
  assert.equal(Instance.enter(owner), true);
  advance(ENTRY_TICKS);
  const session = Instance.sessionOf(owner);
  try {
    session.campingKills = 11; // supplied callback-only shutdown checkpoint
    for (const handler of shutdownHandlers) handler();
    assert.equal(session.ended, true);
    assert.equal(session.area.isDestroyed(), true);
    assert.equal(Instance.sessionOf(owner), null);
    assert.equal(Instance.enter(owner), true);
    assert.equal(Instance.sessionOf(owner).campingKills, 0);
    assert.deepEqual(persisted, [["maggot-king:kills", 0], ["maggot-king:best-ticks", 0], ["maggot-king:deaths", 0], [Instance.INSTANCE_ATTRIBUTE, false, { boundToPlace: true }], [Instance.ENTERED_ATTRIBUTE, false], [Resupply.BUILT_ATTRIBUTE, 0]],
      "no persisted Camping counter or login catch-up");
  } finally { Instance.sessionOf(owner)?.area.leave(owner, false); }
});

test("closing a session hides the boss health bar at once after a death or a teleport out", () => {
  const events = [];
  const emit = api.emitCustomEvent;
  api.emitCustomEvent = (name, event) => {
    if (name.startsWith("boss-hud:")) events.push([name, event]);
    return emit(name, event);
  };
  const hidesOf = (owner) => events.filter(([name, event]) => name === "boss-hud:hide" && event.player === owner);
  try {
    // A teleport out or a death closes the session while the bar is still up.
    const leaving = player(40, true);
    assert.equal(Instance.enter(leaving), true);
    advance(ENTRY_TICKS);
    const leavingSession = Instance.sessionOf(leaving);
    leavingSession.area.leave(leaving, false);
    assert.equal(leavingSession.ended, true);
    assert.deepEqual(hidesOf(leaving).map(([, event]) => [event.fade, event.afterTicks]), [[false, 0]], "cleared at once");

    // Killed, then out before the four-tick death fade has run.
    const killed = player(41, true);
    assert.equal(Instance.enter(killed), true);
    advance(ENTRY_TICKS);
    const killedSession = Instance.sessionOf(killed);
    Instance.onBossDeath({ npc: killedSession.boss, killer: killed });
    killedSession.area.leave(killed, false);
    advance(8);
    assert.deepEqual(hidesOf(killed).map(([, event]) => [event.fade, event.afterTicks]), [[false, 0]], "one hide, not the cancelled fade");
  } finally {
    api.emitCustomEvent = emit;
  }
});
