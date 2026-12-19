// Run after `yarn build`: node --test tests/heroes-quest-fire-feather.test.cjs
//
// Heroes' Quest: the Entrana firebird and the Ice Queen drop the fire feather and the ice gloves to the ground
// through their drop tables, and the quest no longer hands either straight into the bag. The fire feather is taken
// only with ice gloves (or smiths gloves (i)) worn; without them the player says "Ouch!", takes about an eighth of
// their Hitpoints and gets "It is too hot to take. You need something cold to pick it up with." (Wiki: Fire feather
// 15399520; Transcript:Heroes' Quest 15400788). Before the quest, after it, and with a feather already owned, the
// player gets the Wiki's "It looks dangerously hot, and you have no reason to take it.", after the quest the firebird
// drops no feather ("cannot be re-obtained"), and Telekinetic Grab never takes the feather. Real plugins, a real Player, the
// real ground-item manager. No client ran.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ItemOnGround, State } = require("../dist/game/entity/impl/grounditem/ItemOnGround");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

let core;
let quest;
let index = 7600;
const FEATHER_TILE = [2847, 3384, 0];
const FIRE_FEATHER = 1583;
const ICE_GLOVES = 1580;
const SMITHS_GLOVES_I = 27031;
const FIREBIRD = 4927;
const ICE_QUEEN = 4922;
const ICE_QUEEN_TILE = [2866, 9956, 0];
const STAGE_STARTED = 1;
const STAGE_COMPLETE = 15;
const HOT = "It is too hot to take. You need something cold to pick it up with.";
const NO_REASON = "It looks dangerously hot, and you have no reason to take it.";

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(FEATHER_TILE[0], FEATHER_TILE[1]);
  core.RegionManager.loadMapFiles(ICE_QUEEN_TILE[0], ICE_QUEEN_TILE[1]);
  quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "heroes_quest");
});
after(() => PM.emitServerShutdown({}));

function actor(t, { stage = STAGE_STARTED, hitpoints = 40, worn = null, carried = [], banked = [], pending = 0 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++);
  p.setUsername("feather" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...FEATHER_TILE));
  p.needsPlacement = false;
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  quest.setStage(p, stage);
  p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, hitpoints);
  if (worn !== null) p.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(worn, 1));
  for (const id of carried) p.getInventory().adds(id, 1);
  for (const [id, amount] of banked) p.getBank(0).add(new core.Item(id, amount));
  const queue = p.getCombat().getHitQueue();
  if (pending) queue.addPendingDamage([new core.HitDamage(pending, core.HitMask.RED)]);
  const messages = [];
  const overheads = [];
  const hits = [];
  const events = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (text) => { messages.push(String(text)); events.push("message"); });
  const forceChat = p.forceChat.bind(p);
  p.forceChat = (text) => { overheads.push(text); events.push("overhead"); return forceChat(text); };
  const add = queue.addPendingDamage.bind(queue);
  const masks = [];
  queue.addPendingDamage = (damages) => {
    hits.push(...damages.map((d) => d.getDamage()));
    masks.push(...damages.map((d) => d.getHitmask()));
    events.push("hit");
    return add(damages);
  };
  const feather = new ItemOnGround(State.SEEN_BY_EVERYONE, undefined, new core.Location(...FEATHER_TILE),
    new core.Item(FIRE_FEATHER, 1), false, -1, null);
  core.ItemOnGroundManager.register(feather);
  t.after(() => {
    core.ItemOnGroundManager.deregister?.(feather);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    core.TaskManager.cancelTasks(p);
    core.TaskManager.cancelTasks(p.getIndex());
    p.setRegistered(false);
  });
  return {
    p, messages, overheads, hits, masks, events, feather,
    take: () => core.ItemOnGroundManager.pickup(p, feather),
    held: () => p.getInventory().getAmount(FIRE_FEATHER),
    onGround: () => core.World.getItems().includes(feather) && !feather.isPendingRemoval(),
  };
}

