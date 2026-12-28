// Run after `yarn build`: node --test tests/tears-of-guthix-chasm.test.cjs
//
// The Chasm of Tears crossing: the light creatures are the multinpc 401, which varbit 451 shows as
// 5435 with Attract from stage 1 (events carry that id), so the lantern must work through that
// option as well as item-on-NPC. The chasm rocks are one-tile slopes, not teleports to the other
// ledge. Real plugins, Player and cache definitions; the events are the ones the packet listeners
// emit. Facts: rsprox local 1001964 and 1002071 (rev 242), see docs/quests/tears-of-guthix/README.md.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { World } = require("../dist/game/World");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const LIGHT_CREATURE = 5435;
/** The multinpc the world holds; varbit 451 shows it as LIGHT_CREATURE. */
const LIGHT_CREATURE_SPAWN = 401;
const INVENTORY = 149 << 16;
const ATTRACT_LINE = "The light creature is attracted to your beam and comes towards you...";
const TOO_FAR_LINE = "That light creature is too far away to see you clearly.";
const LIT_LANTERN = 4702;
const MENU = { title: "Select an option", options: ["Travel across the chasm.", "Travel into the chasm."] };
const INTO = 2;
const ROCK_SOUTH = 6672;
const ROCK_NORTH = 6673;
let core;
let index = 7700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  await RegionManager.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  RegionManager.loadMapFiles(3225, 9517);
});
after(() => PM.emitServerShutdown({}));

function player(t, name, x, y, z = 2) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++);
  p.setUsername(name);
  p.setRegistered(true);
  p.setLocation(new core.Location(x, y, z));
  p.needsPlacement = false;
  const messages = [];
  const send = p.sendMessage.bind(p);
  p.sendMessage = (text, ...rest) => { messages.push(String(text)); return send(text, ...rest); };
  QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "tears_of_guthix").setStage(p, 1);
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
  });
  return { p, messages };
}

function tickTasks(times = 6) {
  for (let tick = 0; tick < times; tick++) core.TaskManager.process();
}

const creature = (x, y) => ({
  getId: () => LIGHT_CREATURE,
  getLocation: () => new core.Location(x, y, 2),
  getIndex: () => 1,
  getCurrentDefinition: () => definition(),
});
const definition = () => core.NpcDefinition.forId(LIGHT_CREATURE);

function npcEvent(p, npc, extra = {}) {
  return { player: p, npc, npcId: LIGHT_CREATURE, npcIndex: 1, definition: definition(),
    clickType: 1, location: { x: npc.getLocation().getX(), y: npc.getLocation().getY(), z: 2 },
    handled: false, ...extra };
}

function rock(x, y, id) {
  return {
    getId: () => id,
    getLocation: () => new core.Location(x, y, 2),
    getDefinition: () => ({ getName: () => "Rocks", getInteractions: () => ["Climb"] }),
  };
}

function climb(p, x, y, id) {
  return PM.emitObjectInteraction({
    player: p, object: rock(x, y, id), objectId: id,
    definition: { getName: () => "Rocks", getInteractions: () => ["Climb"] }, clickType: 1,
    option: "Climb", location: { x, y, z: 2 }, handled: false,
  });
}

test("the lantern reaches a Chasm light creature and carries the player to the magic rocks", (t) => {
  const { p, messages } = player(t, "toglantern1", 3234, 9525);
  p.getInventory().adds(LIT_LANTERN, 1);
  const npc = creature(3226, 9518);

  const route = npcEvent(p, npc, { itemId: LIT_LANTERN, clickType: 0 });
  PM.emitNpcRoute(route);
  assert.equal(route.range, 10, "the ledge reaches the creature across the pool");
  assert.equal(route.ignoreProjectileClip, false, "in sight only");

  const use = {
    player: p, target: npc, npcId: LIGHT_CREATURE, targetIndex: 1, item: { getId: () => LIT_LANTERN },
    itemId: LIT_LANTERN, slot: 0, interfaceId: 149 << 16, definition: definition(), handled: false,
  };
  assert.equal(PM.emitItemOnNpc(use), true, "the lit lantern is accepted");
  assert.ok(messages.includes("The light creature is attracted to your beam and comes towards you..."));
  tickTasks(7);
  assert.equal(p.getLocation().getX(), 3234, "the seven-tick approach leaves the player on the ledge");
  assert.equal(p.getAnimation().getId(), 2046, "the player floats up after the creature arrives");
  tickTasks(26); // max(|dx|, |dy|) + 5 from 3234,9525
  assert.equal(p.getLocation().getX(), 3224);
  assert.equal(p.getLocation().getY(), 9504);
  assert.equal(p.getAnimation().getId(), 2047, "the player floats down on the far shelf");
});

