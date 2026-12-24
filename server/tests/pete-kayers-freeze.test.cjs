// Run after `yarn build`: node --test tests/pete-kayers-freeze.test.cjs
//
// Power of Freezes: every plugin loaded, and each tick in the server's own order: the challenge's task, then for the
// player and the partners the hits that land, the step taken and the timers.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("pete-kayers-freeze");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const Common = require("../plugins/minigames/petekayer/Common.PeteKayer");
const Session = require("../plugins/minigames/petekayer/Session.PeteKayer");
const Freeze = require("../plugins/minigames/petekayer/Freeze.PeteKayer");
const Prayer = require("../plugins/minigames/petekayer/Prayer.PeteKayer");
const Combo = require("../plugins/minigames/petekayer/Combo.PeteKayer");
const Talk = require("../plugins/minigames/petekayer/Talk.PeteKayer");

const { data } = Common;
const { freeze } = data;
const { overhead } = freeze;
const BESIDE_PETE = [3139, 3631];
const OPEN_SIDE = [2656, 5928];
/** The yard's own tree, and the tile the partners can't see from in front of it. */
const TREE = [2654, 5930];
const BEHIND_TREE = [2653, 5930];
const BARRAGE_TICKS = 32;
const HIDE = freeze.hideTicks + 1;
const OPTIONS = 219;
const TALK_TO = 1;

let core;
let cycle = 1000;
let next = 6100;
const D = () => core.CacheDefinitions;

let realProcessCycle;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...BESIDE_PETE);
  PM.emitServerStartup({});
  // An attack's cooldown is counted on the world's own cycle, which `tick` moves on.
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
  p.setUsername("freezeqa" + p.getIndex());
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

const stage = (f) => f.sender.getVarbit(D().getVarbitId("pvptut_score_freeze_stage"));
const npcs = (session) => session.partners.map(({ npc }) => npc);
const freezeAll = (f, session, ticks = BARRAGE_TICKS) => npcs(session).forEach((npc) => core.CombatFactory.freezeTicks(npc, ticks, null, f.p, "ice"));
const stand = (f, tile) => f.p.setLocation(tile.clone ? tile.clone() : tile);
const under = (f, session) => stand(f, npcs(session)[0].getLocation());
/** The partners' arrows would otherwise end a long test early. */
function healthy(f) {
  f.p.getCombat().getHitQueue().clear();
  f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, true);
}
const isFrozen = (npc) => npc.getTimers().has(core.TimerKey.FREEZE);
const box = (f) => f.sender.getChatboxGroupId();
/** The lines of the data file that go in the chat box, as `listen` hears them. */
const lines = (talk) => talk.filter(([, , where]) => where !== "overhead").map(([who, text]) => [D().getNpcId(who), text]);

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

const barrage = () => D().getSpellByName("Ice Barrage");

async function castAt(f, npc) {
  const spell = barrage();
  await send(f, { type: "spell_on_npc", targetIndex: npc.getIndex(), spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId });
}

/** The size of every hit sent at the player from here on, before it lands. */
function hitsOn(f) {
  const sizes = [];
  const queue = f.p.getCombat().getHitQueue();
  queue.addPendingDamage = (hits) => sizes.push(...hits.map((hit) => hit.getDamage()));
  return sizes;
}

/** Clicks through what is being said, up to a choice. */
async function listen(f) {
  const heard = [];
  for (let i = 0; i < 12 && box(f) >= 0 && box(f) !== OPTIONS; i++) {
    const line = f.p.getDialogueManager().getCurrent();
    heard.push([line.getNpcId(), line.getText()]);
    await send(f, { type: "dialogue_continue", widgetId: (box(f) << 16) | 5, childIndex: -1 });
  }
  return heard;
}

async function talkToPete(f, session) {
  stand(f, session.pete.getLocation().transform(1, 0));
  await send(f, { type: "npc_option", index: session.pete.getIndex(), clickType: TALK_TO });
  for (let i = 0; i < 6 && box(f) < 0; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    tick(f, session);
  }
}