/** The item ids the NPC's own drop table rolls for this player. */
function tableDrops(p, npcId) {
  const npc = { getId: () => npcId, getLocation: () => new core.Location(...FEATHER_TILE) };
  const request = { player: p, npcId, npc, drops: [] };
  PM.emitCustomEvent("npc-drops:roll-table", request);
  return request.drops.map((drop) => drop.itemId);
}

for (const [name, npcId, itemId, tile] of [
  ["the Entrana firebird", FIREBIRD, FIRE_FEATHER, [2849, 3386, 0]],
  ["the Ice Queen", ICE_QUEEN, ICE_GLOVES, ICE_QUEEN_TILE],
]) {
  test(`${name}: the kill drops one quest item to the ground for the killer, and puts none in the bag`, (t) => {
    const f = actor(t);
    assert.deepEqual(tableDrops(f.p, npcId).filter((id) => id === itemId), [itemId], "one from the table");
    const npc = core.NPC.create(npcId, new core.Location(...tile));
    PM.emitNpcDeath({ npc, npcId, killer: f.p, player: f.p, location: npc.getLocation() });
    const dropped = core.World.getItems().filter((item) => item.getItem().getId() === itemId && !item.isPendingRemoval()
      && item.getPosition().getX() === tile[0] && item.getPosition().getY() === tile[1]);
    t.after(() => dropped.forEach((item) => core.ItemOnGroundManager.deregister?.(item)));
    assert.equal(dropped.length, 1, "one on the NPC's tile");
    assert.equal(dropped[0].getOwner(), f.p.getUsername(), "the killer's");
    assert.equal(f.p.getInventory().getAmount(itemId), 0, "nothing straight into the bag");
    assert.deepEqual(f.messages, []);
  });
}

test("after the quest the Entrana firebird drops no feather (Wiki: \"cannot be re-obtained\"); before it, it does", (t) => {
  const tile = [2849, 3386, 0];
  for (const [stage, expected] of [[STAGE_COMPLETE, 0], [0, 1]]) {
    const f = actor(t, { stage });
    const npc = core.NPC.create(FIREBIRD, new core.Location(...tile));
    PM.emitNpcDeath({ npc, npcId: FIREBIRD, killer: f.p, player: f.p, location: npc.getLocation() });
    const dropped = core.World.getItems().filter((item) => item.getItem().getId() === FIRE_FEATHER
      && !item.isPendingRemoval() && item.getOwner() === f.p.getUsername());
    t.after(() => dropped.forEach((item) => core.ItemOnGroundManager.deregister?.(item)));
    assert.equal(dropped.length, expected, `stage ${stage}`);
  }
});

for (const [name, setup] of [["no gloves", {}], ["ice gloves carried, not worn", { carried: [ICE_GLOVES] }]]) {
  test(`the feather with ${name}: "Ouch!", an eighth of the Hitpoints, the hot message, and it stays`, (t) => {
    const f = actor(t, setup);
    f.take();
    assert.deepEqual(f.events, ["overhead", "hit", "message"], "called in the transcript's order");
    assert.deepEqual(f.overheads, ["Ouch!"]);
    assert.deepEqual(f.hits, [5], "floor(40 / 8)");
    assert.deepEqual(f.masks, [core.HitMask.RED], "a red hitsplat");
    assert.deepEqual(f.messages, [HOT]);
    assert.equal(f.held(), 0);
    assert.equal(f.onGround(), true);
  });
}

for (const [name, gloves] of [["ice gloves", ICE_GLOVES], ["smiths gloves (i)", SMITHS_GLOVES_I]]) {
  test(`the feather with ${name} worn: taken, no burn, no message`, (t) => {
    const f = actor(t, { worn: gloves });
    f.take();
    assert.equal(f.held(), 1);
    assert.equal(f.onGround(), false);
    assert.deepEqual([f.overheads, f.hits, f.messages], [[], [], []]);
  });
}

