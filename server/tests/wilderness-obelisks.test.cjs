// Run after `yarn build`: node --test tests/wilderness-obelisks.test.cjs
//
// The Wilderness obelisks against rsprox recording 3886 (Set Destination, Teleport to
// Destination) and the OSRS Wiki (Wilderness_Obelisk): the menu, the saved choice, the recorded
// tick sequence, the pad, Tele Block, the first activator's rule and the diary gate.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, beforeEach } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { World } = require("../dist/game/World");
const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const Obelisks = require("../plugins/areas/WildernessObelisks.plugin");
const T = Obelisks._test;

let core, players, locs, rewardClaimed, handlers;

before(async () => {
  const { CachePipeline } = require("../dist/game/cache/CachePipeline");
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  World.getPlayers = () => players;
  ObjectManager.register = (object) => locs.push(`${object.getId()}@${object.getLocation().getX()},${object.getLocation().getY()}`);
  ObjectManager.deregister = () => {};
  MapObjects.get = () => null;
  handlers = {};
  Obelisks.register({
    core,
    getTaskManager: () => core.TaskManager,
    persistAttribute() {},
    onObjectInteraction: (name, options) => { handlers[name] = options; },
    onInterfaceActionClick() {},
    onCustomEvent() {},
    onPlayerLogin() {}, onPlayerLogout() {},
    onServerShutdown() {},
    emitCustomEvent: (name, request) => {
      if (name === "diary:is-reward-claimed" && request.diary === "wilderness" && request.tier === "hard") request.claimed = rewardClaimed;
    },
  });
});

beforeEach(() => {
  players = [];
  locs = [];
  rewardClaimed = true;
  T.active.clear();
});

function fakePlayer(at, { teleblocked = false } = {}) {
  let tile = new core.Location(at[0], at[1], 0);
  const player = {
    attributes: {}, log: [], interfaceId: -1, generation: 0, busy: 0, writes: 0,
    performAnimation: (seq) => { player.generation++; player.log.push("seq " + seq.getId()); },
    getAnimationGeneration: () => player.generation,
    getLocation: () => tile,
    moveTo: (to) => { tile = to; player.log.push(`move ${to.getX()},${to.getY()}`); },
    isRegistered: () => true,
    getAttribute: (k) => player.attributes[k],
    setAttribute: (k, v) => { player.attributes[k] = v; },
    sendMessage: (m) => player.log.push(`message ${m}`),
    setInterfaceId: (id) => { player.interfaceId = id; },
    getInterfaceId: () => player.interfaceId,
    getCombat: () => ({ getTeleblockTimer: () => ({ finished: () => !teleblocked, secondsRemaining: () => (teleblocked ? 100 : 0) }) }),
    getPacketSender: () => ({
      getBusyWrites: () => player.writes,
      getVarbit: () => player.busy,
      sendSound: (id, volume, delay) => player.log.push(`synth ${id} delay ${delay}`),
      sendAreaSound: (id, x, y, z, loops, delay, radius) => player.log.push(`area ${id} ${x},${y} r${radius}`),
      sendGraphic: (graphic, location) => player.log.push(`anim ${graphic.getId()} h${graphic.getHeight()} ${location.getX()},${location.getY()}`),
      sendClientScript: (id, ...args) => player.log.push(`script ${id} ${JSON.stringify(args)}`),
      sendVarbit: (id, value) => {
        if (id === 12393) { player.writes++; player.busy = value; }
        player.log.push("varbit " + id + "=" + value);
      },
      sendInterfaceScript() {}, sendSubInterface: (uid, id) => player.log.push(`open ${id}`), closeSubInterface() {}, sendInterfaceFlagsRange() {},
      sendTypedMessage: (type, m) => player.log.push(`${type === core.ChatType.SPAM ? "spam" : "message"} ${m}`),
    }),
  };
  players.push(player);
  return player;
}

function tick(n) {
  for (let i = 0; i < n; i++) core.TaskManager.process();
}

const LEVEL_13 = 14829;
const choiceVarbit = () => core.CacheDefinitions.getVarbitId("wilderness_portal_choice");

test("Set Destination opens the recorded menu; the choice is wilderness_portal_choice and saved", () => {
  const player = fakePlayer([3156, 3620]);
  handlers.Obelisk["Set Destination"]({ player, objectId: LEVEL_13 });
  assert.ok(player.log.includes("open 187"));
  assert.ok(player.log.includes(`script 217 ${JSON.stringify(["Select Obelisk destination",
    "Level 13 Wilderness|Level 19 Wilderness|Level 27 Wilderness|Level 35 Wilderness|Level 44 Wilderness|Level 50 Wilderness", 1])}`));
  const event = { player, groupId: 187, childId: 3, action: 5, handled: false };
  T.chooseDestination(event);
  assert.equal(event.handled, true);
  assert.ok(player.log.includes(`varbit ${choiceVarbit()}=6`), "recorded: sub 5 -> 6");
  assert.equal(player.attributes["wilderness-obelisks:destination"], 6);
});