/** What is said over the heads of Pete and this stage's partners from here on. */
function overheads(session) {
  const said = [];
  for (const npc of [session.pete, ...npcs(session)]) npc.forceChat = (text) => said.push(text);
  return said;
}

function start(f) {
  const session = Session.start(f.p, Common.row(Freeze.NAME), Freeze.begin);
  f.p.setNeedsPlacement(false);
  return session;
}

async function begin(f) {
  const session = start(f);
  await listen(f);
  return session;
}

function tick(f, session, times = 1) {
  while (times-- > 0) {
    core.TaskManager.process();
    f.p.setNeedsPlacement(false);
    cycle++;
    for (const mobile of [f.p, ...npcs(session)]) {
      mobile.getCombat().getHitQueue().process(cycle);
      if (mobile !== f.p) mobile.getMovementQueue().process();
      mobile.getTimers().process();
    }
  }
}

/** Freezes everyone and stays where this stage wants the player until it ends. */
async function win(f, session) {
  const from = session.stage;
  for (let i = 0; i < 60 && session.stage === from && session.process; i++) {
    freezeAll(f, session);
    if (from === 1) under(f, session);
    else stand(f, session.area.at(BEHIND_TREE));
    tick(f, session);
  }
}

async function reach(f, wanted) {
  const session = await begin(f);
  while (session.stage < wanted) {
    await win(f, session);
    await listen(f);
  }
  return session;
}

test("the cache's own kit is worn and carried, on the Ancient spellbook, and none of it leaves", async (t) => {
  const f = actor(t);
  const tabs = [];
  const { sendTabInterface } = f.sender;
  f.sender.sendTabInterface = function (...args) {
    tabs.push(args.join());
    return sendTabInterface.apply(this, args);
  };
  const session = await begin(f);
  assert.equal(tabs.includes(`6,${core.MagicSpellbook.ANCIENT.getInterfaceId()}`), true, "the player sees the Ancient spells");
  for (const [inventory, slot, id, amount] of session.row.items) {
    const item = (inventory === 94 ? f.p.getEquipment() : f.inv).getItems()[slot];
    assert.deepEqual([item.getId(), item.getAmount()], [id, amount]);
  }
  assert.equal(f.p.getSpellbook() === core.MagicSpellbook.ANCIENT, true);
  assert.equal(f.p.getBonusManager().getOtherBonus()[core.BonusManager.MAGIC_STRENGTH] > 0, true, "the kit counts");
  assert.equal(stage(f), 1);
  Session.end(f.p);
  assert.equal(f.inv.getValidItems().length, 0);
  assert.equal(f.p.getEquipment().getValidItems().length, 0);
  assert.equal(f.p.getSpellbook() === core.MagicSpellbook.NORMAL, true);
});

test("Pete explains each stage, and the partner waits until he is heard out or walked away from", async (t) => {
  const f = actor(t);
  const session = start(f);
  const [partner] = session.partners;
  tick(f, session, 6);
  assert.equal(partner.clock, 0, "waiting");
  assert.deepEqual(await listen(f), lines(freeze.stages[0].talk));
  tick(f, session);
  assert.equal(partner.clock, 1);
  await win(f, session);
  assert.equal(stage(f), 2);
  tick(f, session, 6);
  assert.equal(session.partners[0].clock, 0, "waiting again");
  const to = session.area.at(OPEN_SIDE);
  await send(f, { type: "move", worldX: to.getX(), worldY: to.getY(), modifierFlags: 0 });
  assert.equal(box(f), -1, "walking off closes the box");
  tick(f, session);
  assert.equal(session.partners[0].clock, 1);
});

