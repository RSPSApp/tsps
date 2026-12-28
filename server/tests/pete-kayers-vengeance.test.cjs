// Run after `yarn build`: node --test tests/pete-kayers-vengeance.test.cjs
//
// Taste Vengeance: every plugin loaded, real clicks, and each tick in the server's own order: the challenge's task, then
// the opponents' turn (the hits that land on them), then the player's (clicks, timers, combat).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pete-kayers-vengeance");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const Common = require("../plugins/minigames/petekayer/Common.PeteKayer");
const Session = require("../plugins/minigames/petekayer/Session.PeteKayer");
const Vengeance = require("../plugins/minigames/petekayer/Vengeance.PeteKayer");
const Freeze = require("../plugins/minigames/petekayer/Freeze.PeteKayer");
const Completion = require("../plugins/minigames/petekayer/Completion.PeteKayer");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const { data } = Common;
const { vengeance } = data;
const { ask, overhead } = vengeance;
const { LAST, EXTENDED } = Vengeance._test;
const BESIDE_PETE = [3139, 3631];
const INVENTORY = 149;
const OPTIONS = 219;
const [TALK_TO, ATTACK, QUICK_EXIT] = [1, 2, 3];

let core;
let cycle = 1000;
let next = 6900;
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
  p.setUsername("vengqa" + p.getIndex());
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
const stage = (f) => varbit(f, "pvptut_score_vengeance_stage");
const box = (f) => f.sender.getChatboxGroupId();
const praying = ({ foe }) => Object.entries({ MAGIC: "MAGIC", RANGED: "MISSILES", MELEE: "MELEE" })
  .filter(([, name]) => core.PrayerHandler.isActivated(foe.npc, core.PrayerHandler[`PROTECT_FROM_${name}`])).map(([style]) => style).join();
const nameOf = ({ foe }) => foe.npc.getDefinition().getName();

function begin(f) {
  const session = Session.start(f.p, Common.row(Vengeance.NAME), Vengeance.begin);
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
  for (const npc of [...session.npcs]) npc.process();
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

/** Ticks until `done()`, or fails after `most`. */
async function until(f, session, done, most = 40) {
  for (let i = 0; !done(); i++) {
    assert.ok(i < most, "it never came");
    await tick(f, session);
  }
}

const click = (name) => () => {
  const widgetId = D().getComponentId(name);
  return { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, slot: -1, itemId: -1 };
};
const cast = click("magic_spellbook:vengeance");
const specialOrb = click("orbs:specbutton");
const wield = (name) => (f) => {
  const slot = f.inv.getItems().findIndex((item) => item?.getId() === id(name));
  assert.notEqual(slot, -1, `${name} is carried`);
  const op = D().getItem(id(name)).inventoryActions.findIndex((action) => action === "Wield" || action === "Wear" || action === "Equip");
  return { type: "widget_action", widgetId: INVENTORY << 16, groupId: INVENTORY, childId: 0, buttonNum: op + 2, slot, itemId: id(name) };
};
const npcOption = (npc, clickType) => () => ({ type: "npc_option", index: npc.getIndex(), clickType });
const strike = (session) => npcOption(session.foe.npc, ATTACK);
/** The special, thrown in one go. */
const special = (session) => [specialOrb, strike(session)];

/** Everything that Pete and the opponent of the moment say over their heads. */
function overheads(session) {
  const said = [];
  for (const npc of [session.pete, session.foe?.npc]) if (npc) npc.forceChat = (text) => said.push(text);
  return said;
}

/** Every hit on someone from here on. */
function landing(mobile) {
  const landed = [];
  const { decrementHealth } = mobile;
  mobile.decrementHealth = function (hit) {
    landed.push(hit.getDamage());
    return decrementHealth.call(this, hit);
  };
  return landed;
}

const PLAYER = "player";
/** Clicks through what is being said, up to a choice. */
async function listen(f) {
  const heard = [];
  for (let i = 0; i < 12 && box(f) >= 0 && box(f) !== OPTIONS; i++) {
    const line = f.p.getDialogueManager().getCurrent();
    const isPlayer = line instanceof core.PlayerDialogue;
    heard.push([isPlayer ? PLAYER : line.getNpcId(), line.getText()]);
    await f.c.dispatch([{ type: "dialogue_continue", widgetId: (box(f) << 16) | (isPlayer ? 6 : 5), childIndex: -1 }]);
    f.c.processTurnPackets();
  }
  return heard;
}
const lines = (talk) => talk.filter(([, , where]) => where !== "overhead").map(([who, text]) => [who === PLAYER ? PLAYER : D().getNpcId(who), text]);

async function choose(f, text) {
  assert.equal(box(f), OPTIONS);
  const index = f.p.getDialogueManager().getCurrent().getOptions().indexOf(text);
  assert.notEqual(index, -1, text);
  await f.c.dispatch([{ type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: index + 1 }]);
  f.c.processTurnPackets();
}

const beside = (f, session) => f.p.setLocation(session.foe.npc.getLocation().transform(0, -1));
const hitpoints = (f) => f.p.getHitpoints();
const heal = (f) => f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, true);

/** Starts at a stage as if the ones before it were done. */
async function reach(f, wanted) {
  const session = begin(f);
  await listen(f);
  if (wanted > 1) Vengeance._test.startStage(session, wanted);
  beside(f, session);
  return session;
}

/** Ticks until his next blow is the heavy one and `left` ticks away. */
const heavyIn = (f, session, left) => until(f, session, () => {
  heal(f);
  const { foe } = session;
  const next = Vengeance._test.upcoming(session, vengeance.stages[session.stage - 1] ?? vengeance.extended);
  return next.heavy === true && foe.landing === null && foe.due - session.tick === left;
}, 150);

