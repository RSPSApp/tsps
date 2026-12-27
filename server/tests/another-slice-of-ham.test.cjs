// Run after `yarn build`: node --test tests/another-slice-of-ham.test.cjs
//
// Another Slice of H.A.M. against rsprox recording AnotherSliceOfHAM.bin (rev 243.1, private: docs/quests/another-slice-of-ham/README.md)
// and the Wiki. Real Player,
// PlayerSession and ClientConnection, the real plugins, map and transcript; conversations are continued with
// dialogue_continue packets. A hit on Sigmund is the real mace special's method on a plain hit object, and his fall is
// the event the NPC's death task emits. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const KEY = "quest.another_slice_of_ham.";
const SCROLL_GROUP = 153;
const HOLE = [3171, 9569, 0];
// The dig spots in slice_artifact_1..6 order: loc, dirty find, cleaned find.
const SPOTS = [[23290, 11049, 11048], [23293, 11055, 11054], [23296, 11053, 11052], [23534, 11057, 11056], [23301, 11051, 11050], [23304, 11059, 11058]];
let core, I;
let next = 4200;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.ObjectDefinition.init();
  core.RegionManager.init();
  for (const [x, y] of [[2960, 3500], [2440, 5420], [2400, 5540], [2540, 5510], [2480, 5540], [2510, 5560], [2480, 5515], [3170, 9570], [3170, 3172]]) core.RegionManager.loadMapFiles(x, y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, start, stage, attributes = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("slice" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true);
  player.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 99);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const f = { t, player, connection, said: [] };
  for (const [key, value] of Object.entries(attributes)) player.setAttribute(KEY + key, value);
  if (stage) quest().setStage(player, stage);
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return f;
}

function tick(f) {
  core.World.processCycle++;
  core.TaskManager.process();
  f.connection.processTurnPackets();
  AreaManager.process(f.player);
  core.TaskManager.processWalkTo(f.player.getIndex());
  f.player.getMovementQueue().process();
  PM.emitPlayerProcess({ player: f.player });
  f.player.getCombat().getHitQueue().process(core.World.processCycle);
  for (const npc of core.World.getNpcs()) if (npc?.getOwner?.() === f.player) npc.getMovementQueue().process();
  core.World.updateLocalNpcs(f.player, [...core.World.getNpcs()]);
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };
function until(f, done, limit, what) {
  for (let i = 0; i < limit && !done(); i++) tick(f);
  assert.ok(done(), what);
}

/** Continue (or the wanted/first option) on whatever chat is open until `done()`. */
async function clickThrough(f, done, { limit = 400, pick = 1 } = {}) {
  for (let i = 0; i < limit && !done(); i++) {
    const group = f.player.getPacketSender().getChatboxGroupId();
    if (MultiChatboxPrompt.getPending(f.player) || group === 219) {
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: pick }]);
    } else if (f.player.getDialogueManager().isActive() && group >= 0) {
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 }]);
    }
    tick(f);
  }
  assert.ok(done(), `clickThrough stopped after ${limit} ticks`);
}

const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "another_slice_of_ham");
const stageOf = (f) => quest().getStage(f.player);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const xyz = (location) => [location.getX(), location.getY(), location.getZ()];
const copy = (f) => (f.player.getArea() instanceof core.TemplatedInstanceArea ? f.player.getArea() : null);
const scene = (f) => copy(f)?.getName() ?? null;
const at = (f) => xyz(copy(f) ? copy(f).toSource(f.player.getLocation()) : f.player.getLocation());
/** Puts the player on a source tile of the copy they are in. */
const put = (f, x, y, z = 0) => f.player.moveTo(copy(f).sourceTile(x, y, z));
/** A loc where the player stands. */
const loc = (f, id) => new core.GameObject(id, f.player.getLocation().clone(), 10, 0, null);
const give = (f, ...items) => { for (const [id, amount = 1] of items) f.player.getInventory().add(new core.Item(id, amount), false); };
const held = (f, id) => f.player.getInventory().getAmount(id);
const actors = (f, ...ids) => [...core.World.getNpcs()].filter((npc) => npc?.getOwner?.() === f.player && npc.isRegistered() && ids.includes(npc.getId()));
const chatting = (f) => f.player.getDialogueManager().isActive() || !!MultiChatboxPrompt.getPending(f.player);

function useOn(f, itemId, objectId) {
  const event = { player: f.player, itemId, objectId, object: loc(f, objectId), location: { x: f.player.getLocation().getX(), y: f.player.getLocation().getY(), z: 0 }, handled: false };
  PM.emitItemOnObject(event);
  return event;
}
function climb(f, objectId) {
  const event = { player: f.player, object: loc(f, objectId), objectId, clickType: 1, handled: false };
  PM.emitCustomEvent("ladders:climb", event);
  return event.handled;
}
function click(f, objectId) {
  PM.emitObjectInteraction({ player: f.player, object: loc(f, objectId), objectId, clickType: 1, location: { x: 0, y: 0, z: 0 }, handled: false });
}
function talk(f, npcId) {
  const npc = new core.NPC(npcId, f.player.getLocation().clone());
  PM.emitNpcInteraction({ player: f.player, npc, npcId, clickType: 1, handled: false });
}