test("stage 1 is a stay under a frozen partner, and nobody counts aloud", async (t) => {
  const f = actor(t);
  const session = await begin(f);
  const said = overheads(session);
  under(f, session);
  tick(f, session);
  assert.equal(session.hidden, 0, "not frozen");
  assert.deepEqual(said.splice(0), [overhead.notFrozen]);
  session.partners[0].npc.getMovementQueue().reset();
  under(f, session);
  tick(f, session);
  assert.deepEqual(said, [], "once is enough");
  freezeAll(f, session);
  stand(f, session.area.at(BEHIND_TREE));
  tick(f, session, HIDE);
  assert.equal(session.hidden, 0, "out of sight isn't what he asked for");
  under(f, session);
  tick(f, session, HIDE - 1);
  assert.equal(session.hidden, HIDE - 1);
  f.p.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(30, core.HitMask.RED)]);
  core.TaskManager.process();
  assert.equal(stage(f), 2);
  tick(f, session, 3);
  assert.equal(f.p.getHitpoints(), 99, "no arrow follows into the next stage");
  assert.deepEqual(said, [overhead.frozen]);
  assert.deepEqual(await listen(f), lines(freeze.stages[1].talk));
});

test("stage 2 is a count out of his sight, which Pete speaks; under him doesn't count, and a step back starts it again", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  freezeAll(f, session);
  under(f, session);
  tick(f, session);
  assert.equal(session.hidden, 0, "under him");
  stand(f, session.area.at(BEHIND_TREE));
  tick(f, session);
  assert.equal(session.hidden, 1);
  stand(f, session.area.at(OPEN_SIDE));
  tick(f, session);
  assert.equal(session.hidden, 0, "seen");
  const said = overheads(session);
  await win(f, session);
  assert.equal(stage(f), 3);
  assert.deepEqual(said.filter((text) => overhead.count.includes(text)).slice(-3), overhead.count);
  assert.deepEqual(await listen(f), lines(freeze.stages[2].talk));
});

test("one freeze is enough for the count, and a step over a seed doesn't start it again", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  const said = overheads(session);
  freezeAll(f, session);
  stand(f, session.area.at(BEHIND_TREE));
  for (let count = 1; count < HIDE; count++) {
    tick(f, session);
    assert.equal(session.hidden, count);
  }
  tick(f, session);
  assert.equal(stage(f), 3);
  assert.equal(said.includes(overhead.planted), true, "he planted during the count");
});

test("the yard's own tree hides the player from every partner, wherever a seed takes him", async (t) => {
  const f = actor(t);
  const session = await begin(f);
  assert.equal(core.RegionManager.blocked(session.area.at(TREE), session.area), true);
  stand(f, session.area.at(BEHIND_TREE));
  const [npc] = npcs(session);
  for (const { partners } of freeze.stages) for (const [x, y] of partners) for (const dx of [-1, 0, 1]) {
    npc.setLocation(session.area.at([x + dx, y]));
    assert.equal(core.RegionManager.canProjectileAttackTarget(npc, f.p), false, `${x + dx},${y}`);
  }
});

test("a seed takes a frozen partner one step east or west, never into the tree, and he stays frozen", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  const said = overheads(session);
  const [npc] = npcs(session);
  for (let i = 0; i < 12; i++) {
    const beside = session.area.at([TREE[0] + 1, TREE[1]]);
    npc.setLocation(beside.clone());
    session.flowers = [];
    said.length = 0;
    freezeAll(f, session);
    stand(f, session.area.at(OPEN_SIDE));
    tick(f, session, freeze.seedEveryTicks);
    assert.equal(session.flowers.length, 1);
    assert.deepEqual([npc.getLocation().getX() - beside.getX(), npc.getLocation().getY() - beside.getY()], [1, 0], "the tree is west of him");
    assert.deepEqual(said.filter((text) => [overhead.planted, overhead.planting].includes(text)), [overhead.planted, overhead.planting]);
    tick(f, session);
    assert.equal(isFrozen(npc), true);
    assert.equal(said.includes(overhead.unfrozen), false);
    npc.getTimers().cancel(core.TimerKey.FREEZE);
    npc.getTimers().cancel(core.TimerKey.FREEZE_IMMUNITY);
    tick(f, session, freeze.seedEveryTicks - 1);
    healthy(f);
  }
});