/** Until he is down and whatever follows has begun. */
const gone = (f, session) => {
  const { npc } = session.foe;
  return until(f, session, () => session.foe?.npc !== npc, 12);
};

/** A chance of `share` for everything the opponent leaves to chance. */
function luck(t, share) {
  const { random } = Math;
  Math.random = () => share;
  t.after(() => { Math.random = random; });
}

test("his kit and the Lunar spellbook are lent, and the player's own things come back", async (t) => {
  const f = actor(t);
  f.inv.setItem(3, new core.Item(core.ItemIdentifiers.SHARK, 2));
  const session = begin(f);
  assert.equal(f.p.getSpellbook() === core.MagicSpellbook.LUNAR, true);
  assert.equal(stage(f), 1);
  for (const [inventory, slot, item] of Common.row(Vengeance.NAME).items) {
    const held = inventory === 94 ? f.p.getEquipment() : f.inv;
    assert.equal(held.getItems()[slot].getId(), item);
  }
  assert.deepEqual(await listen(f), lines(vengeance.stages[0].talk));
  Session.end(f.p);
  assert.equal(session.over, true);
  assert.equal(f.p.getSpellbook() === core.MagicSpellbook.NORMAL, true);
  assert.deepEqual(f.inv.getValidItems().map((item) => [item.getId(), item.getAmount()]), [[core.ItemIdentifiers.SHARK, 2]]);
  assert.equal(f.p.getEquipment().getValidItems().length, 0);
});

test("Vengeance costs no runes, can be cast again after 5 seconds, and is on its usual 30 outside", async (t) => {
  const f = actor(t);
  const session = await reach(f, 3);
  f.p.setLocation(session.area.at(data.arena.player));
  const carried = f.inv.getValidItems().length;
  await tick(f, session, cast);
  assert.equal(f.p.hasVengeanceReturn(), true, f.messages.join());
  assert.equal(f.inv.getValidItems().length, carried);
  assert.equal(f.p.getVengeanceTimer().secondsRemaining(), 5);
  f.p.setHasVengeance(false);
  await tick(f, session, cast);
  assert.equal(f.p.hasVengeanceReturn(), false);
  assert.equal(f.messages.includes("You can only cast vengeance spells every 5 seconds."), true);
  Session.end(f.p);
  assert.equal(f.p.getVengeanceTimer().secondsRemaining(), 0, "nor does it follow them out");
  const { EffectSpells } = require("../dist/game/content/combat/magic/EffectSpells");
  EffectSpells.startVengeanceCooldown(f.p);
  assert.equal(f.p.getVengeanceTimer().secondsRemaining(), 30);
});

test("TankTester wants the player beside him, and falls to his own godsword", async (t) => {
  const f = actor(t);
  const session = await reach(f, 1);
  f.p.setLocation(session.area.at(data.arena.player));
  const said = overheads(session);
  await wait(f, session, 20);
  assert.deepEqual([...new Set(said)], ["Stand next to me, if you dare!"]);
  assert.ok(said.length > 1, "he keeps asking");
  assert.equal(hitpoints(f), 99, "he doesn't attack from there");
  beside(f, session);
  said.length = 0;
  const taken = landing(f.p);
  await until(f, session, () => taken.length > 0);
  assert.ok(taken[0] >= 45 && taken[0] <= 55);
  await wait(f, session, 3);
  assert.equal(session.stage, 1, "without Vengeance nothing comes of it");
  heal(f);
  await tick(f, session, cast);
  await until(f, session, () => taken.length > 1);
  assert.equal(f.p.hasVengeanceReturn(), false);
  await tick(f, session);
  assert.deepEqual([said, session.foe.npc.getHitpoints()], [["Gf"], 0]);
  await gone(f, session);
  assert.equal(stage(f), 2);
  assert.equal(hitpoints(f), 99);
  assert.equal(nameOf(session), "DharokFan");
  assert.deepEqual(await listen(f), lines(vengeance.stages[1].talk));
});

test("the player's own specials alone beat nobody, and never take the last hitpoint", async (t) => {
  for (const wanted of [1, 2]) {
    const f = actor(t);
    const session = await reach(f, wanted);
    const { npc } = session.foe;
    const landed = landing(npc);
    let lowest = 99;
    for (let i = 0; i < 24; i++) {
      heal(f);
      await tick(f, session, ...(f.p.isSpecialActivated() ? [] : [specialOrb]), strike(session));
      lowest = Math.min(lowest, npc.getHitpoints());
    }
    assert.ok(landed.some((damage) => damage > 0), "they do hurt him");
    f.p.getCombat().reset();
    await wait(f, session, 2);
    assert.equal(f.p.getSpecialPercentage(), 100, "and cost no energy");
    assert.ok(lowest > 0);
    assert.equal(session.foe.npc === npc && session.foe.falls === null, true);
  }
});

test("a special he isn't praying against can't miss", async (t) => {
  const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
  const { rollAccuracy } = AccuracyFormulasDpsCalc;
  AccuracyFormulasDpsCalc.rollAccuracy = () => false;
  t.after(() => { AccuracyFormulasDpsCalc.rollAccuracy = rollAccuracy; });
  const f = actor(t);
  const session = await reach(f, 2);
  const landed = landing(session.foe.npc);
  await tick(f, session, ...special(session));
  await wait(f, session, 2);
  assert.ok(landed.length > 0 && landed[0] > 0, String(landed));
});

