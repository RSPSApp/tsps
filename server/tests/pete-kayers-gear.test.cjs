// Run after `yarn build`: node --test tests/pete-kayers-gear.test.cjs
//
// Gear Switching: every plugin loaded, real clicks, and each tick in the server's own order: the challenge's task, then
// the opponents' turn (the hits that land on them), then the player's (clicks, timers, combat).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pete-kayers-gear");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");

const Common = require("../plugins/minigames/petekayer/Common.PeteKayer");
const Session = require("../plugins/minigames/petekayer/Session.PeteKayer");
const Gear = require("../plugins/minigames/petekayer/Gear.PeteKayer");
const Practice = require("../plugins/minigames/petekayer/Practice.PeteKayer");
const Completion = require("../plugins/minigames/petekayer/Completion.PeteKayer");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const { data } = Common;
const { gear } = data;
const { overhead, practice } = gear;
const LAST = gear.stages.length;
const BESIDE_PETE = [3139, 3631];
const INVENTORY = 149;
const OPTIONS = 219;
const [TALK_TO, ATTACK] = [1, 2];
const QUICK_EXIT = 3;
const [FASTER, SLOWER] = [3, 4];

let core;
let cycle = 1000;
let next = 6500;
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
  p.setUsername("gearqa" + p.getIndex());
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
const stage = (f) => varbit(f, "pvptut_score_gear_switch_stage");
const score = (f) => varbit(f, "pvptut_score_gear_switch");
const best = (f) => varbit(f, "pvptut_gear_switch_highest_count");
/** 0: the stage; 1: the stage and the streak; 2: the score and the best. */
const shows = (f) => varbit(f, "pvptut_score_gear_switch_update");
const box = (f) => f.sender.getChatboxGroupId();
/** What the player sees of the partner: the style of his gear, and the one he prays against. */
const gearOf = ({ partner }) => Object.keys(gear.partner).find((style) => D().getNpcId(gear.partner[style]) === partner.getId());
const praying = ({ partner }) => Object.entries({ MAGIC: "MAGIC", RANGED: "MISSILES", MELEE: "MELEE" })
  .filter(([, name]) => core.PrayerHandler.isActivated(partner, core.PrayerHandler[`PROTECT_FROM_${name}`])).map(([style]) => style).join();
const others = (style) => Object.keys(gear.partner).filter((other) => other !== style);