test("frozen on flowers he can't plant, and Pete says so", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  const [npc] = npcs(session);
  freezeAll(f, session);
  stand(f, session.area.at(OPEN_SIDE));
  tick(f, session, freeze.seedEveryTicks + 1);
  assert.equal(session.flowers.length, 1);
  npc.getTimers().cancel(core.TimerKey.FREEZE);
  npc.getTimers().cancel(core.TimerKey.FREEZE_IMMUNITY);
  tick(f, session);
  const said = overheads(session);
  npc.setLocation(session.flowers[0].getLocation().clone());
  freezeAll(f, session);
  tick(f, session, freeze.seedEveryTicks);
  assert.equal(session.flowers.length, 1);
  assert.deepEqual(said, [overhead.onFlowers]);
});

test("a freeze ends when it runs out or past ten tiles, and he says which", async (t) => {
  const f = actor(t);
  const session = await begin(f);
  const said = overheads(session);
  const messages = [];
  const { sendMessage } = f.p;
  f.p.sendMessage = (text) => { messages.push(text); return sendMessage.call(f.p, text); };
  const [npc] = npcs(session);
  freezeAll(f, session, 3);
  tick(f, session, 5);
  assert.deepEqual(said.splice(0), [overhead.frozen, overhead.unfrozen]);
  assert.deepEqual(messages, []);
  npc.getTimers().cancel(core.TimerKey.FREEZE_IMMUNITY);
  npc.setLocation(session.area.at([2661, 5930]));
  freezeAll(f, session);
  stand(f, session.area.at([2651, 5927]));
  tick(f, session);
  assert.equal(isFrozen(npc), true, "ten tiles");
  npc.setLocation(session.area.at([2662, 5930]));
  tick(f, session, 2);
  assert.equal(isFrozen(npc), false, "eleven");
  assert.deepEqual(said, [overhead.frozen, overhead.tooFar]);
  assert.deepEqual(messages, [freeze.tooFarMessage]);
});

test("loose, he comes round the tree to a player behind it, over open ground", async (t) => {
  const f = actor(t);
  const session = await begin(f);
  const [npc] = npcs(session);
  npc.setLocation(session.area.at([TREE[0] + 1, TREE[1]]));
  stand(f, session.area.at(BEHIND_TREE));
  for (let i = 0; i < 6 && !core.RegionManager.canProjectileAttackTarget(npc, f.p); i++) {
    tick(f, session);
    assert.equal(core.RegionManager.blocked(npc.getLocation(), session.area), false);
  }
  assert.equal(core.RegionManager.canProjectileAttackTarget(npc, f.p), true);
});

test("neither Pete nor the other partner holds him up: he goes round them to a player he can't see", async (t) => {
  const f = actor(t);
  const session = await reach(f, 3);
  const [npc, other] = npcs(session);
  const { pete, area } = session;
  const sees = () => core.RegionManager.canProjectileAttackTarget(npc, f.p);
  /** The tiles he takes to a player behind Pete, with the other partner frozen on one of them or out of the way. */
  const walk = (from, frozenAt) => {
    npc.getTimers().cancel(core.TimerKey.FREEZE);
    npc.setLocation(from.clone());
    other.setLocation(frozenAt.clone());
    core.CombatFactory.freezeTicks(other, 100, null, f.p, "ice");
    stand(f, area.at([2655, 5935]));
    assert.equal(sees(), false);
    const way = [];
    for (let i = 0; i < 20 && !sees(); i++) {
      healthy(f);
      tick(f, session);
      way.push(npc.getLocation().clone());
      assert.equal([pete, other].some((someone) => someone.getLocation().equals(npc.getLocation())), false);
    }
    assert.equal(sees(), true, `from ${from}, with ${frozenAt} taken`);
    return way;
  };
  const south = pete.getLocation().transform(0, -1);
  for (const from of [south, south.transform(1, 0)]) {
    const [first] = walk(from, area.at([2664, 5925]));
    walk(from, first);
  }
});

