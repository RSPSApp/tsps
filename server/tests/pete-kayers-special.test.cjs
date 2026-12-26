// Run after `yarn build`: node --test tests/pete-kayers-special.test.cjs
//
// Special Attacks: every plugin loaded, real clicks, and each tick in the server's own order: the challenge's task, then
// the opponents' turn (the hits that land on them), then the player's (clicks, timers, combat).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pete-kayers-special");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");

const Common = require("../plugins/minigames/petekayer/Common.PeteKayer");
const Session = require("../plugins/minigames/petekayer/Session.PeteKayer");
const Special = require("../plugins/minigames/petekayer/Special.PeteKayer");

const { data } = Common;
const { special } = data;
const { overhead, practice } = special;
const { PRACTICE } = Special._test;
const BESIDE_PETE = [3139, 3631];
const INVENTORY = 149;
const WEAPON = 3;
const OPTIONS = 219;
const [TALK_TO, ATTACK, QUICK_EXIT] = [1, 2, 3];
const [START, , PRAYERS, MOVEMENT, STOP] = [1, 2, 3, 4, 5];

let core;
let cycle = 1000;
let next = 6300;
const D = () => core.CacheDefinitions;
const id = (name) => D().getObjId(name);

let realProcessCycle;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...BESIDE_PETE);
  PM.emitServerStartup({});
  realProcessCycle = core.World.getProcessCycle;
  core.World.getProcessCycle = () => cycle;
});
after(() => {
  if (realProcessCycle) core.World.getProcessCycle = realProcessCycle;
  PM.emitServerShutdown({});
});

