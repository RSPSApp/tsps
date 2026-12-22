// Run after `yarn build`: node --test tests/pete-kayers-prayer.test.cjs
//
// Pete Kayer's menu, the session a challenge runs in and Prayer Protection: every plugin loaded, clicks sent through
// ClientConnection.dispatch, and the challenge's own task run by TaskManager.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const Common = require("../plugins/minigames/petekayer/Common.PeteKayer");
const Session = require("../plugins/minigames/petekayer/Session.PeteKayer");
const { START_BUTTON, starters } = require("../plugins/minigames/petekayer/Menu.PeteKayer");

const { data } = Common;
const PETE = [3139, 3630];
const BESIDE = [3139, 3631];
const CHALLENGES = 3;
const QUICK_EXIT = 3;
const PRAYER_INDEX = 0;
const MEDIUM_INDEX = 6;
const EXPERT_INDEX = 7;
const NO_CHALLENGE = -1;
const SPECIAL_VARP = 300;
const PRAYERS = { MELEE: "PROTECT_FROM_MELEE", RANGED: "PROTECT_FROM_MISSILES", MAGIC: "PROTECT_FROM_MAGIC" };

let core;
let next = 5600;
const D = () => core.CacheDefinitions;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...PETE);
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
  p.setUsername("peteqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(BESIDE[0], BESIDE[1], 0));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  t.after(() => {
    Session.end(p);
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
  });
  return { p, c, inv: p.getInventory(), sender: p.getPacketSender() };
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

function pete(t) {
  const npc = core.NPC.create(D().getNpcId("pvptut_tutor"), new core.Location(PETE[0], PETE[1], 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

function ticks(count = 1) {
  for (let i = 0; i < count; i++) core.TaskManager.process();
}

/** A move is sent with the next player update, which clears its flag; no update runs here. */
function arrive(f) {
  f.p.setNeedsPlacement(false);
}

const menuOpen = (f) => f.sender.isSubInterfaceOpen(D().getInterfaceId("pvptut_ui")) === true;
/** A boolean, because a failed assertion on the session itself would print the whole world. */
const inChallenge = (f) => Session.sessionOf(f.p) !== null;
const varbit = (f, name) => f.sender.getVarbit(D().getVarbitId(name));
const activeVarp = (f) => f.sender.getVarp(D().getVarpId(data.activeVarp));

async function openMenu(t, f) {
  arrive(f);
  await send(f, { type: "npc_option", index: pete(t).getIndex(), clickType: CHALLENGES });
  for (let i = 0; i < 6 && !menuOpen(f); i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    ticks();
  }
}

function pressStart(f, slot) {
  const widgetId = D().getComponentId(START_BUTTON);
  return send(f, { type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum: 1, opId: 1, slot, itemId: -1 });
}

async function startPrayer(t, f) {
  await openMenu(t, f);
  await pressStart(f, PRAYER_INDEX);
  const session = Session.sessionOf(f.p);
  assert.ok(session, "the challenge is running");
  return session;
}

/** Runs to just after the partner's next attack, praying against it (or against nothing). */
function nextAttack(f, session, protect = true) {
  const { PrayerHandler } = core;
  do {
    ticks();
    PrayerHandler.deactivatePrayers(f.p);
    if (protect) PrayerHandler.activatePrayerPrayerId(f.p, PrayerHandler[PRAYERS[session.attack.style]]);
  } while (session.tick % data.prayer.everyTicks !== data.prayer.warningTicks - 1);
  ticks();
}

test("Pete's Challenges opens the menu, and Start does nothing without it or on a locked fight", async (t) => {
  const f = actor(t);
  await pressStart(f, PRAYER_INDEX);
  assert.equal(inChallenge(f), false, "a Start sent with the menu closed");
  await openMenu(t, f);
  assert.equal(menuOpen(f), true);
  await pressStart(f, EXPERT_INDEX);
  assert.equal(inChallenge(f), false, "the final challenge is locked");
});

test("a challenge holds the player's things and stats, and gives them back at Pete's side", async (t) => {
  const f = actor(t);
  const { Skill, Item, ItemIdentifiers, Equipment } = core;
  const skills = f.p.getSkillManager();
  f.inv.setItem(3, new Item(ItemIdentifiers.SHARK, 1));
  f.p.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(ItemIdentifiers.ABYSSAL_WHIP, 1));
  skills.setMaxLevels(Skill.PRAYER, 31, false);
  skills.setCurrentLevel(Skill.PRAYER, 12, false);
  await startPrayer(t, f);
  assert.equal(menuOpen(f), false);
  assert.equal(f.inv.getFreeSlots(), 28);
  assert.equal(f.p.getEquipment().getItems()[Equipment.WEAPON_SLOT].getId(), -1);
  assert.equal(skills.getMaxLevel(Skill.PRAYER), 99, "the row raises Prayer to 99");
  assert.equal(skills.getMaxLevel(Skill.HITPOINTS), 99);
  assert.equal(activeVarp(f), D().getDbRowId("pvptut_prayer"));
  const attack = skills.getExperience(Skill.ATTACK);
  skills.addExperiences(Skill.ATTACK, 1000);
  assert.equal(skills.getExperience(Skill.ATTACK), attack, "no experience");

  const queue = f.p.getCombat().getHitQueue();
  queue.addPendingDamage([new core.HitDamage(40, core.HitMask.RED)]);
  assert.equal(queue.hasPendingWork(), true);
  assert.equal(Session.end(f.p), true);
  assert.equal(queue.hasPendingWork(), false, "no arena hit follows them out");
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], data.exit);
  assert.equal(f.inv.getItems()[3].getId(), ItemIdentifiers.SHARK, "back in its own slot");
  assert.equal(f.p.getEquipment().getItems()[Equipment.WEAPON_SLOT].getId(), ItemIdentifiers.ABYSSAL_WHIP);
  assert.deepEqual([skills.getCurrentLevel(Skill.PRAYER), skills.getMaxLevel(Skill.PRAYER)], [12, 31]);
  assert.equal(activeVarp(f), NO_CHALLENGE);
  assert.equal(Session.stashed(f.p), null);
});