test("a protection prayer takes 40% off his blow, and Vengeance returns what is left of it", async (t) => {
  const f = actor(t);
  const session = await reach(f, 1);
  f.p.getSkillManager().setMaxLevel(core.Skill.PRAYER, 99);
  f.p.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, true);
  const [taken, returned] = [landing(f.p), landing(session.foe.npc)];
  await heavyIn(f, session, 2);
  core.PrayerHandler.activatePrayerPrayerId(f.p, core.PrayerHandler.PROTECT_FROM_MELEE);
  await tick(f, session, cast);
  await until(f, session, () => returned.length > 0, 4);
  assert.ok(taken[0] >= 27 && taken[0] <= 33, String(taken));
  assert.equal(returned[0], Math.floor(taken[0] * 0.75));
});

test("the rune pouch pays for Vengeance alone, and only in this challenge", async (t) => {
  const f = actor(t);
  const { EffectSpells, LunarSpells } = core;
  const cost = (spell) => spell.itemsToConsume(f.p).length;
  const others = ["hunter kit", "spellbook swap"].map((name) => LunarSpells.SELF.get(name));
  assert.ok(cost(EffectSpells.VENGEANCE) > 0, "outside");
  begin(f);
  assert.equal(cost(EffectSpells.VENGEANCE), 0);
  assert.equal(f.inv.contains(id("br_rune_replacement")), true);
  for (const spell of others) assert.ok(cost(spell) > 0 && !spell.canCast(f.p, false), spell.name);
  Session.end(f.p);
  Session.start(f.p, Common.row(Freeze.NAME), Freeze.begin);
  assert.ok(cost(EffectSpells.VENGEANCE) > 0, "another challenge");
  EffectSpells.startVengeanceCooldown(f.p);
  assert.equal(f.p.getVengeanceTimer().secondsRemaining(), 30, "nor is its cooldown shorter there");
});

test("DharokFan takes Vengeance and a special within a few ticks of each other", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  const said = overheads(session);
  await heavyIn(f, session, 2);
  assert.deepEqual(said, [overhead.now]);
  await tick(f, session, cast);
  await tick(f, session);
  assert.notEqual(session.rebound, null);
  assert.equal(session.foe.falls, null, "Vengeance alone isn't enough");
  heal(f);
  await tick(f, session, ...special(session));
  assert.notEqual(session.foe.falls, null);
  await gone(f, session);
  assert.equal(stage(f), 3);
});

test("a special that comes too late after Vengeance leaves him standing and whole again", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  await heavyIn(f, session, 2);
  await tick(f, session, cast);
  await tick(f, session);
  assert.notEqual(session.rebound, null);
  heal(f);
  assert.ok(session.foe.npc.getHitpoints() < 99);
  await wait(f, session, vengeance.togetherTicks + 1);
  assert.equal(session.foe.npc.getHitpoints(), 99);
  await tick(f, session, ...special(session));
  await wait(f, session, 2);
  assert.equal(session.foe.falls, null);
  assert.equal(stage(f), 2);
});

test("the special may land four ticks from the rebound, on either side, and not five", async (t) => {
  const { togetherTicks } = vengeance;
  for (const [apart, falls] of [[togetherTicks, true], [togetherTicks + 1, false], [-togetherTicks, true], [-togetherTicks - 1, false]]) {
    const f = actor(t);
    const session = await reach(f, 2);
    const { foe } = session;
    const landed = {};
    const note = () => { for (const half of ["rebound", "special"]) landed[half] ??= session[half]; heal(f); };
    await heavyIn(f, session, 7);
    const blow = foe.due;
    // The godsword lands a tick after it is swung.
    while (session.tick < blow + togetherTicks + 3 && foe.falls === null) {
      const next = session.tick + 1;
      await tick(f, session, ...(next === blow - 1 ? [cast] : []), ...(next + 1 === blow + apart ? special(session) : []));
      note();
    }
    assert.equal(landed.special - landed.rebound, apart);
    assert.equal(foe.falls === null, !falls, `${apart} ticks apart`);
    Session.end(f.p);
  }
});

test("a special before Vengeance counts as well, and an ordinary blow with it doesn't", async (t) => {
  for (const [clicks, falls] of [[special, true], [(session) => [strike(session)], false]]) {
    const f = actor(t);
    const session = await reach(f, 4);
    await heavyIn(f, session, 2);
    await tick(f, session, cast, ...clicks(session));
    await wait(f, session, 2);
    assert.notEqual(session.rebound, null);
    assert.equal(session.foe.falls !== null, falls);
  }
});

test("2Fast4U throws three knives before his special, and Vengeance cast too early goes on a knife", async (t) => {
  const f = actor(t);
  const session = await reach(f, 3);
  const { npc } = session.foe;
  const taken = landing(f.p);
  await until(f, session, () => session.foe.made === 1);
  await tick(f, session, cast);
  await until(f, session, () => taken.length === 4);
  assert.ok(taken.slice(0, 3).every((damage) => damage >= 2 && damage <= 8), String(taken));
  assert.ok(taken[3] >= 45);
  await wait(f, session, 2);
  assert.equal(session.foe.npc === npc && session.foe.falls === null, true);
  f.p.getVengeanceTimer().stop();
  await heavyIn(f, session, 2);
  await tick(f, session, cast);
  await until(f, session, () => session.foe.falls !== null, 4);
  await gone(f, session);
  assert.equal(stage(f), 4);
});