/**
 * A running player with the lantern in slot 0, and a real creature in the world. `wgs`: Tears of Guthix is complete and
 * While Guthix Sleeps is at that stage; without it the player is in this quest.
 */
function lanternScene(t, name, from, at, wgs = null) {
  const { p, messages } = player(t, name, ...from);
  if (wgs !== null) {
    const stage = (key, value) => QuestRuntime.getRegisteredQuests().find((entry) => entry.key === key).setStage(p, value);
    stage("tears_of_guthix", 2);
    stage("while_guthix_sleeps", wgs);
  }
  World.getPlayers().add(p, false);
  p.setRunning(true);
  p.getInventory().adds(LIT_LANTERN, 1);
  const npc = new NPC(LIGHT_CREATURE_SPAWN, new core.Location(...at, 2));
  assert.equal(World.getNpcs().add(npc, true), true);
  npc.setScriptedMovement(true); // it stands where the recording has it
  assert.equal(npc.getContentId(p), LIGHT_CREATURE);
  t.after(() => { World.getNpcs().remove(npc); World.getPlayers().remove(p); });
  const where = () => [p.getLocation().getX(), p.getLocation().getY()];
  // The world's order: tasks, the creature's tile, the client's click, then the player's turn (Player.process).
  const tick = (creatureTile, click) => {
    TaskManager.process();
    if (creatureTile) npc.setLocation(new core.Location(...creatureTile, 2));
    click?.();
    p.getMovementQueue().beginCycle();
    p.getMovementQueue().processEntityPursuit();
    p.getMovementQueue().process();
    TaskManager.processWalkTo(p.getIndex());
  };
  return { p, npc, messages, where, tick,
    creatureAt: () => [npc.getLocation().getX(), npc.getLocation().getY()],
    menu: () => core.MultiChatboxPrompt.getPending(p),
    pick: (option) => {
      npc.setScriptedMovement(false); // free to come
      core.MultiChatboxPrompt.handleInterfaceActionClick({ player: p, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID,
        slot: option });
    },
    use: () => UseItemPacketListener.itemOnNpc(p, INVENTORY, npc.getIndex(), LIT_LANTERN, 0),
    attract: () => new NPCOptionPacketListener().executeOption(p, npc.getIndex(), 1) };
}

test("from 11 tiles the player walks towards the creature and is refused 10 tiles away (97d9f5be t569-571)", (t) => {
  const s = lanternScene(t, "togfar1", [3236, 9524], [3225, 9520]);
  s.tick([3224, 9519], s.use);
  assert.deepEqual(s.where(), [3235, 9526], "t569: the player runs");
  assert.deepEqual(s.messages, []);
  s.tick([3223, 9518]);
  assert.deepEqual(s.where(), [3234, 9527], "t570");
  assert.deepEqual(s.messages, [], "t570: still 11 tiles away");
  s.tick([3222, 9517]);
  assert.deepEqual(s.messages, [TOO_FAR_LINE], "t571");
  assert.deepEqual(s.where(), [3232, 9527], "t571: where the recorded player stops");
  for (let i = 0; i < 10; i++) s.tick();
  assert.deepEqual(s.where(), [3232, 9527], "and nothing follows");
  assert.deepEqual(s.messages, [TOO_FAR_LINE]);
});

test("one run step from 11 tiles to 10 is refused on the click's own tick (117ff6dd t16031)", (t) => {
  const s = lanternScene(t, "togfar2", [3231, 9529], [3225, 9518]);
  s.tick([3226, 9518], s.use);
  assert.deepEqual(s.messages, [TOO_FAR_LINE]);
  assert.notDeepEqual(s.where(), [3231, 9529]);
  const stopped = s.where();
  s.tick();
  assert.deepEqual(s.where(), stopped);
});

