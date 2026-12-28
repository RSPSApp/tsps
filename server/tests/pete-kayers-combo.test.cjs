// Run after `yarn build`: node --test tests/pete-kayers-combo.test.cjs
//
// Combo Eating: every plugin loaded, food eaten by client clicks through ClientConnection.dispatch, and each tick in the
// server's own order (World.process): the challenge's task, the player's clicks, the hits that land, then the timers.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pete-kayers-combo");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const Common = require("../plugins/minigames/petekayer/Common.PeteKayer");
const Session = require("../plugins/minigames/petekayer/Session.PeteKayer");
const Combo = require("../plugins/minigames/petekayer/Combo.PeteKayer");
const Completion = require("../plugins/minigames/petekayer/Completion.PeteKayer");
const { besideInventory } = require("../plugins/interface/WindowItems");

const { data } = Common;
const { combo } = data;
const { EXTENDED } = Combo._test;
const BESIDE_PETE = [3139, 3631];
const BESIDE_BLINK = [2660, 5929];
const INVENTORY = 149;
const FULL = 99;
const BREWS = [4, 3, 2, 1].map((doses) => `br_${doses}dosepotionofsaradomin`);
const EMPTY_VIAL = "br_vial_empty";
const SHARK = 0;
const BREW = 1;
const KARAMBWAN = 2;
const TRIPLE = [SHARK, BREW, KARAMBWAN];
const FOODS = ["br_shark", "br_1dosepotionofsaradomin", "br_tbwt_cooked_karambwan"];
const CRATE_SLOT = 27;
const KIT_ROWS = 9;
const COLUMNS = 4;
const OPTIONS = 219;
const GUIDE_PRICES = [387, 3];
const ADD_ALL = [464, 10];

let core;
let cycle = 1000;
let next = 5800;
const D = () => core.CacheDefinitions;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...BESIDE_PETE);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("comboqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(BESIDE_PETE[0], BESIDE_PETE[1], 0));
  p.setNeedsPlacement(false);
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    Session.end(p);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, inv: p.getInventory(), sender: p.getPacketSender(), row: 0 };
}

const varbit = (f, name) => f.sender.getVarbit(D().getVarbitId(name));
const stage = (f) => varbit(f, "pvptut_score_combo_eating_stage");
const score = (f) => varbit(f, "pvptut_score_combo_eating");
const itemAt = (f, slot) => f.inv.getItems()[slot]?.getId() ?? -1;
const count = (f, id) => f.inv.getItems().filter((item) => item?.getId() === id).length;

function begin(f) {
  const session = Session.start(f.p, Common.row(Combo.NAME), Combo.begin);
  f.p.setNeedsPlacement(false);
  clickAway(f);
  return session;
}

/** Closes what Pete is saying, as walking off does. */
function clickAway(f) {
  if (f.sender.getChatboxGroupId() >= 0) f.sender.sendInterfaceRemoval();
}

/** Walks to Pete, asks him, and takes one of his two options (1-based). */
async function askPete(f, session, option) {
  const send = async (packet) => {
    await f.c.dispatch([packet]);
    f.c.processTurnPackets();
  };
  f.row = 0;
  f.p.setLocation(session.pete.getLocation().transform(1, 0));
  await send({ type: "npc_option", index: session.pete.getIndex(), clickType: 1 });
  for (let i = 0; i < 6 && f.sender.getChatboxGroupId() < 0; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    await tick(f);
  }
  assert.deepEqual(f.p.getDialogueManager().getCurrent().getOptions(), [combo.ask.extended, combo.ask.leave]);
  await send({ type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: option });
}

function step(f, session, tile = BESIDE_BLINK) {
  f.p.setLocation(session.area.at(tile));
}

async function click(f, slot, option) {
  const itemId = itemAt(f, slot);
  const op = D().getItem(itemId)?.inventoryActions.indexOf(option) ?? -1;
  if (op < 0) return;
  await f.c.dispatch([{ type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum: op + 2, slot, itemId }]);
  f.c.processTurnPackets();
}