function actor(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("specialqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(BESIDE_PETE[0], BESIDE_PETE[1], 0));
  p.setNeedsPlacement(false);
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  const { sendMessage } = p.getPacketSender();
  p.getPacketSender().sendMessage = function (text, ...rest) {
    messages.push(text);
    return sendMessage.call(this, text, ...rest);
  };
  t.after(() => {
    Session.end(p);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, inv: p.getInventory(), sender: p.getPacketSender(), messages };
}

const varbit = (f, name) => f.sender.getVarbit(D().getVarbitId(name));
const stage = (f) => varbit(f, "pvptut_score_special_attack_stage");
const score = (f) => varbit(f, "pvptut_score_special_attack");
const box = (f) => f.sender.getChatboxGroupId();
const wielded = (f) => f.p.getEquipment().getItems()[WEAPON]?.getId() ?? -1;
const npcs = (session) => session.foes.map(({ npc }) => npc);
const praying = ({ npc }) => ["MAGIC", "MISSILES", "MELEE"].find((style) => core.PrayerHandler.isActivated(npc, core.PrayerHandler[`PROTECT_FROM_${style}`])) ?? null;

function begin(f) {
  const session = Session.start(f.p, Common.row(Special.NAME), Special.begin);
  f.p.setNeedsPlacement(false);
  return session;
}

/** One server tick; `clicks` are made in the player's own turn, after the challenge's task has run. */
async function tick(f, session, ...clicks) {
  core.TaskManager.process();
  const world = core.World.getNpcs();
  for (const npc of core.World.getRemoveNPCQueue().splice(0)) world.remove(npc);
  f.p.setNeedsPlacement(false);
  cycle++;
  for (const npc of npcs(session)) npc.process();
  for (const click of clicks) {
    await f.c.dispatch([click(f)]);
    f.c.processTurnPackets();
  }
  f.p.process();
  world.releaseHeldSlots(); // As a cycle ends: every plugin's NPCs come and go meanwhile, and the slots would run out.
}

async function wait(f, session, times) {
  for (let i = 0; i < times; i++) await tick(f, session);
}

const wield = (name) => (f) => {
  const slot = f.inv.getItems().findIndex((item) => item?.getId() === id(name));
  assert.notEqual(slot, -1, `${name} is carried`);
  const op = D().getItem(id(name)).inventoryActions.findIndex((action) => action === "Wield" || action === "Wear" || action === "Equip");
  return { type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum: op + 2, slot, itemId: id(name) };
};
const specialOrb = () => {
  const widgetId = D().getComponentId("orbs:specbutton");
  return { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, slot: -1, itemId: -1 };
};
const npcOption = (npc, clickType) => () => ({ type: "npc_option", index: npc.getIndex(), clickType });
const attack = (npc) => npcOption(npc, ATTACK);

/** Everything that is said over the heads of Pete and whoever stands there now. */
function overheads(session) {
  const said = [];
  for (const npc of [session.pete, ...npcs(session)]) npc.forceChat = (text) => said.push(text);
  return said;
}

/** Every hit that lands on him from here on. */
function landing(npc) {
  const landed = [];
  const { decrementHealth } = npc;
  npc.decrementHealth = function (hit) {
    const applied = decrementHealth.call(this, hit);
    landed.push(hit.getDamage());
    return applied;
  };
  return landed;
}

/** Clicks through what is being said, up to a choice. */
async function listen(f) {
  const heard = [];
  for (let i = 0; i < 12 && box(f) >= 0 && box(f) !== OPTIONS; i++) {
    const line = f.p.getDialogueManager().getCurrent();
    heard.push([line.getNpcId?.() ?? line.constructor.name, line.getText()]);
    await f.c.dispatch([{ type: "dialogue_continue", widgetId: (box(f) << 16) | (box(f) === 229 ? 4 : 5), childIndex: -1 }]);
    f.c.processTurnPackets();
  }
  return heard;
}
const lines = (talk) => talk.filter(([, , where]) => where === undefined).map(([who, text]) => [D().getNpcId(who), text]);

async function askPete(f, session) {
  f.p.setLocation(session.pete.getLocation().transform(1, 0));
  await tick(f, session, npcOption(session.pete, TALK_TO));
  for (let i = 0; i < 6 && box(f) < 0; i++) await tick(f, session);
}

const optionsOf = (f) => f.p.getDialogueManager().getCurrent().getOptions();
/** Counted from 1, as the client does. */
async function choose(f, option) {
  await f.c.dispatch([{ type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: option }]);
  f.c.processTurnPackets();
}

const beside = (f, npc) => f.p.setLocation(npc.getLocation().transform(0, -1));

async function beatBlink(f, session) {
  const [blink] = npcs(session);
  beside(f, blink);
  if (wielded(f) !== id("br_ags")) await tick(f, session, wield("br_ags"));
  for (let i = 0; i < 12 && session.opened === null; i++) await tick(f, session, ...(f.p.isSpecialActivated() ? [] : [specialOrb]), attack(blink));
  await tick(f, session, wield("br_granite_maul"), specialOrb);
  for (let i = 0; i < 12 && session.stage === 1; i++) await tick(f, session);
}

/** A whip in hand until they pray against it and it is ready again; the next weapon then comes out. */
async function lull(f, session, name = "br_abyssal_whip") {
  f.p.getCombat().reset();
  if (wielded(f) !== id(name)) await tick(f, session, wield(name));
  await wait(f, session, 8);
}

const strike = (name, npc) => [wield(name), specialOrb, attack(npc)];

async function beatFive(f, session) {
  while (session.stage === 2) {
    const [npc] = npcs(session);
    const left = session.foes.length;
    await lull(f, session);
    beside(f, npc);
    await tick(f, session, ...strike("br_voidwaker", npc));
    for (let i = 0; i < 12 && session.stage === 2 && session.foes.length === left; i++) await tick(f, session);
    assert.equal(session.stage === 3 || session.foes.length === left - 1, true, "he fell");
  }
}

async function catchKevin(f, session) {
  await lull(f, session);
  const [kevin] = npcs(session);
  beside(f, kevin);
  await tick(f, session, ...strike("br_voidwaker", kevin));
}

async function reach(f, wanted) {
  const session = begin(f);
  await listen(f);
  if (wanted > 1) await beatBlink(f, session);
  if (wanted > 2) {
    await listen(f);
    await beatFive(f, session);
  }
  if (wanted > 3) {
    await listen(f);
    for (let i = 0; i < 5; i++) await catchKevin(f, session);
  }
  assert.equal(session.stage, wanted);
  return session;
}

test("stage 1 starts with the cache's own kit, Blink opposite and Pete's explanation", async (t) => {
  const f = actor(t);
  const session = begin(f);
  for (const [inventory, slot, itemId, amount] of session.row.items) {
    const item = (inventory === 94 ? f.p.getEquipment() : f.inv).getItems()[slot];
    assert.deepEqual([item.getId(), item.getAmount()], [itemId, amount]);
  }
  assert.deepEqual([stage(f), score(f)], [1, 0]);
  assert.deepEqual(npcs(session).map((npc) => npc.getDefinition().getName()), ["Blink"]);
  const said = overheads(session);
  await tick(f, session);
  assert.deepEqual(said.filter((text) => text !== overhead.boast), [], "the hint waits until he is heard out");
  assert.deepEqual(await listen(f), lines(special.stages[0].talk));
  await tick(f, session);
  assert.equal(said.includes(special.stages[0].hint), true);
});

test("a godsword special with the maul's straight after it beats Blink", async (t) => {
  const f = actor(t);
  const session = begin(f);
  await listen(f);
  const said = overheads(session);
  await beatBlink(f, session);
  assert.equal(session.stage, 2);
  assert.equal(said.includes(overhead.beaten), true);
  assert.equal(said.includes(overhead.tooSlow), false);
});

test("the maul too late, or on its own, doesn't: he is back to full hitpoints", async (t) => {
  const f = actor(t);
  const session = begin(f);
  await listen(f);
  const said = overheads(session);
  const [blink] = npcs(session);
  beside(f, blink);
  for (let i = 0; i < 12 && session.opened === null; i++) await tick(f, session, ...(f.p.isSpecialActivated() ? [] : [specialOrb]), attack(blink));
  assert.equal(session.opened !== null, true);
  f.p.getCombat().reset();
  await wait(f, session, special.comboTicks + 1);
  assert.equal(said.includes(overhead.tooSlow), true);
  assert.equal(blink.getHitpoints(), blink.getDefinition().getHitpoints());
  await tick(f, session, wield("br_granite_maul"), attack(blink), specialOrb);
  await wait(f, session, 8);
  assert.equal(session.stage, 1);
  assert.equal(said.includes(overhead.beaten), false);
});

test("Blink never dies of anything else, however hard it hits", async (t) => {
  const f = actor(t);
  const session = begin(f);
  await listen(f);
  const [blink] = npcs(session);
  beside(f, blink);
  const { rollHitDamage } = core.CombatFactory;
  let landed = 0;
  t.after(() => { core.CombatFactory.rollHitDamage = rollHitDamage; });
  core.CombatFactory.rollHitDamage = (...args) => {
    const hit = rollHitDamage.apply(core.CombatFactory, args);
    if (args[0] === f.p) {
      landed++;
      hit.setDamage(500);
    }
    return hit;
  };
  for (let i = 0; i < 40; i++) {
    await tick(f, session, ...(f.p.getCombat().getTarget() ? [] : [attack(blink)]));
    assert.equal(blink.getHitpoints() > 0, true);
  }
  assert.equal(landed > 0, true, "hits were made");
  assert.equal(session.stage, 1);
});

test("special energy costs nothing in the challenge", async (t) => {
  const f = actor(t);
  const session = begin(f);
  await listen(f);
  const [blink] = npcs(session);
  beside(f, blink);
  for (let i = 0; i < 12 && session.opened === null; i++) await tick(f, session, ...(f.p.isSpecialActivated() ? [] : [specialOrb]), attack(blink));
  assert.equal(f.p.getSpecialPercentage(), 50);
  await tick(f, session);
  assert.equal(f.p.getSpecialPercentage(), 100);
});

test("the special energy a player came with is back when they leave, and goes on restoring", async (t) => {
  const f = actor(t);
  f.p.setSpecialPercentage(30);
  core.CombatSpecial.ensureRestoreTask(f.p);
  const session = begin(f);
  await wait(f, session, 60);
  Session.end(f.p);
  assert.equal(f.p.getSpecialPercentage(), 30);
  for (let i = 0; i < 60; i++) core.TaskManager.process();
  assert.equal(f.p.getSpecialPercentage(), 40);
});

test("stage 2 swaps the kit for the client's list of weapons, with nothing wielded", async (t) => {
  const f = actor(t);
  const session = begin(f);
  await listen(f);
  f.inv.setItem(12, new core.Item(id("br_granite_maul"), 1)); // A slot the client's list leaves empty.
  await beatBlink(f, session);
  assert.deepEqual([stage(f), score(f)], [2, 0]);
  assert.equal(wielded(f), -1);
  assert.equal(f.p.getEquipment().getItems()[0].getId(), session.row.items.find(([inventory, slot]) => inventory === 94 && slot === 0)[2], "the armour stays on");
  const expected = [...D().getEnumValues(special.kitEnum)].map(([slot, item]) => [Number(slot), Number(item)])
    .filter(([, item]) => item > 0 && item !== id("br_rune_replacement"));
  const carried = f.inv.getItems().map((item, slot) => [slot, item?.getId() ?? -1]).filter(([, item]) => item > 0);
  assert.deepEqual(carried, expected.sort(([a], [b]) => a - b));
  assert.deepEqual(npcs(session).map((npc) => npc.getDefinition().getName()), ["Dave", "Double Decimation Daryl", "Xx I DBOW I xX", "Kinetic Katara", "I D CLAW U"]);
  assert.deepEqual(await listen(f), lines(special.stages[1].talk));
  const said = overheads(session);
  await tick(f, session);
  assert.equal(said.includes(special.stages[1].hint), true);
});

test("the five pray against the weapon in hand, by what its special does", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  await listen(f);
  for (const [name, prayer] of [["br_abyssal_whip", "MELEE"], ["br_darkbow", "MISSILES"], ["br_voidwaker", "MAGIC"], ["br_magic_bow", "MISSILES"], ["br_dragon_claws", "MELEE"]]) {
    await tick(f, session, wield(name));
    const before = session.foes.map(praying);
    await tick(f, session);
    assert.deepEqual(session.foes.map(praying), before, "they need a moment to see it");
    await tick(f, session);
    assert.deepEqual(session.foes.map(praying), Array(5).fill(prayer), name);
  }
});

test("a weapon drawn and its special used at once, or a tick apart, beats one; any later doesn't", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  await listen(f);
  const attempt = async (gap) => {
    await lull(f, session);
    const { length } = session.foes;
    const [npc] = npcs(session);
    beside(f, npc);
    if (gap === 0) await tick(f, session, ...strike("br_voidwaker", npc));
    else {
      await tick(f, session, wield("br_voidwaker"));
      await wait(f, session, gap - 1);
      await tick(f, session, specialOrb, attack(npc));
    }
    await wait(f, session, 8);
    return length - session.foes.length;
  };
  assert.equal(await attempt(2), 0);
  assert.equal(await attempt(0), 1);
  assert.equal(score(f), 1);
  assert.equal(await attempt(1), 1);
  assert.equal(score(f), 2);
});