test("at 9 and 10 tiles the player is refused without a step, at 8 the creature comes", (t) => {
  for (const [name, from, at, line] of [
    ["tognine", [3236, 9524], [3227, 9522], TOO_FAR_LINE], // 100229f7 t455
    ["togten", [3229, 9527], [3219, 9521], TOO_FAR_LINE], // rsprox.net 1698 t6848, as clicked
    ["togeight", [3236, 9524], [3228, 9525], ATTRACT_LINE], // 100229f7 t462
  ]) {
    const s = lanternScene(t, name, from, at);
    s.tick(null, s.use);
    assert.deepEqual(s.messages, [line], name);
    s.tick();
    assert.deepEqual(s.where(), from, `${name}: no step`);
  }
});

test("a player 6 tiles from a creature out of sight runs until it is in sight, and it comes (117ff6dd t16046)", (t) => {
  const s = lanternScene(t, "togsight", [3227, 9529], [3225, 9523]);
  s.tick(null, s.use);
  assert.deepEqual(s.where(), [3227, 9527]);
  assert.deepEqual(s.messages, [ATTRACT_LINE], "on the click's own tick");
});

test("a creature on the chasm's outermost tiles answers the lantern: the menu for one at y 9530 (1696 t1220-1226)", (t) => {
  const s = lanternScene(t, "togedge1", [3230, 9529], [3232, 9530], 900);
  s.tick(null, s.use);
  assert.deepEqual(s.menu(), MENU, "t1220");
  s.tick([3233, 9529]);
  s.tick([3233, 9528], () => s.pick(INTO));
  assert.deepEqual(s.messages, [ATTRACT_LINE]);
  for (const [name, from, at] of [["togedge2", [3230, 9529], [3232, 9530]], ["togedge5", [3212, 9526], [3212, 9531]], ["togedge3", [3236, 9524], [3239, 9522]], ["togedge4", [3224, 9504], [3229, 9503]]]) {
    for (const click of ["use", "attract"]) {
      const edge = lanternScene(t, name + click, from, at);
      edge.tick(null, edge[click]);
      for (let i = 0; i < 3; i++) edge.tick();
      assert.deepEqual(edge.messages, [ATTRACT_LINE], `${click} on ${at}`);
    }
  }
});

test("a walk click on the way drops the lantern's use", (t) => {
  const s = lanternScene(t, "togturn", [3236, 9524], [3222, 9517]);
  s.tick(null, s.use);
  s.tick(null, () => { s.p.getMovementQueue().requestWalk(new core.Location(3236, 9524, 2)); });
  for (let i = 0; i < 10; i++) s.tick();
  assert.deepEqual(s.where(), [3236, 9524]);
  assert.deepEqual(s.messages, []);
});

test("a player who gets the menu is refused at 9 tiles without it, and gets it at 8 (227/552 t14207)", (t) => {
  const far = lanternScene(t, "togmenunine", [3221, 9527], [3212, 9522], 900);
  far.tick(null, far.use);
  assert.deepEqual(far.messages, [TOO_FAR_LINE]);
  for (let i = 0; i < 3; i++) far.tick();
  assert.equal(far.menu(), null);
  assert.deepEqual(far.where(), [3221, 9527]);

  const near = lanternScene(t, "togmenueight", [3221, 9527], [3213, 9522], 900);
  near.tick(null, near.use);
  assert.deepEqual(near.menu(), MENU, "on the click's own tick");
  near.tick([3214, 9521]);
  near.tick([3214, 9520]);
  near.tick(null, () => near.pick(INTO));
  assert.deepEqual(near.messages, [ATTRACT_LINE]);
  assert.deepEqual(near.creatureAt(), [3215, 9521], "t14210");
});

test("the first way down is refused for distance too, then taken without a menu (rsprox.net 1698 t6848, t6858)", (t) => {
  const s = lanternScene(t, "togfirstdown", [3229, 9527], [3219, 9521], 710);
  s.tick([3220, 9520], s.use);
  assert.deepEqual(s.messages, [TOO_FAR_LINE]);
  s.tick([3227, 9522], s.use);
  assert.deepEqual(s.messages, [TOO_FAR_LINE, ATTRACT_LINE]);
  assert.equal(s.menu(), null);
  assert.deepEqual(s.where(), [3229, 9527]);
});