test("he comes up to a player who stands off, to use a weapon that has to reach", async (t) => {
  const f = actor(t);
  const session = await reach(f, 4);
  f.p.setLocation(session.area.at(data.arena.player));
  assert.equal(Session.beside(f.p, session.foe.npc), false);
  await until(f, session, () => session.foe.made === 4);
  assert.equal(Session.beside(f.p, session.foe.npc), true);
});

const reaches = (session) => Session.inReach(session, session.foe.npc.getLocation(), session.player.getLocation());
const walkTo = (at) => () => ({ type: "move", worldX: at.getX(), worldY: at.getY(), modifierFlags: 0, run: true });

test("he follows a player who walks round Pete, and Pete never holds him up", async (t) => {
  luck(t, 0.2); // Every shot of the sixth stage hits hard, so his special always follows and he has to come.
  for (const wanted of [3, 4, 6]) {
    const f = actor(t);
    const session = await reach(f, wanted);
    f.p.setLocation(session.area.at(data.arena.player));
    const { foe } = session;
    // Behind Pete, round the west of him, and out into the open again.
    for (const [tile, ticks] of [[[2657, 5933], 40], [[2655, 5935], 12], [[2654, 5929], 12], [[2660, 5925], 60]]) {
      await tick(f, session, walkTo(session.area.at(tile)));
      for (let i = 0; i < ticks; i++) {
        heal(f);
        assert.equal(foe.npc.getLocation().equals(session.pete.getLocation()), false);
        await tick(f, session);
      }
    }
    assert.equal(session.foe === foe && reaches(session), true, `stage ${wanted}`);
    Session.end(f.p);
  }
});

test("he finds the way to a player behind Pete, and behind every corner", async (t) => {
  const f = actor(t);
  const session = await reach(f, 4);
  await listen(f);
  const { foe, pete } = session;
  const south = pete.getLocation().transform(0, -1);
  const start = foe.npc.getLocation().clone();
  const corners = [[2656, 5925], [2656, 5923], [2657, 5934], [2659, 5936], [2661, 5937], [2660, 5938], [2655, 5935], [2664, 5937], [2656, 5939], [2667, 5934],
    [2669, 5934], [2665, 5937]];
  for (const [from, to] of [[south, south.transform(0, 2)], ...corners.map((tile) => [start, session.area.at(tile)])]) {
    foe.npc.setLocation(from.clone());
    foe.npc.getMovementQueue().reset();
    f.p.setLocation(to);
    heal(f);
    for (let i = 0; i < 30 && !reaches(session); i++) {
      Object.assign(foe, { made: 3, due: session.tick + 5 }); // the Voidwaker next, which has to reach
      await tick(f, session);
    }
    assert.equal(reaches(session), true, `from ${from} to ${to}`);
  }
});

/** Next to each other: through a wall, round a corner of one, and off a corner in the open. */
const OUT_OF_REACH = [[[2659, 5932], [2658, 5932]], [[2658, 5932], [2659, 5932]], [[2658, 5931], [2659, 5932]], [[2660, 5925], [2661, 5926]], [[2661, 5926], [2660, 5925]]];

test("he strikes hand to hand from a side only, never through a wall or off a corner", async (t) => {
  const f = actor(t);
  const session = await reach(f, 4);
  await listen(f);
  const { foe } = session;
  const landed = landing(f.p);
  for (const [from, to] of OUT_OF_REACH) {
    foe.npc.setLocation(session.area.at(from));
    foe.npc.getMovementQueue().reset();
    f.p.setLocation(session.area.at(to));
    assert.equal(Session.beside(f.p, foe.npc) && !reaches(session), true);
    Object.assign(foe, { made: 3, due: session.tick, landing: null }); // the Voidwaker, now
    landed.length = 0;
    heal(f);
    for (let i = 0; i < 12 && landed.length === 0; i++) await tick(f, session);
    assert.deepEqual([landed.length, reaches(session)], [1, true], `from ${from} to ${to}`);
    await wait(f, session, 2);
  }
});

test("he strikes as he steps up, so a player who never stands still is struck too, and only within reach", async (t) => {
  luck(t, 0.2); // In the training he goes from the crossbow to the whip and back.
  const inStage = async () => {
    const f = actor(t);
    const session = await reach(f, 4);
    await listen(f);
    return { f, session };
  };
  const handToHand = Object.values(vengeance.attacks).filter((attack) => attack.reach || attack.style === "MELEE").map((attack) => attack.anim);
  for (const begun of [inStage, () => trained(t)]) {
    const { f, session } = await begun();
    const { npc } = session.foe;
    const made = [];
    const { performAnimation } = npc;
    npc.performAnimation = function (animation) {
      made.push(animation.getId());
      return performAnimation.call(this, animation);
    };
    const spots = [[2660, 5925], [2661, 5925]].map((tile) => session.area.at(tile));
    f.p.setLocation(spots[0]);
    let blows = 0;
    for (let i = 1; i <= 80; i++) {
      heal(f);
      made.length = 0;
      const to = f.p.getLocation().clone();
      await tick(f, session, walkTo(spots[i % 2]));
      assert.equal(f.p.getLocation().equals(spots[i % 2]), true, "the player is never still");
      if (!made.some((anim) => handToHand.includes(anim))) continue;
      blows++;
      assert.equal(Session.inReach(session, npc.getLocation(), to), true);
    }
    assert.equal(blows >= 5, true, `${nameOf(session)}: ${blows} blows`);
    Session.end(f.p);
  }
});