for (const [hitpoints, expected] of [[99, [12]], [15, [1]], [9, [1]], [7, [1]], [2, [1]], [1, []]]) {
  test(`the burn at ${hitpoints} Hitpoint${hitpoints === 1 ? "" : "s"}: ${expected.length ? expected[0] : "none"} (rounded down, at least 1, never the last Hitpoint)`, (t) => {
    const f = actor(t, { hitpoints });
    f.take();
    assert.deepEqual(f.hits, expected);
    assert.deepEqual(f.messages, [HOT]);
  });
}

test("the burn counts damage queued: 10 Hitpoints with 9 queued takes none", (t) => {
  const f = actor(t, { hitpoints: 10, pending: 9 });
  f.take();
  assert.deepEqual(f.hits, []);
  assert.deepEqual(f.messages, [HOT]);
});

// HeroesQuest-PhoenixGangPt2 (revision 243.1): with a feather already owned, live answers "You already have one."
const ALREADY_OWNED = "You already have one. You don't need another.";
for (const [name, setup, line, source] of [
  ["before the quest", { stage: 0 }, NO_REASON, "the Wiki's \"no reason to take it\""],
  ["after the quest, left on the ground from an earlier kill", { stage: STAGE_COMPLETE, worn: ICE_GLOVES }, NO_REASON, "the Wiki's \"no reason to take it\""],
  ["with a feather already held", { worn: ICE_GLOVES, carried: [FIRE_FEATHER] }, ALREADY_OWNED, "the capture's \"already have one\""],
  ["with a feather in the bank", { worn: ICE_GLOVES, banked: [[FIRE_FEATHER, 1]] }, ALREADY_OWNED, "the capture's \"already have one\""],
]) {
  test(`the feather ${name}: ${source}, no burn, and it stays`, (t) => {
    const f = actor(t, setup);
    const held = f.held();
    f.take();
    assert.deepEqual(f.messages, [line]);
    assert.deepEqual([f.overheads, f.hits], [[], []]);
    assert.equal(f.held(), held);
    assert.equal(f.onGround(), true);
  });
}

test("a bank placeholder for the feather is no feather: taken with ice gloves worn", (t) => {
  const f = actor(t, { worn: ICE_GLOVES, banked: [[FIRE_FEATHER, 0]] });
  f.take();
  assert.equal(f.held(), 1);
  assert.deepEqual(f.messages, []);
});

test("Telekinetic Grab on the feather: refused with the Wiki's line even with ice gloves, and no transfer lands", (t) => {
  const f = actor(t, { worn: ICE_GLOVES });
  const request = { player: f.p, groundItem: f.feather, allow: true };
  PM.emitCustomEvent("magic:can-telekinetic-grab", request);
  assert.equal(request.allow, false);
  assert.deepEqual(f.messages, ["I can't use Telekinetic Grab on this object."]);
  assert.equal(core.ItemOnGroundManager.transferToInventory(f.p, f.feather, "telegrab"), 0);
  assert.equal(f.held(), 0);
  assert.equal(f.onGround(), true);
});

test("other ground items are left alone: ice gloves are taken without gloves worn, and Telekinetic Grab on them lands", (t) => {
  const f = actor(t);
  const spawnGloves = () => {
    const gloves = new ItemOnGround(State.SEEN_BY_EVERYONE, undefined, new core.Location(...FEATHER_TILE),
      new core.Item(ICE_GLOVES, 1), false, -1, null);
    core.ItemOnGroundManager.register(gloves);
    t.after(() => core.ItemOnGroundManager.deregister?.(gloves));
    return gloves;
  };
  core.ItemOnGroundManager.pickup(f.p, spawnGloves());
  assert.equal(f.p.getInventory().getAmount(ICE_GLOVES), 1);
  const grabbed = spawnGloves();
  const request = { player: f.p, groundItem: grabbed, allow: true };
  PM.emitCustomEvent("magic:can-telekinetic-grab", request);
  assert.equal(request.allow, true);
  assert.equal(core.ItemOnGroundManager.transferToInventory(f.p, grabbed, "telegrab"), 1);
  assert.deepEqual([f.overheads, f.hits, f.messages], [[], [], []]);
});