function begin(f) {
  const session = Session.start(f.p, Common.row(Gear.NAME), Gear.begin);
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
  session.partner.process();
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

/** Waits until the last attack's cooldown is down to `left` ticks: the longest is a godsword's 6. */
async function rested(f, session, left) {
  for (let i = 0; f.p.getCombat().getAttackDelay() > left; i++) {
    assert.ok(i < 20, "the player has stopped attacking");
    await tick(f, session);
  }
}

const wield = (name) => (f) => {
  const slot = f.inv.getItems().findIndex((item) => item?.getId() === id(name));
  assert.notEqual(slot, -1, `${name} is carried`);
  const op = D().getItem(id(name)).inventoryActions.findIndex((action) => action === "Wield" || action === "Wear" || action === "Equip");
  return { type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum: op + 2, slot, itemId: id(name) };
};
const npcOption = (npc, clickType) => () => ({ type: "npc_option", index: npc.getIndex(), clickType });


/** Everything that Pete and the partner say over their heads. */
function overheads(session) {
  const said = [];
  for (const npc of [session.pete, session.partner]) npc.forceChat = (text) => said.push(text);
  return said;
}

const NOBODY = "nobody";
/** Clicks through what is being said, up to a choice. */
async function listen(f) {
  const heard = [];
  for (let i = 0; i < 12 && box(f) >= 0 && box(f) !== OPTIONS; i++) {
    const line = f.p.getDialogueManager().getCurrent();
    heard.push([line instanceof core.StatementDialogue ? NOBODY : line.getNpcId(), line.getText()]);
    await f.c.dispatch([{ type: "dialogue_continue", widgetId: (box(f) << 16) | (box(f) === 229 ? 4 : 5), childIndex: -1 }]);
    f.c.processTurnPackets();
  }
  return heard;
}
const lines = (talk) => talk.filter(([, , where]) => where !== "overhead").map(([who, text]) => [who === null ? NOBODY : D().getNpcId(who), text]);

const beside = (f, npc) => f.p.setLocation(npc.getLocation().transform(0, -1));
const isWorn = (f, name) => f.p.getEquipment().getItems().some((item) => item?.getId() === id(name));
/** Clicks on whatever of a style's gear isn't worn yet, less `without`. */
const dress = (f, style, without = []) => gear.sets[style].filter((name) => !isWorn(f, name) && !without.includes(name)).map(wield);

const bloodBarrage = () => D().getSpellByName("Blood Barrage");
/** An attack in that style: a click on him, or on the spell and then on him. */
const strike = (session, style) => () => {
  const targetIndex = session.partner.getIndex();
  if (style !== "MAGIC") return { type: "npc_option", index: targetIndex, clickType: ATTACK };
  const spell = bloodBarrage();
  return { type: "spell_on_npc", targetIndex, spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId };
};

/** Waits for his next change and out of the last attack's cooldown, and is dressed and struck at in `style(look)`. */
async function answer(f, session, style, without = []) {
  f.p.getCombat().reset();
  const { stage: from, changedAt } = session;
  for (let i = 0; i < 4 && session.changedAt === changedAt && session.stage === from; i++) await tick(f, session);
  assert.equal(session.stage, from, "still the same stage");
  const chosen = style(gearOf(session));
  await tick(f, session, ...dress(f, chosen, without));
  await rested(f, session, 1);
  await tick(f, session, strike(session, chosen));
  return chosen;
}
const off = (look) => others(look)[0];
const counter = (look) => gear.counters[look];
const right = (session) => (gear.stages[session.stage - 1].triangle ? counter : off);

/** Goes through the stages before `wanted`, or all of them for one past the last. */
async function reach(f, wanted) {
  const session = begin(f);
  beside(f, session.partner);
  await listen(f);
  await tick(f, session);
  while (session.stage < wanted && !session.practice) {
    const from = session.stage;
    for (let i = 0; i < 9 && session.stage === from && session.score < gear.stages[from - 1].goal; i++) await answer(f, session, right(session));
    f.p.getCombat().reset();
    await tick(f, session);
    if (session.stage < wanted && !session.practice) await listen(f);
    if (from === LAST) break;
    assert.equal(session.stage, from + 1);
  }
  return session;
}

test("the row's kit is worn and carried, on the Ancient spellbook, and he starts in ranged gear", async (t) => {
  const f = actor(t);
  const session = begin(f);
  for (const [inventory, slot, item, amount] of session.row.items) {
    const held = (inventory === 94 ? f.p.getEquipment() : f.inv).getItems()[slot];
    assert.deepEqual([held.getId(), held.getAmount()], [item, amount]);
  }
  for (const names of Object.values(gear.sets)) {
    for (const name of names) assert.equal(session.row.items.some(([, , item]) => item === id(name)), true, `${name} is in the kit`);
  }
  assert.equal(f.p.getSpellbook() === core.MagicSpellbook.ANCIENT, true);
  assert.deepEqual([gearOf(session), praying(session)], ["RANGED", "RANGED"]);
  assert.deepEqual([shows(f), stage(f), score(f)], [0, 1, 0]);
  assert.deepEqual(await listen(f), lines(gear.stages[0].talk));
  const said = overheads(session);
  await wait(f, session, 30);
  assert.deepEqual(said, [gear.stages[0].hint], "said once, and there is no hurry yet");
  assert.equal(gearOf(session), "RANGED");
});

test("stage 1 takes melee or magic, not the ranged he prays against", async (t) => {
  for (const style of ["MELEE", "MAGIC"]) {
    const f = actor(t);
    const session = begin(f);
    beside(f, session.partner);
    await listen(f);
    await tick(f, session);
    const said = overheads(session);
    await answer(f, session, () => "RANGED");
    assert.deepEqual(said.splice(0), [gear.stages[0].hint]);
    await wait(f, session, 2);
    assert.deepEqual([session.stage, gearOf(session)], [1, "RANGED"]);
    await answer(f, session, () => style, gear.sets[style].slice(0, 2));
    assert.deepEqual(said, [gear.stages[0].praise[style]], "the weapon alone will do here");
    await tick(f, session);
    assert.deepEqual([shows(f), stage(f), score(f)], [1, 2, 0]);
    assert.deepEqual(await listen(f), lines(gear.stages[1].talk));
  }
});

test("from stage 2 he changes after every attack, never twice to the same, and prays against what he wears", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  assert.equal(gearOf(session), "RANGED", "not before Pete is heard out");
  await wait(f, session, 5);
  assert.equal(gearOf(session), "RANGED");
  await listen(f);
  const said = overheads(session);
  const seen = [gearOf(session)];
  for (let i = 1; i <= 8; i++) {
    await answer(f, session, off);
    seen.push(gearOf(session));
    assert.equal(praying(session), gearOf(session));
    assert.equal(score(f), i);
  }
  seen.forEach((style, i) => assert.equal(i > 0 && style === seen[i - 1], false, seen.join()));
  assert.equal(said.length, 7, "the eighth ends the stage");
  assert.equal(said.every((line) => overhead.praise.includes(line)), true);
  await tick(f, session);
  assert.deepEqual([shows(f), stage(f), score(f)], [1, 3, 0]);
  assert.deepEqual([said.at(-1), box(f)], ["Excellent! Now faster!", -1], "over his head, with nothing to click away");
  await tick(f, session);
  assert.equal(session.due - session.tick, gear.stages[2].ticks, "so the next attack is due at once");
});