test("ours: the distance is checked before Movario's refusal, and again when a way is picked after the lantern", (t) => {
  const early = lanternScene(t, "togmovario", [3229, 9527], [3220, 9520], 700);
  early.tick(null, early.use);
  early.tick([3221, 9520], early.use);
  assert.deepEqual(early.messages, [TOO_FAR_LINE, "Speak to Movario about reaching the bottom first."]);

  const s = lanternScene(t, "togpickfar", [3221, 9527], [3213, 9522], 900);
  s.tick(null, s.use);
  s.tick([3212, 9521]);
  s.tick(null, () => s.pick(INTO));
  assert.deepEqual(s.messages, [TOO_FAR_LINE]);
});

// Attract keeps its own approach of 8 tiles: it is taken where the lantern's use would be refused.
test("Attract after both quests: 9 tiles away, 8 the next tick, and the menu then (rsprox.net 3308 t435-439)", (t) => {
  const s = lanternScene(t, "togattractmenu", [3221, 9528], [3224, 9518], 900);
  s.tick([3224, 9519], s.attract);
  assert.deepEqual(s.where(), [3221, 9527], "ours: one step; the recorded player takes none");
  assert.equal(s.menu(), null);
  s.tick([3224, 9520]);
  assert.deepEqual(s.menu(), MENU, "t436");
  assert.deepEqual(s.messages, []);
  s.tick([3225, 9519]);
  s.tick([3226, 9518]);
  s.tick(null, () => s.pick(INTO));
  assert.deepEqual(s.messages, [ATTRACT_LINE], "t439: the way is taken with the creature 9 tiles away here, 10 on live");
  assert.deepEqual(s.creatureAt(), [3225, 9519], "and its first step is the recorded one");
});

test("Attract on a creature 9 tiles away is taken during the quest too", (t) => {
  const s = lanternScene(t, "togattractnine", [3221, 9528], [3224, 9518]);
  s.tick([3224, 9519], s.attract);
  assert.deepEqual(s.messages, [ATTRACT_LINE]);
});

test("Attract on a creature 10 tiles away runs one tile and is taken at 8 (227/910330 t18642)", (t) => {
  // The review of #9433 gives the player's tiles and the distances; the creature's column is ours.
  for (const [name, wgs] of [["togattractten", null], ["togattracttenmenu", 900]]) {
    const s = lanternScene(t, name, [3226, 9529], [3228, 9519], wgs);
    s.tick(null, s.attract);
    assert.deepEqual(s.where(), [3227, 9528], "the recorded tile");
    assert.deepEqual(s.messages, []);
    s.tick([3228, 9520]);
    assert.deepEqual(s.messages, wgs === null ? [ATTRACT_LINE] : []);
    s.tick();
    assert.deepEqual(s.menu(), wgs === null ? null : MENU, "the menu comes a tick after the approach ends");
    assert.deepEqual(s.where(), [3227, 9528]);
  }
});