test("Teleport to Destination plays the recorded sequence and lands on the chosen pad", () => {
  const player = fakePlayer([3156, 3620]);
  player.attributes["wilderness-obelisks:destination"] = 6;
  handlers.Obelisk["Teleport to Destination"]({ player, objectId: LEVEL_13 });
  assert.deepEqual(locs, ["14825@3154,3618", "14825@3158,3618", "14825@3154,3622", "14825@3158,3622"]);
  assert.deepEqual(player.log.filter((line) => line.startsWith("synth")), Array(4).fill("synth 204 delay 10"));
  player.log.length = 0;
  locs.length = 0;
  tick(7);
  assert.deepEqual(player.log, [], "3930 and 3931 have no smoke or area sound before the portal");
  tick(3);
  assert.deepEqual(locs, ["14829@3154,3618", "14829@3158,3618", "14829@3154,3622", "14829@3158,3622"], "the stones back at 10");
  tick(1);
  assert.equal(player.log.filter((line) => line.startsWith("anim 661 h92")).length, 9, "the portal on the nine pad tiles at 11");
  tick(1);
  assert.equal(player.log.some((line) => line.startsWith("move")), false);
  tick(1);
  // rsprox 236/03931.txt:45746: spam.
  assert.ok(player.log.includes("spam Ancient magic teleports you to a place within the wilderness!"));
  const at = player.getLocation();
  assert.ok(at.getX() >= 3306 && at.getX() <= 3308 && at.getY() >= 3915 && at.getY() <= 3917, "on level 50's pad");
});

test("everyone on the pad goes; a Tele Blocked player stays and is told; someone beside the pad stays", () => {
  const activator = fakePlayer([3155, 3619]);
  const rider = fakePlayer([3157, 3621]);
  const blocked = fakePlayer([3156, 3620], { teleblocked: true });
  const beside = fakePlayer([3154, 3620]);
  const dead = fakePlayer([3156, 3621]);
  dead.getHitpoints = () => 0;
  T.activate(activator, 0, 1, false);
  tick(13);
  for (const traveller of [activator, rider]) {
    assert.ok(traveller.log.includes("spam Ancient magic teleports you somewhere in the Wilderness!"));
    assert.ok(traveller.getLocation().getY() > 3660, "at level 19");
  }
  assert.ok(blocked.log.includes("message A teleport block has been cast on you. It should wear off in 1 minute, 40 seconds."));
  assert.equal(blocked.getLocation().getY(), 3620);
  assert.equal(beside.getLocation().getX(), 3154);
  assert.equal(dead.getLocation().getY(), 3621, "a player dying on the pad stays");
});

test("while it's going, another click changes nothing: the first activator's rules", () => {
  const first = fakePlayer([3156, 3620]);
  const second = fakePlayer([3156, 3621]);
  second.attributes["wilderness-obelisks:destination"] = 6;
  assert.equal(T.activate(first, 0, 1, false), true);
  handlers.Obelisk["Teleport to Destination"]({ player: second, objectId: LEVEL_13 });
  tick(13);
  assert.ok(second.getLocation().getY() > 3660 && second.getLocation().getY() < 3700, "level 19, the first player's");
});

test("Activate may send the players back to the same obelisk (Wiki)", (t) => {
  t.mock.method(Math, "random", () => 0);
  const player = fakePlayer([3156, 3620]);
  handlers.Obelisk.Activate({ player, objectId: LEVEL_13 });
  tick(13);
  assert.ok(player.log.includes("move 3155,3619"), "same-site travel still lands on a pad tile");
  assert.ok(player.log.includes("spam Ancient magic teleports you somewhere in the Wilderness!"));
  const at = player.getLocation();
  assert.ok(at.getX() >= 3155 && at.getX() <= 3157 && at.getY() >= 3619 && at.getY() <= 3621);
});