test("the last stage's partners each say a line over their heads as it is won, and stay long enough for it", async (t) => {
  const f = actor(t);
  const session = await reach(f, 3);
  const partners = npcs(session);
  const said = partners.map(() => []);
  const done = () => f.sender.getVarbit(D().getVarbitId("pvptut_freeze_complete"));
  for (let i = 0; i < 60 && done() === 0; i++) {
    partners.forEach((npc, at) => { said[at].length = 0; npc.forceChat = (text) => said[at].push(text); });
    freezeAll(f, session);
    stand(f, session.area.at(BEHIND_TREE));
    tick(f, session);
  }
  assert.equal(done(), 1);
  assert.deepEqual(said.map((calls) => calls.at(-1)), ["No... You escaped us!", "We have failed."], "after anything else in that tick");
  const hits = hitsOn(f);
  for (let i = 0; i < freeze.staysTicks; i++) {
    assert.equal(partners.every((npc) => session.npcs.has(npc)), true);
    tick(f, session);
  }
  assert.deepEqual([...session.npcs], [session.pete], "then they go");
  assert.deepEqual(hits, [], "and neither attacks on the way");
  assert.deepEqual(await listen(f), lines(freeze.won));
});

test("the final challenge asked for again at once has its own two partners", async (t) => {
  const f = actor(t);
  const session = await reach(f, 3);
  const done = () => f.sender.getVarbit(D().getVarbitId("pvptut_freeze_complete"));
  for (let i = 0; i < 60 && done() === 0; i++) {
    freezeAll(f, session);
    stand(f, session.area.at(BEHIND_TREE));
    tick(f, session);
  }
  const last = npcs(session);
  await talkToPete(f, session);
  await send(f, { type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: 1 });
  tick(f, session, freeze.staysTicks * 2);
  assert.equal(session.npcs.size, 3);
  assert.equal(npcs(session).length, 2);
  assert.equal(npcs(session).some((npc) => last.includes(npc)), false);
});

test("stage 3 needs both frozen; it completes the challenge, and Pete offers it again or the way out", async (t) => {
  const f = actor(t);
  const session = await reach(f, 3);
  assert.equal(session.partners.length, 2);
  stand(f, session.area.at(BEHIND_TREE));
  core.CombatFactory.freezeTicks(npcs(session)[0], BARRAGE_TICKS, null, f.p, "ice");
  tick(f, session);
  assert.equal(session.hidden, 0, "one is loose");
  const done = () => f.sender.getVarbit(D().getVarbitId("pvptut_freeze_complete"));
  assert.equal(done(), 0);
  await win(f, session);
  assert.equal(done(), 1);
  assert.deepEqual(await listen(f), lines(freeze.won));
  tick(f, session, 2 * HIDE);
  assert.equal(session.partners.length, 0, "nothing more comes");
  assert.equal(session.npcs.size, 1, "only Pete is left");
  assert.equal(box(f), -1, "it isn't completed again");

  const talkAndPick = async (choice) => {
    await talkToPete(f, session);
    assert.equal(box(f), OPTIONS);
    assert.deepEqual(f.p.getDialogueManager().getCurrent().getOptions(), [freeze.again.replay, freeze.again.leave]);
    await send(f, { type: "dialogue_continue", widgetId: (OPTIONS << 16) | 1, childIndex: choice });
  };
  f.p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 40, true);
  await talkAndPick(1);
  assert.equal(f.p.getHitpoints(), 99);
  assert.equal(box(f), -1, "the options close");
  assert.equal(stage(f), 3);
  assert.equal(session.partners.length, 2);
  await talkToPete(f, session);
  assert.deepEqual(await listen(f), lines(freeze.stages[2].talk.slice(1)), "while it runs he repeats what it asks for");
  await win(f, session);
  await listen(f);
  await talkAndPick(2);
  assert.equal(Session.sessionOf(f.p) === null, true);
  assert.equal(f.inv.getValidItems().length, 0, "the supplies wait for Pete outside");
});

