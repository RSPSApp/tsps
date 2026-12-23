// Run after `yarn build`: node --test tests/entity-interface-handling.test.cjs
// #8945: a queued object interaction must not run after the player became busy or died on the way,
// and Death's Domain's portal holds the player busy while the teleport is in progress.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

let core;
let nextName = 0;
const previousBots = process.env.DISABLE_PLAYER_BOTS;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3125, 3630);
  core.RegionManager.loadMapFiles(3175, 5726);
  core.RegionManager.loadMapFiles(2437, 5166);
  core.RegionManager.loadMapFiles(2400, 5088);
  core.RegionManager.loadMapFiles(2412, 5118);
  PM.emitServerStartup({});
});

after(() => {
  try { PM.emitServerShutdown({}); } finally {
    if (previousBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
    else process.env.DISABLE_PLAYER_BOTS = previousBots;
  }
});

function actor(t, x, y, { hitpoints = 99 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`entity${++nextName}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevel(core.Skill.HITPOINTS, hitpoints, false);
  player.setLocation(new core.Location(x, y, 0));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  t.after(() => {
    try { player.getTrading().closeTrade(); } catch {}
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
    player.getCombat().reset?.();
    if (player.isRegistered()) core.World.getPlayers().removes(player);
  });
  return { player, connection };
}

function send(f, ...packets) {
  f.connection.dispatch(packets);
  f.connection.processTurnPackets();
}

function ticks(n = 1) {
  for (let i = 0; i < n; i++) core.World.process();
}

test("a trade opened while walking to Death's Domain cancels the queued portal interaction", (t) => {
  const alice = actor(t, 3134, 3629);
  const bob = actor(t, 3134, 3630);
  ticks(1);
  alice.player.needsPlacement = false;
  bob.player.needsPlacement = false;

  send(alice, { type: "player_option", index: bob.player.getIndex(), option: 2 });
  ticks(1);
  assert.equal(alice.player.getTrading().getState(), 1, "Alice's trade request is pending");

  const door = core.CacheDefinitions.getLocId("wildhub_death_entrance");
  send(alice, { type: "object_option", id: door, x: 3125, y: 3630, clickType: 1, action: "Enter" });
  ticks(1);
  assert.equal(alice.player.getMovementQueue().isMovings(), true, "Alice is walking to Death's Domain");

  // Bob accepts while Alice walks; the trade screen opens and makes Alice busy.
  send(bob, { type: "player_option", index: alice.player.getIndex(), option: 2 });
  // Player order is shuffled, so Alice may process before Bob and open the screen a tick later.
  for (let i = 0; i < 4 && alice.player.getTrading().getState() !== 2; i++) ticks(1);
  assert.equal(alice.player.getTrading().getState(), 2, "the trade screen opened on Alice");
  assert.equal(bob.player.getTrading().getState(), 2, "the trade screen opened on Bob");

  ticks(8);
  assert.equal(alice.player.getAttribute("deaths-office:inside"), undefined, "Alice did not enter Death's Office");
  assert.equal(alice.player.getDialogueManager().isActive(), false, "Death did not start a conversation");
  assert.equal(alice.player.getTrading().getState(), 2, "the trade stayed open");
  assert.equal(alice.player.getInterfaceId(), 335, "the trade screen is still open");
});

test("a trade request accepted during the Death's Domain portal is refused as busy", (t) => {
  const alice = actor(t, 3127, 3630);
  const bob = actor(t, 3128, 3630);
  ticks(1);
  alice.player.needsPlacement = false;
  bob.player.needsPlacement = false;

  send(alice, { type: "player_option", index: bob.player.getIndex(), option: 2 });
  ticks(1);
  assert.equal(alice.player.getTrading().getState(), 1, "Alice's trade request is pending");

  const door = core.CacheDefinitions.getLocId("wildhub_death_entrance");
  send(alice, { type: "object_option", id: door, x: 3125, y: 3630, clickType: 1, action: "Enter" });
  ticks(1);
  assert.equal(alice.player.isTeleportingReturn(), true, "Alice is held busy in the portal");

  send(bob, { type: "player_option", index: alice.player.getIndex(), option: 2 });
  assert.equal(bob.player.getTrading().getState(), 0, "Bob's accept did not open a trade");
  assert.equal(alice.player.getTrading().getState(), 1, "Alice's request stayed pending");

  ticks(8);
  assert.equal(alice.player.getAttribute("deaths-office:inside"), true, "Alice reached Death's Office");
  assert.equal(alice.player.getDialogueManager().isActive(), true, "Death greeted Alice normally");
});

test("a player killed during the Death's Domain portal is not moved into the office", (t) => {
  const alice = actor(t, 3126, 3630, { hitpoints: 10 });
  ticks(1);
  alice.player.needsPlacement = false;
  const npc = core.NPC.create(core.NpcIdentifiers.GOBLIN, new core.Location(3127, 3630, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => { if (npc.isRegistered()) core.World.getNpcs().removes(npc); });
  // The hit lands on the second tick of the portal hold, before the two-tick teleport runs.
  core.CombatFactory.addPendingHit(new core.PendingHit(npc, alice.player, core.CombatFactory.MELEE_COMBAT, {
    delay: 2, damage: 20, rollAccuracy: false,
  }));

  const door = core.CacheDefinitions.getLocId("wildhub_death_entrance");
  send(alice, { type: "object_option", id: door, x: 3125, y: 3630, clickType: 1, action: "Enter" });
  ticks(1);
  assert.equal(alice.player.getHitpoints(), 10, "the player is alive for the first tick of the portal hold");
  assert.equal(alice.player.isTeleportingReturn(), true, "the portal hold is in progress");

  ticks(1);
  assert.equal(alice.player.getHitpoints(), 0, "the hit killed the player during the portal hold");

  // The portal's two-tick callback runs while the player is dying.
  ticks(1);
  assert.equal(alice.player.isTeleportingReturn(), false, "the portal hold ended");
  assert.notEqual(alice.player.getAttribute("deaths-office:inside"), true, "the dying player did not enter Death's Office");
  assert.notEqual(alice.player.getPrivateArea()?.getName?.(), "Death's Office", "no Death's Office area was entered");
  assert.equal(alice.player.getLocation().getX(), 3126, "the dying player stayed where the hit landed");

  ticks(5);
  assert.equal(alice.player.getHitpoints(), 99, "the death finished and the player respawned");
  assert.notEqual(alice.player.getAttribute("deaths-office:inside"), true, "the player is not in Death's Office after respawn");
});

test("the Fight Cave exit clicked before a lethal hit lands leaves the death inside the cave", (t) => {
  const f = actor(t, 2437, 5167, { hitpoints: 10 });
  ticks(1);
  f.player.needsPlacement = false;

  send(f, { type: "object_option", id: 11833, x: 2437, y: 5166, clickType: 1, action: "Enter" });
  ticks(3);
  const group = f.player.getPacketSender().getChatboxGroupId();
  if (group >= 0) send(f, { type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 });
  ticks(1);
  assert.equal(f.player.getPrivateArea()?.getName?.(), "FightCaveArea", "the player is in the cave");

  // Stand in reach of the exit portal (2412,5118) and queue a lethal hit for the next tick.
  f.player.setLocation(new core.Location(2412, 5117, 0));
  f.player.needsPlacement = false;
  const npc = core.NPC.create(core.NpcIdentifiers.GOBLIN, new core.Location(2400, 5110, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => { if (npc.isRegistered()) core.World.getNpcs().removes(npc); });
  core.CombatFactory.addPendingHit(new core.PendingHit(npc, f.player, core.CombatFactory.MELEE_COMBAT, {
    delay: 1, damage: 20, rollAccuracy: false,
  }));

  send(f, { type: "object_option", id: 11834, x: 2412, y: 5118, clickType: 1, action: "Leave" });
  ticks(1);
  assert.equal(f.player.getHitpoints(), 0, "the queued hit killed the player");
  assert.equal(f.player.getPrivateArea()?.getName?.(), "FightCaveArea", "the player died inside the cave, not outside");
  assert.equal(f.player.getLocation().getX(), 2412, "the exit portal did not move the dying player out");

  ticks(6);
  assert.equal(f.player.getHitpoints(), 99, "the death finished and the player respawned");
  assert.equal(f.player.getLocation().getX(), 2438, "the cave's death moved the player to its exit");
  assert.equal(f.player.getLocation().getY(), 5168);
});