test("too slow, in the wrong style or in part of the gear, and the streak starts again", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  await listen(f);
  const said = overheads(session);
  const streak = async () => {
    await answer(f, session, off);
    await answer(f, session, off);
    assert.equal(score(f), 2);
    said.length = 0;
  };
  await streak();
  await answer(f, session, (style) => style);
  assert.deepEqual([score(f), said.splice(0)], [0, [overhead.wrong]]);
  for (const missing of [0, 1]) {
    await streak();
    f.p.getCombat().reset();
    await answer(f, session, (style) => {
      const chosen = off(style);
      const worn = f.p.getEquipment();
      const piece = gear.sets[chosen][missing];
      if (isWorn(f, piece)) worn.getItems().forEach((item, slot) => { if (item?.getId() === id(piece)) { worn.setItem(slot, new core.Item(-1, 0)); f.inv.adds(id(piece), 1); } });
      return chosen;
    }, Object.values(gear.sets).map((names) => names[missing]));
    assert.deepEqual([score(f), said.splice(0)], [0, [overhead.partial]]);
  }
  await streak();
  f.p.getCombat().reset();
  await tick(f, session);
  const before = gearOf(session);
  await wait(f, session, gear.stages[1].ticks);
  assert.deepEqual([score(f), said, gearOf(session)], [2, [], before], "there is still time");
  await tick(f, session);
  assert.deepEqual([score(f), said.splice(0)], [0, [overhead.slow]]);
  assert.notEqual(gearOf(session), before, "and he has changed again");
});

test("the weapon belongs to a full set: a barrage in mystics needs the staff in hand", async (t) => {
  const f = actor(t);
  const session = await reach(f, 4);
  await listen(f);
  const said = overheads(session);
  const { random } = Math;
  t.after(() => { Math.random = random; });
  Math.random = () => 0; // Melee gear at every change, unless he is in it already.
  await answer(f, session, counter);
  if (gearOf(session) === "MELEE") await answer(f, session, counter);
  f.p.getCombat().reset();
  await tick(f, session);
  assert.equal(gearOf(session), "MELEE");
  Practice.setScore(session, "pvptut_score_gear_switch", 3);
  said.length = 0;
  await tick(f, session, ...["br_mystic_body", "br_mystic_legs"].filter((name) => !isWorn(f, name)).map(wield));
  if (isWorn(f, "br_sotd")) await tick(f, session, wield("br_abyssal_whip"));
  await rested(f, session, 1);
  await tick(f, session, strike(session, "MAGIC"));
  assert.deepEqual([score(f), said], [0, [overhead.partial]]);
});

test("stages 3 and 5 leave less time than 2 and 4", async (t) => {
  const f = actor(t);
  const session = await reach(f, LAST);
  const allowed = [];
  for (const number of [2, 3, 4, 5]) {
    session.stage = number;
    session.due = null;
    f.p.getCombat().reset();
    await listen(f);
    await tick(f, session);
    allowed.push(session.due - session.tick);
  }
  assert.deepEqual(allowed, gear.stages.slice(1).map(({ ticks }) => ticks));
  assert.equal(allowed[1] < allowed[0] && allowed[3] < allowed[2], true);
});

test("magic counters melee, melee counters ranged and ranged counters magic", () => {
  assert.deepEqual(gear.counters, { MELEE: "MAGIC", RANGED: "MELEE", MAGIC: "RANGED" });
});

test("stage 4 wants the counter of what he wears, not just any other style", async (t) => {
  const f = actor(t);
  const session = await reach(f, 4);
  assert.deepEqual(await listen(f), lines(gear.stages[3].talk));
  const said = overheads(session);
  for (let i = 0; i < 6; i++) {
    await answer(f, session, counter);
    assert.equal(score(f), 1);
    said.length = 0;
    await answer(f, session, i % 2 ? (style) => style : (style) => others(style).find((other) => other !== counter(style)));
    assert.deepEqual([score(f), said.splice(0)], [0, [overhead.counter]]);
  }
});

test("the fifth stage completes it, with the supplies Pete owes for it", async (t) => {
  const f = actor(t);
  const session = await reach(f, LAST + 1);
  assert.equal(session.practice, true);
  assert.equal(varbit(f, "pvptut_gear_switch_complete"), 1);
  assert.equal(Common.saved(f.p, "pvptut_gear_switch_complete"), 1, "kept across logins");
  assert.deepEqual([shows(f), score(f), best(f)], [2, 0, 0]);
  assert.deepEqual(await listen(f), lines(gear.won));
  Session.end(f.p);
  const restores = core.ItemDefinition.forId(id("blighted_4dose2restore")).getNoteId();
  Completion.claim(f.p);
  assert.equal(f.inv.getAmount(restores), 0, "not below a total level of 750");
  f.p.getSkillManager().getTotalLevel = () => data.claimTotalLevel;
  Completion.claim(f.p);
  Completion.claim(f.p);
  assert.equal(f.inv.getAmount(restores), 20, "once");
  assert.equal(varbit(f, "pvptut_gear_switch_rewards_claimed"), 1, "and his menu shows it");
});

