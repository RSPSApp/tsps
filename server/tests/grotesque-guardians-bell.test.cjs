// From server/: node --test tests/grotesque-guardians-bell.test.cjs (after yarn build).
//
// The Cloister Bell on the Grotesque Guardians' roof, in a whole world: every plugin loaded, a real player clicking the
// bell through the network layer, and World.process ticks. Every tick below is counted from the bell and is what
// rsprox.net recorded: Quick-start in 2189, 2194, 2201, 2205, 2214, 2216, 2219 and 2224 (22 bells), Ring in 100, 1143,
// 1144, 1754 and 1863 (12 bells), each option the same every time.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { NPCMovementCoordinator } = require("../dist/game/entity/impl/npc/NPCMovementCoordinator");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const Common = require("../plugins/bosses/grotesqueguardians/Common.GrotesqueGuardians");
const Roof = require("../plugins/bosses/grotesqueguardians/Roof.GrotesqueGuardians");

const BELL_SIDE = [1697, 4582];
const KILLS_VARP = 1669, FOV_CLAMP = 4606, DUSK_STATUE = 3318, DAWN_STATUE = 4600;
const DUSK = 7851, DAWN = 7852, DUSK_ENTERING = 7849, DAWN_ENTERING = 7850;
const TEMPEST = 518;

let core;
before(async () => {
  // An NPC free to wander does on its first tick, not one in eight: neither Guardian may while it wakes.
  NPCMovementCoordinator.WANDER_CHANCE = 1;
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  PM.createApi("GuardiansBellTest").onCustomEvent("slayer:on-task", (request) => { request.onTask = true; });
});
after(() => PM.emitServerShutdown({}));

const now = () => core.World.getProcessCycle();
const at = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];

/** A player beside the bell on their own roof, five kills in (the bell offers Quick-start), everything sent and played noted. */
function onRoof(t) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setUsername(`bell${onRoof.count = (onRoof.count ?? 0) + 1}`);
  player.setAttribute("bot-skip-persistence", true);
  const [x, y, z] = Common.data.roof.outside;
  for (const [mx, my] of [[x, y], Common.data.roof.arrive]) core.RegionManager.loadMapFiles(mx, my, true);
  player.setLocation(new core.Location(x, y, z));
  assert.ok(core.World.getPlayers().add(player), "in the world");
  player.needsPlacement = false;
  player.setRegistered(true);
  player.setArea(AreaManager.get(player.getLocation()));
  PM.emitPlayerLogin({ player, username: player.getUsername() });
  for (const skill of ["HITPOINTS", "DEFENCE", "PRAYER"]) player.getSkillManager().setMaxLevels(core.Skill[skill], 99, false).setCurrentLevel(core.Skill[skill], 99, false);
  player.setAutoRetaliate(false);
  const sender = player.getPacketSender();
  sender.sendConfig(KILLS_VARP, 5);
  const connection = new ClientConnection(transport);
  connection.player = player;
  player.getSession().setTurnPacketProcessor(() => connection.processTurnPackets());
  const f = { player, connection, roof: Roof.goUp(player), sent: [], rung: null };
  const note = (...entry) => f.sent.push([f.rung === null ? null : now() - f.rung, ...entry]);
  for (const name of ["sendVarbit", "sendInterfaceRemoval", "sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset"]) {
    const send = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { note(name, ...args); return send(...args); });
  }
  const animate = core.NPC.prototype.performAnimation;
  t.mock.method(core.NPC.prototype, "performAnimation", function (animation) {
    if (this.__ggRoof === f.roof) note("anim", this.getId(), animation.getId());
    return animate.call(this, animation);
  });
  player.moveTo(new core.Location(...BELL_SIDE, 0));
  tick(f, 2);
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    Roof.leaveRoof(player);
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
  });
  return f;
}

function tick(f, n = 1) {
  for (let i = 0; i < n; i++) {
    f.player.setHitpoints(99);
    core.World.process();
  }
}