test("he comes back to a free tile, with whatever reached him in the arena", async (t) => {
  const f = actor(t);
  const { ItemIdentifiers, Location, RegionManager } = core;
  assert.equal(RegionManager.blocked(new Location(data.exit[0], data.exit[1], 0), null), false);
  for (let slot = 0; slot < 27; slot++) f.inv.setItem(slot, new core.Item(ItemIdentifiers.SHARK, 1));
  await startPrayer(t, f);
  f.inv.adds(ItemIdentifiers.COINS, 500);
  Session.end(f.p);
  assert.equal(f.inv.getAmount(ItemIdentifiers.SHARK), 27);
  assert.equal(f.inv.getAmount(ItemIdentifiers.COINS), 500, "collected in the arena, and theirs");
});

test("poison, an unused Vengeance and a Tele Block wait outside, and nobody teleports out of them", async (t) => {
  const f = actor(t);
  const { Location, TeleportHandler } = core;
  f.p.setPoisonDamage(6);
  f.p.setSpecialPercentage(40);
  core.CombatSpecial.updateBar(f.p);
  f.p.setHasVengeance(true);
  f.p.getCombat().getTeleblockTimer().start(200);
  const session = await startPrayer(t, f);
  assert.equal(f.p.getPoisonDamage(), 0);
  assert.equal(f.p.hasVengeanceReturn(), false);
  assert.equal(TeleportHandler.destinationAllowed(f.p, new Location(3222, 3218, 0)), false);
  assert.equal(session.area.barsFollowers(f.p), true, "a pet waits outside");
  assert.equal(f.sender.getVarp(SPECIAL_VARP), 1000, "the special attack orb shows the full bar");
  Session.end(f.p);
  assert.equal(f.sender.getVarp(SPECIAL_VARP), 400);
  assert.equal(f.p.getPoisonDamage(), 6);
  assert.equal(f.p.hasVengeanceReturn(), true);
  assert.ok(f.p.getCombat().getTeleblockTimer().secondsRemaining() > 0);
  assert.equal(f.sender.isSubInterfaceOpen(D().getInterfaceId("pvp_icons")), true, "the Wilderness block is back in its slot");
});