test("waiting to be stood next to, he takes the step from a corner, and dares a player behind a wall", async (t) => {
  const f = actor(t);
  const session = await reach(f, 1);
  const { foe } = session;
  const said = overheads(session);
  const landed = landing(f.p);
  const place = (from, to) => {
    foe.npc.setLocation(session.area.at(from));
    foe.npc.getMovementQueue().reset();
    f.p.setLocation(session.area.at(to));
    said.length = landed.length = 0;
    heal(f);
  };
  const [[wall, behind], , , [corner, off]] = OUT_OF_REACH;
  place(wall, behind);
  await wait(f, session, 2 * vengeance.dareEvery);
  assert.deepEqual([landed.length, said.length, foe.npc.getLocation().equals(session.area.at(wall))], [0, 2, true]);
  assert.equal(new Set(said).size === 1 && said[0] === vengeance.stages[0].dare, true);
  place(corner, off);
  await until(f, session, () => landed.length > 0, 12);
  assert.deepEqual([said.length, reaches(session)], [0, true]);
});

test("in the fifth stage he prays against the weapon he sees, so it takes the other one", async (t) => {
  const f = actor(t);
  const session = await reach(f, 5);
  await heavyIn(f, session, 2);
  assert.equal(praying(session), "MELEE");
  await tick(f, session, cast);
  await tick(f, session, ...special(session));
  assert.notEqual(session.rebound, null);
  assert.equal(session.foe.falls, null, "he prayed against the godsword");
  f.p.getVengeanceTimer().stop();
  await heavyIn(f, session, 2);
  await tick(f, session, cast);
  heal(f);
  await tick(f, session, wield("br_voidwaker"), ...special(session));
  assert.notEqual(session.foe.falls, null);
  await gone(f, session);
  assert.equal(stage(f), 6);
});

test("a weapon stays unseen for the tick after it is drawn, and no longer", async (t) => {
  for (const [ticks, falls] of [[0, true], [1, false]]) {
    const f = actor(t);
    const session = await reach(f, 5);
    await heavyIn(f, session, 2);
    await tick(f, session, cast, wield("br_voidwaker"));
    await wait(f, session, ticks);
    heal(f);
    await tick(f, session, ...special(session));
    await tick(f, session);
    assert.notEqual(session.rebound, null);
    assert.equal(session.foe.falls !== null, falls, `struck ${ticks + 1} ticks after`);
  }
});

test("the last one follows only a hard shot with a special", async (t) => {
  const f = actor(t);
  const session = await reach(f, 6);
  assert.equal(nameOf(session), "UrSpadeIsMine");
  await wait(f, session, 3);
  assert.equal(praying(session), "MELEE");
  const taken = landing(f.p);
  luck(t, 0.99);
  await until(f, session, () => taken.length === 6);
  assert.deepEqual(new Set(taken), new Set([4]));
  Math.random = () => 0;
  await until(f, session, () => taken.at(-1) === 28);
  await until(f, session, () => taken.at(-1) >= 45, 6);
});

test("the sixth stage completes it; the sacks wait with Pete, and nobody comes until he is asked", async (t) => {
  const f = actor(t);
  const session = await reach(f, LAST);
  const before = f.p.getSkillManager().getExperience(core.Skill.MAGIC);
  await heavyIn(f, session, 2);
  await tick(f, session, cast);
  heal(f);
  await tick(f, session, wield("br_voidwaker"), ...special(session));
  await gone(f, session);
  assert.equal(session.foe === null, true);
  assert.deepEqual([stage(f), varbit(f, "pvptut_vengeance_complete")], [6, 1]);
  const said = overheads(session);
  await wait(f, session, 3);
  assert.deepEqual(said, [], "his last words wait for the chat box");
  assert.deepEqual(await listen(f), lines(vengeance.won));
  await wait(f, session, 10);
  assert.deepEqual(said, ["Come talk to me."]);
  assert.equal(session.npcs.size, 1);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.MAGIC), before, "no experience in a challenge");
  Session.end(f.p);
  f.p.getSkillManager().getTotalLevel = () => data.claimTotalLevel;
  Completion.claim(f.p);
  Completion.claim(f.p);
  assert.equal(f.inv.getAmount(id("blighted_sack_vengeance")), 100);
  assert.equal(varbit(f, "pvptut_vengeance_rewards_claimed"), 1);
});

test("dying with him counts as a win, and dying alone starts the stage over", async (t) => {
  const f = actor(t);
  const session = await reach(f, 1);
  const weak = () => f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 10, true);
  await heavyIn(f, session, 2);
  const { npc } = session.foe;
  weak();
  await until(f, session, () => session.foe.npc !== npc, 6);
  assert.deepEqual([stage(f), hitpoints(f)], [1, 99]);
  assert.equal(f.p.getLocation().equals(session.area.at(data.arena.player)), true);
  beside(f, session);
  await heavyIn(f, session, 2);
  await tick(f, session, cast);
  weak();
  await gone(f, session);
  assert.deepEqual([stage(f), hitpoints(f)], [2, 99]);
});

test("Pete explains, asks before he lets go of a player who isn't done, and keeps the training for one who is", async (t) => {
  const f = actor(t);
  const session = await reach(f, 1);
  const talk = () => tick(f, session, npcOption(session.pete, TALK_TO));
  f.p.setLocation(session.pete.getLocation().transform(0, -1));
  await talk();
  await choose(f, ask.explain.option);
  assert.deepEqual(await listen(f), lines(ask.explain.lines));
  await talk();
  const said = overheads(session);
  await choose(f, ask.extended.option);
  assert.deepEqual([said, box(f)], [["You must complete the rest of my challenges, first."], -1]);
  assert.equal(stage(f), 1);
  await talk();
  await choose(f, ask.good.option);
  assert.deepEqual(await listen(f), lines(ask.good.lines));
  await talk();
  await choose(f, ask.leave.option);
  assert.deepEqual(await listen(f), lines(ask.leave.lines));
  assert.equal(f.p.getDialogueManager().getCurrent().getTitle(), "Leave the scenario?");
  await choose(f, ask.leave.no);
  assert.equal(session.over, false);
  await talk();
  await choose(f, ask.leave.option);
  await listen(f);
  await choose(f, ask.leave.yes);
  assert.equal(session.over, true);
});