async function useOn(f, slot, targetSlot) {
  const target = { kind: "inventory", slot: targetSlot, id: itemAt(f, targetSlot) };
  await f.c.dispatch([{ type: "inventory_use_on", slot, itemId: itemAt(f, slot), target }]);
  f.c.processTurnPackets();
}

const held = (f) => f.inv.getItems().map((item) => item?.getId() ?? -1).filter((id) => id > 0).sort((a, b) => a - b);

/** No test runs this long: a round that never ends fails instead of hanging. */
const MOST_TICKS = 5000;

/** One server tick, with the next of each given food eaten in it. */
async function tick(f, foods = []) {
  f.ticks = (f.ticks ?? 0) + 1;
  assert.ok(f.ticks < MOST_TICKS, "the round never ends");
  core.TaskManager.process();
  f.p.setNeedsPlacement(false);
  for (const food of foods) {
    const slot = f.inv.getItems().findIndex((item) => item?.getId() === D().getObjId(FOODS[food]));
    if (slot >= 0) await click(f, slot, food === BREW ? "Drink" : "Eat");
  }
  if (foods.length) f.row++;
  f.p.getCombat().getHitQueue().process(++cycle);
  f.p.getTimers().process();
}

/** Beside Blink with nothing left to read, and past the pause that follows a stage, to the tick the round begins. */
async function stepUp(f, session) {
  f.row = 0;
  clickAway(f);
  step(f, session);
  for (let i = 0; i <= combo.restTicks && !session.round; i++) await tick(f);
}

/** Plays the round that is about to begin, eating as `eats` says ({ [the tick after which it is seen]: foods }). */
async function play(f, session, eats) {
  await stepUp(f, session);
  const from = session.stage;
  const lows = [];
  while (session.round && session.stage === from && !session.fallen) {
    await tick(f, eats[session.round.tick]);
    lows.push(f.p.getHitpoints());
  }
  return Math.min(...lows);
}

const WINNING = {
  1: { 3: [SHARK, KARAMBWAN] },
  2: { 4: TRIPLE },
  3: { 4: TRIPLE },
  4: { 4: TRIPLE, 7: TRIPLE, 10: TRIPLE, 15: TRIPLE, 18: TRIPLE, 21: TRIPLE, 26: TRIPLE },
};

async function reach(f, session, wanted) {
  while (session.stage < wanted) {
    const at = session.stage;
    await play(f, session, WINNING[at]);
    assert.equal(session.fallen === true, false, `stage ${at} is won by eating as the Wiki says`);
    if (at === combo.stages.length) await askPete(f, session, 1);
    assert.equal(session.stage, at + 1);
  }
}

test("the kit has nine each of shark, brew and karambwan, and the crate that refills them", async (t) => {
  const f = actor(t);
  const session = begin(f);
  const names = [0, 1, 2, CRATE_SLOT].map((slot) => D().getItem(itemAt(f, slot)).name);
  assert.deepEqual(names, ["Shark", "Saradomin brew(1)", "Cooked karambwan", "Supply crate"]);
  const shark = itemAt(f, 0);
  for (const name of FOODS) assert.equal(count(f, D().getObjId(name)), KIT_ROWS, name);
  assert.equal(stage(f), 1);
  f.p.setHitpoints(10);
  for (const column of TRIPLE) await click(f, column, column === BREW ? "Drink" : "Eat");
  assert.equal(f.p.getHitpoints(), 64, "10 + 20 + 16 + 18, in one tick");
  assert.notEqual(itemAt(f, 0), shark);
  await click(f, CRATE_SLOT, "Open");
  assert.equal(count(f, shark), KIT_ROWS, "the crate fills the same slots");
  assert.equal(session.stage, 1);
});

test("nothing happens until the player steps up to Blink, who is then joined by Walter Blue's freeze", async (t) => {
  const f = actor(t);
  const session = begin(f);
  for (let i = 0; i < 20; i++) await tick(f);
  assert.equal(session.round === null, true);
  assert.equal(f.p.getHitpoints(), FULL);
  step(f, session);
  await tick(f);
  await tick(f);
  assert.equal(f.p.getTimers().has(core.TimerKey.FREEZE), true, "held in place");
});

