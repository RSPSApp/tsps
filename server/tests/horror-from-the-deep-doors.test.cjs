// Run after `yarn build`: node --test tests/horror-from-the-deep-doors.test.cjs
//
// Horror from the Deep's doors through the real Doors plugin (its PASS_THROUGH_GATES entries, opened by the
// quest with door:open). Real engine: every plugin, real Players and clicks sent through
// ObjectActionPacketListener.executeAction, so the route, movement queue, hooks and tick tasks run.
// Capture HorrorFromTheDeep (rev 243): the lighthouse doorway (ticks 603-615) swaps to
// horror_lighthouse_inactive while the player steps across, with sound 62, and is back two ticks later; the
// strange wall's far doors (ticks 830-833, 856-860) open with strangedoor_open (1626) and shut two ticks
// later with strangedoor_close (1625).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const DOORWAY = [4577, 2509, 3636];
const FAR_RIGHT_DOOR = [4545, 2516, 10003];

let core;
let next = 4700;
const players = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(DOORWAY[1], DOORWAY[2]);
  core.RegionManager.loadMapFiles(FAR_RIGHT_DOOR[1], FAR_RIGHT_DOOR[2]);
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

/** A player who has finished the quest, so the doorway and the far doors open without the copies. */
function actor(t, [x, y]) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("hftdDoor" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(new core.Location(x, y, 0));
  player.needsPlacement = false;
  players.push(player);
  const sounds = [];
  t.mock.method(player.getPacketSender(), "sendSoundEffect", (id) => { sounds.push(id); return player.getPacketSender(); });
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "horror_from_the_deep");
  assert.ok(quest, "Horror from the Deep is registered");
  quest.complete(player);
  sounds.length = 0;
  t.after(() => { player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, sounds };
}

function tick(count = 1) {
  for (let i = 0; i < count; i++) {
    for (const player of players) {
      player.getMovementQueue().process();
      core.TaskManager.processWalkTo(player.getIndex());
    }
    core.TaskManager.process();
  }
}

function until(condition, limit = 12) {
  for (let i = 0; i < limit && !condition(); i++) tick();
  return condition();
}

const at = (player) => [player.getLocation().getX(), player.getLocation().getY()];
const locAt = (id, x, y) => core.MapObjects.get(id, new core.Location(x, y, 0), null) != null;
// As NetworkBuilder does for a world click: interruptible interfaces (the completion scroll quest.complete
// opens on the same tick since #8665) close before the object action runs.
const click = (player, [id, x, y]) => {
  player.closeInterruptibleInterfaces();
  new ObjectActionPacketListener().executeAction(player, id, x, y, 1);
};

test("the lighthouse doorway carries the player in through the Doors plugin and is back two ticks later", (t) => {
  tick(12);
  assert.ok(locAt(...DOORWAY), "the doorway is in place");
  const { player, sounds } = actor(t, [2509, 3635]);
  click(player, DOORWAY);
  const inactive = core.CacheDefinitions.getLocId("horror_lighthouse_inactive");
  assert.ok(until(() => locAt(inactive, 2509, 3636)), "horror_lighthouse_inactive stands on the doorway");
  assert.ok(!locAt(...DOORWAY), "while the doorway is open");
  assert.ok(sounds.includes(62), `the doorway's sound (${sounds})`);
  assert.ok(until(() => at(player)[1] === 3636), `the player ends inside, at ${at(player)}`);
  assert.ok(until(() => locAt(...DOORWAY), 3), "the doorway is back two ticks later");
  assert.ok(!locAt(inactive, 2509, 3636));
});