test("he waits while the player listens, and Pete hands over a kit that is whole again", async (t) => {
  const f = actor(t);
  const session = await reach(f, 1);
  const taken = landing(f.p);
  session.talkTo(session);
  await wait(f, session, 20);
  assert.deepEqual(taken, []);
  await choose(f, ask.good.option);
  await listen(f);
  f.inv.setItem(20, new core.Item(-1, 0));
  f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  session.talkTo(session);
  assert.equal(f.inv.getItems()[20].getId(), id("br_voidwaker"));
  assert.equal(f.p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId(), id("br_ags"));
});

/** One who has done the challenge, in the extended training. */
async function trained(t) {
  const f = actor(t);
  Common.saveVarbit(f.p, "pvptut_vengeance_complete", 1);
  const session = await reach(f, 1);
  session.talkTo(session);
  assert.deepEqual(await listen(f), lines(ask.back));
  const said = overheads(session);
  await choose(f, ask.extended.option);
  assert.deepEqual([said, box(f)], [["Good luck..."], -1]);
  delete session.pete.forceChat;
  beside(f, session);
  return { f, session };
}

test("in the extended training Kasper fights in three styles, with his special after a hard hit, and changes right after each blow", async (t) => {
  const { f, session } = await trained(t);
  assert.deepEqual([stage(f), session.stage, nameOf(session)], [7, EXTENDED, "Kasper"]);
  const form = (name) => D().getNpcId(`pvptut_vengeance_extended_npc_${name}`);
  const styles = { whip: "melee", crossbow: "ranged", barrage: "magic" };
  const names = Object.values(styles);
  const halves = names.flatMap((most) => names.filter((least) => least !== most).map((least) => form(`more_${most}_than_${least}`)));
  const seen = new Set();
  const changes = new Set();
  let worn = [];
  let last = "melee";
  // Between his three styles, and from and to the special with each.
  for (let i = 0; i < 5000 && changes.size < 12; i++) {
    heal(f);
    const { foe } = session;
    const { due } = foe;
    const next = foe.follows ? "special" : styles[foe.style];
    await tick(f, session);
    worn.push(foe.npc.getId());
    seen.add(foe.npc.getId());
    if (foe.due === due) continue;
    // He struck. In the tick after his last blow he was half changed, where the cache has that, and wholly from the next.
    // It has nothing half for the special: only from the barrage does the one for the whip fit it as well.
    const inOneGo = last === next || last === "special" || (next === "special" && last !== "magic");
    const [first, ...others] = worn;
    assert.equal(first, inOneGo ? form(next) : form(`more_${last}_than_${next === "special" ? "melee" : next}`), `${last} to ${next}`);
    assert.ok(others.length >= 2);
    assert.deepEqual([...new Set(others)], [form(next)], `${last} to ${next}`);
    if (last !== next) changes.add(`${last} to ${next}`);
    worn = [];
    last = next;
  }
  assert.equal(changes.size, 12);
  assert.deepEqual([...seen].sort(), [...halves, ...[...names, "special"].map(form)].sort());
});

test("there his hitpoints are real: he falls when they are gone, and comes back", async (t) => {
  const { f, session } = await trained(t);
  const { npc } = session.foe;
  const said = overheads(session);
  npc.setHitpoints(5);
  await wait(f, session, 5);
  heal(f);
  assert.equal(npc.getHitpoints(), 5, "nothing heals him");
  luck(t, 0.99);
  await until(f, session, () => {
    heal(f);
    f.p.setHasVengeance(true);
    return said.includes("Gf");
  }, 20);
  await gone(f, session);
  assert.deepEqual([session.foe.npc.getHitpoints(), stage(f)], [99, 7]);
  session.talkTo(session);
  await listen(f);
  await choose(f, ask.leave.option);
  assert.equal(session.over, false);
  assert.deepEqual(await listen(f), lines(ask.leave.lines.slice(0, 1)), "Pete doesn't ask one who has done it");
  assert.equal(session.over, true);
});

test("Kasper prays against the weapon he sees as well", async (t) => {
  const { f, session } = await trained(t);
  await wait(f, session, 3);
  assert.equal(praying(session), "MELEE");
  await tick(f, session, wield("br_voidwaker"));
  await wait(f, session, 3);
  assert.equal(praying(session), "MAGIC");
});

test("dying in the training brings a fresh Kasper, and dying together with him is his loss", async (t) => {
  const { f, session } = await trained(t);
  const weak = () => f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 1, true);
  luck(t, 0.99);
  const { npc } = session.foe;
  npc.setHitpoints(50);
  weak();
  await until(f, session, () => session.foe.npc !== npc);
  assert.deepEqual([session.foe.npc.getHitpoints(), hitpoints(f)], [99, 99]);
  assert.equal(f.p.getLocation().equals(session.area.at(data.arena.player)), true);

  beside(f, session);
  const said = overheads(session);
  const [second, stood] = [session.foe.npc, f.p.getLocation().clone()];
  second.setHitpoints(1);
  weak();
  f.p.setHasVengeance(true);
  await until(f, session, () => session.foe.npc !== second);
  assert.deepEqual(said, [overhead.beaten]);
  assert.equal(hitpoints(f), 99);
  assert.equal(f.p.getLocation().equals(stood), true, "nobody sent them back");
});