test("in practice the scoreboard keeps the best streak, and he is faster or slower when asked", async (t) => {
  const f = actor(t);
  const early = begin(f);
  await listen(f);
  await tick(f, early, npcOption(early.partner, FASTER));
  assert.equal(f.messages.includes(data.practice.notYet), true);
  Session.end(f.p);
  const session = await reach(f, LAST + 1);
  await listen(f);
  const said = overheads(session);
  await answer(f, session, counter);
  await answer(f, session, counter);
  assert.deepEqual([score(f), best(f)], [2, 2]);
  await answer(f, session, (style) => style);
  assert.deepEqual([score(f), best(f)], [0, 2]);
  await answer(f, session, counter);
  assert.deepEqual([score(f), best(f)], [1, 2], "a shorter streak doesn't replace it");
  await answer(f, session, (style) => style);
  assert.equal(Common.saved(f.p, "pvptut_gear_switch_highest_count"), 2);
  f.p.getCombat().reset();
  said.length = 0;
  await wait(f, session, 40);
  assert.deepEqual(said, [], "no streak, nothing to be slow about");

  const press = async (option) => {
    f.messages.length = 0;
    beside(f, session.partner);
    await tick(f, session, npcOption(session.partner, option));
    return f.messages;
  };
  const allowed = async () => {
    session.due = null;
    await tick(f, session);
    return session.due - session.tick;
  };
  assert.equal(await allowed(), gear.stages[LAST - 1].ticks);
  for (let ticks = gear.stages[LAST - 1].ticks - 1; ticks >= practice.fastest; ticks--) {
    assert.equal((await press(FASTER)).includes(practice.faster[0]), true);
    assert.equal(await allowed(), ticks);
  }
  assert.equal((await press(FASTER)).includes(practice.faster[1]), true);
  assert.equal(await allowed(), practice.fastest);
  for (let ticks = practice.fastest + 1; ticks <= practice.slowest; ticks++) {
    assert.equal((await press(SLOWER)).includes(practice.slower[0]), true);
    assert.equal(await allowed(), ticks);
  }
  assert.equal((await press(SLOWER)).includes(practice.slower[1]), true);
  assert.equal(await allowed(), practice.slowest);
});

test("one click is enough, made before the weapon is ready", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  await listen(f);
  await answer(f, session, off);
  assert.equal(score(f), 1);
  let { changedAt } = session;
  for (let i = 2; i <= 5; i++) {
    for (let j = 0; j < 4 && session.changedAt === changedAt; j++) await tick(f, session);
    changedAt = session.changedAt;
    // The whip or the crossbow, whichever he doesn't pray against: only a spell has to be cast again.
    const style = gearOf(session) === "RANGED" ? "MELEE" : "RANGED";
    await tick(f, session, ...dress(f, style));
    await tick(f, session, strike(session, style));
    for (let j = 0; j < 8 && score(f) < i; j++) await tick(f, session);
    assert.equal(score(f), i);
  }
});

test("an attack that misses counts like any other, and he comes round to all three styles", async (t) => {
  const { rollAccuracy } = AccuracyFormulasDpsCalc;
  t.after(() => { AccuracyFormulasDpsCalc.rollAccuracy = rollAccuracy; });
  const f = actor(t);
  const session = await reach(f, LAST + 1);
  await listen(f);
  AccuracyFormulasDpsCalc.rollAccuracy = () => false;
  const struck = new Set();
  for (let i = 1; i <= 40 && struck.size < 3; i++) {
    struck.add(await answer(f, session, counter));
    assert.equal(score(f), i);
  }
  assert.deepEqual([...struck].sort(), ["MAGIC", "MELEE", "RANGED"]);
});

test("an attack before he has changed for the new stage counts for nothing, and the old fight ends with the old stage", async (t) => {
  const f = actor(t);
  const session = await reach(f, 1);
  await answer(f, session, () => "MELEE");
  await tick(f, session);
  assert.equal(session.stage, 2);
  assert.equal(f.p.getCombat().getTarget() === null, true, "the player has stopped");
  await rested(f, session, 1);
  const said = overheads(session);
  await tick(f, session, strike(session, "MELEE"));
  assert.deepEqual([score(f), said], [0, []], "Pete was still explaining");
  assert.equal(session.due, null);
});

test("the hint isn't said twice to a player who attacks instead of listening", async (t) => {
  const f = actor(t);
  const session = begin(f);
  beside(f, session.partner);
  await tick(f, session);
  assert.notEqual(box(f), -1);
  const said = overheads(session);
  await tick(f, session, strike(session, "RANGED"));
  await wait(f, session, 3);
  assert.deepEqual(said, [gear.stages[0].hint]);
});

test("only the partner is what the attacks are counted on", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  await listen(f);
  await wait(f, session, 2);
  const { due } = session;
  const hit = { getCombatType: () => core.CombatType.MELEE };
  PM.emitCustomEvent("combat:hit-queued", { player: f.p, target: session.pete, hit });
  assert.deepEqual([score(f), session.due === due], [0, true]);
  PM.emitCustomEvent("combat:hit-queued", { player: f.p, target: session.partner, hit });
  assert.equal(session.due, null, "the same hit on him is an attack");
});