test("Set and Teleport to Destination need the hard Wilderness Diary, and a destination set", () => {
  rewardClaimed = false;
  const player = fakePlayer([3156, 3620]);
  handlers.Obelisk["Set Destination"]({ player, objectId: LEVEL_13 });
  handlers.Obelisk["Teleport to Destination"]({ player, objectId: LEVEL_13 });
  assert.equal(player.log.filter((line) => line.includes("hard Wilderness Diary")).length, 2);
  assert.equal(T.active.size, 0);
  rewardClaimed = true;
  handlers.Obelisk["Teleport to Destination"]({ player, objectId: LEVEL_13 });
  assert.ok(player.log.includes("message You haven't set a destination yet."));
  assert.equal(T.active.size, 0);
  const stray = { getLocation: () => new core.Location(4091, 4312, 0) };
  assert.equal(handlers.Obelisk.Activate({ player, objectId: 14826, object: stray }), false, "the map's stray copy of level 44's stones");
});

test("a player who logs out or steps off the pad before the teleport stays behind", () => {
  const activator = fakePlayer([3156, 3620]);
  const leaver = fakePlayer([3156, 3621]);
  const walker = fakePlayer([3157, 3621]);
  T.activate(activator, 0, 1, false);
  tick(6);
  leaver.isRegistered = () => false;
  walker.moveTo(new core.Location(3160, 3625, 0));
  tick(7);
  assert.ok(activator.getLocation().getY() > 3660, "the activator still goes");
  assert.equal(leaver.getLocation().getY(), 3621);
  assert.equal(walker.getLocation().getY(), 3625);
});

test("a shutdown mid-activation puts the stones back and ends it, so none is left going", () => {
  const activator = fakePlayer([3156, 3620]);
  T.activate(activator, 0, 1, false);
  tick(2);
  locs.length = 0;
  T.resetActive();
  assert.equal(T.active.size, 0);
  assert.deepEqual(locs, T.stones(T.data.obelisks[0]).map(([x, y]) => `${LEVEL_13}@${x},${y}`), "the four stones are the obelisk again");
  tick(11);
  assert.equal(activator.getLocation().getY(), 3620, "the cancelled activation teleports nobody");
});

test("a departing activator cannot start a pad or take another traveller's landing", () => {
  for (const leaving of ["isLoggingOut", "isLeavingWorld", "isTeleportingReturn", "isDyingReturn", "getForceMovement", "getPrivateArea"]) {
    const first = fakePlayer([3155, 3619]);
    const other = fakePlayer([3156, 3620]);
    first[leaving] = () => true;
    assert.equal(T.activate(first, 0, 1, false), false, leaving);
    assert.equal(T.active.size, 0);
    delete first[leaving];
    assert.equal(T.activate(first, 0, 1, false), true);
    tick(12);
    first[leaving] = () => true;
    tick(1);
    assert.equal(first.getLocation().getY(), 3619, leaving);
    assert.ok(other.getLocation().getY() > 3660);
    players = [];
  }
});

test("a shutdown after the glow ends leaves the restored stones alone and permits a retry", () => {
  const player = fakePlayer([3156, 3620]);
  for (let elapsed = 0; elapsed < 13; elapsed++) {
    assert.equal(T.activate(player, 0, 1, false), true);
    tick(elapsed);
    locs.length = 0;
    T.resetActive();
    assert.equal(locs.length, elapsed < 10 ? 4 : 0, "restore the stones exactly once");
    tick(13 - elapsed);
    assert.equal(player.getLocation().getY(), 3620);
  }
  T.activate(player, 0, 1, false);
  tick(13);
  assert.ok(player.getLocation().getY() > 3660);
});

function rider() {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setRegistered(true);
  p.setLocation(new core.Location(3156, 3620, 0));
  players.push(p);
  return p;
}

for (const [window, uid, group] of [["level-up", (162 << 16) | 568, 233], ["main interface", (161 << 16) | 16, 187]]) {
  test(`a ${window} opened after tick 11 stays open through the pad landing`, () => {
    const player = rider();
    const sender = player.getPacketSender();
    T.activate(player, 0, 1, true);
    tick(11);
    assert.equal(player.getAnimation().getId(), 3945);
    if (group === 233) sender.sendChatboxInterface(233);
    else sender.sendSubInterface(uid, group, 0);
    const replacement = sender.getSubInterfaceAt(uid);
    assert.equal(replacement.groupId, group);
    player.performAnimation(new core.Animation(828, core.Priority.HIGH));
    sender.sendVarbit(12393, 1);
    tick(1);
    assert.equal(player.getLocation().getY(), 3620);
    tick(1);
    const at = player.getLocation();
    assert.ok(at.getX() >= 3226 && at.getX() <= 3228 && at.getY() >= 3666 && at.getY() <= 3668);
    assert.equal(sender.getSubInterfaceAt(uid), replacement);
    assert.equal(player.getAnimation().getId(), 828);
    assert.equal(sender.getVarbit(12393), 1);
  });
}