test("the Attract option works from the ledge and a creature outside the chasm is left alone", (t) => {
  const { p, messages } = player(t, "togattract1", 3234, 9525);
  p.getInventory().adds(LIT_LANTERN, 1);
  const npc = creature(3226, 9518);

  const route = npcEvent(p, npc, { clickType: 1 });
  PM.emitNpcRoute(route);
  assert.equal(route.range, 8, "an Attract click routes to the creature too");
  assert.equal(route.ignoreProjectileClip, true);

  assert.equal(PM.emitNpcInteraction(npcEvent(p, npc)), true);
  assert.ok(messages.includes("The light creature is attracted to your beam and comes towards you..."));
  tickTasks(7);
  assert.equal(p.getLocation().getX(), 3234, "the creature approaches before the float");
  assert.equal(p.getAnimation().getId(), 2046);
  tickTasks(26);
  assert.equal(p.getLocation().getX(), 3224);
  assert.equal(p.getLocation().getY(), 9504);

  const outside = creature(3240, 9531);
  const before = p.getLocation().clone();
  assert.equal(PM.emitNpcInteraction(npcEvent(p, outside)), false, "not a Chasm crossing creature");
  assert.ok(p.getLocation().equals(before));

  const empty = player(t, "togattract2", 3234, 9525);
  assert.equal(PM.emitNpcInteraction(npcEvent(empty.p, creature(3226, 9518))), true);
  assert.ok(empty.messages.includes("You don't have anything to attract the light creature with."));
  assert.equal(empty.p.getLocation().getX(), 3234, "no lantern, no crossing");

  const south = player(t, "togattract3", 3226, 9510);
  south.p.getInventory().adds(LIT_LANTERN, 1);
  assert.equal(PM.emitNpcInteraction(npcEvent(south.p, creature(3226, 9518))), true);
  tickTasks(7 + 25); // max(|dx|, |dy|) + 5 from 3226,9510
  assert.equal(south.p.getLocation().getX(), 3224);
  assert.equal(south.p.getLocation().getY(), 9530, "the south side crosses back to the north edge");
});

test("a second Attract during the approach does not chain a second crossing", (t) => {
  const { p, messages } = player(t, "togdouble1", 3234, 9525);
  p.getInventory().adds(LIT_LANTERN, 1);
  const npc = creature(3226, 9518);
  assert.equal(PM.emitNpcInteraction(npcEvent(p, npc)), true);
  tickTasks(3);
  assert.equal(PM.emitNpcInteraction(npcEvent(p, npc)), true, "the second click is consumed");
  assert.equal(messages.filter((text) => text.includes("attracted to your beam")).length, 1,
    "only the first click prints the attract line");
  tickTasks(4); // the first chain floats up at tick 7
  assert.equal(p.getAnimation().getId(), 2046);
  tickTasks(26);
  assert.equal(p.getLocation().getX(), 3224);
  assert.equal(p.getLocation().getY(), 9504);
  assert.equal(p.getAnimation().getId(), 2047);
  tickTasks(3);
  assert.equal(p.getLocation().getX(), 3224, "no second landing follows");
});