test("an arrived quest dagannoth leaves the global world when its owner teleports away, not another owner's encounter", (t) => {
  core.RegionManager.loadMapFiles(2517, 4633);
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "horror_from_the_deep");
  const owned = (player) => [...core.World.getNpcs()].filter((npc) => npc?.isRegistered?.() && npc.getOwner?.() === player);
  const process = (count) => { for (let i = 0; i < count; i++) core.World.process(); };
  const makePlayer = (name) => {
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
      send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const player = new Player(new PlayerSession(channel));
    player.setUsername(name);
    player.setLongUsername(core.Misc.stringToLongBigInt(name));
    player.setAttribute("bot-skip-persistence", true);
    player.setAutoRetaliate(false);
    player.setRights(core.PlayerRights.DEVELOPER); // Keep unrelated combat damage out of this lifecycle check.
    player.getSession().setPlayer(player);
    player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99, false).setCurrentLevels(core.Skill.HITPOINTS, 99, false);
    assert.equal(core.World.getPlayers().add(player), true);
    player.moveTo(new core.Location(2517, 4633, 0));
    player.setNeedsPlacement(false);
    quest.setStage(player, 4);
    t.after(() => {
      PluginManager.emitPlayerLogout({ player });
      core.World.getPlayers().remove(player);
      core.TaskManager.cancelTasks(player);
    });
    return player;
  };
  const player = makePlayer("hftdexit");
  const other = makePlayer("hftdother");
  const start = (owner) => PluginManager.emitCustomEvent("npc-dialogue:action", {
    player: owner, npcId: core.NpcIdentifiers.JOSSIK_2, stepId: "fhKQH9",
  });
  // Supplied canonical action identity, not a fake boss: the actual quest spawns it,
  // and the real task manager, World registry and movement notifications run below.
  start(player);
  start(other);
  process(10);
  const first = owned(player).find((npc) => npc.getRealId() === core.NpcIdentifiers.DAGANNOTH_11);
  assert.ok(first, "the quest's arrived junior is globally registered");
  const otherBoss = owned(other)[0];
  assert.ok(otherBoss);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, "arrival hold has ended");
  assert.equal(core.TeleportHandler.checkReqs(player, new core.Location(3212, 3424, 0)), true);
  core.TeleportHandler.teleport(player, new core.Location(3212, 3424, 0), core.TeleportType.NORMAL, false);
  process(8);
  assert.equal(player.getLocation().getY(), 3424, "the actual teleport has landed");
  assert.equal(owned(player).length, 0, "no old encounter remains anywhere in World.getNpcs");
  assert.equal(first.isRegistered(), false);
  assert.equal(otherBoss.isRegistered(), true, "another owner is untouched");
  player.moveTo(new core.Location(2517, 4633, 0));
  start(player);
  process(10);
  assert.equal(owned(player).length, 1, "returning starts exactly one fresh encounter");
  assert.notEqual(owned(player)[0], first);
  const replacement = owned(player)[0];
  replacement.getCombat().addDamage(player, replacement.getHitpoints());
  replacement.setHitpoints(0);
  process(10);
  assert.equal(quest.getStage(player), 5, "normal NPC death still reaches the junior's quest callback");
  assert.equal(owned(player).length, 0);
  player.setHitpoints(99);
  PluginManager.emitCustomEvent("npc-dialogue:action", {
    player, npcId: core.NpcIdentifiers.JOSSIK_2, stepId: "yh8sGI",
  });
  process(10);
  const mother = owned(player)[0];
  assert.ok(mother);
  mother.setHitpoints(40);
  click(player, [4413, 2515, 4631]);
  process(8);
  assert.deepEqual(at(player), [2515, 4629], "the real inner ladder has carried the player upstairs");
  assert.equal(mother.isRegistered(), true, "the inner ladder preserves the mother's encounter");
  assert.equal(mother.getHitpoints(), 40, "her existing damage is preserved");
  assert.equal(owned(player)[0], mother);
  player.moveTo(new core.Location(3222, 3218, 0));
  process(2);
  assert.equal(owned(player).length, 0, "leaving the copy also clears the mother's phase task and actor");
  assert.equal(otherBoss.isRegistered(), true);
  const finisher = makePlayer("hftdfinish");
  quest.setStage(finisher, 5);
  PluginManager.emitCustomEvent("npc-dialogue:action", {
    player: finisher, npcId: core.NpcIdentifiers.JOSSIK_2, stepId: "yh8sGI",
  });
  process(10);
  const defeatedMother = owned(finisher)[0];
  defeatedMother.getCombat().addDamage(finisher, defeatedMother.getHitpoints());
  defeatedMother.setHitpoints(0);
  process(10);
  assert.equal(quest.getStage(finisher), 10, "the real mother's death callback still completes the quest");
});

test("the strange wall's far right door opens from the south with strangedoor_open and shuts with strangedoor_close", (t) => {
  tick(12);
  assert.ok(locAt(...FAR_RIGHT_DOOR), "the far right door is in place");
  const { player, sounds } = actor(t, [2516, 10002]);
  click(player, FAR_RIGHT_DOOR);
  const inactive = core.CacheDefinitions.getLocId("horror_far_right_door_inactive");
  assert.ok(until(() => locAt(inactive, 2516, 10002)), "the inactive door stands on the tile south");
  assert.ok(sounds.includes(1626), `strangedoor_open (${sounds})`);
  assert.ok(until(() => at(player)[1] === 10003), `the player is carried through, at ${at(player)}`);
  assert.ok(until(() => locAt(...FAR_RIGHT_DOOR), 3), "the door is back two ticks later");
  assert.ok(sounds.includes(1625), `strangedoor_close (${sounds})`);
  assert.ok(sounds.indexOf(1626) < sounds.indexOf(1625));
});