test("a rebound that lands with the player's own blow doesn't end their attack on him", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  const { npc } = session.foe;
  await heavyIn(f, session, 2);
  await tick(f, session, cast, strike(session));
  npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(70, core.HitMask.RED).setSource(f.p)]);
  await tick(f, session);
  assert.notEqual(session.rebound, null);
  assert.equal(session.foe.falls, null);
  assert.equal(npc.getHitpoints(), 1);
  assert.equal(f.p.getCombat().getTarget() === npc, true);
});

/** Everything of the player's own that a challenge holds for them, as they left it: also a Vengeance they have cast. */
const OWN_ENERGY = 40;
const OWN_COOLDOWN = 25;
const things = (...containers) => containers.map((items) => items.filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()]));
function outsider(t) {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(core.ItemIdentifiers.COAL, 3));
  f.p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.DRAGON_DAGGER, 1));
  f.p.setSpecialPercentage(OWN_ENERGY);
  f.p.setHasVengeance(true);
  f.p.getVengeanceTimer().start(OWN_COOLDOWN);
  return f;
}
/** `loggedOut`: any logout ends a Vengeance that is cast, and its cooldown. */
function ownAgain(f, what, { loggedOut = false } = {}) {
  const own = [[[core.ItemIdentifiers.COAL, 3]], [[core.ItemIdentifiers.DRAGON_DAGGER, 1]]];
  assert.deepEqual(things(f.inv.getItems(), f.p.getEquipment().getItems()), own, what);
  assert.deepEqual([f.p.getSpecialPercentage(), f.p.isSpecialActivated()], [OWN_ENERGY, false], what);
  assert.equal(f.p.getSpellbook() === core.MagicSpellbook.NORMAL, true, what);
  assert.equal(f.p.hasVengeanceReturn(), !loggedOut, what);
  const seconds = f.p.getVengeanceTimer().secondsRemaining();
  assert.equal(loggedOut ? seconds === 0 : seconds > OWN_COOLDOWN - 5 && seconds <= OWN_COOLDOWN, true, `${what}: ${seconds} seconds`);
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
  "with Vengeance up and a knife in the air": async (f) => {
    const session = await reach(f, 3);
    await until(f, session, () => session.foe.landing !== null && !session.foe.landing.attack.heavy);
    f.p.setHasVengeance(true);
    return session;
  },
  "between the rebound and the special that has to come with it": async (f) => {
    const session = await reach(f, 2);
    await heavyIn(f, session, 2);
    await tick(f, session, cast);
    await until(f, session, () => session.rebound !== null, 5);
    await tick(f, session, specialOrb);
    assert.deepEqual([session.foe.falls, f.p.isSpecialActivated()], [null, true]);
    return session;
  },
  "with the special that beats him under way": async (f) => {
    const session = await reach(f, 2);
    await heavyIn(f, session, 2);
    await tick(f, session, cast);
    await until(f, session, () => session.rebound !== null, 5);
    await tick(f, session, ...special(session));
    assert.notEqual(session.foe.falls, null);
    return session;
  },
  "as the last one lies there": async (f) => {
    const session = await reach(f, LAST);
    session.rebound = session.special = session.tick;
    session.foe.falls = session.tick;
    await until(f, session, () => session.foe.down > 0, 3);
    return session;
  },
  "in the extended training": async (f) => {
    Common.saveVarbit(f.p, data.challenges[Vengeance.NAME].complete, 1);
    const session = await reach(f, EXTENDED);
    await until(f, session, () => session.foe.landing !== null || session.foe.made > 0);
    await tick(f, session, cast, strike(session));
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
      const done = () => Common.saved(f.p, data.challenges[Vengeance.NAME].complete);
      const before = done();
      assert.equal(before, session.stage === EXTENDED ? 1 : 0, what);
      const left = [...session.npcs];
      if (way === "Quick-exit") f.p.setLocation(session.pete.getLocation().transform(0, -1));
      const kept = { loggedOut: way === "a logout" };
      await leave(f, session);
      assert.equal(session.over, true, what);
      ownAgain(f, what, kept);
      // What was still on its way lands on nobody.
      const [health, experience] = [hitpoints(f), core.Skill.values().map((skill) => f.p.getSkillManager().getExperience(skill))];
      for (let i = 0; i < 6; i++) {
        core.TaskManager.process();
        f.p.setNeedsPlacement(false);
        cycle++;
        for (const npc of left) npc.process();
        if (way !== "a logout") f.p.process();
      }
      ownAgain(f, `${what}, a while later`, kept);
      assert.equal(hitpoints(f) >= health, true, what);
      assert.deepEqual(core.Skill.values().map((skill) => f.p.getSkillManager().getExperience(skill)), experience, what);
      assert.equal(done(), before, what);

      const g = way === "a logout" ? loggedInAgain(t, f) : f;
      ownAgain(g, `${what}, back again`, kept);
      g.p.setLocation(new core.Location(BESIDE_PETE[0], BESIDE_PETE[1], 0));
      const again = await reach(g, 1);
      assert.equal(again === session, false);
      assert.deepEqual([stage(g), nameOf(again), g.p.hasVengeanceReturn(), g.p.getVengeanceTimer().secondsRemaining()], [1, "TankTester", false, 0], what);
      await heavyIn(g, again, 2);
      await tick(g, again, cast);
      await gone(g, again);
      assert.equal(stage(g), 2, `${what}: it can be played again`);
      Session.end(g.p);
      ownAgain(g, `${what}, the second time`, kept);
    }
  });
}