test("the score stops at what the scoreboard can hold", async (t) => {
  const f = actor(t);
  const session = begin(f);
  Practice.setScore(session, "pvptut_score_gear_switch", 1024, "pvptut_gear_switch_highest_count");
  assert.deepEqual([score(f), best(f)], [1023, 1023]);
});

test("prayer points are full again at each stage, once it is done and when Pete is asked", async (t) => {
  const f = actor(t);
  const { PRAYER } = core.Skill;
  const points = () => f.p.getSkillManager().getCurrentLevel(PRAYER);
  const drain = () => f.p.getSkillManager().setCurrentLevel(PRAYER, 7, true);
  const session = await reach(f, 1);
  const full = f.p.getSkillManager().getMaxLevel(PRAYER);
  drain();
  await answer(f, session, off);
  assert.equal(points(), 7);
  await tick(f, session);
  assert.deepEqual([session.stage, points()], [2, full]);
  drain();
  session.talkTo(session);
  assert.equal(points(), full);
  await listen(f);
  Object.assign(session, { stage: LAST, score: gear.stages[LAST - 1].goal });
  drain();
  await tick(f, session);
  assert.deepEqual([session.practice, points()], [true, full]);
  assert.equal(f.p.getCombat().getTarget() === null, true, "and the fight is over");
});

for (const [name, book, staff] of [["Fire Blast", "NORMAL", "STAFF_OF_FIRE"], ["Ice Barrage", "ANCIENT", "ANCIENT_STAFF"]]) {
  test(`${name}, which the player autocasts outside, is set again as they leave, and in a save made inside`, async (t) => {
    const f = actor(t);
    const { Autocasting, CombatSpells, Equipment, Item, ItemIdentifiers, MagicSpellbook, WeaponInterfaceManager } = core;
    f.p.setSpellbook(MagicSpellbook[book]);
    f.p.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(ItemIdentifiers[staff], 1));
    WeaponInterfaceManager.assign(f.p);
    const spell = CombatSpells.getCombatSpellByName(name);
    const combat = f.p.getCombat();
    combat.setAutocastSpell(spell);
    combat.setAutocastDefensive(true);
    assert.equal(Autocasting.isActive(f.p), true);
    const session = await reach(f, 2);
    await listen(f);
    assert.equal(combat.getAutocastSpell(), null, "none in the challenge");
    await tick(f, session, wield("br_sotd"));
    assert.equal(Autocasting.isActive(f.p), false);
    const back = actor(t);
    PlayerSave.fromPlayer(f.p).applyToPlayer(back.p);
    for (const p of [back.p, (Session.end(f.p), f.p)]) {
      assert.equal(p.getCombat().getAutocastSpell() === spell, true);
      assert.equal(p.getCombat().isAutocastDefensive(), true);
      assert.equal(p.getEquipment().getItems()[Equipment.WEAPON_SLOT].getId(), ItemIdentifiers[staff]);
    }
    assert.equal(Autocasting.isActive(f.p), true);
  });
}

test("the kit can be worn whatever the player's Defence, and nothing else can", async (t) => {
  const f = actor(t);
  const { DEFENCE } = core.Skill;
  assert.equal(f.p.getSkillManager().getMaxLevel(DEFENCE) < 20, true);
  const session = begin(f);
  await listen(f);
  for (const style of ["MELEE", "MAGIC", "RANGED"]) {
    await tick(f, session, ...dress(f, style));
    assert.equal(gear.sets[style].every((name) => isWorn(f, name)), true, style);
  }
  f.inv.adds(id("rune_platelegs"), 1);
  await tick(f, session, wield("rune_platelegs"));
  assert.equal(isWorn(f, "rune_platelegs"), false);
  assert.equal(f.messages.some((line) => line.includes("a Defence level of 40")), true);
});

test("an attack in the very tick he changes counts for nothing", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  await listen(f);
  await answer(f, session, off);
  assert.equal(score(f), 1);
  f.p.getCombat().reset();
  const worn = ["MELEE", "MAGIC", "RANGED"].find((style) => gear.sets[style].every((name) => isWorn(f, name)));
  await tick(f, session);
  await wait(f, session, gear.stages[1].ticks - 1);
  session.score = 5;
  session.due = session.tick; // Too late with the next tick, in which he changes and the player strikes.
  const said = overheads(session);
  await tick(f, session, strike(session, worn));
  assert.deepEqual([score(f), said], [0, [overhead.slow]]);
  assert.notEqual(session.due, null, "and he can still be answered");
});