test("Study on the strange wall shows only the offerings put in, as live sets each slot's model before the open (#7645)", (t) => {
  tick(12);
  const MID_RIGHT_DOOR = [4544, 2515, 10003];
  assert.ok(locAt(...MID_RIGHT_DOOR), "the wall's middle right door is in place");
  const { player } = actor(t, [2515, 10002]);
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "horror_from_the_deep");
  // Stage 4 (lighthouse repaired) with the air and water runes in (flag bits 7 and 8), as capture tick 796.
  quest.setStage(player, 4);
  player.setAttribute("quest.horror_from_the_deep.flags", (1 << 7) | (1 << 8));
  const sent = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendInterfaceRawModel", (uid, model) => { sent.push([uid >> 16, uid & 0xffff, model]); return sender; });
  // actor() completes the quest first; its reward scroll is not the wall's.
  t.mock.method(sender, "sendInterface", (id) => { if (id === 142) sent.push(["open", id]); return sender; });
  click(player, MID_RIGHT_DOOR);
  assert.ok(until(() => sent.some((entry) => entry[0] === "open")), "Study opens the metal door");
  // Capture HorrorFromTheDeep tick 796: fire, water, earth, air, melee, ranging; air and water filled.
  assert.deepEqual(sent, [
    [142, 2, 4513], [142, 5, 4521], [142, 4, 4511], [142, 3, 4510], [142, 7, 4516], [142, 6, 4518],
    ["open", 142],
  ]);

  // Capture tick 827: all six in, every slot filled.
  sent.length = 0;
  player.setAttribute("quest.horror_from_the_deep.flags", 0b1111110000000);
  click(player, MID_RIGHT_DOOR);
  assert.ok(until(() => sent.some((entry) => entry[0] === "open")));
  assert.deepEqual(sent.filter((entry) => entry[0] === 142).map((entry) => entry[2]), [4514, 4521, 4512, 4510, 4517, 4519]);
});

test("both quest bosses take their owner as target the tick after they land, and keep it (#7645 review)", (t) => {
  core.RegionManager.loadMapFiles(2517, 4633);
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "horror_from_the_deep");
  const owned = (player) => [...core.World.getNpcs()].filter((npc) => npc?.isRegistered?.() && npc.getOwner?.() === player);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("hftdengage");
  player.setLongUsername(core.Misc.stringToLongBigInt("hftdengage"));
  player.setAttribute("bot-skip-persistence", true);
  player.setAutoRetaliate(false);
  player.setRights(core.PlayerRights.DEVELOPER);
  player.getSession().setPlayer(player);
  assert.equal(core.World.getPlayers().add(player), true);
  player.moveTo(new core.Location(2517, 4633, 0));
  player.setNeedsPlacement(false);
  t.after(() => {
    PluginManager.emitPlayerLogout({ player });
    core.World.getPlayers().remove(player);
    core.TaskManager.cancelTasks(player);
  });
  // Capture ticks 930-931 and 1592-1593: each lands 8 ticks after it rises and attacks on the 9th.
  for (const [stage, stepId, landed] of [[4, "fhKQH9", null], [5, "yh8sGI", [[2517, 4653], [2516, 4643]]]]) {
    quest.setStage(player, stage);
    PluginManager.emitCustomEvent("npc-dialogue:action", { player, npcId: core.NpcIdentifiers.JOSSIK_2, stepId });
    for (let tick = 0; tick < 11; tick++) core.World.process();
    // The mother's scene clears the dagannoth first.
    const bosses = owned(player);
    assert.equal(bosses.length, 1, `stage ${stage}: one boss is in the world`);
    const [boss] = bosses;
    if (landed) assert.ok(landed.some(([x, y]) => boss.getSpawnPosition().getX() === x && boss.getSpawnPosition().getY() === y), "her landing is her spawn tile");
    for (let tick = 0; tick < 6; tick++) {
      assert.equal(boss.getCombat().getTarget(), player, `stage ${stage}: still fighting its owner ${tick} ticks on`);
      core.World.process();
    }
  }
});