test("neither an ordinary attack nor another weapon of the same style beats one of the five", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  await listen(f);
  const [npc] = npcs(session);
  await lull(f, session, "br_darkbow");
  beside(f, npc);
  await tick(f, session, wield("br_abyssal_whip"), attack(npc));
  await wait(f, session, 6);
  await lull(f, session);
  await tick(f, session, ...strike("br_dragon_claws", npc));
  await wait(f, session, 6);
  assert.equal(session.foes.length, 5);
  assert.equal(npc.getHitpoints(), npc.getDefinition().getHitpoints());
});

test("their prayers take 40% off, as Pete says, and not everything as a monster's would", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  await listen(f);
  const [npc] = npcs(session);
  await lull(f, session);
  const { PendingHit, CombatFactory } = core;
  const hit = new PendingHit(f.p, npc, CombatFactory.getMethod(f.p), 0);
  hit.getHits()[0].setDamage(40);
  CombatFactory.addPendingHit(hit);
  assert.equal(hit.getHits()[0].getDamage(), 24);
});

test("each of the five falls with one of the Wiki's lines, and the last brings Kevin", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  await listen(f);
  const said = overheads(session);
  const died = [];
  const { emitNpcDeath } = PM;
  t.after(() => { PM.emitNpcDeath = emitNpcDeath; });
  PM.emitNpcDeath = function (event, ...rest) {
    died.push(event.npc.getId());
    return emitNpcDeath.call(this, event, ...rest);
  };
  await beatFive(f, session);
  await wait(f, session, 12);
  assert.deepEqual(died, [], "not a monster's death, with its drops and kill counts");
  const last = said.filter((text) => overhead.farewells.includes(text));
  assert.equal(last.length, 5);
  assert.deepEqual([stage(f), score(f)], [3, 0]);
  assert.deepEqual(npcs(session).map((npc) => npc.getDefinition().getName()), ["Kevin"]);
  assert.equal(said.at(-1), "Now faster!", "over Pete's head");
  assert.deepEqual(await listen(f), lines(special.stages[2].talk));
});

test("Kevin sees a weapon a tick sooner, and Pete says what went wrong", async (t) => {
  const f = actor(t);
  const session = await reach(f, 3);
  await listen(f);
  const [kevin] = npcs(session);
  const said = overheads(session);
  await lull(f, session);
  beside(f, kevin);
  await tick(f, session, wield("br_voidwaker"));
  await tick(f, session, specialOrb, attack(kevin));
  assert.deepEqual(said.splice(0), [overhead.seen]);
  await lull(f, session);
  await tick(f, session, wield("br_dragon_claws"), attack(kevin));
  assert.deepEqual(said.splice(0), [overhead.notSpecial]);
  assert.equal(score(f), 0);
});

test("the weapons on the client's list can catch Kevin out with their specials, the copies as the real ones", async (t) => {
  const f = actor(t);
  const session = await reach(f, 3);
  await listen(f);
  const [kevin] = npcs(session);
  const ammunition = { br_darkbow: "fake_dragon_arrow", br_magic_bow: "fake_amethyst_arrow", br_heavy_ballista: "br_dragon_javelin" };
  const ranged = ["br_darkbow", "br_magic_bow", "br_dragon_knife", "br_heavy_ballista", "br_dragon_thrownaxe"];
  const melee = ["br_ags", "br_dragon_claws", "br_ancient_godsword", "br_granite_maul", "br_dragon_dagger", "br_abyssal_whip"];
  // The noxious halberd's special only works while poisoned or envenomed, and nothing here does either.
  const listed = [...ranged, ...melee, "br_voidwaker", "br_noxious_halberd"];
  const carried = [...D().getEnumValues(special.kitEnum)].map(([, item]) => Number(item)).filter((item) => core.CombatSpecial.getForWeaponId(item));
  assert.deepEqual(carried.map((item) => D().getObjNames().get(item)).sort(), listed.sort());
  for (const name of [...ranged, ...melee, "br_voidwaker"]) {
    const arrows = ammunition[name];
    if (arrows && f.p.getEquipment().getItems()[core.Equipment.AMMUNITION_SLOT]?.getId() !== id(arrows)) await tick(f, session, wield(arrows));
    await lull(f, session, melee.includes(name) ? "br_magic_bow" : "br_abyssal_whip");
    beside(f, kevin);
    session.score = 0;
    await tick(f, session, wield(name), attack(kevin), specialOrb);
    assert.equal(session.score, 1, name);
  }
});