test("a fight stays locked until the basics are complete, whatever the client sends", async (t) => {
  const f = actor(t);
  const MEDIUM = "pvptut_boss_medium";
  starters.set(MEDIUM, () => {});
  t.after(() => starters.delete(MEDIUM));
  const { count } = data.locks;
  const complete = (name) => f.sender.sendVarbit(D().getVarbitId(name), 1);
  count.slice(1).forEach(complete);
  await openMenu(t, f);
  await pressStart(f, MEDIUM_INDEX);
  assert.equal(inChallenge(f), false, "one basic short");
  complete(count[0]);
  await pressStart(f, MEDIUM_INDEX);
  assert.equal(inChallenge(f), true);
});

test("Start from away from Pete does nothing, even with his menu open", async (t) => {
  const f = actor(t);
  await openMenu(t, f);
  f.p.setLocation(new core.Location(3222, 3218, 0));
  assert.equal(menuOpen(f), true);
  await pressStart(f, PRAYER_INDEX);
  assert.equal(inChallenge(f), false);
});

test("any other way off the arena gives everything back too, and so does the next login", async (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(core.ItemIdentifiers.SHARK, 1));
  const session = await startPrayer(t, f);
  session.area.leave(f.p, true);
  assert.equal(f.inv.getItems()[0].getId(), core.ItemIdentifiers.SHARK, "logging out");
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], data.exit, "saved beside Pete, not on the copy");
  assert.equal(inChallenge(f), false);

  const g = actor(t);
  g.inv.setItem(0, new core.Item(core.ItemIdentifiers.SHARK, 1));
  await startPrayer(t, g);
  const held = g.p.getAttribute("pete-kayer:stash");
  const back = actor(t);
  back.p.setAttribute("pete-kayer:stash", JSON.parse(JSON.stringify(held)));
  Session.login({ player: back.p });
  assert.equal(back.inv.getItems()[0].getId(), core.ItemIdentifiers.SHARK, "a restart in the middle");
  assert.equal(Session.stashed(back.p), null);
});

test("the Pete in the arena leads out, and the arena's NPCs go with it", async (t) => {
  const f = actor(t);
  const session = await startPrayer(t, f);
  arrive(f);
  assert.equal(session.npcs.size, 2);
  const tutor = [...session.npcs].find((npc) => npc !== session.partner);
  await send(f, { type: "npc_option", index: tutor.getIndex(), clickType: QUICK_EXIT });
  for (let i = 0; i < 12 && inChallenge(f); i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    ticks();
  }
  assert.equal(inChallenge(f), false);
  assert.equal(session.area.isDestroyed(), true);
});

test("seven protected attacks complete Prayer Protection, and an unprotected one doesn't count", async (t) => {
  const f = actor(t);
  const session = await startPrayer(t, f);
  nextAttack(f, session, false);
  assert.equal(varbit(f, "pvptut_score_prayer_challenge"), 0);
  let last = session.attack;
  for (let i = 1; i <= data.prayer.goal; i++) {
    nextAttack(f, session);
    assert.notEqual(session.attack, last, "every attack is with another weapon");
    last = session.attack;
    assert.equal(varbit(f, "pvptut_score_prayer_challenge"), i);
  }
  assert.equal(varbit(f, "pvptut_prayer_complete"), 1);
  assert.equal(varbit(f, "pvptut_score_prayer_extended_stage"), 1, "the scoreboard turns to a score");
  nextAttack(f, session);
  nextAttack(f, session);
  assert.equal(varbit(f, "pvptut_score_prayer"), 2);
  nextAttack(f, session, false);
  assert.equal(varbit(f, "pvptut_score_prayer"), 0);
  assert.equal(varbit(f, "pvptut_prayer_switching_highest_count"), 2, "the best stays");
  assert.ok(f.p.getHitpoints() > 0);
});

test("the first completion's supplies wait for a total level of 750, and come once", async (t) => {
  const f = actor(t);
  const restore = D().getObjId("cert_blighted_4dose2restore");
  const finishOne = async () => {
    const session = await startPrayer(t, f);
    if (!session.endless) for (let i = 0; i < data.prayer.goal; i++) nextAttack(f, session);
    Session.end(f.p);
  };
  await finishOne();
  assert.equal(f.inv.getAmount(restore), 0, "below 750");
  const skills = f.p.getSkillManager();
  for (const skill of core.Skill.values()) if (skills.getTotalLevel() < data.claimTotalLevel) skills.setMaxLevels(skill, 99, false);
  await finishOne();
  assert.equal(f.inv.getAmount(restore), 20);
  await finishOne();
  assert.equal(f.inv.getAmount(restore), 20, "once");
});