test("the dig: a find is dug, cleaned, dropped back into the ground and dug again", (t) => {
  const f = actor(t, [2512, 5562, 0], 2);
  const [loc, dirty, clean] = SPOTS[0];
  give(f, [I.TROWEL], [I.SPECIMEN_BRUSH]);
  assert.equal(useOn(f, I.TROWEL, loc).handled, true);
  ticks(f, 8);
  assert.equal(held(f, dirty), 1);
  assert.equal(varbit(f, 3551), 1);
  assert.equal(useOn(f, dirty, 23305).handled, true);
  ticks(f, 12);
  assert.deepEqual([held(f, dirty), held(f, clean)], [0, 1]);
  const slot = f.player.getInventory().getSlotForItemId(clean);
  const drop = { player: f.player, interfaceId: 3214, item: f.player.getInventory().getItems()[slot], itemId: clean, slot, handled: false, dropToGround: true };
  PM.emitItemDropPolicy(drop);
  assert.deepEqual([drop.handled, drop.dropToGround, held(f, clean), varbit(f, 3551)], [true, false, 0, 0]);
  f.player.getPacketSender().sendInterfaceRemoval();
  useOn(f, I.TROWEL, loc);
  ticks(f, 8);
  assert.equal(held(f, dirty), 1, "the same spot gives it again");
});

test("all six finds go to Tegdak in one conversation and bring the artefacts stage", async (t) => {
  const f = actor(t, [2512, 5562, 0], 2, { spots: 63 });
  give(f, [I.TROWEL], [I.SPECIMEN_BRUSH], ...SPOTS.map(([, , clean]) => [clean]));
  talk(f, core.NpcIdentifiers.TEGDAK);
  await clickThrough(f, () => stageOf(f) === 3);
  for (const [, , clean] of SPOTS) assert.equal(held(f, clean), 0);
  for (let id = 3551; id <= 3556; id++) assert.equal(varbit(f, id), 2, `varbit ${id}: handed in`);
});

test("a login re-sends the finds, and saves from the old stage order load on the live stages", (t) => {
  const relog = (f) => { PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() }); ticks(f, 1); };
  const dig = actor(t, [2512, 5562, 0], 2, { spots: 0b10001, "handed-in": 1, delivered: 0b10000 });
  relog(dig);
  assert.deepEqual([3551, 3552, 3555].map((id) => varbit(dig, id)), [1, 0, 2]);
  const counted = actor(t, [2512, 5562, 0], 2, { spots: 0b111, "handed-in": 2 });
  relog(counted);
  assert.deepEqual([3551, 3552, 3553].map((id) => varbit(counted, id)), [2, 2, 1], "an old save with only the count");

  const snipers = actor(t, [2938, 3450, 0], 6, { "snipers-dead": 3 });
  relog(snipers);
  assert.equal(stageOf(snipers), 7);
  const descended = actor(t, HOLE, 10);
  relog(descended);
  assert.equal(stageOf(descended), 9, "10 is only reached with the mace special used");
  const beaten = actor(t, HOLE, 10, { "mace-special-used": true });
  relog(beaten);
  assert.equal(stageOf(beaten), 10);
});

test("a save standing in the quest's own map is moved out of it", (t) => {
  const f = actor(t, [2400, 5540, 0], 9);
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(xyz(f.player.getLocation()), HOLE);
});

test("the snipers: the open ground is under fire, the tower is not left, and both deaths bring the kidnapping and the mace", async (t) => {
  const f = actor(t, [2960, 3500, 0], 6);
  ticks(f, 3);
  assert.equal(scene(f), "Another Slice of H.A.M. fight scene", "a stage-6 player in the village is in the fight");
  put(f, 2444, 5426);
  ticks(f, 8);
  assert.notDeepEqual(at(f), [2444, 5426, 0], "an arrow drives the player back out of the open");
  for (const [x, y] of [[2438, 5429], [2436, 5419], [2439, 5417], [2441, 5417]]) {
    put(f, x, y);
    ticks(f, 2);
    assert.deepEqual(at(f), [x, y, 0], "behind the buildings it is safe");
  }
  assert.equal(climb(f, 23531), true);
  ticks(f, 4);
  assert.deepEqual(at(f), [2443, 5417, 2]);
  assert.equal(varbit(f, 3560), 1, "slice_reached_snipers");
  const snipers = actors(f, core.NpcIdentifiers.H_A_M_ARCHER, core.NpcIdentifiers.H_A_M_MAGE);
  assert.deepEqual(snipers.map((npc) => xyz(copy(f).toSource(npc.getLocation()))), [[2447, 5417, 2], [2447, 5418, 2]]);

  // No room for the mace: it still comes, on the ground of the real village.
  while (!f.player.getInventory().isFull()) give(f, [I.SHARK]);
  for (const npc of snipers) npc.setHitpoints(0);
  for (const npc of snipers) core.World.getNpcs().remove(npc);
  until(f, () => stageOf(f) === 7, 6, "both dead");
  await clickThrough(f, () => stageOf(f) === 8 && !copy(f));
  ticks(f, 2);
  assert.deepEqual(at(f), [2957, 3507, 0]);
  assert.equal(varbit(f, 3564), 1);
  assert.equal(held(f, I.ANCIENT_MACE), 0);
  assert.ok(core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), I.ANCIENT_MACE, f.player.getLocation(), null), "the mace lies at the player's feet");
});