test("caught out five times, not in a row, completes it, and Pete says so", async (t) => {
  const f = actor(t);
  const session = await reach(f, 3);
  await listen(f);
  const said = overheads(session);
  for (let i = 1; i <= 4; i++) {
    await catchKevin(f, session);
    assert.equal(score(f), i);
  }
  assert.deepEqual(said, special.stages[2].caught);
  const [kevin] = npcs(session);
  await lull(f, session);
  await tick(f, session, attack(kevin));
  assert.equal(score(f), 4, "a miss doesn't set it back");
  await catchKevin(f, session);
  assert.equal(session.stage, PRACTICE);
  assert.equal(varbit(f, "pvptut_special_attack_complete"), 1);
  assert.deepEqual([stage(f), score(f)], [4, 0]);
  const [, , [, message]] = special.won;
  assert.equal(f.messages.includes(message), false, "Pete is heard out first");
  assert.deepEqual(await listen(f), lines(special.won));
  await tick(f, session);
  assert.deepEqual(f.messages.filter((text) => text === message), [message], "the last line is a message in the chat");
});

test("Kevin practises only once it is done, and does what his options say", async (t) => {
  const f = actor(t);
  const session = await reach(f, 3);
  await listen(f);
  const [kevin] = npcs(session);
  const press = async (option) => {
    f.messages.length = 0;
    beside(f, kevin);
    await tick(f, session, npcOption(kevin, option));
    await wait(f, session, 2);
    return f.messages;
  };
  assert.equal((await press(START)).includes(data.practice.notYet), true);
  for (let i = 0; i < 5; i++) await catchKevin(f, session);
  await listen(f);
  await wait(f, session, 3);
  assert.equal(praying(session.foes[0]), null, "he stands there until he is asked");
  assert.equal((await press(START)).includes(practice.starts), true);
  assert.equal(praying(session.foes[0]), "MAGIC");
  assert.equal((await press(PRAYERS)).includes(practice.prayers[1]), true);
  assert.equal(praying(session.foes[0]), null);
  assert.equal((await press(PRAYERS)).includes(practice.prayers[0]), true);
  assert.equal(praying(session.foes[0]), "MAGIC");
  assert.equal((await press(MOVEMENT)).includes(practice.movement[1]), true);
  const stood = kevin.getLocation().clone();
  await wait(f, session, practice.roam.everyTicks * 4);
  assert.equal(kevin.getLocation().equals(stood), true);
  assert.equal((await press(MOVEMENT)).includes(practice.movement[0]), true);
  const home = session.area.at(special.stages[2].foes[0][1]);
  const seen = new Set();
  for (let i = 0; i < practice.roam.everyTicks * 30; i++) {
    await tick(f, session);
    seen.add(`${kevin.getLocation().getX()},${kevin.getLocation().getY()}`);
    assert.equal(kevin.getLocation().isWithinDistance(home, practice.roam.tiles), true);
    assert.equal(kevin.getLocation().equals(f.p.getLocation()), false, "he doesn't step onto the player");
    beside(f, kevin);
    f.p.getMovementQueue().reset();
  }
  assert.equal(seen.size > 3, true, "he moves about");
  assert.equal((await press(STOP)).includes(practice.stops), true);
  assert.equal(praying(session.foes[0]), null);
});

test("in practice the scoreboard counts specials in a row he had no prayer against, and keeps the best", async (t) => {
  const f = actor(t);
  const session = await reach(f, PRACTICE);
  await listen(f);
  const best = () => varbit(f, "pvptut_special_attack_highest_count");
  await catchKevin(f, session);
  assert.equal(score(f), 0, "not before he defends himself");
  Object.assign(session, { practising: true, roams: false });
  await catchKevin(f, session);
  await catchKevin(f, session);
  assert.deepEqual([score(f), best()], [2, 2]);
  await lull(f, session, "br_voidwaker");
  await tick(f, session, specialOrb, attack(npcs(session)[0]));
  assert.deepEqual([score(f), best()], [0, 2]);
});

test("a weapon held the whole time scores nothing, whichever of his options are pressed around it", async (t) => {
  const f = actor(t);
  const session = await reach(f, PRACTICE);
  await listen(f);
  const [kevin] = npcs(session);
  await lull(f, session, "br_ags");
  beside(f, kevin);
  await tick(f, session, npcOption(kevin, MOVEMENT));
  await tick(f, session, npcOption(kevin, START), specialOrb, attack(kevin));
  await wait(f, session, 8);
  assert.equal(score(f), 0, "as he starts");
  for (let i = 0; i < 3; i++) {
    f.p.getCombat().reset();
    await tick(f, session, npcOption(kevin, PRAYERS));
    await wait(f, session, 7);
    assert.equal(praying(session.foes[0]), null);
    await tick(f, session, npcOption(kevin, PRAYERS), specialOrb, attack(kevin));
    assert.equal(f.p.isSpecialActivated(), false, "the special was made");
    assert.equal(score(f), 0, "as his prayers come back");
    f.p.getCombat().reset();
    await wait(f, session, 2);
  }
  session.prays = false;
  await catchKevin(f, session);
  assert.equal(score(f), 0, "nor with his prayers off");
});

test("starting and stopping the practice begins a new score, and the best stays", async (t) => {
  const f = actor(t);
  const session = await reach(f, PRACTICE);
  await listen(f);
  Object.assign(session, { practising: true, roams: false });
  await catchKevin(f, session);
  assert.equal(score(f), 1);
  await wait(f, session, 2);
  await tick(f, session, npcOption(npcs(session)[0], STOP));
  assert.deepEqual([score(f), varbit(f, "pvptut_special_attack_highest_count")], [0, 1]);
});

test("two of the maul's instant specials in one tick catch Kevin once", async (t) => {
  const f = actor(t);
  const session = await reach(f, 3);
  await listen(f);
  const [kevin] = npcs(session);
  const said = overheads(session);
  let swings = 0;
  await lull(f, session, "br_magic_bow");
  beside(f, kevin);
  const { addPendingHit } = core.CombatFactory;
  t.after(() => { core.CombatFactory.addPendingHit = addPendingHit; });
  core.CombatFactory.addPendingHit = (hit) => {
    if (hit.getTarget() === kevin) swings++;
    return addPendingHit.call(core.CombatFactory, hit);
  };
  await tick(f, session, wield("br_granite_maul"), attack(kevin), specialOrb, specialOrb);
  assert.equal(swings, 2);
  assert.equal(score(f), 1);
  assert.deepEqual(said, [special.stages[2].caught[0]]);
});