test("an answer that arrives after the player has left does nothing", async (t) => {
  const f = actor(t);
  const session = await begin(f);
  let answered = false;
  Talk.converse(session, [], { options: [["Yes.", () => { answered = true; }]] });
  const dialogue = f.p.getDialogueManager().getCurrent();
  Session.end(f.p);
  dialogue.execute(1);
  assert.equal(answered, false);
});

test("a player who falls starts that stage over with full hitpoints and kit, and Pete's advice for it", async (t) => {
  for (const wanted of [1, 2, 3]) {
    const f = actor(t);
    const session = await reach(f, wanted);
    const said = overheads(session);
    const coins = D().getObjId("coins");
    f.inv.setItem(0, new core.Item(-1, 0));
    f.inv.setItem(1, new core.Item(coins, 7));
    f.inv.setItem(26, new core.Item(D().getObjId("fake_bloodrune"), 3));
    f.p.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 5, true);
    stand(f, session.area.at(OPEN_SIDE));
    f.p.getCombat().attack(npcs(session)[0]);
    f.p.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);
    tick(f, session, 2);
    assert.equal(Session.sessionOf(f.p) === session, true);
    assert.equal(f.p.getHitpoints(), 99);
    assert.equal(f.p.getCombat().getTarget() === null, true, "the fight is over");
    assert.equal(f.p.getSkillManager().getCurrentLevel(core.Skill.PRAYER), 99);
    assert.equal(f.inv.getItems()[0].getId(), D().getObjId("br_shark"));
    assert.equal(f.inv.getItems()[1].getId(), coins, "their own item keeps its slot");
    assert.equal(f.inv.getItems()[26].getAmount(), 1000);
    assert.equal(f.p.getLocation().equals(session.area.at(data.arena.player)), true);
    assert.equal(stage(f), wanted);
    const partners = freeze.stages[wanted - 1].partners.length;
    assert.equal(session.partners.length, partners);
    assert.equal(session.npcs.size, 1 + partners, "the old ones are gone");
    healthy(f);
    tick(f, session, 3);
    assert.equal(said.filter((text) => text === freeze.stages[wanted - 1].fallen).length, 1, "once a fall");
  }
});

test("the partner shoots who he sees, and Protect from Missiles takes 40% off", async (t) => {
  t.mock.method(Math, "random", () => 0.999);
  const f = actor(t);
  const session = await begin(f);
  const sizes = hitsOn(f);
  const { everyTicks, maxHit } = freeze.attack;
  tick(f, session, 2 * everyTicks);
  assert.deepEqual(sizes.splice(0), [maxHit, maxHit]);
  core.PrayerHandler.activatePrayerPrayerId(f.p, core.PrayerHandler.PROTECT_FROM_MISSILES);
  tick(f, session, 2 * everyTicks);
  assert.deepEqual(sizes.splice(0), [0.6 * maxHit, 0.6 * maxHit]);
  core.PrayerHandler.deactivatePrayers(f.p);
  freezeAll(f, session);
  npcs(session)[0].getTimers().cancel(core.TimerKey.FREEZE);
  for (let i = 0; i < 2 * everyTicks; i++) {
    under(f, session);
    tick(f, session);
  }
  assert.deepEqual(sizes, [], "not from on top of the player");
});