/** Clicks the bell by the option the player is offered; `f.rung` is the tick it swings. */
function ring(f, t, option) {
  const sender = f.player.getPacketSender();
  const swing = sender.sendObjectAnimation.bind(sender);
  t.mock.method(sender, "sendObjectAnimation", (...args) => { f.rung ??= now(); return swing(...args); });
  const [id] = Common.ids.locs.bell;
  for (let x = 1690; x <= 1704; x++) for (let y = 4580; y <= 4588; y++) {
    if (!core.MapObjects.get(id, new core.Location(x, y, 0), null)) continue;
    const op = ObjectDefinition.forPlayer(id, f.player).getInteractions().indexOf(option) + 1;
    assert.ok(op > 0, `the bell offers ${option}`);
    new ObjectActionPacketListener().executeAction(f.player, id, x, y, op);
    for (let i = 0; i < 10 && f.rung === null; i++) tick(f);
    assert.notEqual(f.rung, null, "the bell swung");
    return;
  }
  assert.fail("no bell");
}

const toTick = (f, ticks) => tick(f, f.rung + ticks - now());
const sentAt = (f, name) => f.sent.filter((entry) => entry[1] === name).map(([when, , ...rest]) => [when, ...rest]);
const anims = (f, npcId) => sentAt(f, "anim").filter(([, id]) => id === npcId).map(([when, , anim]) => [when, anim]);
const statues = (f) => sentAt(f, "sendVarbit").filter(([, id]) => id === DUSK_STATUE || id === DAWN_STATUE);
const messageUp = (f) => f.player.getPacketSender().isChatboxHeld();
/** A click as the client's packet reaches the plugins; whether one took it. */
const click = (f, event, packet) => { const input = { player: f.player, packet, handled: false }; PM.emitCustomEvent(event, input); return input.handled; };

/** A walk click from the client, handled on the next tick. */
const walkTo = (f, x, y) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);
/** The prayer book's Protect from Melee, as a click's packet. */
function meleePrayer(f) {
  const { CacheDefinitions, PrayerHandler } = core;
  const book = CacheDefinitions.getInterfaceId("prayerbook");
  const childId = [...Array(60).keys()].find((child) => {
    PrayerHandler.togglePrayer(f.player, child);
    const on = praying(f);
    PrayerHandler.deactivatePrayers(f.player);
    return on;
  });
  assert.ok(childId >= 0, "the prayer book's Protect from Melee");
  return { groupId: book, childId, widgetId: (book << 16) | childId, buttonNum: 1, slot: -1 };
}
const praying = (f) => core.PrayerHandler.isActivated(f.player, core.PrayerHandler.PROTECT_FROM_MELEE);
const inventoryClick = () => ({ groupId: 149, childId: 0, widgetId: 149 << 16, buttonNum: 1, slot: 0 });
const isHeld = (f) => f.player.getMovementQueue().isMovementBlocked();

test("Quick-start: they stand in their statues' place at 2, turn to the player at 3, Dawn attacks at 5 and Dusk walks at 6", (t) => {
  const f = onRoof(t);
  ring(f, t, "Quick-start");
  assert.equal(messageUp(f), false, "no message");
  assert.ok(isHeld(f), "held at 0");
  toTick(f, 1);
  assert.ok(isHeld(f), "held at 1");
  assert.ok(!f.roof.dusk, "not yet");
  toTick(f, 2);
  assert.deepEqual([isHeld(f), f.player.getCombat().isHeldStall(), f.player.isDelayed()], [false, false, false], "free at 2");
  const { dusk, dawn } = f.roof;
  assert.deepEqual(statues(f), [[2, DUSK_STATUE, 1], [2, DAWN_STATUE, 1]]);
  assert.deepEqual([dusk.getId(), at(dusk), dawn.getId(), at(dawn)], [DUSK, [1689, 4573], DAWN, [1701, 4573]]);
  assert.equal(f.roof.startedAt, f.rung + 2, "the kill's time starts");
  assert.equal(f.player.getArea().getMusicTrack(), TEMPEST);
  assert.ok(!dusk.getCombat().getTarget(), "looking at the player's tile, not yet at them");
  toTick(f, 3);
  assert.deepEqual(at(dawn), [1701, 4573]);
  assert.ok([dusk, dawn].every((npc) => npc.getCombat().getTarget() === f.player));
  toTick(f, 5);
  assert.equal(dawn.getMovementQueue().isMovementBlocked(), false, "Dawn is free to walk");
  assert.deepEqual(anims(f, DAWN), [[5, Common.ids.seqs.dawnRanged]], "no entrance animation, then her first attack");
  assert.deepEqual(at(dusk), [1689, 4573], "Dusk stands");
  toTick(f, 6);
  assert.deepEqual(at(dusk), [1690, 4574]);
  toTick(f, 10);
  assert.deepEqual(anims(f, DUSK), [[10, Common.ids.seqs.duskSlashDefensive]]);
  assert.deepEqual([sentAt(f, "sendCameraMoveTo"), sentAt(f, "sendCameraReset"), sentAt(f, "sendInterfaceRemoval")], [[], [], []]);
  assert.deepEqual(sentAt(f, "sendVarbit").filter(([, id]) => id === FOV_CLAMP), []);
});