test("a beaten opponent falls when the blow has landed, all of it, though the player attacks on", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  await listen(f);
  const beat = async (name, held) => {
    await lull(f, session, held); // The one who fell last is gone by the end of it.
    const [foe] = session.foes;
    beside(f, foe.npc);
    await tick(f, session, wield(name));
    if (name === "br_dragon_knife") f.p.setFightType(core.FightType.KNIFE_RAPID);
    const landed = landing(foe.npc);
    await tick(f, session, specialOrb, attack(foe.npc));
    let ticks = 0;
    while (session.foes.includes(foe) && foe.down === 0 && ticks++ < 20) await tick(f, session);
    return { ticks, landed };
  };
  const knives = await beat("br_dragon_knife");
  assert.equal(knives.ticks <= 4, true, `fell after ${knives.ticks} ticks`);
  assert.equal(knives.landed.length >= 2, true);
  assert.equal((await beat("br_dragon_claws", "br_magic_bow")).landed.length, 4, "the claws' second pair lands as well");
  assert.equal((await beat("br_voidwaker", "br_magic_bow")).landed.length, 1);
});

test("a special the stage asks for hits when every roll misses, and the godsword's for all it can", async (t) => {
  const f = actor(t);
  const session = begin(f);
  await listen(f);
  const { rollAccuracy } = AccuracyFormulasDpsCalc;
  t.after(() => { AccuracyFormulasDpsCalc.rollAccuracy = rollAccuracy; });
  AccuracyFormulasDpsCalc.rollAccuracy = () => false;
  const [blink] = npcs(session);
  beside(f, blink);
  const blows = landing(blink);
  const blow = async (...clicks) => {
    f.p.getCombat().reset();
    await wait(f, session, 8);
    blows.length = 0;
    await tick(f, session, ...clicks, attack(blink));
    f.p.getCombat().reset();
    await wait(f, session, 2);
    assert.equal(blows.length, 1);
    return blows[0];
  };
  assert.equal(await blow(), 0, "an ordinary attack is left to its roll");
  const most = await blow(specialOrb);
  assert.equal(most > 40, true, `${most}`);
  for (let i = 0; i < 6; i++) assert.equal(await blow(specialOrb), most);

  await beatBlink(f, session);
  await listen(f);
  await beatFive(f, session);
  await listen(f);
  const [kevin] = npcs(session);
  await lull(f, session, "br_magic_bow");
  beside(f, kevin);
  const caught = landing(kevin);
  await tick(f, session, ...strike("br_granite_maul", kevin));
  await tick(f, session);
  assert.equal(score(f), 1);
  assert.equal(caught[0] > 0, true, "Kevin is hurt by what catches him out");
});

test("asked again in a stage, Pete repeats what it wants and hands its kit again", async (t) => {
  const f = actor(t);
  const session = begin(f);
  await listen(f);
  const askAgain = async () => {
    await askPete(f, session);
    return listen(f);
  };
  f.inv.setItem(0, new core.Item(-1, 0));
  assert.deepEqual(await askAgain(), lines(special.stages[0].talk.slice(1)));
  assert.equal(f.inv.getItems()[0].getId(), id("br_granite_maul"), "a maul dropped for good comes back");
  await beatBlink(f, session);
  await listen(f);
  const slot = f.inv.getItems().findIndex((item) => item?.getId() === id("br_voidwaker"));
  await tick(f, session, wield("br_dragon_claws"));
  f.inv.setItem(slot, new core.Item(-1, 0));
  assert.deepEqual(await askAgain(), lines(special.stages[1].talk.slice(1)));
  const count = (name) => [...f.inv.getItems(), ...f.p.getEquipment().getItems()].filter((item) => item?.getId() === id(name)).length;
  assert.deepEqual([count("br_voidwaker"), count("br_dragon_claws")], [1, 1], "and nothing twice");
  await beatFive(f, session);
  await listen(f);
  assert.deepEqual(await askAgain(), [[D().getNpcId(data.arenaPete), "Do what you just did, but faster. I've brought in a more speedy foe."]], "without his praise");
});

test("a player who has completed it can go to Kevin's practice straight away, and no other", async (t) => {
  const f = actor(t);
  Common.saveVarbit(f.p, data.challenges[Special.NAME].complete, 1);
  const session = begin(f);
  await listen(f);
  assert.equal(session.stage, 1, "it begins as it always does");
  await askPete(f, session);
  assert.deepEqual(optionsOf(f), [data.practice.ask.explain, data.practice.ask.training, data.practice.ask.leave]);
  await choose(f, 1);
  assert.deepEqual(await listen(f), lines(special.stages[0].talk.slice(1)));
  await askPete(f, session);
  const [blink] = npcs(session);
  await choose(f, 2);
  assert.deepEqual([stage(f), score(f)], [PRACTICE, 0]);
  assert.deepEqual(npcs(session).map((npc) => npc.getDefinition().getName()), ["Kevin"]);
  assert.equal(session.npcs.has(blink), false, "Blink is gone");
  assert.equal(f.inv.getItems().some((item) => item?.getId() === id("br_voidwaker")), true, "with the whole list of weapons");
  const [kevin] = npcs(session);
  beside(f, kevin);
  await tick(f, session, npcOption(kevin, START));
  session.roams = false;
  await catchKevin(f, session);
  assert.equal(score(f), 1);
  await askPete(f, session);
  assert.deepEqual(optionsOf(f), [data.practice.ask.stay, data.practice.ask.leave]);

  const g = actor(t);
  const other = begin(g);
  await listen(g);
  await askPete(g, other);
  assert.deepEqual(await listen(g), lines(special.stages[0].talk.slice(1)), "Pete only explains to one who hasn't");
});