test("every opponent stands on open ground, clear of the player and each other", async (t) => {
  const f = actor(t);
  const session = begin(f);
  for (let wanted = 1; wanted <= combo.stages.length; wanted++) {
    await stepUp(f, session);
    const seen = new Set();
    while (session.stage === wanted && session.round) {
      for (const npc of session.round.cast.values()) {
        const at = npc.getLocation();
        assert.equal(core.RegionManager.blocked(at, session.area), false, `${npc.getId()} in stage ${wanted}`);
        assert.equal(at.equals(f.p.getLocation()), false);
        seen.add(npc.getId());
      }
      const tiles = [...session.npcs].map((npc) => npc.getLocation().toString());
      assert.equal(new Set(tiles).size, tiles.length, `one tile each in stage ${wanted}`);
      await tick(f, WINNING[wanted][session.round.tick]);
    }
    const named = combo.stages[wanted - 1].events.flatMap((event) => (event.npc && event.npc !== combo.partner ? [D().getNpcId(event.npc)] : []));
    assert.deepEqual([...seen].sort(), [...new Set(named)].sort(), `nobody but stage ${wanted}'s own opponents`);
    assert.equal(session.npcs.size, 2, "only Blink and Pete stay between rounds");
  }
});

test("each stage is won by the foods the Wiki names, with 5 hitpoints to spare", async (t) => {
  const f = actor(t);
  const session = begin(f);
  for (let wanted = 1; wanted <= combo.stages.length; wanted++) {
    assert.equal(stage(f), wanted);
    assert.equal(await play(f, session, WINNING[wanted]), 5, `stage ${wanted}`);
    assert.equal(f.p.getHitpoints(), FULL, "a new stage begins with full hitpoints");
    assert.equal(count(f, D().getObjId("br_shark")), KIT_ROWS, "and a full kit");
    assert.equal(session.round === null, true);
  }
  assert.equal(varbit(f, "pvptut_combo_eating_complete"), 1);
});

test("a click on food as a stage ends closes what Pete says, and still leaves a pause before the next", async (t) => {
  const f = actor(t);
  const session = begin(f);
  await play(f, session, WINNING[1]);
  assert.equal(session.stage, 2);
  assert.equal(f.sender.getChatboxGroupId() >= 0, true);
  for (let i = 0; i < combo.restTicks; i++) {
    await click(f, SHARK, "Eat");
    assert.equal(f.sender.getChatboxGroupId(), -1);
    await tick(f);
    assert.equal(session.round === null, true, `tick ${i + 1}`);
  }
  await tick(f);
  assert.equal(session.round !== null, true);
});

test("the next stage waits until Pete has been heard, for a player who stays beside Blink", async (t) => {
  const f = actor(t);
  const session = begin(f);
  await play(f, session, WINNING[1]);
  assert.equal(session.stage, 2);
  assert.equal(Session.beside(f.p, session.partner), true);
  for (let i = 0; i < combo.restTicks * 2; i++) await tick(f);
  assert.equal(session.round === null, true);
  clickAway(f);
  await tick(f);
  assert.equal(session.round !== null, true);
});

test("one food too few, or a tick too late, starts the same stage over and never kills", async (t) => {
  const f = actor(t);
  const session = begin(f);
  const losing = {
    1: [{}, { 3: [SHARK] }, { 3: [KARAMBWAN] }],
    2: [{}, { 4: [SHARK, KARAMBWAN] }, { 6: TRIPLE }],
    3: [{}, { 4: [SHARK, KARAMBWAN] }, { 5: TRIPLE }],
    4: [{}, { ...WINNING[4], 4: [] }, { ...WINNING[4], 15: [SHARK, KARAMBWAN] }, { ...WINNING[4], 26: [] }],
  };
  for (let wanted = 1; wanted <= combo.stages.length; wanted++) {
    await reach(f, session, wanted);
    for (const eats of losing[wanted]) {
      await play(f, session, eats);
      assert.equal(session.fallen, true, `stage ${wanted} with ${JSON.stringify(eats)}`);
      await tick(f);
      assert.equal(f.p.isDying === true, false);
      assert.equal(session.stage, wanted, "the same stage again");
      assert.equal(score(f), 0);
      assert.equal(f.p.getHitpoints(), FULL);
      assert.equal(count(f, D().getObjId("br_shark")), KIT_ROWS, "a full kit again");
      assert.equal(f.p.getTimers().has(core.TimerKey.FREEZE), false);
      assert.equal(session.npcs.size, 2);
      assert.equal(Session.beside(f.p, session.partner), false, "back where the challenge began");
    }
  }
});