test("a teleport in the middle of a stage goes nowhere", async (t) => {
  const f = outsider(t);
  const session = await reach(f, 2);
  const at = f.p.getLocation().clone();
  for (const name of ["teleport_home_lunar", "teleport_home_standard"]) {
    if (D().getComponentId(`magic_spellbook:${name}`) > 0) await tick(f, session, click(`magic_spellbook:${name}`));
  }
  assert.equal(f.p.isTeleportingReturn(), false);
  await wait(f, session, 3);
  assert.deepEqual([session.over, f.p.getLocation().equals(at), session.stage], [false, true, 2]);
});

test("the same click again, at once or on every tick, gains nothing and breaks nothing", async (t) => {
  const f = outsider(t);
  const session = await reach(f, 2);
  const kit = () => things(f.inv.getItems(), f.p.getEquipment().getItems());
  const whole = kit();
  assert.equal(begin(f) === null, true, "a second start");
  assert.deepEqual(kit(), whole);

  // Vengeance on every tick: one at a time, and one blow takes one.
  const returned = landing(session.foe.npc);
  await heavyIn(f, session, 3);
  await tick(f, session, cast, cast);
  await tick(f, session, cast, cast);
  assert.equal(f.p.hasVengeanceReturn(), true);
  await until(f, session, () => session.rebound !== null, 4);
  await wait(f, session, 1);
  assert.equal(returned.length, 1);
  assert.equal(f.p.hasVengeanceReturn(), false);

  // The orb twice is on and off again; the attack twice is one special, and it beats him once.
  await tick(f, session, specialOrb, specialOrb);
  assert.equal(f.p.isSpecialActivated(), false);
  await tick(f, session, ...special(session), strike(session));
  assert.notEqual(session.foe.falls, null);
  await gone(f, session);
  assert.equal(stage(f), 3, "one stage on");
  await listen(f);
  await wait(f, session, 6);
  assert.equal(stage(f), 3);

  // Pete asked on every tick, then a walk.
  f.p.setLocation(session.pete.getLocation().transform(0, -1));
  for (let i = 0; i < 6; i++) await tick(f, session, npcOption(session.pete, TALK_TO), npcOption(session.pete, TALK_TO));
  assert.deepEqual(kit(), whole);
  const to = f.p.getLocation().transform(-2, 0);
  await tick(f, session, () => ({ type: "move", worldX: to.getX(), worldY: to.getY(), modifierFlags: 0, run: false }));
  await wait(f, session, 3);
  assert.equal(f.p.getLocation().equals(to), true);
  assert.equal(box(f), -1);
  Session.end(f.p);
  assert.equal(Session.end(f.p), false, "a second way out");
  ownAgain(f, "at the end");
});

test("an option of Pete's chosen twice at once is chosen once", async (t) => {
  const f = outsider(t);
  Common.saveVarbit(f.p, data.challenges[Vengeance.NAME].complete, 1);
  const session = await reach(f, 1);
  const twice = async (text) => {
    session.talkTo(session);
    await listen(f);
    const childIndex = f.p.getDialogueManager().getCurrent().getOptions().indexOf(text) + 1;
    const packet = { type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex };
    await f.c.dispatch([packet, { ...packet }]);
    f.c.processTurnPackets();
  };
  await twice(ask.extended.option);
  await wait(f, session, 1);
  const here = [...core.World.getNpcs()].filter((npc) => npc?.getPrivateArea() === session.area).map((npc) => npc.getDefinition().getName());
  assert.deepEqual([stage(f), here.sort()], [EXTENDED, ["Kasper", "Pete Kayer"]]);
  await twice(ask.leave.option);
  await listen(f);
  assert.equal(session.over, true);
  ownAgain(f, "left twice at once");
});

test("at the lowest and the highest hitpoints his heaviest blow is rebounded, and beats him", async (t) => {
  for (const [health, share] of [[1, 0], [1, 0.999], [99, 0], [99, 0.999]]) {
    const f = outsider(t);
    const session = await reach(f, 1);
    await heavyIn(f, session, 2);
    await tick(f, session, cast);
    f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, health, true);
    const { random } = Math;
    Math.random = () => share;
    try {
      await gone(f, session);
    } finally {
      Math.random = random;
    }
    assert.deepEqual([stage(f), hitpoints(f), session.over], [2, 99, false], `${health} hitpoints, ${share}`);
  }
});

test("the least and the most of the player's own cooldown is theirs again, with Vengeance cast or not", async (t) => {
  for (const [seconds, hasVengeance] of [[0, false], [0, true], [30, false], [30, true]]) {
    const f = actor(t);
    f.p.setHasVengeance(hasVengeance);
    if (seconds > 0) f.p.getVengeanceTimer().start(seconds);
    const session = begin(f);
    await listen(f);
    assert.deepEqual([f.p.hasVengeanceReturn(), f.p.getVengeanceTimer().secondsRemaining()], [false, 0]);
    await tick(f, session, cast);
    assert.equal(f.p.hasVengeanceReturn(), true);
    const saved = loggedInAgain(t, f).p.getVengeanceTimer().secondsRemaining();
    Session.end(f.p);
    for (const left of [saved, f.p.getVengeanceTimer().secondsRemaining()]) assert.equal(left <= seconds && left >= Math.max(0, seconds - 3), true, `${left} of ${seconds}`);
    assert.equal(f.p.hasVengeanceReturn(), hasVengeance);
  }
});
