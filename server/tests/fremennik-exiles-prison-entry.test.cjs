// Run after `yarn build`: node --test tests/fremennik-exiles-prison-entry.test.cjs
//
// The Fremennik Exiles (#5370): Enter on the Island of Stone cave (multiloc 37433 at 2464,4011, clicked through
// ObjectActionPacketListener) takes a player at any prison stage into Jormungand's Prison, and the prison NPCs stand on
// the recorded tiles. rsprox_transcripts/227/01768.txt tick 4139 oploc1 on 37433, tick 4142 the rebuild (rotation-0
// copy of this map) adds Jormungand 9289 at (2452, 10373) facing north, Bakuna 9294 at (2453, 10379), Typhor 9295 at
// (2455, 10382) and Vritra 9297 at (2451, 10382); the tick-4199 copy repeats Jormungand, Bakuna and Vritra.
// Real Player and NPCs, every plugin loaded, the cache map, World.process each tick; only the network is stubbed.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const OUTSIDE = [2465, 4010, 0];
const CAVE = [2464, 4011];
let core;
let next = 9900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(OUTSIDE[0], OUTSIDE[1]);
  core.RegionManager.loadMapFiles(2455, 10390);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, stage, attrs = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer(player);
  const username = `exilesprison${next++}`;
  player.setUsername(username);
  player.setLongUsername(core.Misc.stringToLongBigInt(username));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...OUTSIDE));
  assert.equal(core.World.getPlayers().add(player), true);
  for (let i = 0; i < 3 && player.isNeedsPlacement(); i++) core.World.process();
  player.setLocation(new core.Location(...OUTSIDE));
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { messages.push(text); return send(text, ...rest); };
  t.after(() => {
    PM.emitPlayerLogout({ player, username });
    core.TaskManager.cancelTasks(player);
    core.TaskManager.cancelTasks(player.getIndex());
    if (player.isRegistered()) core.World.getPlayers().remove(player);
  });
  for (const [k, v] of Object.entries(attrs)) player.setAttribute(k, v);
  QuestRuntime.getRegisteredQuests().findLast((q) => q.key === "the_fremennik_exiles").setStage(player, stage);
  return { player, messages };
}

const xy = (l) => [l.getX(), l.getY(), l.getZ()];
const ticks = (n) => { for (let i = 0; i < n; i++) core.World.process(); };

const TYPHOR_DEAD = { "quest.the_fremennik_exiles.typhor-dead": true };
const owned = (player, id) => core.NPC.ownedBy(player).filter((npc) => npc.getId() === id);

// Ticks until the cave click has taken the player in (the walk to the cave, then Enter).
function enter(t, stage, attrs) {
  const f = actor(t, stage, attrs);
  new ObjectActionPacketListener().executeAction(f.player, 37433, ...CAVE, 1);
  for (let i = 0; i < 12 && f.player.getLocation().getY() < 10000; i++) ticks(1);
  assert.deepEqual(xy(f.player.getLocation()), [2455, 10393, 0], `stage ${stage}: landed on the recorded tile`);
  return f;
}

// 227/01768 ticks 4145-4152: the player and Brundt walk eight tiles south before "Humans!" (4153).
function walkIn(player) {
  ticks(14);
  assert.deepEqual(xy(player.getLocation()), [2455, 10385, 0], "walked to the recorded tile");
}

function tileOf(player, id) {
  const npcs = owned(player, id);
  assert.equal(npcs.length, 1, `one ${id} for the player`);
  return xy(npcs[0].getLocation());
}

for (const stage of [95, 100]) {
  test(`stage ${stage}: the cave leads in, and Bakuna, Typhor and Vritra stand on the recorded tiles`, (t) => {
    const { player } = enter(t, stage, {});
    walkIn(player);
    assert.deepEqual(tileOf(player, core.NpcIdentifiers.BAKUNA), [2453, 10379, 0]);
    assert.deepEqual(tileOf(player, core.NpcIdentifiers.TYPHOR_2), [2455, 10382, 0]);
    assert.deepEqual(tileOf(player, core.NpcIdentifiers.VRITRA), [2451, 10382, 0]);
  });
}