// rsprox local 1001964 ticks 19492-19528: the creature comes a tile a tick onto the player's tile,
// the player floats up two ticks after it arrives, the creature telejumps south-west of them, grows
// (2052) into the transition creature (13429) with synth 1799 and becomes the carrying creature
// (5784); from the fourth tick both move a tile a tick (four south, diagonally, then south), the
// creature a tile south-west of the player; both float down / shrink (2053, synth 1792) 28 ticks
// after the float-up, and the tick after it is the plain creature again two tiles north-east.
test("the attracted light creature comes to the player and carries them across, as recorded", (t) => {
  const { p } = player(t, "togcarry1", 3231, 9527);
  p.getInventory().adds(LIT_LANTERN, 1);
  const sounds = [];
  const sender = p.getPacketSender();
  const send = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { sounds.push(id); return send(id, ...rest); };
  const npc = new NPC(LIGHT_CREATURE, new core.Location(3228, 9522, 2));
  const at = () => [npc.getLocation().getX(), npc.getLocation().getY()];
  const me = () => [p.getLocation().getX(), p.getLocation().getY()];
  // A plain moveTo drops an NPC from every client's view for the tick; live sends in-place teleports.
  // Checks the tick, then ends it as the world's sync does (resetUpdating, placement done).
  const inView = () => {
    const visible = !npc.isNeedsPlacement() || World.staysInViewWhenPlaced(npc);
    npc.resetUpdating();
    npc.setNeedsPlacement(false);
    return visible;
  };

  assert.equal(PM.emitNpcInteraction(npcEvent(p, npc)), true);
  assert.equal(npc.isScriptedMovement(), true, "it stops drifting to come over");
  const approach = [];
  for (let i = 0; i < 5; i++) {
    tickTasks(1);
    approach.push(at().join(","));
    assert.ok(inView(), `the creature stays in view on approach step ${i + 1}`);
  }
  assert.deepEqual(approach, ["3229,9523", "3230,9524", "3231,9525", "3231,9526", "3231,9527"],
    "diagonally until in line, then straight onto the player's tile (1001964)");
  tickTasks(1);
  inView();
  assert.notEqual(p.getAnimation()?.getId(), 2046, "no float the tick after it arrives");
  tickTasks(1);
  assert.equal(p.getAnimation().getId(), 2046, "the float two ticks after it arrives");
  assert.equal(p.getMovementQueue().isMovementBlocked(), true, "the player is held during the float");
  assert.deepEqual(at(), [3230, 9526], "the creature telejumps to the tile south-west of the player");
  assert.equal(npc.getAnimation().getId(), 2052, "light_creature_grow");
  assert.equal(npc.getNpcTransformationId(), 13429, "tog_light_creature_transition");
  assert.deepEqual(sounds, [1799], "light_creature_up");
  assert.ok(inView(), "the telejump keeps it in view");
  tickTasks(1);
  assert.equal(npc.getNpcTransformationId(), 5784, "tog_light_creature_carrying");
  inView();
  tickTasks(1);
  inView();
  tickTasks(1);
  inView();
  assert.deepEqual(me(), [3231, 9527], "no step before the fourth tick");
  const path = [];
  const under = [];
  for (let i = 0; i < 23; i++) {
    tickTasks(1);
    path.push(me().join(","));
    under.push(at().join(","));
    assert.ok(inView(), `the creature stays in view under the player on step ${i + 1}`);
  }
  assert.deepEqual(path.slice(0, 4), ["3231,9526", "3231,9525", "3231,9524", "3231,9523"], "four tiles straight south first");
  assert.deepEqual(path.slice(4, 11), ["3230,9522", "3229,9521", "3228,9520", "3227,9519", "3226,9518", "3225,9517", "3224,9516"], "then the diagonal leg");
  assert.deepEqual(path.slice(11), Array.from({ length: 12 }, (_, i) => `3224,${9515 - i}`), "then straight south to 3224,9504 (19525)");
  assert.deepEqual(under, path.map((tile) => tile.split(",").map(Number)).map(([x, y]) => `${x - 1},${y - 1}`),
    "the creature a tile south-west of the player all the way");
  tickTasks(1);
  inView();
  assert.notEqual(p.getAnimation()?.getId(), 2047);
  tickTasks(1); // the float lasts the 23 steps + 5 = 28 ticks
  assert.equal(p.getAnimation().getId(), 2047);
  assert.equal(npc.getAnimation().getId(), 2053, "light_creature_shrink");
  assert.deepEqual(sounds, [1799, 1792], "light_creature_down");
  assert.equal(npc.getNpcTransformationId(), 5784);
  assert.equal(p.getMovementQueue().isMovementBlocked(), true);
  inView();
  tickTasks(1);
  assert.equal(p.getMovementQueue().isMovementBlocked(), false, "free to move the tick after");
  assert.deepEqual(at(), [3225, 9505], "it hops two tiles north-east");
  assert.ok(inView());
  assert.equal(npc.getNpcTransformationId(), 5784, "still carrying on the hop (19528)");
  tickTasks(1);
  assert.equal(npc.getNpcTransformationId(), -1, "the plain creature the tick after (19529)");
  assert.equal(npc.isScriptedMovement(), false, "and drifts again");
});

/** The values of `busy` sent to `p`, with the tick each came on. */
function busySent(t, p) {
  const id = core.CacheDefinitions.getVarbitId("busy");
  assert.equal(id, 12393);
  const sent = [], sender = p.getPacketSender(), send = sender.sendVarbit.bind(sender);
  const clock = { tick: 0 };
  t.mock.method(sender, "sendVarbit", (varbit, value) => { if (varbit === id) sent.push([clock.tick, value]); return send(varbit, value); });
  return { sent, run(times) { for (let i = 0; i < times; i++) { clock.tick++; tickTasks(1); } } };
}