test("a crossing started during the portal keeps its hold and its rider", () => {
  const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");
  runner.init({ core, getTaskManager: () => core.TaskManager });
  const first = rider(), crossing = rider();
  T.activate(first, 0, 1, true);
  tick(11);
  runner.run({ player: crossing }, [{ wait: 5 }]);
  tick(2);
  assert.equal(crossing.getLocation().getY(), 3620);
  assert.equal(runner.isBusy(crossing), true);
  assert.equal(crossing.getMovementQueue().isMovementBlocked(), true);
  assert.ok(first.getLocation().getY() >= 3666);
  tick(5);
  assert.equal(crossing.getMovementQueue().isMovementBlocked(), false);
});

test("the portal animates each traveller at 11 and clears only its own effects at 13", () => {
  const stays = rider(), stepsOff = rider(), blocked = rider(), moved = rider();
  const covered = rider(), returned = rider();
  const busy = (p) => p.getPacketSender().getVarbit(12393);
  T.activate(stays, 0, 1, true);
  tick(10);
  assert.equal(busy(stays), 0);
  tick(1);
  for (const p of players) {
    assert.equal(busy(p), 1);
    assert.equal(p.getAnimation().getId(), 3945);
  }
  const modal = (161 << 16) | 16;
  covered.getPacketSender().sendSubInterface(modal, 187, 0);
  const replacement = covered.getPacketSender().getSubInterfaceAt(modal);
  stepsOff.setLocation(new core.Location(3154, 3620, 0));
  stepsOff.performAnimation(new core.Animation(828, core.Priority.HIGH));
  stepsOff.getPacketSender().sendVarbit(12393, 1);
  blocked.getCombat().getTeleblockTimer().start(60);
  const sender = blocked.getPacketSender();
  const { baseVar, startBit } = core.CacheDefinitions.getVarbit(12393);
  sender.sendConfig(baseVar, sender.getVarp(baseVar) | (1 << startBit));
  moved.setTeleporting(true);
  returned.moveTo(returned.getLocation().clone());
  tick(1);
  assert.equal(busy(stays), 1);
  tick(1);
  assert.ok(stays.getLocation().getY() > 3660);
  assert.equal(busy(stays), 0);
  assert.equal(stays.getAnimation().getId(), core.Animation.DEFAULT_RESET_ANIMATION.getId());
  assert.equal(stepsOff.getAnimation().getId(), 828);
  assert.equal(busy(stepsOff), 1);
  assert.equal(busy(blocked), 1);
  for (const p of [stepsOff, blocked, moved]) assert.equal(p.getLocation().getY(), 3620);
  assert.equal(busy(moved), 0);
  assert.ok(returned.getLocation().getY() > 3660);
  assert.ok(covered.getLocation().getY() > 3660);
  assert.equal(covered.getPacketSender().getSubInterfaceAt(modal), replacement);
  assert.equal(busy(covered), 0);
});

test("the saved menu row and client stone number use different orders", () => {
  const player = fakePlayer([3156, 3620]);
  for (const [sub, stone] of [4, 5, 2, 3, 1, 6].entries()) {
    T.setDestination({ player, objectId: LEVEL_13 });
    player.log.length = 0;
    T.chooseDestination({ player, groupId: 187, childId: 3, action: sub });
    assert.ok(player.log.includes(`varbit ${choiceVarbit()}=${stone}`));
    assert.equal(player.attributes["wilderness-obelisks:destination"], sub + 1);
  }
});

test("Tele Block refuses activation before the stones change", () => {
  const blocked = fakePlayer([3156, 3620], { teleblocked: true });
  handlers.Obelisk.Activate({ player: blocked, objectId: LEVEL_13 });
  assert.equal(T.active.size, 0);
  assert.deepEqual(locs, []);
  assert.match(blocked.log[0], /teleport block.*1 minute, 40 seconds/);
});

test("Tele Block still allows saving a destination at Wilderness stones", () => {
  const player = rider();
  const timer = player.getCombat().getTeleblockTimer();
  timer.start(60);
  handlers.Obelisk["Set Destination"]({ player, objectId: LEVEL_13 });
  assert.equal(player.getInterfaceId(), 187);
  tick(1);
  T.chooseDestination({ player, groupId: 187, childId: 3, action: 1 });
  assert.equal(player.getAttribute("wilderness-obelisks:destination"), 2);
  assert.equal(timer.finished(), false);
});