for (const stage of [105, 110]) {
  test(`stage ${stage}: after Typhor the cave leads in to the Jormungand on the recorded tile`, (t) => {
    const { player } = enter(t, stage, TYPHOR_DEAD);
    walkIn(player);
    // 227/01768 ticks 4239-4241: after Typhor Brundt stands at (2453, 10380) for the Jormungand.
    assert.deepEqual(tileOf(player, core.NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_12), [2453, 10380, 0]);
    assert.deepEqual(tileOf(player, core.NpcIdentifiers.THE_JORMUNGAND_3), [2452, 10373, 0]);
  });
}

// 227/01768 tick 4142 (lines 80696-80709): the landing (2455, 10393) and Brundt 9279 beside it at (2453, 10393), facing
// south; ticks 4145-4152 both walk south, the player to (2455, 10385) and Brundt to (2453, 10385); "Humans!" on 4153.
test("stage 95: the player lands on (2455, 10393) with Brundt, and both walk south before Typhor speaks", (t) => {
  const { player } = enter(t, 95, {});
  assert.deepEqual(tileOf(player, core.NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_12), [2453, 10393, 0], "Brundt arrives beside the player");
  assert.equal(player.getDialogueManager().isActive(), false, "no dialogue on landing");
  walkIn(player);
  assert.deepEqual(tileOf(player, core.NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_12), [2453, 10385, 0], "Brundt walked down beside the player");
  assert.equal(player.getDialogueManager().isActive(), true, "Typhor's scene opens after the walk");
});

// 227/01768, the cutscene after Typhor (lines 81944-83120): Vritra falls on tick 4206 and goes on 4211 (stage 105 on
// 4196); Bakuna stays until the continue past the Jormungand's "Good, for I have one final use of you..." (4231), falls
// on 4234 and goes on 4239. Neither is left for the Jormungand fight.
test("after Typhor: Vritra falls first, Bakuna stays until the Jormungand drains him, then both are gone", (t) => {
  const { player } = enter(t, 100, {});
  walkIn(player);
  player.getDialogueManager().reset();
  const [typhor] = owned(player, core.NpcIdentifiers.TYPHOR_2);
  PM.emitNpcDeath({ npc: typhor, npcId: core.NpcIdentifiers.TYPHOR_2, killer: player });
  assert.equal(owned(player, core.NpcIdentifiers.BAKUNA).length, 1, "Bakuna is still there as the cutscene opens");
  assert.equal(owned(player, core.NpcIdentifiers.VRITRA).length, 1, "Vritra is still there as the cutscene opens");
  ticks(16);
  assert.equal(owned(player, core.NpcIdentifiers.VRITRA).length, 0, "Vritra has fallen");
  assert.equal(owned(player, core.NpcIdentifiers.BAKUNA).length, 1, "Bakuna waits for the Jormungand");
  const manager = player.getDialogueManager();
  for (let i = 0; i < 3 && manager.isActive(); i++) manager.advance(); // the third continue is past "Good, for I have..."
  ticks(2);
  assert.equal(owned(player, core.NpcIdentifiers.BAKUNA).length, 1, "Bakuna falls before he goes");
  ticks(8);
  assert.equal(owned(player, core.NpcIdentifiers.BAKUNA).length, 0, "the Jormungand drained Bakuna");
  ticks(6);
  assert.deepEqual(tileOf(player, core.NpcIdentifiers.BRUNDT_THE_CHIEFTAIN_12), [2453, 10380, 0], "Brundt walked on to face the Jormungand");
});

// 227/01768 tick 4142 lands the player; ticks 4145-4152 are the eight steps south, so the first step is on landing + 3.
test("the walk in starts on the third tick after landing, at walking pace", (t) => {
  const { player } = enter(t, 95, {});
  ticks(2);
  assert.deepEqual(xy(player.getLocation()), [2455, 10393, 0], "still on the landing tile at +2");
  ticks(1);
  assert.deepEqual(xy(player.getLocation()), [2455, 10392, 0], "first step on +3");
  ticks(7);
  assert.deepEqual(xy(player.getLocation()), [2455, 10385, 0], "one tile a tick: arrived on +10");
});