test("the player is held and busy from the creature's approach to the tick after the landing (242/911949 t19492-19528)", (t) => {
  const { p } = player(t, "togheld1", 3231, 9527);
  p.getInventory().adds(LIT_LANTERN, 1);
  const npc = new NPC(LIGHT_CREATURE, new core.Location(3228, 9522, 2));
  const { sent, run } = busySent(t, p);
  assert.equal(PM.emitNpcInteraction(npcEvent(p, npc)), true);
  for (let i = 0; i < 6; i++) {
    assert.equal(p.getMovementQueue().isMovementBlocked(), true, `held ${i} ticks into the approach`);
    run(1);
  }
  assert.deepEqual(sent, [[1, 1]], "busy a tick after the message");
  run(29);
  assert.equal(p.getMovementQueue().isMovementBlocked(), true);
  assert.deepEqual(sent, [[1, 1]]);
  run(1);
  assert.deepEqual(sent, [[1, 1], [36, 0]], "19492 to 19528");
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
});

test("a player taken elsewhere before the float is let go, and so is the creature", (t) => {
  const { p } = player(t, "togleave1", 3231, 9527);
  p.getInventory().adds(LIT_LANTERN, 1);
  const npc = new NPC(LIGHT_CREATURE, new core.Location(3228, 9522, 2));
  const { sent, run } = busySent(t, p);
  assert.equal(PM.emitNpcInteraction(npcEvent(p, npc)), true);
  run(2);
  p.setLocation(new core.Location(3233, 9527, 2));
  run(10);
  assert.notEqual(p.getAnimation()?.getId(), 2046);
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual(sent, [[1, 1], [3, 0]]);
  assert.equal(npc.isScriptedMovement(), false, "the creature drifts off again");
  assert.equal(PM.emitNpcInteraction(npcEvent(p, npc)), true, "and can be attracted again");
});

test("a death during the approach keeps its own hold when the creature leaves", (t) => {
  const { p } = player(t, "togdeath1", 3231, 9527);
  p.getInventory().adds(LIT_LANTERN, 1);
  const npc = new NPC(LIGHT_CREATURE, new core.Location(3228, 9522, 2));
  const { sent } = busySent(t, p);
  assert.equal(PM.emitNpcInteraction(npcEvent(p, npc)), true);
  tickTasks(2);
  p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 0);
  p.appendDeath();
  tickTasks(3);
  assert.equal(npc.isScriptedMovement(), false, "the creature drifts off");
  assert.equal(p.getMovementQueue().isMovementBlocked(), true, "the dying stay put");
  assert.deepEqual(sent.map(([, value]) => value), [1, 0], "and are no longer busy");
  tickTasks(6);
  assert.equal(p.getMovementQueue().isMovementBlocked(), false, "free at the respawn");
});

test("a death mid-float takes busy off with the float, before the respawn", (t) => {
  const { p } = player(t, "togdeath2", 3231, 9527);
  p.getInventory().adds(LIT_LANTERN, 1);
  const npc = new NPC(LIGHT_CREATURE, new core.Location(3231, 9526, 2));
  const { sent, run } = busySent(t, p);
  assert.equal(PM.emitNpcInteraction(npcEvent(p, npc)), true);
  run(3 + 8);
  p.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 0);
  p.appendDeath();
  run(1);
  assert.notEqual(p.getLocation().getY(), 3218, "not yet respawned");
  assert.deepEqual(sent.map(([, value]) => value), [1, 0]);
});

test("a logout on the way across, in the approach or the float, takes busy off", (t) => {
  for (const [name, ticks] of [["togbusyout1", 1], ["togbusyout2", 11]]) {
    const { p } = player(t, name, 3231, 9527);
    p.getInventory().adds(LIT_LANTERN, 1);
    const { sent, run } = busySent(t, p);
    assert.equal(PM.emitNpcInteraction(npcEvent(p, new NPC(LIGHT_CREATURE, new core.Location(3231, 9526, 2)))), true);
    run(ticks);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    // Other plugins' logout handlers send 0 as well.
    assert.deepEqual([sent[0]?.[1], sent.at(-1)[1]], [1, 0], name);
  }
});

test("a logout mid-float saves the player on the far side and frees the creature", (t) => {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { p } = player(t, "toglogout1", 3231, 9527);
  p.getInventory().adds(LIT_LANTERN, 1);
  const npc = new NPC(LIGHT_CREATURE, new core.Location(3231, 9526, 2));
  assert.equal(PM.emitNpcInteraction(npcEvent(p, npc)), true);
  tickTasks(3 + 8); // a tile to come, two to wait, then eight of the float
  assert.notEqual(p.getLocation().getY(), 9527, "mid-float over the pool");
  PM.emitPlayerLogout({ player: p, username: p.getUsername() });
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3224, 9504], "saved on the landing");
  assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  assert.equal(npc.getNpcTransformationId(), -1, "the creature is a plain creature again");
  assert.equal(npc.isScriptedMovement(), false, "and drifts");
});