test("his prayer takes 40% off as a player's does, and he is never worn down", async (t) => {
  const f = actor(t);
  const session = begin(f);
  await listen(f);
  const { partner } = session;
  beside(f, partner);
  const shares = [];
  const { addPendingHit } = core.CombatFactory;
  t.after(() => { core.CombatFactory.addPendingHit = addPendingHit; });
  core.CombatFactory.addPendingHit = (hit) => {
    const before = hit.getTotalDamage();
    addPendingHit.call(core.CombatFactory, hit);
    if (hit.getTarget() === partner && before > 0) shares.push([before, hit.getTotalDamage()]);
  };
  for (let i = 0; i < 25; i++) {
    f.p.getCombat().reset();
    await wait(f, session, 7);
    await tick(f, session, strike(session, "RANGED"));
  }
  assert.equal(shares.length > 0, true);
  for (const [before, after] of shares) assert.equal(after, Math.floor(before * 0.6), `${before}`);
  await wait(f, session, 3);
  assert.equal(partner.getHitpoints(), partner.getDefinition().getHitpoints());
});

test("asked again Pete repeats the stage, waits with the clock, and makes the kit whole only if some is gone", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  await listen(f);
  await answer(f, session, off);
  await tick(f, session);
  const askAgain = async () => {
    f.p.setLocation(session.pete.getLocation().transform(1, 0));
    f.p.getCombat().reset();
    session.due = null;
    await tick(f, session, npcOption(session.pete, TALK_TO));
    for (let i = 0; i < 6 && box(f) < 0; i++) await tick(f, session);
    const left = session.due - session.tick;
    await wait(f, session, 20);
    assert.equal(session.due - session.tick, left, "nobody is too slow while Pete talks");
    return listen(f);
  };
  await tick(f, session, ...dress(f, "MELEE"));
  assert.deepEqual(await askAgain(), lines(gear.stages[1].talk));
  assert.equal(gear.sets.MELEE.every((name) => isWorn(f, name)), true, "nothing was changed for them");
  const slot = f.inv.getItems().findIndex((item) => item?.getId() === id("br_sotd"));
  f.inv.setItem(slot, new core.Item(-1, 0));
  await askAgain();
  const held = [...f.inv.getValidItems(), ...f.p.getEquipment().getValidItems()].map((item) => item.getId()).sort();
  assert.deepEqual(held, session.row.items.map(([, , item]) => item).sort(), "all of it, and nothing twice");
});

test("stage 5 opens with a call as well, and asked again Pete calls it out once more", async (t) => {
  const f = actor(t);
  const session = await reach(f, 4);
  await listen(f);
  const said = overheads(session);
  for (let i = 0; i < gear.stages[3].goal; i++) await answer(f, session, counter);
  f.p.getCombat().reset();
  await tick(f, session);
  assert.deepEqual([stage(f), said.at(-1), box(f)], [5, "Excellent! Carry on!", -1]);
  said.length = 0;
  f.p.setLocation(session.pete.getLocation().transform(1, 0));
  await tick(f, session, npcOption(session.pete, TALK_TO));
  for (let i = 0; i < 3 && !said.length; i++) await tick(f, session);
  assert.deepEqual([said[0], box(f)], ["Excellent! Carry on!", -1]);
});

test("once it is done Pete offers more practice or the way out, and none of the kit leaves", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(core.ItemIdentifiers.COAL, 3));
  const session = await reach(f, LAST + 1);
  await listen(f);
  const ask = async (option) => {
    f.p.setLocation(session.pete.getLocation().transform(1, 0));
    await tick(f, session, npcOption(session.pete, TALK_TO));
    for (let i = 0; i < 6 && box(f) < 0; i++) await tick(f, session);
    assert.deepEqual(f.p.getDialogueManager().getCurrent().getOptions(), [data.practice.ask.stay, data.practice.ask.leave]);
    await f.c.dispatch([{ type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: option }]);
    f.c.processTurnPackets();
  };
  await ask(1);
  assert.equal(session.over, false);
  await ask(2);
  assert.equal(session.over, true);
  assert.deepEqual(f.inv.getValidItems().map((item) => [item.getId(), item.getAmount()]), [[core.ItemIdentifiers.COAL, 3]]);
  assert.equal(f.p.getEquipment().getValidItems().length, 0);
  assert.equal(f.p.getSpellbook() === core.MagicSpellbook.NORMAL, true);
});

/** Everything of the player's own that a challenge holds for them, as they left it. */
const OWN_ENERGY = 40;
const things = (...containers) => containers.map((items) => items.filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()]));
function outsider(t) {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(core.ItemIdentifiers.COAL, 3));
  f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.ANCIENT_STAFF, 1));
  f.p.setSpellbook(core.MagicSpellbook.ANCIENT);
  f.p.getCombat().setAutocastSpell(core.CombatSpells.getCombatSpellByName("Ice Barrage"));
  f.p.setSpecialPercentage(OWN_ENERGY);
  return f;
}
function ownAgain(f, what) {
  const own = [[[core.ItemIdentifiers.COAL, 3]], [[core.ItemIdentifiers.ANCIENT_STAFF, 1]]];
  assert.deepEqual(things(f.inv.getItems(), f.p.getEquipment().getItems()), own, what);
  assert.equal(f.p.getSpecialPercentage(), OWN_ENERGY, what);
  assert.equal(f.p.getSpellbook() === core.MagicSpellbook.ANCIENT, true, what);
  assert.equal(f.p.getCombat().getAutocastSpell() === core.CombatSpells.getCombatSpellByName("Ice Barrage"), true, what);
  assert.equal(f.p.getCombat().getTarget() === null, true, what);
}
/** The player who logs in after a logout is a new one, read from the save. */
function loggedInAgain(t, f) {
  const g = actor(t);
  PlayerSave.fromPlayer(f.p).applyToPlayer(g.p);
  return g;
}