test("logging out during the walk in keeps the player's run setting", (t) => {
  const f = actor(t, 95, {});
  f.player.setRunning(true);
  new ObjectActionPacketListener().executeAction(f.player, 37433, ...CAVE, 1);
  for (let i = 0; i < 12 && f.player.getLocation().getY() < 10000; i++) ticks(1);
  ticks(4); // mid-walk: run is off for the walk
  assert.equal(f.player.isRunningReturn(), false, "walking in");
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.player.isRunningReturn(), true, "run restored as the player leaves");
});

// 227/01768: Typhor plays basilisk_knight_death (8501) on tick 4196 (stage 105); Vritra plays 8501 on 4206 (+10) and is
// gone on 4211 (+15). A real kill: Typhor's hitpoints reach 0 and the normal NPCDeathTask runs.
test("a real kill of Typhor: 8501, then Vritra falls at +10 and is gone at +15 from his death animation", async (t) => {
  const { player } = enter(t, 100, {});
  walkIn(player);
  player.getDialogueManager().reset();
  // The NPC definitions as the server loads them (GameBuilder): Typhor's death animation comes from there. Loaded only
  // now, as their combat stats would make the prison NPCs kill the other tests' players.
  await new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  const [typhor] = owned(player, core.NpcIdentifiers.TYPHOR_2);
  const [vritra] = owned(player, core.NpcIdentifiers.VRITRA);
  let now = 0;
  const seen = [];
  for (const [who, npc] of [["typhor", typhor], ["vritra", vritra]]) {
    const play = npc.performAnimation.bind(npc);
    t.mock.method(npc, "performAnimation", (animation, ...rest) => { seen.push([who, animation?.getId?.() ?? animation?.id, now]); return play(animation, ...rest); });
  }
  typhor.getCombat().addDamage(player, typhor.getHitpoints());
  typhor.setHitpoints(0);
  let gone = null;
  for (; now < 40 && gone === null; now++) {
    ticks(1);
    if (!vritra.isRegistered()) gone = now;
  }
  const death = seen.find(([who]) => who === "typhor");
  assert.ok(death, "Typhor played a death animation");
  assert.equal(death[1], 8501, "basilisk_knight_death");
  const fall = seen.find(([who, id]) => who === "vritra" && id === 8501);
  assert.ok(fall, "Vritra fell");
  assert.deepEqual([fall[2] - death[2], gone - death[2]], [10, 15], "counted from Typhor's death animation");
});

test("typhor aftermath: Escape and a world click cannot close its talk", (t) => {
  const { player } = enter(t, 100, {});
  walkIn(player);
  player.getDialogueManager().reset();
  const [typhor] = owned(player, core.NpcIdentifiers.TYPHOR_2);
  PM.emitNpcDeath({ npc: typhor, npcId: core.NpcIdentifiers.TYPHOR_2, killer: player });
  const close = { player, handled: false };
  PM.emitCustomEvent("interface:close", close);
  assert.equal(close.handled, true, "Escape is held mid-aftermath");
  const click = { player, packet: { type: "move" }, handled: false };
  PM.emitCustomEvent("player:world-input", click);
  assert.equal(click.handled, true, "a world click is held mid-aftermath");
  ticks(4);
  assert.equal(player.getMovementQueue().isMovementBlocked(), true, "still held as the aftermath opens");
  const manager = player.getDialogueManager();
  for (let i = 0; i < 30 && manager.isActive() && player.getMovementQueue().isMovementBlocked(); i++) { manager.advance(); ticks(1); }
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, "controls released at the challenge");
});