test("a special lit before the challenge or in it is out when the weapons change hands", async (t) => {
  const { DRAGON_DAGGER } = core.ItemIdentifiers;
  const { emitCustomEvent } = PM;
  // The obsidian armour's effect assigns the weapon again whenever the equipment changes, which with empty hands puts a
  // special out. A world can be without that plugin, so the second round is.
  for (const heard of [true, false]) {
    const f = actor(t);
    f.p.getEquipment().setItem(WEAPON, new core.Item(DRAGON_DAGGER, 1));
    core.WeaponInterfaceManager.assign(f.p);
    const light = async () => {
      await f.c.dispatch([specialOrb()]);
      f.c.processTurnPackets();
      assert.equal(f.p.isSpecialActivated(), true);
    };
    const changeHands = (change) => {
      const event = t.mock.method(PM, "emitCustomEvent", function (name, ...rest) {
        return !heard && name === "equipment:changed" ? undefined : emitCustomEvent.call(this, name, ...rest);
      });
      const result = change();
      event.mock.restore();
      return result;
    };
    await light();
    const session = changeHands(() => begin(f));
    assert.equal(f.p.isSpecialActivated(), false, `coming in, ${heard}`);
    await listen(f);
    if (wielded(f) !== id("br_ags")) await tick(f, session, wield("br_ags"));
    await light();
    const sent = [];
    const { sendSpecialAttackState } = f.sender;
    f.sender.sendSpecialAttackState = function (on) {
      sent.push(on);
      return sendSpecialAttackState.call(this, on);
    };
    changeHands(() => Session.end(f.p));
    assert.deepEqual([wielded(f), f.p.isSpecialActivated(), sent.at(-1)], [DRAGON_DAGGER, false, false], `going out, ${heard}`);
  }
});

test("a logout in the middle of a stage takes the player's own things along, and none of the kit", async (t) => {
  for (const wanted of [2, 3]) {
    const f = actor(t);
    f.inv.setItem(0, new core.Item(core.ItemIdentifiers.COAL, 3));
    f.p.getEquipment().setItem(WEAPON, new core.Item(core.ItemIdentifiers.DRAGON_DAGGER, 1));
    const session = await reach(f, wanted);
    await listen(f);
    await tick(f, session, ...strike("br_voidwaker", npcs(session)[0]));
    const own = [[[core.ItemIdentifiers.COAL, 3]], [[core.ItemIdentifiers.DRAGON_DAGGER, 1]]];
    const things = (...containers) => containers.map((items) => items.filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()]));
    const save = PlayerSave.fromPlayer(f.p);
    assert.deepEqual(things(save.getInventory(), save.getEquipment()), own, "a save made there");
    f.p.onLogout();
    assert.equal(session.over, true);
    assert.deepEqual(things(f.inv.getItems(), f.p.getEquipment().getItems()), own);
  }
});

/** Everything of the player's own that a challenge holds for them, as they left it: 3 coal, a dragon dagger, 40% special energy. */
const OWN_ENERGY = 40;
function outsider(t) {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(core.ItemIdentifiers.COAL, 3));
  f.p.getEquipment().setItem(WEAPON, new core.Item(core.ItemIdentifiers.DRAGON_DAGGER, 1));
  f.p.setSpecialPercentage(OWN_ENERGY);
  return f;
}
const things = (...containers) => containers.map((items) => items.filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()]));
function ownAgain(f, what) {
  const own = [[[core.ItemIdentifiers.COAL, 3]], [[core.ItemIdentifiers.DRAGON_DAGGER, 1]]];
  assert.deepEqual(things(f.inv.getItems(), f.p.getEquipment().getItems()), own, what);
  assert.equal(f.p.getSpecialPercentage(), OWN_ENERGY, what);
  assert.equal(f.p.isSpecialActivated(), false, what);
  assert.equal(f.p.getCombat().getTarget() === null, true, what);
}

/** The player who logs in after a logout is a new one, read from the save. */
function loggedInAgain(t, f) {
  const g = actor(t);
  PlayerSave.fromPlayer(f.p).applyToPlayer(g.p);
  return g;
}

/** Up to five steps back in a straight line, so an arrow is in the air for a while. */
function awayFrom(session, npc) {
  let at = npc.getLocation().clone();
  for (let steps = 0; steps < 5 && Session.free(session, at, 0, -1); steps++) at = at.transform(0, -1);
  assert.equal(at.getDistance(npc.getLocation()) >= 2, true);
  return at;
}

/** Stages left in the middle of something, each up to the click that starts it. */
const HALF_WAY = {
  "between the godsword and the maul": async (f) => {
    const session = await reach(f, 1);
    const [blink] = npcs(session);
    beside(f, blink);
    for (let i = 0; i < 12 && session.opened === null; i++) await tick(f, session, ...(f.p.isSpecialActivated() ? [] : [specialOrb]), attack(blink));
    assert.notEqual(session.opened, null);
    return session;
  },
  "with the bow's arrows in the air": async (f) => {
    const session = await reach(f, 2);
    await listen(f);
    await tick(f, session, wield("fake_dragon_arrow"));
    await lull(f, session);
    const [foe] = session.foes;
    f.p.setLocation(awayFrom(session, foe.npc));
    await tick(f, session, ...strike("br_darkbow", foe.npc));
    assert.notEqual(foe.falls, null, "the blow that beats him is on its way");
    assert.equal(foe.npc.getHitpoints() > 0, true);
    return session;
  },
  "with the claws' second pair to come": async (f) => {
    const session = await reach(f, 2);
    await listen(f);
    await lull(f, session, "br_magic_bow");
    const [foe] = session.foes;
    beside(f, foe.npc);
    await tick(f, session, ...strike("br_dragon_claws", foe.npc));
    assert.notEqual(foe.falls, null);
    return session;
  },
  "with a special lit and four of five done": async (f) => {
    const session = await reach(f, 3);
    await listen(f);
    for (let i = 0; i < 4; i++) await catchKevin(f, session);
    await tick(f, session, wield("br_abyssal_whip"), specialOrb);
    assert.deepEqual([score(f), f.p.isSpecialActivated()], [4, true]);
    return session;
  },
  "as the last one is caught": async (f) => {
    const session = await reach(f, 3);
    await listen(f);
    for (let i = 0; i < 5; i++) await catchKevin(f, session);
    assert.equal(session.stage, PRACTICE);
    return session;
  },
};
const WAYS_OUT = {
  "Quick-exit": (f, session) => tick(f, session, npcOption(session.pete, QUICK_EXIT)),
  "a logout": (f) => f.p.onLogout(),
  "being moved elsewhere": (f) => { f.p.moveTo(new core.Location(3222, 3218, 0)); core.AreaManager.process(f.p); },
};