test("the last stage counts each pair of opponents survived", async (t) => {
  const f = actor(t);
  const session = begin(f);
  await reach(f, session, 4);
  await stepUp(f, session);
  const counts = [];
  while (session.stage === 4 && session.round) {
    counts[session.round.tick] = score(f);
    await tick(f, WINNING[4][session.round.tick]);
  }
  assert.deepEqual([counts[5], counts[6], counts[16], counts[17], counts[27]], [0, 1, 1, 2, 2]);
});

test("a brew doesn't lift hitpoints over 99 in the challenge, and does outside it", async (t) => {
  const f = actor(t);
  begin(f);
  await click(f, BREW, "Drink");
  assert.equal(f.p.getHitpoints(), FULL);
  const g = actor(t);
  g.p.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, FULL, false);
  g.p.setHitpoints(FULL);
  g.inv.setItem(0, new core.Item(core.ItemIdentifiers.SARADOMIN_BREW_1_, 1));
  await click(g, 0, "Drink");
  assert.equal(g.p.getHitpoints(), 115);
});

test("overhead prayers can't be used", async (t) => {
  const f = actor(t);
  f.p.getSkillManager().setMaxLevels(core.Skill.PRAYER, FULL, false);
  f.p.getSkillManager().setCurrentLevel(core.Skill.PRAYER, FULL, true);
  assert.equal(core.PrayerHandler.canUse(f.p, core.PrayerData.PROTECT_FROM_MELEE, false), true, "outside it they can");
  begin(f);
  for (const name of ["PROTECT_FROM_MELEE", "PROTECT_FROM_MISSILES", "PROTECT_FROM_MAGIC", "REDEMPTION"]) {
    assert.equal(core.PrayerHandler.canUse(f.p, core.PrayerData[name], false), false, name);
  }
});

test("the kit stays behind, and the player's own things and anything gained come out", async (t) => {
  const f = actor(t);
  const own = core.ItemIdentifiers.SHARK;
  const gained = core.ItemIdentifiers.COAL;
  const vial = D().getObjId(EMPTY_VIAL);
  f.inv.setItem(0, new core.Item(own, 1));
  begin(f);
  f.inv.setItem(SHARK, new core.Item(gained, 1));
  await click(f, CRATE_SLOT, "Open");
  assert.equal(itemAt(f, SHARK), gained, "the crate leaves other items alone");
  await click(f, BREW, "Drink");
  assert.equal(itemAt(f, BREW), vial);
  Session.end(f.p);
  assert.deepEqual(held(f), [own, gained].sort((a, b) => a - b), "not the vial either");
});

test("a save made in the challenge has none of the kit, and what the player gained", async (t) => {
  const f = actor(t);
  const { Item, ItemIdentifiers: Ids } = core;
  f.inv.setItem(4, new Item(Ids.SHARK, 1));
  begin(f);
  await useOn(f, BREW + COLUMNS, BREW);
  await click(f, BREW + 2 * COLUMNS, "Drink");
  f.inv.setItem(SHARK, new Item(Ids.COAL, 1));
  const g = actor(t);
  PlayerSave.fromPlayer(f.p).applyToPlayer(g.p);
  assert.deepEqual(held(g), [Ids.SHARK, Ids.COAL].sort((a, b) => a - b));
  assert.equal(itemAt(g, 4), Ids.SHARK);
});