test("Quick-start: walk clicks on ticks 0 to 2 are dropped and the first step is on 3", async (t) => {
  const f = onRoof(t);
  ring(f, t, "Quick-start");
  const from = at(f.player);
  for (const ticks of [1, 2]) {
    await walkTo(f, from[0], from[1] - 4);
    toTick(f, ticks);
    assert.deepEqual(at(f.player), from, `still at ${ticks}`);
  }
  tick(f);
  assert.deepEqual(at(f.player), from, "a click on 2 is not kept for 3");
  // A second bell's worth: the click for tick 3 itself.
  const g = onRoof(t);
  ring(g, t, "Quick-start");
  toTick(g, 2);
  await walkTo(g, from[0], from[1] - 4);
  toTick(g, 3);
  assert.notDeepEqual(at(g.player), from, "the first step");
});

for (const ticks of [0, 1]) {
  test(`Quick-start: a prayer clicked after tick ${ticks} is switched at 2, and other clicks do nothing`, async (t) => {
    const f = onRoof(t);
    const prayer = meleePrayer(f);
    ring(f, t, "Quick-start");
    toTick(f, ticks);
    assert.ok(click(f, "player:widget-action", prayer));
    assert.ok(click(f, "player:widget-action", inventoryClick()));
    assert.equal(f.player.getArea().canTeleport(f.player, 20), false, "no teleport");
    assert.equal(praying(f), false);
    toTick(f, 2);
    assert.equal(praying(f), true);
    assert.equal(click(f, "player:widget-action", inventoryClick()), false, "free again");
    assert.deepEqual(sentAt(f, "sendInterfaceRemoval"), []);
  });
}

test("Ring: the entrance plays out with the player held, and the fight and its time start at 22", (t) => {
  const f = onRoof(t);
  ring(f, t, "Ring");
  const { player } = f;
  assert.ok(messageUp(f), "the message, with nothing to continue");
  assert.deepEqual(sentAt(f, "sendVarbit").filter(([, id]) => id === FOV_CLAMP), [[0, FOV_CLAMP, 1]]);
  toTick(f, 2);
  assert.deepEqual(sentAt(f, "sendCameraMoveTo"), [[2, 1711, 4571, 700, { rate: 3, rate2: 10 }]]);
  assert.deepEqual(sentAt(f, "sendCameraLookAt"), [[2, 1686, 4579, 300, { rate: 2, rate2: 10 }]]);
  assert.equal(player.getArea().getMusicTrack(), TEMPEST);
  toTick(f, 4);
  assert.ok(!f.roof.dusk, "not yet");
  toTick(f, 5);
  const { dusk, dawn } = f.roof;
  assert.deepEqual(statues(f), [[5, DUSK_STATUE, 1], [5, DAWN_STATUE, 1]]);
  assert.deepEqual([dusk.getId(), at(dusk), dawn.getId(), at(dawn)], [DUSK_ENTERING, [1685, 4573], DAWN_ENTERING, [1705, 4573]]);
  toTick(f, 18);
  assert.deepEqual(anims(f, DUSK_ENTERING), [[5, 7778], [14, 7789]]);
  assert.deepEqual(anims(f, DAWN_ENTERING), [[5, 7766], [14, 7767]]);
  assert.deepEqual([dusk.getId(), at(dusk), dawn.getId(), at(dawn)], [DUSK, [1689, 4573], DAWN, [1701, 4573]]);
  assert.deepEqual([dusk.getHitpoints(), dawn.getHitpoints()], [450, 450]);
  toTick(f, 19);
  assert.ok([dusk, dawn].every((npc) => npc.getCombat().getTarget() === player), "they turn to the player");
  toTick(f, 21);
  assert.ok(messageUp(f));
  assert.ok(player.getMovementQueue().isMovementBlocked());
  assert.equal(f.roof.fighting(), false);
  toTick(f, 22);
  assert.equal(messageUp(f), false);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(player.getCombat().isHeldStall(), false);
  assert.equal(player.isDelayed(), false);
  assert.deepEqual(sentAt(f, "sendCameraReset"), [[22]]);
  assert.deepEqual(sentAt(f, "sendVarbit").filter(([, id]) => id === FOV_CLAMP), [[0, FOV_CLAMP, 1], [22, FOV_CLAMP, 0]]);
  const ending = f.sent.filter(([when, name, id]) => when === 22 && (name !== "sendVarbit" || id === FOV_CLAMP)).map(([, name]) => name);
  assert.deepEqual(ending.slice(0, 3), ["sendVarbit", "sendCameraReset", "sendInterfaceRemoval"], "the clamp first: the client sizes the view as the box closes");
  assert.equal(f.roof.startedAt, f.rung + 22);
  assert.deepEqual([anims(f, DAWN), at(dusk)], [[], [1689, 4573]], "neither has moved on the player");
  toTick(f, 23);
  assert.deepEqual(anims(f, DAWN), [[23, Common.ids.seqs.dawnRanged]]);
  assert.deepEqual(at(dusk), [1689, 4573]);
  toTick(f, 24);
  assert.deepEqual(at(dusk), [1690, 4574]);
});