for (const [moment, get] of Object.entries(HALF_WAY)) {
  test(`left ${moment}, the challenge ends there, and starts from the beginning the next time`, async (t) => {
    for (const [way, leave] of Object.entries(WAYS_OUT)) {
      const what = `${moment}, by ${way}`;
      const f = outsider(t);
      const session = await get(f);
      const done = Common.saved(f.p, data.challenges[Special.NAME].complete);
      assert.equal(done, session.stage === PRACTICE ? 1 : 0, what);
      const left = npcs(session);
      if (way === "Quick-exit") beside(f, session.pete);
      await leave(f, session);
      assert.equal(session.over, true, what);
      ownAgain(f, what);
      // What was still on its way lands on nobody.
      const experience = core.Skill.values().map((skill) => f.p.getSkillManager().getExperience(skill));
      for (let i = 0; i < 6; i++) {
        core.TaskManager.process();
        f.p.setNeedsPlacement(false);
        cycle++;
        for (const npc of left) npc.process();
        if (way !== "a logout") f.p.process();
      }
      ownAgain(f, `${what}, a while later`);
      assert.deepEqual(core.Skill.values().map((skill) => f.p.getSkillManager().getExperience(skill)), experience, what);
      assert.equal(Common.saved(f.p, data.challenges[Special.NAME].complete), done, what);

      const g = way === "a logout" ? loggedInAgain(t, f) : f;
      ownAgain(g, `${what}, back again`);
      assert.equal(Common.saved(g.p, data.challenges[Special.NAME].complete), done, what);
      g.p.setLocation(new core.Location(BESIDE_PETE[0], BESIDE_PETE[1], 0));
      const again = begin(g);
      assert.equal(again === session, false);
      await listen(g);
      assert.deepEqual([stage(g), score(g), again.opened, again.foes.length, g.p.getSpecialPercentage()], [1, 0, null, 1, 100], what);
      assert.equal(npcs(again)[0].getHitpoints(), npcs(again)[0].getDefinition().getHitpoints(), what);
      await beatBlink(g, again);
      assert.equal(again.stage, 2, `${what}: it can be played again`);
      Session.end(g.p);
      ownAgain(g, `${what}, the second time`);
    }
  });
}

test("a teleport in the middle of a special goes nowhere, and the special counts", async (t) => {
  const f = outsider(t);
  const session = await HALF_WAY["with the bow's arrows in the air"](f);
  const at = f.p.getLocation().clone();
  const spell = D().getComponentId("magic_spellbook:teleport_home_standard");
  assert.ok(spell > 0);
  await tick(f, session, () => ({ type: "widget_action", widgetId: spell, groupId: spell >>> 16, childId: spell & 0xffff, buttonNum: 1, slot: -1, itemId: -1 }));
  assert.equal(f.p.isTeleportingReturn(), false);
  await wait(f, session, 8);
  assert.equal(f.p.getLocation().equals(at), true);
  assert.equal(session.over, false);
  assert.equal(session.foes.length, 4);
});

test("at no hitpoints in the middle of a special, nobody dies: the player is back to full and goes on", async (t) => {
  const f = outsider(t);
  const session = await HALF_WAY["with the bow's arrows in the air"](f);
  f.p.setAttribute("dev:mortal", true);
  f.p.decrementHealth(new core.HitDamage(200, core.HitMask.RED));
  assert.equal(f.p.getHitpoints(), 0);
  await wait(f, session, 8);
  assert.equal(f.p.getHitpoints(), 99);
  assert.equal(session.over, false);
  assert.equal(session.foes.length, 4, "the blow already struck counts");
  await beatFive(f, session);
  assert.equal(session.stage, 3);
});

test("the same click again, at once or on every tick, gains nothing and breaks nothing", async (t) => {
  const f = outsider(t);
  const session = await reach(f, 1);
  const kit = () => things(f.inv.getItems(), f.p.getEquipment().getItems());
  const whole = kit();
  assert.equal(begin(f) === null, true, "a second start");
  assert.deepEqual(kit(), whole);

  // The orb twice in a tick is on and off again, and on every tick it is every other time.
  const [blink] = npcs(session);
  await tick(f, session, specialOrb, specialOrb);
  assert.equal(f.p.isSpecialActivated(), false);
  for (let i = 1; i <= 7; i++) {
    await tick(f, session, specialOrb);
    assert.equal(f.p.isSpecialActivated(), i % 2 === 1, `click ${i}`);
  }
  await tick(f, session, specialOrb);
  assert.equal(f.p.getSpecialPercentage(), 100);
  assert.equal(session.stage, 1);
  await beatBlink(f, session);
  await listen(f);
  const list = kit();

  // Pete asked on every tick, with the arrows that beat one of the five on their way.
  await tick(f, session, wield("fake_dragon_arrow"));
  await lull(f, session);
  const [foe] = session.foes;
  beside(f, foe.npc);
  await tick(f, session, ...strike("br_darkbow", foe.npc));
  assert.notEqual(foe.falls, null);
  f.p.setLocation(session.pete.getLocation().transform(1, 0));
  for (let i = 0; i < 8; i++) await tick(f, session, npcOption(session.pete, TALK_TO), npcOption(session.pete, TALK_TO));
  assert.equal(session.foes.length, 4);
  assert.equal(score(f), 1);
  await listen(f);
  assert.deepEqual(kit()[0], list[0], "one list of weapons");

  // Another opponent, then a walk, clicked with the arrows on their way: they beat the one they were shot at.
  await tick(f, session, wield("fake_dragon_arrow"));
  await lull(f, session);
  const [shot, other] = session.foes;
  beside(f, shot.npc);
  await tick(f, session, ...strike("br_darkbow", shot.npc));
  await tick(f, session, attack(other.npc));
  const to = session.pete.getLocation().transform(1, 0);
  await tick(f, session, () => ({ type: "move", worldX: to.getX(), worldY: to.getY(), modifierFlags: 0, run: false }));
  await wait(f, session, 8);
  assert.deepEqual([session.foes.includes(shot), session.foes.includes(other), session.foes.length], [false, true, 3]);
  assert.equal(npcs(session).every((npc) => npc.isRegistered()), true);
  Session.end(f.p);
  assert.equal(Session.end(f.p), false, "a second way out");
  ownAgain(f, "at the end");
});

test("an option of Pete's chosen twice at once is chosen once", async (t) => {
  const f = outsider(t);
  Common.saveVarbit(f.p, data.challenges[Special.NAME].complete, 1);
  const session = await reach(f, 1);
  const twice = async (option) => {
    const packet = { type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: option };
    await f.c.dispatch([packet, { ...packet }]);
    f.c.processTurnPackets();
  };
  await askPete(f, session);
  await twice(2);
  assert.equal(session.stage, PRACTICE);
  assert.deepEqual(npcs(session).map((npc) => npc.getDefinition().getName()), ["Kevin"]);
  await wait(f, session, 1);
  const here = [...core.World.getNpcs()].filter((npc) => npc?.getPrivateArea() === session.area).map((npc) => npc.getDefinition().getName());
  const practising = ["Adam", "Daniel", "Jack", "Kate", "Kimmie", "Rowenna"];
  assert.deepEqual(here.sort(), [...practising, "Kevin", "Pete Kayer"].sort(), "the five are gone from the world");
  await listen(f);
  await askPete(f, session);
  await twice(2);
  assert.equal(session.over, true);
  ownAgain(f, "left twice at once");
});