test("nobody beats a partner: he is back to full hitpoints each tick", async (t) => {
  const f = actor(t);
  const session = await begin(f);
  const [npc] = npcs(session);
  const full = npc.getHitpoints();
  for (let i = 0; i < 5; i++) {
    npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(full - 1, core.HitMask.RED)]);
    tick(f, session);
    healthy(f);
  }
  tick(f, session);
  assert.equal(npc.isRegistered(), true);
  assert.equal(npc.getHitpoints(), full);
});

test("one Ice Barrage freezes two partners who stand together, and never Pete", async (t) => {
  const f = actor(t);
  const session = await reach(f, 3);
  const pair = npcs(session);
  const beside = session.pete.getLocation().transform(1, 0);
  f.p.getLocalNpcs().push(...pair, session.pete);
  let together = false;
  for (let i = 0; i < 30 && !together; i++) {
    pair.forEach((npc, n) => {
      npc.setLocation(beside.transform(0, -n));
      npc.getTimers().cancel(core.TimerKey.FREEZE);
      npc.getTimers().cancel(core.TimerKey.FREEZE_IMMUNITY);
    });
    stand(f, beside.transform(3, -3));
    await castAt(f, pair[0]); // one try: each of them can be missed
    f.p.getCombat().performNewAttack(false);
    for (let wait = 0; wait < 6; wait++) {
      cycle++;
      for (const npc of [...pair, session.pete]) npc.getCombat().getHitQueue().process(cycle);
    }
    together = pair.every(isFrozen);
  }
  assert.equal(together, true);
  assert.equal(isFrozen(session.pete), false);
});

test("two frozen partners never step onto one tile, so neither is left on his own flowers", async (t) => {
  const f = actor(t);
  const session = await reach(f, 3);
  const pair = npcs(session);
  const middle = session.area.at([2660, 5930]);
  for (let i = 0; i < 40; i++) {
    const apart = 1 + (i % 2);
    for (const partner of session.partners) partner.clock = 0;
    pair.forEach((npc, n) => {
      npc.setLocation(middle.transform(n * apart, 0));
      npc.getTimers().cancel(core.TimerKey.FREEZE_IMMUNITY);
    });
    session.flowers = [];
    freezeAll(f, session);
    stand(f, session.area.at(OPEN_SIDE));
    tick(f, session, freeze.seedEveryTicks);
    assert.equal(session.flowers.length >= 1, true);
    for (const flower of session.flowers) assert.equal(pair.some((npc) => npc.getLocation().equals(flower.getLocation())), false, `${apart} apart`);
    tick(f, session);
    healthy(f);
    pair.forEach((npc) => npc.getTimers().cancel(core.TimerKey.FREEZE));
  }
});

test("a frozen partner doesn't plant towards Pete, or towards a tile the other one is walking onto", async (t) => {
  const f = actor(t);
  const session = await reach(f, 3);
  const [first, second] = session.partners;
  const plantsFrom = async (place) => {
    let planted = 0;
    for (let i = 0; i < 40; i++) {
      session.flowers = [];
      for (const partner of session.partners) {
        partner.clock = 0;
        for (const key of [core.TimerKey.FREEZE, core.TimerKey.FREEZE_IMMUNITY]) partner.npc.getTimers().cancel(key);
      }
      const frozen = place();
      core.CombatFactory.freezeTicks(frozen.npc, BARRAGE_TICKS, null, f.p, "ice");
      frozen.clock = freeze.seedEveryTicks - 1;
      tick(f, session, 2);
      planted += session.flowers.length;
      for (const flower of session.flowers) assert.equal(frozen.npc.getLocation().equals(flower.getLocation()), false, "left on his own flowers");
      healthy(f);
    }
    return planted;
  };
  const pete = session.pete.getLocation();
  const besidePete = await plantsFrom(() => {
    stand(f, session.area.at(OPEN_SIDE));
    first.npc.setLocation(pete.transform(-1, 0));
    second.npc.setLocation(session.area.at([2662, 5932]));
    return first;
  });
  assert.equal(besidePete > 0, true, "he still has his other side");
  for (const [frozen, loose] of [[first, second], [second, first]]) {
    const crossed = await plantsFrom(() => {
      stand(f, session.area.at(BEHIND_TREE));
      frozen.npc.setLocation(session.area.at([2660, 5930]));
      loose.npc.setLocation(session.area.at([2660, 5929]));
      return frozen;
    });
    assert.equal(crossed > 0, true);
  }
});