test("a player the snipers kill wakes at the respawn point, from the open ground and from the tower", (t) => {
  for (const [x, y, z] of [[2439, 5417, 0], [2443, 5417, 2]]) {
    const f = actor(t, [2960, 3500, 0], 6);
    ticks(f, 3);
    assert.equal(scene(f), "Another Slice of H.A.M. fight scene");
    put(f, x, y, z);
    ticks(f, 2);
    assert.deepEqual(at(f), [x, y, z]);
    f.player.setHitpoints(0);
    f.player.appendDeath();
    until(f, () => !copy(f), 20, "out of the copy");
    const woke = xyz(f.player.getLocation());
    assert.ok(Math.abs(woke[0] - 3222) <= 10 && Math.abs(woke[1] - 3218) <= 10, `woke at ${woke}`);
    ticks(f, 5);
    assert.deepEqual(xyz(f.player.getLocation()), woke, "and stays there");
    assert.equal(stageOf(f), 6);
  }
});

test("a lost mace costs 1,000 coins, also when the coins are what makes the room", async (t) => {
  const reclaim = async (f) => {
    talk(f, core.NpcIdentifiers.GENERAL_WARTFACE);
    for (let i = 0; i < 200 && held(f, I.ANCIENT_MACE) === 0 && (i < 3 || chatting(f)); i++) {
      const prompt = MultiChatboxPrompt.getPending(f.player);
      const rescue = prompt && JSON.stringify(prompt.options ?? prompt).includes("rescue Zanik");
      await clickThrough(f, () => true, { limit: 1 });
      await stepChat(f, rescue ? 2 : 1);
    }
  };
  const rich = actor(t, [2955, 3509, 0], 8, { "received-mace": true });
  give(rich, [I.COINS, 1500]);
  await reclaim(rich);
  assert.deepEqual([held(rich, I.ANCIENT_MACE), held(rich, I.COINS)], [1, 500]);

  const tight = actor(t, [2955, 3509, 0], 8, { "received-mace": true });
  give(tight, [I.COINS, 1000]);
  while (!tight.player.getInventory().isFull()) give(tight, [I.SHARK]);
  await reclaim(tight);
  assert.deepEqual([held(tight, I.ANCIENT_MACE), held(tight, I.COINS)], [1, 0]);

  const broke = actor(t, [2955, 3509, 0], 8, { "received-mace": true });
  give(broke, [I.COINS, 999]);
  await reclaim(broke);
  assert.deepEqual([held(broke, I.ANCIENT_MACE), held(broke, I.COINS)], [0, 999]);
});

async function stepChat(f, pick) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  if (MultiChatboxPrompt.getPending(f.player) || group === 219) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: pick }]);
  else if (f.player.getDialogueManager().isActive() && group >= 0) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 }]);
  tick(f);
}

async function enterTunnel(f, steps = 80) {
  assert.equal(climb(f, 23282), true);
  until(f, () => scene(f) === "Another Slice of H.A.M. tunnel scene", 8, "the tunnel's copy");
  for (let i = 0; i < steps; i++) await stepChat(f, 1);
}

test("the tunnel: a guard who finds the player in the corridor throws them out, and the side room hides them", async (t) => {
  const seen = actor(t, HOLE, 9);
  await enterTunnel(seen, 25); // the patrol sets off as the guard has run back
  put(seen, 2397, 5540, 0);
  until(seen, () => !copy(seen), 80, "caught");
  assert.deepEqual(at(seen), [3170, 3173, 0]);

  const hidden = actor(t, HOLE, 9);
  await enterTunnel(hidden);
  put(hidden, 2397, 5543, 0);
  const door = { player: hidden.player, object: loc(hidden, 23378), objectId: 23378, handled: false };
  PM.emitCustomEvent("door:toggle", door);
  assert.equal(door.handled, true);
  ticks(hidden, 90);
  assert.equal(scene(hidden), "Another Slice of H.A.M. tunnel scene", "the patrol walked by");
  assert.equal(varbit(hidden, 3558), 1);
});