// rsprox captures, rev 243, with the player on 2517,4633 as here: the boss's tile and form on each tick of its
// scene up to the landing. Dagannoth: local 1002632 ticks 922-930 and 1003149 ticks 1514-1522 (it stays in the
// water), 1002955 ticks 14631-14639 and 1003193 ticks 4063-4071 (it walks ashore). Mother: 1002955 ticks
// 14759-14767 and 1003149 ticks 1639-1647. The dagannoth on 2508,4636: rsprox.com bddf481588aa420ea6249abd7f2f843b ticks
// 2037-2045. The mother rises a tick after her scene starts.
const JR_FORMS = [976, 976, 977, 977, 978, 978, 979, 979];
const ARRIVALS = [
  { name: "the dagannoth on 2509,4637", stage: 4, stepId: "fhKQH9", pick: 0, forms: JR_FORMS, from: [2509, 4637], east: [0, 0, 0, 0, 0, 0, 0, 0], camera: 2509 },
  { name: "the dagannoth on 2506,4643", stage: 4, stepId: "fhKQH9", pick: 0.25, forms: JR_FORMS, from: [2506, 4643], east: [0, 0, 0, 1, 2, 2, 3, 3], camera: 2506 },
  { name: "the dagannoth on 2507,4646", stage: 4, stepId: "fhKQH9", pick: 0.5, forms: JR_FORMS, from: [2507, 4646], east: [0, 0, 0, 1, 2, 2, 3, 3], camera: 2507 },
  { name: "the dagannoth on 2508,4636", stage: 4, stepId: "fhKQH9", pick: 0.99, forms: JR_FORMS, from: [2508, 4636], east: [0, 0, 0, 1, 2, 2, 3, 3], camera: 2508 },
  { name: "the mother", stage: 5, stepId: "yh8sGI", pick: 0, forms: [980, 980, 981, 981, 982, 982, 983, 983], from: [2506, 4642], east: [0, 0, 1, 1, 2, 2, 3, 3] },
];
for (const [index, arrival] of ARRIVALS.entries()) {
  test(`#7645 case 4: ${arrival.name} comes out of the water tile by tile as recorded, then lands and fights`, (t) => {
    core.RegionManager.loadMapFiles(2517, 4633);
    core.RegionManager.loadMapFiles(2509, 4646);
    const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "horror_from_the_deep");
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
      send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const player = new Player(new PlayerSession(channel));
    const name = `hftdrise${index}`;
    player.setUsername(name);
    player.setLongUsername(core.Misc.stringToLongBigInt(name));
    player.setAttribute("bot-skip-persistence", true);
    player.setAutoRetaliate(false);
    player.getSession().setPlayer(player);
    assert.equal(core.World.getPlayers().add(player), true);
    player.moveTo(new core.Location(2517, 4633, 0));
    player.setNeedsPlacement(false);
    t.after(() => {
      PluginManager.emitPlayerLogout({ player });
      core.World.getPlayers().remove(player);
      core.TaskManager.cancelTasks(player);
    });
    const looks = [];
    const sender = player.getPacketSender();
    const look = sender.sendCameraLookAt.bind(sender);
    t.mock.method(sender, "sendCameraLookAt", (x, y, ...rest) => { looks.push([x, y]); return look(x, y, ...rest); });

    quest.setStage(player, arrival.stage);
    const random = t.mock.method(Math, "random", () => arrival.pick);
    PluginManager.emitCustomEvent("npc-dialogue:action", { player, npcId: core.NpcIdentifiers.JOSSIK_2, stepId: arrival.stepId });
    random.mock.restore();
    if (arrival.stage === 5) core.World.process();
    const boss = [...core.World.getNpcs()].concat([...(core.World.getAddNPCQueue?.() ?? [])])
      .find((npc) => npc?.getOwner?.() === player);
    assert.ok(boss, "the boss is spawned with its scene");
    const seen = () => [boss.getLocation().getX(), boss.getLocation().getY(), boss.getNpcTransformationId()];
    const trace = [seen()];
    for (let tick = 1; tick < 8; tick++) { core.World.process(); trace.push(seen()); }
    assert.deepEqual(trace, arrival.forms.map((form, tick) => [arrival.from[0] + arrival.east[tick], arrival.from[1], form]));
    core.World.process();
    assert.notDeepEqual(seen().slice(0, 2), trace.at(-1).slice(0, 2), "it lands on the 8th tick");
    if (arrival.camera) {
      assert.deepEqual(looks, [0, 1, 2, 3, 4].map((step) => [arrival.camera + step, arrival.from[1]]), "the camera goes east with it");
    }
    assert.equal(boss.hasFlag("movement:ignore-clipping"), false, "ashore it keeps to the floor again");
    assert.equal(boss.isScriptedMovement(), false);
    core.World.process();
    core.World.process();
    assert.equal(boss.getCombat().getTarget(), player, "and it fights its owner");
  });
}