test("only this challenge's arena is multicombat", async (t) => {
  for (const [challenge, multi] of [[Freeze, true], [Prayer, false], [Combo, false]]) {
    const f = actor(t);
    const session = Session.start(f.p, Common.row(challenge.NAME), challenge.begin);
    assert.equal(session.area.isMulti(), multi, challenge.NAME);
  }
});

test("a partner's health comes back while Pete speaks too", async (t) => {
  const f = actor(t);
  const session = start(f);
  const [npc] = npcs(session);
  const full = npc.getHitpoints();
  npc.setHitpoints(full - 500);
  tick(f, session);
  assert.equal(box(f) >= 0, true, "he is still speaking");
  assert.equal(npc.getHitpoints(), full);
});

test("a seed costs a frozen partner none of his freeze, a loose one plants none, and flowers stay in the arena", async (t) => {
  const f = actor(t);
  const session = await reach(f, 2);
  const [npc] = npcs(session);
  stand(f, session.area.at(OPEN_SIDE));
  tick(f, session, 2 * freeze.seedEveryTicks);
  assert.equal(session.flowers.length, 0);
  healthy(f);
  session.partners[0].clock = 0;
  freezeAll(f, session);
  tick(f, session, freeze.seedEveryTicks + 1);
  assert.equal(session.flowers.length, 1);
  assert.equal(npc.getTimers().timers().get(core.TimerKey.FREEZE).ticks(), BARRAGE_TICKS - freeze.seedEveryTicks - 1);
  const [flower] = session.flowers;
  assert.equal(flower.getPrivateArea() === session.area, true);
  const there = () => core.ObjectManager.exists(flower.getId(), flower.getLocation(), session.area);
  assert.equal(there(), true);
  await win(f, session);
  assert.equal(stage(f), 3);
  assert.equal(there(), false, "they go with the stage");
});

test("only the runes the kit has are swapped, and only in a challenge", async (t) => {
  const f = actor(t);
  const price = (...names) => {
    const cost = { player: f.p, items: names.map((name) => new core.Item(D().getObjId(name), 2)) };
    PM.emitCustomEvent("magic:spell-cost", cost);
    return cost.items.map((item) => D().getObjNames().get(item.getId()));
  };
  assert.deepEqual(price("deathrune", "lawrune"), ["deathrune", "lawrune"]);
  await begin(f);
  assert.deepEqual(price("deathrune", "lawrune"), ["fake_deathrune", "lawrune"]);
});

test("Ice Barrage from the client, with the challenge's own runes, freezes him", async (t) => {
  const f = actor(t);
  const session = await begin(f);
  const [npc] = npcs(session);
  const runes = () => [25, 26, 27].map((slot) => f.inv.getItems()[slot].getAmount());
  tick(f, session, 6);
  await castAt(f, npc);
  let ticks = 0;
  for (; ticks < 90 && !isFrozen(npc); ticks++) {
    f.p.getCombat().performNewAttack(false);
    tick(f, session);
    healthy(f);
    if (ticks % 6 === 5) await castAt(f, npc); // a cast is one try: it can splash
  }
  assert.equal(isFrozen(npc), true);
  tick(f, session, 3);
  assert.equal(npc.getCombat().getTarget() === null, true, "the challenge does his shooting; he starts no fight of his own");
  const [death, blood, water] = runes().map((amount) => 1000 - amount);
  const casts = blood / 2;
  assert.ok(casts >= 1);
  assert.deepEqual([death, blood, water], [4 * casts, 2 * casts, 6 * casts]);
});