test("Ring: clicks during the entrance do nothing, but a prayer's takes the message down and is switched as it ends", (t) => {
  const f = onRoof(t);
  const prayer = meleePrayer(f);
  ring(f, t, "Ring");
  toTick(f, 3);
  assert.ok(click(f, "player:widget-action", inventoryClick()));
  assert.ok(click(f, "interface:close"), "the message can't be closed");
  assert.ok(messageUp(f), "still up");
  assert.ok(click(f, "player:widget-action", prayer));
  assert.equal(messageUp(f), false, "the prayer's click closes it");
  assert.deepEqual(sentAt(f, "sendInterfaceRemoval"), [[3]]);
  assert.ok(isHeld(f), "the hold goes on");
  assert.equal(click(f, "player:widget-action", { groupId: 164, childId: 55, widgetId: (164 << 16) | 55, buttonNum: 1, slot: -1 }), false, "the side tabs still open");
  assert.ok(f.player.getCombat().isHeldStall(), "clicks on the world are dropped");
  assert.equal(f.player.getArea().canTeleport(f.player, 20), false, "no teleport");
  toTick(f, 21);
  assert.ok(isHeld(f));
  assert.equal(praying(f), false);
  toTick(f, 22);
  assert.equal(praying(f), true);
  assert.deepEqual(sentAt(f, "sendInterfaceRemoval"), [[3]], "nothing left to close");
  assert.deepEqual(sentAt(f, "sendCameraReset"), [[22]]);
  assert.equal(f.player.getArea().canTeleport(f.player, 20), null, "free to teleport again");
});

for (const [ticks, how] of [[3, "leaves"], [10, "logs out"], [12, "loses the connection"], [16, "leaves"], [20, "logs out"]]) {
  test(`Ring: a player who ${how} at ${ticks} gets themselves and the camera back, and nothing plays on`, (t) => {
    const f = onRoof(t);
    ring(f, t, "Ring");
    toTick(f, ticks);
    const guardians = [f.roof.dusk, f.roof.dawn].filter(Boolean);
    if (how === "logs out") f.player.onLogout();
    else if (how === "loses the connection") PM.emitPlayerDisconnect({ player: f.player, username: f.player.getUsername() });
    else f.player.moveTo(new core.Location(...Common.data.roof.outside));
    tick(f, 2);
    assert.ok(!Roof.roofOf(f.player), "off the roof");
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(f.player.getCombat().isHeldStall(), false);
    assert.equal(f.player.isDelayed(), false);
    assert.ok(sentAt(f, "sendCameraReset").length >= 1);
    assert.deepEqual(sentAt(f, "sendVarbit").filter(([, id]) => id === FOV_CLAMP).at(-1).slice(1), [FOV_CLAMP, 0]);
    tick(f, 24);
    assert.ok(!f.roof.fight, "no fight starts");
    for (const npc of guardians) assert.equal(npc.isRegistered(), false, "the Guardians are gone");
  });
}