test("the unrecorded northbound float faces north and the creature hops back into the chasm", (t) => {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const Chasm = require("../plugins/minigames/tearsofguthix/Chasm.TearsOfGuthix");
  const { p } = player(t, "tognorth1", 3224, 9504);
  p.getInventory().adds(LIT_LANTERN, 1);
  const npc = new NPC(LIGHT_CREATURE, new core.Location(3224, 9505, 2));
  assert.equal(PM.emitNpcInteraction(npcEvent(p, npc)), true);
  const directions = new Set();
  for (let i = 0; i < 60; i++) {
    tickTasks(1);
    const move = p.getForceMovement();
    if (move) directions.add(move.getDirection());
  }
  assert.deepEqual([p.getLocation().getX(), p.getLocation().getY()], [3224, 9530]);
  assert.deepEqual([...directions], [0], "facing north all the way");
  const y = npc.getLocation().getY();
  assert.ok(y <= Chasm.BOUNDS.y1, `the creature lands back inside the chasm (y ${y})`);
});

// rsprox local 1001964/1002071, 1696: on the far tile at once with a 100-cycle exact move facing
// west and climbing_loop; down (east) two ticks after the last step with 2050, up (west) one tick
// after with 2049. The interaction runs a tick after the last step, so down waits one more tick.
test("both chasm rocks climb one tile over the slope, as recorded", (t) => {
  const { p } = player(t, "togrocks1", 3238, 9499);
  const sounds = [];
  const sender = p.getPacketSender();
  const effect = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, loops, ...rest) => { sounds.push([id, loops]); return effect(id, loops, ...rest); };
  assert.equal(climb(p, 3239, 9499, ROCK_SOUTH), true);
  assert.equal(p.getLocation().getX(), 3238, "down waits a tick");
  tickTasks(1);
  assert.equal(p.getLocation().getX(), 3240, "south rocks step east, not to 3241,9525");
  assert.equal(p.getLocation().getY(), 9499);
  assert.equal(p.getAnimation().getId(), 2050, "tog_climb_slope_down");
  const slide = p.getForceMovement();
  assert.deepEqual([slide.getStart().getX(), slide.getEnd().getX(), slide.getSpeed(), slide.getReverseSpeed(), slide.getDirection()],
    [3238, 2, 0, 100, 3], "the exact move from the tile left, 100 cycles, facing west");
  assert.deepEqual(sounds, [[2454, 5]], "climbing_loop, five loops");

  const north = player(t, "togrocks2", 3241, 9524).p;
  assert.equal(climb(north, 3240, 9524, ROCK_NORTH), true);
  assert.equal(north.getLocation().getX(), 3239, "north rocks step west at once, towards the creatures");
  assert.equal(north.getLocation().getY(), 9524);
  assert.equal(north.getAnimation().getId(), 2049, "tog_climb_slope_up");

  const back = player(t, "togrocks4", 3239, 9525).p;
  assert.equal(climb(back, 3240, 9525, ROCK_NORTH), true);
  tickTasks(1);
  assert.equal(back.getLocation().getX(), 3241, "6673 also goes down to Juna's side");
  assert.equal(back.getAnimation().getId(), 2050);

  const uphill = player(t, "togrocks5", 3240, 9499);
  assert.equal(climb(uphill.p, 3239, 9499, ROCK_SOUTH), true);
  tickTasks(2);
  assert.equal(uphill.p.getLocation().getX(), 3240, "6672 does not go back up");
  assert.ok(uphill.messages.includes("You could climb down here, but it is too uneven to climb up."));

  const other = player(t, "togrocks3", 3238, 9505).p;
  const before = other.getLocation().clone();
  assert.equal(climb(other, 3233, 9505, 1234), false, "an unrelated rock is left to other plugins");
  assert.ok(other.getLocation().equals(before));
});
