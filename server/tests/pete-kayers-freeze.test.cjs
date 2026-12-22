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

const { data } = Common;
const { freeze } = data;
const BESIDE_PETE = [3139, 3631];
const OPEN_SIDE = [2656, 5928];
const BARRAGE_TICKS = 32;
const HIDE = freeze.hideTicks + 1;

let core;
let cycle = 1000;
let next = 6100;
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

function begin(f) {
  const session = Session.start(f.p, Common.row(Freeze.NAME), Freeze.begin);
  f.p.setNeedsPlacement(false);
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

/** A tile the partners can't see from where they stand: behind the tree. */
function hiddenTile(session) {
  for (let x = 2651; x <= 2653; x++) for (let y = 5929; y <= 5931; y++) {
    const tile = session.area.at([x, y]);
    if (core.RegionManager.blocked(tile, session.area)) continue;
    session.player.setLocation(tile);
    if (npcs(session).every((npc) => !npc.getLocation().equals(tile) && !core.RegionManager.canProjectileAttackTarget(npc, session.player))) return tile;
  }
  return null;
}

test("the cache's own kit is worn and carried, on the Ancient spellbook, and none of it leaves", (t) => {
  const f = actor(t);
  const session = begin(f);
  for (const [inventory, slot, id, amount] of session.row.items) {
    const item = (inventory === 94 ? f.p.getEquipment() : f.inv).getItems()[slot];
    assert.deepEqual([item.getId(), item.getAmount()], [id, amount]);
  }
  assert.equal(f.p.getSpellbook() === core.MagicSpellbook.ANCIENT, true);
  assert.equal(stage(f), 1);
  Session.end(f.p);
  assert.equal(f.inv.getValidItems().length, 0);
  assert.equal(f.p.getEquipment().getValidItems().length, 0);
  assert.equal(f.p.getSpellbook() === core.MagicSpellbook.NORMAL, true);
});

test("stage 1: a count under a frozen partner ends it; an unfrozen one doesn't count", (t) => {
  const f = actor(t);
  const session = begin(f);
  under(f, session);
  tick(f, session, 2);
  assert.equal(session.hidden, 0, "not frozen");
  freezeAll(f, session);
  under(f, session);
  tick(f, session, HIDE - 1);
  assert.equal(session.hidden, HIDE - 1);
  tick(f, session);
  assert.equal(session.partners.length, 0);
  tick(f, session, freeze.restTicks);
  assert.equal(stage(f), 2);
});

test("stepping back into his sight starts the count again", (t) => {
  const f = actor(t);
  const session = begin(f);
  freezeAll(f, session);
  under(f, session);
  tick(f, session, 2);
  assert.equal(session.hidden, 2);
  stand(f, session.area.at(OPEN_SIDE));
  tick(f, session);
  assert.equal(session.hidden, 0);
  assert.equal(stage(f), 1);
});

test("the tree hides the player in every stage", (t) => {
  const f = actor(t);
  const session = begin(f);
  assert.notEqual(hiddenTile(session), null);
});

test("stage 2: he plants a seed, takes one step east or west, and is still frozen after it", (t) => {
  const f = actor(t);
  const session = begin(f);
  under(f, session);
  freezeAll(f, session);
  tick(f, session, HIDE + freeze.restTicks);
  assert.equal(stage(f), 2);
  freezeAll(f, session);
  stand(f, session.area.at(OPEN_SIDE));
  const [npc] = npcs(session);
  const from = npc.getLocation().clone();
  tick(f, session, freeze.seedEveryTicks + 1);
  assert.equal(session.flowers.length, 1);
  assert.deepEqual([Math.abs(npc.getLocation().getX() - from.getX()), npc.getLocation().getY() - from.getY()], [1, 0]);
  assert.equal(npc.getTimers().has(core.TimerKey.FREEZE), true);
});

test("stage 3 needs both frozen, and completes the challenge with its reward", (t) => {
  const f = actor(t);
  const session = begin(f);
  for (let done = 0; done < 2; done++) {
    freezeAll(f, session);
    under(f, session);
    for (let i = 0; i < 60 && stage(f) === done + 1; i++) { if (session.partners.length) under(f, session); tick(f, session); }
  }
  assert.equal(stage(f), 3);
  assert.equal(session.partners.length, 2);
  const tile = hiddenTile(session);
  assert.notEqual(tile, null);
  core.CombatFactory.freezeTicks(npcs(session)[0], BARRAGE_TICKS, null, f.p, "ice");
  tick(f, session);
  assert.equal(session.hidden, 0, "one is loose");
  freezeAll(f, session);
  stand(f, hiddenTile(session));
  tick(f, session, HIDE);
  assert.equal(f.sender.getVarbit(D().getVarbitId("pvptut_freeze_complete")), 1);
  f.p.getSkillManager().getTotalLevel = () => 750;
  Session.end(f.p);
  const amount = (name) => f.inv.getAmount(D().getObjId(name));
  assert.deepEqual([amount("blighted_sack_icebarrage"), amount("blighted_sack_entangle")], [100, 100]);
  assert.equal(f.inv.getValidItems().length, 2);
});

test("a player who falls starts the stage over with full hitpoints and kit", (t) => {
  const f = actor(t);
  const session = begin(f);
  f.inv.setItem(0, new core.Item(-1, 0));
  f.p.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);
  tick(f, session, 2);
  assert.equal(Session.sessionOf(f.p) === session, true);
  assert.equal(f.p.getHitpoints(), 99);
  assert.equal(f.inv.getItems()[0].getId(), D().getObjId("br_shark"));
  assert.equal(stage(f), 1);
  assert.equal(session.partners.length, 1);
});

test("Ice Barrage from the client, with the challenge's own runes, freezes him", async (t) => {
  const f = actor(t);
  const session = begin(f);
  const [npc] = npcs(session);
  const spell = D().getSpellByName("Ice Barrage");
  const runes = () => [25, 26, 27].map((slot) => f.inv.getItems()[slot].getAmount());
  const cast = async () => {
    await f.c.dispatch([{ type: "spell_on_npc", targetIndex: npc.getIndex(), spellWidget: spell.widgetId, spellChild: -1, spellItemId: spell.itemId }]);
    f.c.processTurnPackets();
  };
  await cast();
  let ticks = 0;
  for (; ticks < 40 && !npc.getTimers().has(core.TimerKey.FREEZE); ticks++) {
    f.p.getCombat().performNewAttack(false);
    tick(f, session);
    if (f.p.getCombat().getTarget() !== npc) await cast();
  }
  assert.equal(npc.getTimers().has(core.TimerKey.FREEZE), true);
  const [death, blood, water] = runes().map((amount) => 1000 - amount);
  const casts = blood / 2;
  assert.ok(casts >= 1);
  assert.deepEqual([death, blood, water], [4 * casts, 2 * casts, 6 * casts]);
});