test("typhor aftermath: teleporting as he dies drops the staging instead of applying it elsewhere", (t) => {
  const { player } = enter(t, 100, {});
  walkIn(player);
  player.getDialogueManager().reset();
  const sent = [];
  const sender = player.getPacketSender();
  for (const name of ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset", "closeSubInterface"]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push([name, ...args]); return send(...args); };
  }
  const [typhor] = owned(player, core.NpcIdentifiers.TYPHOR_2);
  PM.emitNpcDeath({ npc: typhor, npcId: core.NpcIdentifiers.TYPHOR_2, killer: player });
  player.moveTo(new core.Location(3222, 3218, 0));
  sent.length = 0;
  ticks(20);
  assert.deepEqual(xy(player.getLocation()), [3222, 3218, 0], "still where the teleport landed");
  assert.equal(sent.filter(([name]) => name === "sendCameraMoveTo" || name === "sendCameraLookAt").length, 0, "no prison camera sent after the teleport");
  assert.ok(sent.some(([name, uid]) => name === "closeSubInterface" && uid === ((161 << 16) | 1)), "the fade overlay was closed");
  assert.equal(player.getMovementQueue().isMovementBlocked(), false, "not held at the destination");
  assert.equal(player.isUntargetable(), false, "targetable at the destination");
});

// The staged entry broken off on each tick: a death or a teleport during it cancels the later
// steps (controls, landing, walk, talk) instead of running them wherever the player woke or
// landed, and the fade, camera and controls are released.
const FADE_UID = (161 << 16) | 1;
function startEntry(t, stage = 95) {
  const f = actor(t, stage, {});
  const sent = [];
  const sender = f.player.getPacketSender();
  for (const name of ["mountSubInterface", "closeSubInterface", "sendCameraReset", "sendCameraMoveTo", "sendCameraLookAt"]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { sent.push([name, ...args]); return send(...args); };
  }
  new ObjectActionPacketListener().executeAction(f.player, 37433, ...CAVE, 1);
  for (let i = 0; i < 12 && !sent.some(([name, uid]) => name === "mountSubInterface" && uid === FADE_UID); i++) ticks(1);
  assert.ok(sent.some(([name, uid]) => name === "mountSubInterface" && uid === FADE_UID), "the entry fade started");
  return { ...f, sent };
}
const atLumbridge = (player) => Math.abs(player.getLocation().getX() - 3222) <= 3 && Math.abs(player.getLocation().getY() - 3218) <= 3;
function settle(f, what) {
  let landedAt = -1;
  for (let i = 0; i < 80 && landedAt < 0; i++) {
    ticks(1);
    if (atLumbridge(f.player)) landedAt = f.sent.length;
  }
  assert.ok(landedAt >= 0, `${what}: arrived in Lumbridge, at ${xy(f.player.getLocation())}`);
  ticks(20);
  assert.ok(atLumbridge(f.player), `${what}: still in Lumbridge after settling, at ${xy(f.player.getLocation())}`);
  assert.equal(f.player.getDialogueManager().isActive(), false, `${what}: the prison talk did not open`);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${what}: movement not blocked`);
  assert.equal(f.player.isUntargetable(), false, `${what}: targetable again`);
  assert.ok(f.sent.some(([name, uid]) => name === "closeSubInterface" && uid === FADE_UID), `${what}: the fade overlay was closed`);
  assert.ok(f.sent.some(([name]) => name === "sendCameraReset"), `${what}: the camera was released`);
  assert.equal(f.sent.slice(landedAt).filter(([name]) => name === "sendCameraMoveTo" || name === "sendCameraLookAt").length, 0, `${what}: no prison camera after arriving`);
}
const die = (player) => { player.setHitpoints(0); player.appendDeath(); };
for (const tick of [1, 2, 3, 4, 5, 6, 8, 11]) {
  test(`prison entry: a death ${tick} tick(s) in cancels the entry and holds nothing`, (t) => {
    const f = startEntry(t);
    ticks(tick);
    die(f.player);
    settle(f, `death at tick ${tick}`);
  });
}
for (const tick of [2, 8, 11, 12, 13]) {
  test(`prison entry: a teleport ${tick} tick(s) in cancels the entry and holds nothing`, (t) => {
    const f = startEntry(t);
    ticks(tick);
    core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false);
    settle(f, `teleport at tick ${tick}`);
    assert.deepEqual(xy(f.player.getLocation()), [3222, 3218, 0], `teleport at tick ${tick}: not pulled back`);
  });
}