const sigmund = (f) => actors(f, 5142, 5143, 5144, 5145, 5146)[0];
/** A hit of 12 as the engine hands it to the quest. */
function hitSigmund(f, combatType, method = null, accurate = true) {
  let damage = 12;
  PM.emitNpcHitModify(sigmund(f), {
    getCombatType: () => combatType, getCombatMethod: () => method, isAccurate: () => accurate,
    setTotalDamage: (value) => { damage = value; }, getTotalDamage: () => damage, getAttacker: () => f.player,
  });
  return damage;
}

test("Sigmund: prays against every style until the mace's special lands, is beaten, and the rescue opens the line", async (t) => {
  const f = actor(t, HOLE, 9, { "sigmund-exposed": true, "received-mace": true });
  const { CombatType, Skill } = core;
  climb(f, 23282);
  until(f, () => scene(f) === "Another Slice of H.A.M. railway scene", 8, "the speech is heard once: straight to the tracks");
  ticks(f, 4);
  for (const [type, form] of [[CombatType.MELEE, 5143], [CombatType.RANGED, 5144], [CombatType.MAGIC, 5145]]) {
    assert.equal(hitSigmund(f, type), 0);
    assert.equal(sigmund(f).getId(), form);
  }
  const health = f.player.getHitpoints();
  click(f, 23284);
  assert.equal(stageOf(f), 9, "Zanik is not untied with Sigmund standing there");
  ticks(f, 2);
  assert.ok(f.player.getHitpoints() <= health - 10, "Wiki: 10 damage for trying");

  const special = core.CombatSpecial.getById("ancient_mace").getCombatMethod();
  assert.equal(hitSigmund(f, CombatType.MELEE, special, false), 0, "a special that misses changes nothing");
  assert.equal(sigmund(f).getId(), 5143);
  assert.equal(hitSigmund(f, CombatType.MELEE, special), 12);
  assert.equal(sigmund(f).getId(), 5146);
  assert.equal(hitSigmund(f, CombatType.RANGED), 12);
  assert.equal(stageOf(f), 9);

  const death = { npc: sigmund(f), killer: f.player, preventDeath: false };
  assert.equal(PM.emitNpcBeforeDeath(death), true, "he does not die");
  ticks(f, 2);
  assert.equal(stageOf(f), 10, "capture tick 3904");
  for (let i = 0; i < 12; i++) await stepChat(f, 1);
  assert.equal(sigmund(f), undefined, "gone");

  const mining = f.player.getSkillManager().getExperience(Skill.MINING);
  const prayer = f.player.getSkillManager().getExperience(Skill.PRAYER);
  put(f, 2543, 5512, 0);
  click(f, 23284);
  await clickThrough(f, () => stageOf(f) === 11, { limit: 120 });
  until(f, () => f.player.getInterfaceId() === SCROLL_GROUP, 5, "the scroll");
  ticks(f, 10);
  assert.ok(copy(f), "the station's copy stays behind the scroll");
  f.player.getPacketSender().sendInterfaceRemoval();
  until(f, () => !copy(f), 5, "and goes with it");
  assert.deepEqual(at(f), [2483, 5538, 0]);
  assert.equal(f.player.getSkillManager().getExperience(Skill.MINING) - mining, 3000);
  assert.equal(f.player.getSkillManager().getExperience(Skill.PRAYER) - prayer, 3000);
  ticks(f, 8);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a player who leaves the tracks comes back to the fight, and after it to Zanik alone", (t) => {
  const f = actor(t, HOLE, 9, { "sigmund-exposed": true, "received-mace": true });
  climb(f, 23282);
  ticks(f, 8);
  assert.ok(sigmund(f));
  assert.equal(climb(f, 23504), true);
  ticks(f, 3);
  assert.deepEqual(at(f), HOLE);
  f.player.setAttribute(KEY + "mace-special-used", true);
  quest().setStage(f.player, 10);
  climb(f, 23282);
  ticks(f, 8);
  assert.equal(scene(f), "Another Slice of H.A.M. railway scene");
  assert.equal(sigmund(f), undefined);
});

test("the journal has an entry for every stage", (t) => {
  const f = actor(t, [2957, 3450, 0], 1);
  const seen = new Set();
  for (let stage = 0; stage <= 11; stage++) {
    quest().setStage(f.player, stage);
    const lines = quest().buildJournal(f.player, quest());
    assert.ok(lines.length > 0 && lines.every((line) => typeof line === "string"), `stage ${stage}`);
    seen.add(lines.join("\n"));
  }
  assert.ok(seen.size >= 9, "the journal moves on with the quest");
});