/** The player's own coal and the kit's sharks in Guide prices (it takes no brew or karambwan), and a full kit beside it. */
async function kitInWindow(t) {
  const { Item, ItemIdentifiers: Ids } = core;
  const f = actor(t);
  begin(f);
  const shark = itemAt(f, SHARK);
  f.inv.setItem(SHARK, new Item(Ids.COAL, 1));
  for (const [group, child] of [GUIDE_PRICES, ADD_ALL]) {
    await f.c.dispatch([{ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
    f.c.processTurnPackets();
  }
  const inside = f.p.__priceCheckerContainer.getValidItems().map((item) => item.getId());
  assert.deepEqual([inside.filter((id) => id === Ids.COAL).length, inside.filter((id) => id === shark).length], [1, KIT_ROWS - 1]);
  for (const [slot, id] of Combo._test.kit(f.p)) f.inv.setItem(slot, new Item(id, 1));
  assert.equal(f.inv.getFreeSlots(), 0);
  return f;
}

for (const [way, leave] of [["Quick-exit", (f) => Session.end(f.p)], ["a logout", (f) => f.p.onLogout()]]) {
  test(`none of the kit leaves through Guide prices with ${way}, and the player's own item does`, async (t) => {
    const { ItemIdentifiers: Ids, ItemOnGroundManager } = core;
    const f = await kitInWindow(t);
    leave(f);
    assert.equal(Session.sessionOf(f.p) === null, true);
    assert.deepEqual(held(f), [Ids.COAL]);
    assert.equal(besideInventory(f.p).length, 0);
    assert.equal(ItemOnGroundManager.ownedBy(f.p.getUsername()).length, 0);
  });
}

test("the player's own item that falls on the arena's ground is saved and leaves with them", async (t) => {
  const { ItemIdentifiers: Ids, ItemOnGroundManager } = core;
  const f = await kitInWindow(t);
  const lying = () => ItemOnGroundManager.ownedBy(f.p.getUsername()).filter((ground) => ground.getItem().getId() === Ids.COAL).length;
  f.sender.sendInterfaceRemoval();
  assert.equal(lying(), 1, "closing the window with a full inventory");
  const g = actor(t);
  PlayerSave.fromPlayer(f.p).applyToPlayer(g.p);
  assert.deepEqual(held(g), [Ids.COAL]);
  assert.equal(lying(), 1, "the save left it there");
  Session.end(f.p);
  assert.deepEqual(held(f), [Ids.COAL]);
  assert.equal(ItemOnGroundManager.ownedBy(f.p.getUsername()).length, 0);
});

test("what the player dropped outside stays there, once", (t) => {
  const { Item, ItemIdentifiers: Ids, ItemOnGroundManager } = core;
  const f = actor(t);
  const ground = ItemOnGroundManager.registerLocation(f.p, new Item(Ids.COAL, 1), f.p.getLocation().clone());
  t.after(() => ItemOnGroundManager.deregister(ground));
  const lying = () => ItemOnGroundManager.ownedBy(f.p.getUsername()).filter((item) => item.getItem().getId() === Ids.COAL).length;
  assert.equal(lying(), 1);
  begin(f);
  const g = actor(t);
  PlayerSave.fromPlayer(f.p).applyToPlayer(g.p);
  assert.equal(count(g, Ids.COAL), 0, "not in a save");
  Session.end(f.p);
  assert.equal(count(f, Ids.COAL), 0, "nor in the inventory");
  assert.equal(lying(), 1);
});

test("the kit can't be turned into coins", async (t) => {
  const { Item, ItemIdentifiers: Ids } = core;
  const f = actor(t);
  begin(f);
  f.p.getSkillManager().setCurrentLevel(core.Skill.MAGIC, 99, true);
  f.inv.setItem(CRATE_SLOT, new Item(Ids.NATURE_RUNE, 5));
  f.inv.setItem(CRATE_SLOT - 1, new Item(Ids.FIRE_RUNE, 25));
  const spell = D().getSpellByName("High Level Alchemy");
  const brew = itemAt(f, BREW);
  await f.c.dispatch([{ type: "widget_target", sourceWidgetId: spell.widgetId, sourceItemId: spell.itemId, sourceSlot: -1, targetItemId: brew, targetSlot: BREW, targetWidgetId: INVENTORY << 16 }]);
  f.c.processTurnPackets();
  assert.equal(itemAt(f, BREW), brew);
  assert.equal(count(f, Ids.COINS), 0);
  assert.equal(f.inv.getAmount(Ids.NATURE_RUNE), 5);
});

test("brews poured together are still the kit's: the crate takes their place and none leaves", async (t) => {
  const f = actor(t);
  begin(f);
  const brews = BREWS.map((name) => D().getObjId(name));
  const [four, three, two] = brews;
  for (const [index, poured] of [two, three, four].entries()) {
    await useOn(f, BREW + COLUMNS * (index + 1), BREW);
    assert.equal(itemAt(f, BREW), poured, `${index + 2} doses`);
    core.TaskManager.process();
    f.p.getTimers().process();
  }
  Session.end(f.p);
  assert.deepEqual(held(f), []);
  begin(f);
  await useOn(f, BREW + COLUMNS, BREW);
  assert.equal(itemAt(f, BREW), two);
  await click(f, CRATE_SLOT, "Open");
  assert.equal(count(f, two), 0, "no stock of fuller ones builds up");
  assert.equal(count(f, brews.at(-1)), KIT_ROWS);
});

/** Eats `foods` whenever they are ready and there is room for them, for up to `attacks` attacks. */
async function endure(f, session, foods, attacks) {
  const { firstAt, everyTicks } = combo.extended;
  let ready = 0;
  await askPete(f, session, 1);
  while (!session.fallen && session.round.tick < firstAt + everyTicks * attacks + 1) {
    const { tick: now } = session.round;
    const eating = now >= ready && f.p.getHitpoints() <= FULL - 20;
    if (eating && f.row >= KIT_ROWS) {
      await click(f, CRATE_SLOT, "Open");
      f.row = 0;
    }
    if (eating) ready = now + 3;
    await tick(f, eating ? foods : []);
  }
}

test("the extended challenge counts attacks survived, keeps the best, and falling starts the count again", async (t) => {
  const f = actor(t);
  const session = begin(f);
  await reach(f, session, EXTENDED);
  const best = () => varbit(f, "pvptut_combo_eating_highest_count");
  await endure(f, session, [SHARK, KARAMBWAN], 60);
  assert.equal(session.fallen, true, "two foods at a time fall behind");
  const fewer = best();
  await tick(f);
  assert.equal(score(f), 0);
  assert.equal(session.stage, EXTENDED);
  await endure(f, session, TRIPLE, 60);
  assert.equal(session.fallen === true, false, "three foods at a time keep up");
  assert.ok(score(f) >= 59, `score ${score(f)}`);
  assert.equal(best(), score(f));
  assert.ok(best() > fewer);
  const reached = best();
  for (let i = 0; i < 40 && !session.fallen; i++) await tick(f);
  await tick(f);
  assert.equal(score(f), 0);
  assert.ok(best() >= reached, "the best stays");
});

test("the first completion leaves 100 manta rays and 50 karambwans to claim, once", async (t) => {
  const f = actor(t);
  for (const skill of core.Skill.values()) f.p.getSkillManager().setMaxLevels(skill, FULL, false);
  const amounts = () => data.challenges[Combo.NAME].rewards.map(([name]) => f.inv.getAmount(core.ItemDefinition.forId(D().getObjId(name)).getNoteId()));
  for (let visit = 0; visit < 2; visit++) {
    const session = begin(f);
    await reach(f, session, EXTENDED);
    Session.end(f.p);
    assert.equal(Completion.due(f.p).length, visit === 0 ? 1 : 0);
    Completion.claim(f.p);
    f.p.setLocation(new core.Location(BESIDE_PETE[0], BESIDE_PETE[1], 0));
    assert.deepEqual(amounts(), [100, 50], `after visit ${visit + 1}`);
  }
});