test("the lowest and highest energy, hitpoints and prayer a player can come with are theirs again", async (t) => {
  const { Skill } = core;
  for (const [special, hitpoints, prayer, run] of [[0, 1, 0, 0], [100, 115, 99, 100]]) {
    const f = actor(t);
    const skills = f.p.getSkillManager();
    const max = Math.max(hitpoints, 10);
    skills.setMaxLevels(Skill.HITPOINTS, Math.min(max, 99), false);
    skills.setCurrentLevel(Skill.HITPOINTS, hitpoints, false);
    skills.setMaxLevels(Skill.PRAYER, 99, false);
    skills.setCurrentLevel(Skill.PRAYER, prayer, false);
    f.p.setSpecialPercentage(special);
    f.p.setRunEnergy(run);
    const now = () => [f.p.getSpecialPercentage(), skills.getCurrentLevel(Skill.HITPOINTS), skills.getCurrentLevel(Skill.PRAYER), f.p.getRunEnergy()];
    const before = now();
    assert.deepEqual(before, [special, hitpoints, prayer, run]);
    const session = begin(f);
    await listen(f);
    assert.deepEqual(now().slice(0, 2), [100, 99]);
    await wait(f, session, 3);
    const save = PlayerSave.fromPlayer(f.p);
    assert.deepEqual([save.specPercentage, save.getSkills().level[Skill.HITPOINTS.getIndex()]], [special, hitpoints], "a save made there");
    Session.end(f.p);
    assert.deepEqual(now(), before);
  }
});

test("the score and the best stop at the most the scoreboard can show, and a save keeps them", async (t) => {
  const f = actor(t);
  const session = await reach(f, PRACTICE);
  await listen(f);
  const [kevin] = npcs(session);
  await tick(f, session, npcOption(kevin, START));
  const best = () => Common.saved(f.p, "pvptut_special_attack_highest_count");
  const most = 2 ** 10 - 1;
  for (const [from, to] of [[0, 1], [most - 1, most], [most, most]]) {
    session.score = from;
    await catchKevin(f, session);
    assert.deepEqual([session.score, score(f), best(), varbit(f, "pvptut_special_attack_highest_count")], [to, to, to, to]);
  }
  Session.end(f.p);
  assert.equal(Common.saved(loggedInAgain(t, f).p, "pvptut_special_attack_highest_count"), most);
});

test("once it is done Pete offers more practice or the way out", async (t) => {
  const f = actor(t);
  const session = await reach(f, PRACTICE);
  await listen(f);
  const ask = async (option) => {
    await askPete(f, session);
    assert.deepEqual(optionsOf(f), [data.practice.ask.stay, data.practice.ask.leave]);
    await choose(f, option);
  };
  await ask(1);
  assert.equal(session.over, false);
  await ask(2);
  assert.equal(session.over, true);
});

test("nothing of either kit leaves, not a dose or a vial of its potions, and the player's own things come back", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(core.ItemIdentifiers.COAL, 3));
  const session = await reach(f, 2);
  await listen(f);
  const slot = f.inv.getItems().findIndex((item) => item?.getId() === id("br_4dose2restore"));
  const drink = (dose) => () => ({
    type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, slot, itemId: id(dose),
    buttonNum: D().getItem(id(dose)).inventoryActions.indexOf("Drink") + 2,
  });
  await tick(f, session, drink("br_4dose2restore"));
  await wait(f, session, 4);
  assert.equal(f.inv.getItems()[slot].getId(), id("br_3dose2restore"));
  for (const dose of ["br_3dose2restore", "br_2dose2restore", "br_1dose2restore"]) {
    await tick(f, session, drink(dose));
    await wait(f, session, 4);
  }
  assert.equal(f.inv.getItems()[slot].getId(), id("br_vial_empty"));
  await tick(f, session, wield("br_abyssal_whip"));
  Session.end(f.p);
  assert.deepEqual(f.inv.getValidItems().map((item) => [item.getId(), item.getAmount()]), [[core.ItemIdentifiers.COAL, 3]]);
  assert.equal(f.p.getEquipment().getValidItems().length, 0);
});

test("a combat style picked with a lent weapon stays with it: the player's own is as they left it", async (t) => {
  const { ItemIdentifiers: Ids, Item, WeaponInterfaceManager } = core;
  const STYLES = "combat:style-by-category";
  const COMBAT_TAB = 593;
  const [ACCURATE, CONTROLLED, DEFENSIVE] = [6, 10, 18];
  const pick = (childId) => () => ({ type: "widget_action", widgetId: (COMBAT_TAB << 16) | childId, groupId: COMBAT_TAB, childId, buttonNum: 1, slot: -1, itemId: -1 });
  for (const leave of ["Quick-exit", "a logout"]) {
    const f = actor(t);
    f.p.getEquipment().setItem(WEAPON, new Item(Ids.ABYSSAL_WHIP, 1));
    WeaponInterfaceManager.assign(f.p);
    await f.c.dispatch([pick(CONTROLLED)()]);
    f.c.processTurnPackets();
    const [style, whip] = [f.p.getFightType(), f.p.getWeapon().getCategory()];
    const own = { ...f.p.getAttribute(STYLES) };

    const session = await reach(f, 2);
    await tick(f, session, wield("br_abyssal_whip"));
    assert.equal(f.p.getFightType() === style, true, "the lent whip starts on the style the player uses");
    for (const button of [ACCURATE, DEFENSIVE]) await tick(f, session, pick(button));
    assert.equal(f.p.getFightType() === style, false, "another is picked");
    assert.notEqual(f.p.getAttribute(STYLES)[whip], own[whip]);

    const saved = PlayerSave.fromPlayer(f.p);
    assert.equal(saved.attributes[STYLES][whip], own[whip], "a save made there");
    if (leave === "a logout") f.p.onLogout();
    else Session.end(f.p);
    assert.equal(f.p.getFightType() === style, true, leave);
    assert.deepEqual(f.p.getAttribute(STYLES), own, leave);
    const g = loggedInAgain(t, f);
    WeaponInterfaceManager.assign(g.p);
    assert.equal(g.p.getFightType() === style, true, `${leave}, then a login`);
  }
});