/** Stages left in the middle of something. */
const HALF_WAY = {
  "while Pete is talking": async (f) => {
    const session = begin(f);
    assert.notEqual(box(f), -1);
    return session;
  },
  "with an arrow on its way, before he changes": async (f) => {
    const session = await reach(f, 2);
    await listen(f);
    const bow = (look) => (look === "RANGED" ? "MAGIC" : "RANGED");
    let used = await answer(f, session, bow);
    if (used !== "RANGED") used = await answer(f, session, bow); // He is never in the same gear twice in a row.
    assert.deepEqual([used, session.due], ["RANGED", null]);
    assert.equal(session.partner.getCombat().getHitQueue().isEmpty(session.partner), false, "it is in the air");
    return session;
  },
  "with a barrage chosen and one attack to go": async (f) => {
    const session = await reach(f, 5);
    await listen(f);
    for (let i = 1; i < gear.stages[4].goal; i++) await answer(f, session, counter);
    assert.deepEqual([stage(f), score(f)], [5, gear.stages[4].goal - 1]);
    return session;
  },
  "in practice, at his fastest": async (f) => {
    const session = await reach(f, LAST + 1);
    await listen(f);
    session.speed = practice.fastest;
    await answer(f, session, counter);
    assert.deepEqual([score(f), best(f)], [1, 1]);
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
      const done = session.practice ? 1 : 0;
      const kept = () => [Common.saved(f.p, data.challenges[Gear.NAME].complete), Common.saved(f.p, "pvptut_gear_switch_highest_count")];
      assert.deepEqual(kept(), [done, done], what);
      const { partner } = session;
      if (way === "Quick-exit") f.p.setLocation(session.pete.getLocation().transform(1, 0));
      await leave(f, session);
      assert.equal(session.over, true, what);
      ownAgain(f, what);
      // What was still on its way lands on nobody.
      const experience = core.Skill.values().map((skill) => f.p.getSkillManager().getExperience(skill));
      for (let i = 0; i < 6; i++) {
        core.TaskManager.process();
        f.p.setNeedsPlacement(false);
        cycle++;
        partner.process();
        if (way !== "a logout") f.p.process();
      }
      ownAgain(f, `${what}, a while later`);
      assert.deepEqual(core.Skill.values().map((skill) => f.p.getSkillManager().getExperience(skill)), experience, what);
      assert.deepEqual(kept(), [done, done], what);

      const g = way === "a logout" ? loggedInAgain(t, f) : f;
      ownAgain(g, `${what}, back again`);
      g.p.setLocation(new core.Location(BESIDE_PETE[0], BESIDE_PETE[1], 0));
      const again = await reach(g, 2);
      assert.equal(again === session, false);
      assert.deepEqual([stage(g), score(g), shows(g), again.practice, again.speed], [2, 0, 1, false, undefined], what);
      Session.end(g.p);
      ownAgain(g, `${what}, the second time`);
    }
  });
}

test("a teleport in the middle of a streak goes nowhere, and the streak goes on", async (t) => {
  const f = outsider(t);
  const session = await reach(f, 2);
  await listen(f);
  await answer(f, session, off);
  const spell = D().getComponentId("magic_spellbook:teleport_home_standard");
  await tick(f, session, () => ({ type: "widget_action", widgetId: spell, groupId: spell >>> 16, childId: spell & 0xffff, buttonNum: 1, slot: -1, itemId: -1 }));
  assert.equal(f.p.isTeleportingReturn(), false);
  await answer(f, session, off);
  assert.deepEqual([session.over, score(f)], [false, 2]);
});

test("at no hitpoints nobody dies: the player is back to full and the streak goes on", async (t) => {
  const f = outsider(t);
  const session = await reach(f, 2);
  await listen(f);
  await answer(f, session, off);
  f.p.setAttribute("dev:mortal", true);
  f.p.decrementHealth(new core.HitDamage(200, core.HitMask.RED));
  assert.equal(f.p.getHitpoints(), 0);
  await answer(f, session, off);
  assert.equal(f.p.getHitpoints(), f.p.getSkillManager().getMaxLevel(core.Skill.HITPOINTS));
  assert.deepEqual([session.over, session.stage, score(f)], [false, 2, 2]);
});

