// Run after `yarn build`: node --test tests/pete-kayers-freeze.test.cjs
//
// Power of Freezes: every plugin loaded, and each tick in the server's own order: the challenge's task, then for the
// player and the partners the hits that land, the step taken and the timers.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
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
/** A line of the data file as `listen` hears it. */
const lines = (talk) => talk.map(([who, text]) => [D().getNpcId(who), text]);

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


/** What the player has and the bank holds, by item. */
const bankHas = (f, id) => { let n = 0; for (let tab = 0; tab <= 9; tab++) n += f.p.getBank(tab).getAmount(id); return n; };

test("no bank opens in a challenge, and a deposit through another way in is refused: nothing lent or own reaches the bank", async (t) => {
  const f = actor(t);
  const coal = core.ItemIdentifiers.COAL;
  f.inv.setItem(10, new core.Item(coal, 1));
  f.p.getBank(0).open();
  assert.equal(core.Bank.isOpen(f.p), true, "control: a bank opens outside");
  f.p.getPacketSender().sendInterfaceRemoval();
  const session = start(f);
  const shark = D().getObjId("br_shark");
  assert.equal(f.inv.getAmount(shark) > 0, true);
  f.p.getBank(0).open();
  assert.equal(core.Bank.isOpen(f.p), false, "the bank stays shut");
  assert.equal(core.PluginManager.emitCanBank(f.p, "open"), false);
  assert.equal(core.PluginManager.emitCanBank(f.p, "deposit-box"), false, "deposit boxes and other remote deposits ask the same");
  const before = f.inv.getAmount(shark);
  core.Bank.deposit(f.p, shark, f.inv.getSlotForItemId(shark), 5, false);
  core.Bank.depositItems(f.p, f.p.getEquipment(), false);
  assert.deepEqual([f.inv.getAmount(shark), bankHas(f, shark), f.p.getEquipment().getValidItems().length > 0], [before, 0, true], "no deposit takes a lent item");
  Session.end(f.p);
  assert.equal(core.PluginManager.emitCanBank(f.p, "open"), null, "outside again, nothing refuses");
  assert.equal(f.inv.getAmount(coal), 1, "their own thing is back");
});

test("no trade to or from a challenge, in any of them", async (t) => {
  for (const [name, row, begin] of [["Prayer Protection", Prayer.NAME, Prayer.begin], ["Power of Freezes", Freeze.NAME, Freeze.begin], ["Combo Eating", Combo.NAME, Combo.begin]]) {
    const inside = actor(t), outside = actor(t);
    const own = actor(t);
    Session.start(inside.p, Common.row(row), begin);
    for (const f of [inside, outside, own]) {
      f.p.getTrading().request_delay.finished = () => true;
    }
    inside.p.getTrading().requestTrade(outside.p);
    outside.p.getTrading().requestTrade(inside.p);
    assert.deepEqual([inside, outside].map((f) => f.p.getTrading().getState()), [0, 0], `${name}: no request either way`);
    assert.equal(core.PluginManager.emitCanTrade(inside.p, outside.p), false, name);
    assert.equal(core.PluginManager.emitCanTrade(outside.p, inside.p), false, name);
    assert.equal(core.PluginManager.emitCanTrade(outside.p, own.p), null, `${name}: others trade as before`);
    Session.end(inside.p);
    assert.equal(core.PluginManager.emitCanTrade(inside.p, outside.p), null, `${name}: after the challenge`);
  }
});

test("no duel challenge reaches into a challenge or out of it", async (t) => {
  const UnrankedDuel = require("../plugins/minigames/duelarena/UnrankedDuel.DuelArena");
  const inside = actor(t), outside = actor(t);
  start(inside);
  const heard = [];
  for (const f of [inside, outside]) {
    const sender = f.p.getPacketSender();
    for (const method of ["sendTypedMessage", "sendMessage", "sendRequestMessage", "sendMultiChatboxPrompt"]) {
      if (typeof sender[method] === "function") { const orig = sender[method].bind(sender); sender[method] = (...a) => { heard.push(method); return orig(...a); }; }
    }
  }
  UnrankedDuel.challenge(outside.p, inside.p);
  UnrankedDuel.challenge(inside.p, outside.p);
  assert.deepEqual(heard, [], "nobody is asked or told anything");
  assert.equal(outside.p.getDialogueManager().getCurrent() == null, true);
});