test("the same click again, at once or on every tick, gains nothing and breaks nothing", async (t) => {
  const f = outsider(t);
  const session = await reach(f, 2);
  await listen(f);
  const held = () => things(f.inv.getItems(), f.p.getEquipment().getItems()).flat().sort((a, b) => a[0] - b[0]);
  const whole = held();
  assert.equal(begin(f) === null, true, "a second start");
  assert.deepEqual(held(), whole);

  // The same piece of gear twice in a tick, and then on every tick: it is worn, and what it took the place of is carried.
  const piece = Object.values(gear.sets).flat().find((name) => !isWorn(f, name));
  const click = wield(piece)(f);
  await tick(f, session, () => click, () => ({ ...click }));
  for (let i = 0; i < 5; i++) await tick(f, session, () => ({ ...click }));
  assert.equal(isWorn(f, piece), true);
  assert.deepEqual(held(), whole);

  // One attack for each time he changes, however often he is clicked on.
  for (const style of ["RANGED", "MAGIC", "MELEE"]) {
    f.p.getCombat().reset();
    Practice.setScore(session, "pvptut_score_gear_switch", 0);
    session.look = others(style)[0];
    session.changedAt = session.tick - 1;
    session.due = session.tick + 100;
    beside(f, session.partner);
    await tick(f, session, ...dress(f, style));
    await rested(f, session, 0);
    const strikes = strike(session, style);
    for (let i = 0; i < 9 && session.due !== null; i++) await tick(f, session, strikes, strikes);
    assert.deepEqual([session.due, score(f)], [null, 1], style);
  }

  // Pete asked on every tick, then a walk.
  f.p.getCombat().reset();
  f.p.setLocation(session.pete.getLocation().transform(1, 0));
  for (let i = 0; i < 6; i++) await tick(f, session, npcOption(session.pete, TALK_TO), npcOption(session.pete, TALK_TO));
  assert.deepEqual(held().map(([item]) => item), whole.map(([item]) => item), "less the ammunition and runes that were used");
  assert.equal(session.stage, 2);
  const to = f.p.getLocation().transform(0, -2);
  await tick(f, session, () => ({ type: "move", worldX: to.getX(), worldY: to.getY(), modifierFlags: 0, run: false }));
  await wait(f, session, 3);
  assert.equal(f.p.getLocation().equals(to), true);
  assert.equal(box(f), -1);
  Session.end(f.p);
  assert.equal(Session.end(f.p), false, "a second way out");
  ownAgain(f, "at the end");
});

test("in practice an option clicked twice at once changes his speed by two at most, and never past its ends", async (t) => {
  const f = outsider(t);
  const session = await reach(f, LAST + 1);
  await listen(f);
  for (const [option, end] of [[FASTER, practice.fastest], [SLOWER, practice.slowest]]) {
    for (let i = 0; i < 9; i++) {
      const before = session.speed;
      beside(f, session.partner);
      await tick(f, session, npcOption(session.partner, option), npcOption(session.partner, option));
      assert.equal(Math.abs(session.speed - before) <= 2, true);
      assert.equal(session.speed >= practice.fastest && session.speed <= practice.slowest, true);
    }
    assert.equal(session.speed, end);
  }
  const twice = async (option) => {
    f.p.setLocation(session.pete.getLocation().transform(1, 0));
    await tick(f, session, npcOption(session.pete, TALK_TO));
    for (let i = 0; i < 6 && box(f) < 0; i++) await tick(f, session);
    const packet = { type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: option };
    await f.c.dispatch([packet, { ...packet }]);
    f.c.processTurnPackets();
  };
  await twice(1);
  assert.equal(session.over, false);
  await twice(2);
  assert.equal(session.over, true);
  ownAgain(f, "left twice at once");
});

test("the best streak stops at the most the scoreboard can show, and a save keeps it", async (t) => {
  const f = actor(t);
  const session = await reach(f, LAST + 1);
  await listen(f);
  const most = 2 ** 10 - 1;
  for (const [from, to] of [[0, 1], [most - 1, most], [most, most]]) {
    session.score = from;
    await answer(f, session, counter);
    assert.deepEqual([session.score, score(f), best(f)], [to, to, to]);
  }
  Session.end(f.p);
  assert.equal(Common.saved(loggedInAgain(t, f).p, "pvptut_gear_switch_highest_count"), most);
});

test("every spell there is to autocast comes back, cast either way, also from a save made inside", async (t) => {
  const spells = Object.values(core.CombatSpells).map((spell) => spell?.getSpell?.() ?? spell).filter((spell) => typeof spell?.spellId === "function" && spell.spellId() > 0);
  assert.equal(spells.length > 20, true, `${spells.length} spells`);
  const f = actor(t);
  const combat = f.p.getCombat();
  for (const [i, spell] of spells.entries()) {
    combat.setAutocastSpell(spell);
    combat.setAutocastDefensive(i % 2 === 1);
    begin(f);
    assert.equal(combat.getAutocastSpell(), null);
    const save = PlayerSave.fromPlayer(f.p);
    assert.deepEqual([save.autocastSpellId, save.autocastDefensive], [spell.spellId(), i % 2 === 1]);
    Session.end(f.p);
    assert.equal(combat.getAutocastSpell() === spell, true, `${spell.spellId()}`);
    assert.equal(combat.isAutocastDefensive(), i % 2 === 1);
  }
});
