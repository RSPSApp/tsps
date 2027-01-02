// Run after `yarn build`: node --test tests/cox-overload-hitpoints.test.cjs
// The Chambers of Xeric overload needs more than 50 Hitpoints (Wiki, Overload (Chambers of Xeric); as Overload (+) and
// the refusal text): at exactly 50 it is refused, at 51 it is drunk. Real engine: every plugin loaded, a real Player,
// the sip through ClientConnection.dispatch (no capture of the refusal).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const OVERLOAD_4 = 20996; // Overload (+) (Chambers of Xeric), 4 doses
const HOME = [3222, 3218];
let core, next = 9880;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.emitServerStartup({});
  // Inside the raid: the area answer the raid plugin gives its members.
  PM.createApi("CoxOverloadTest").onCustomEvent("potions:area", (request) => { if (request.player?.__inRaid) request.inside = true; });
});
after(() => PM.emitServerShutdown({}));

function actor(t, hitpoints) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("coxoverload" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(HOME[0], HOME[1], 0));
  p.needsPlacement = false;
  p.__inRaid = true;
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  p.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, hitpoints, false);
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (message) => { messages.push(message); return sender; });
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  p.getInventory().setItem(0, new core.Item(OVERLOAD_4, 1));
  return { p, c, messages };
}

async function sip({ p, c }) {
  await c.dispatch([{ type: "inventory_action", slot: 0, itemId: p.getInventory().getItems()[0].getId(), widgetId: 3214, option: "Drink" }]);
  c.processTurnPackets?.();
}

test("the raid's overload is refused at exactly 50 Hitpoints and drunk at 51", async (t) => {
  assert.equal(core.ItemDefinition.forId(OVERLOAD_4).getName(), "Overload (+)(4)");
  const at50 = actor(t, 50);
  await sip(at50);
  assert.equal(at50.p.getInventory().getItems()[0]?.getId(), OVERLOAD_4, "50: no dose taken");
  assert.ok(at50.messages.some((m) => /more than 50 Hitpoints/.test(m)), at50.messages.join(" | "));
  const at51 = actor(t, 51);
  await sip(at51);
  assert.notEqual(at51.p.getInventory().getItems()[0]?.getId(), OVERLOAD_4, "51: a dose taken");
});

// Leaving the raid ends its timed potions with no line: both timers go to 0 as raids_client_indungeon does
// (rsprox_transcripts/234/03285.txt:288134, 234/00820.txt:321992). Running out inside it:
// "<col=ef1020>The effects of overload have worn off, and you feel normal again." (234/00820.txt:199330).
test("the raid's overload ends silently on leaving the raid, and with its recorded line when it runs out inside", async (t) => {
  const leaver = actor(t, 99);
  await sip(leaver);
  assert.ok(leaver.p.getAttribute("potions:overload:state"), "the overload is running");
  leaver.messages.length = 0;
  const hitpoints = leaver.p.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS);
  leaver.p.__inRaid = false;
  PM.emitPlayerProcess({ player: leaver.p });
  assert.equal(leaver.p.getAttribute("potions:overload:state"), null, "gone with the raid");
  assert.deepEqual(leaver.messages.filter((m) => /overload/i.test(m)), [], "no line");
  assert.equal(leaver.p.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS), hitpoints, "and no end-of-overload heal");

  const stayer = actor(t, 99);
  await sip(stayer);
  stayer.messages.length = 0;
  stayer.p.getAttribute("potions:overload:state").endsAt = Date.now() - 1;
  PM.emitPlayerProcess({ player: stayer.p });
  assert.equal(stayer.p.getAttribute("potions:overload:state"), null);
  assert.ok(stayer.messages.includes("<col=ef1020>The effects of overload have worn off, and you feel normal again."), stayer.messages.join(" | "));
});

// Leaving the raid resets every stat to base, boosted or drained, potion or not
// (rsprox_transcripts/234/00820.txt:322071-322080, 234/03285.txt:288215-288224). The raid's own removePlayer, on a
// real Player; the raid itself is only its bookkeeping here.
function leaveRaid(p, logout = false) {
  const { Raid } = require("../plugins/minigames/cox/RaidState.ChambersOfXeric");
  const raid = { players: new Set([p]), roomOfPlayer: new Map(), raiderState: new Map(), dropRaidItems() {}, hideRaidHud() {} };
  Raid.prototype.removePlayer.call(raid, p, logout);
  p.__inRaid = false;
}

test("leaving the raid puts every stat back at base: an overload's boosts, and drains with no potion running", async (t) => {
  const S = core.Skill;
  const combat = [S.ATTACK, S.STRENGTH, S.DEFENCE, S.RANGED, S.MAGIC];
  const level = (p, skill) => p.getSkillManager().getCurrentLevel(skill);

  const overloaded = actor(t, 99);
  await sip(overloaded);
  for (const skill of combat) assert.ok(level(overloaded.p, skill) > 99, `${skill.getName?.() ?? skill} is boosted inside`);
  overloaded.messages.length = 0;
  leaveRaid(overloaded.p);
  for (const skill of combat) assert.equal(level(overloaded.p, skill), 99, `${skill.getName?.() ?? skill} at base outside`);
  PM.emitPlayerProcess({ player: overloaded.p });
  assert.equal(overloaded.p.getAttribute("potions:overload:state"), null, "and the overload is gone");
  for (const skill of combat) assert.equal(level(overloaded.p, skill), 99, "still at base after the potion's own tick");
  assert.deepEqual(overloaded.messages.filter((m) => /overload/i.test(m)), [], "no line");

  // No potion running: a boost, a drain and damage taken all reset (Hitpoints 124 -> 99 and Prayer 95 -> 99 as recorded).
  const plain = actor(t, 99);
  const skills = plain.p.getSkillManager();
  skills.setCurrentLevels(S.HERBLORE, 111, false);
  skills.setCurrentLevels(S.PRAYER, 40, false);
  skills.setCurrentLevels(S.HITPOINTS, 60, false);
  leaveRaid(plain.p);
  for (const skill of [S.HERBLORE, S.PRAYER, S.HITPOINTS]) assert.equal(level(plain.p, skill), 99);

  // A logout keeps them (the raider may rejoin); a login with the party gone resets them.
  const logger = actor(t, 99);
  logger.p.getSkillManager().setCurrentLevels(S.ATTACK, 120, false);
  leaveRaid(logger.p, true);
  assert.equal(level(logger.p, S.ATTACK), 120, "kept through the logout");
  logger.p.setAttribute(require("../plugins/minigames/cox/Shared.ChambersOfXeric").ATTR.INSIDE, true);
  require("../plugins/minigames/cox/Raid.ChambersOfXeric").returnOnLogin({ player: logger.p });
  assert.equal(level(logger.p, S.ATTACK), 99, "reset when login puts them outside");
});

// The same for prayer enhance (234/03285.txt:288135, its timer zeroed beside the overload's), and its recorded
// expiry line "<col=ff0000>Your prayer enhance effect has worn off.</col>" (234/03285.txt:265414).
test("the raid's prayer enhance ends silently on leaving the raid, and with its recorded line inside", (t) => {
  const running = () => ({ endsAt: Date.now() + 60_000, nextAt: Date.now() + 60_000, area: "chambers-of-xeric" });
  const leaver = actor(t, 99);
  leaver.p.setAttribute("potions:prayer-enhance", running());
  leaver.p.__inRaid = false;
  PM.emitPlayerProcess({ player: leaver.p });
  assert.equal(leaver.p.getAttribute("potions:prayer-enhance"), null);
  assert.deepEqual(leaver.messages.filter((m) => /prayer enhance/i.test(m)), []);

  const stayer = actor(t, 99);
  stayer.p.setAttribute("potions:prayer-enhance", { ...running(), endsAt: Date.now() - 1 });
  PM.emitPlayerProcess({ player: stayer.p });
  assert.equal(stayer.p.getAttribute("potions:prayer-enhance"), null);
  assert.ok(stayer.messages.includes("<col=ff0000>Your prayer enhance effect has worn off.</col>"), stayer.messages.join(" | "));
});

// From the sip's own cycle: a shock 2, 4, 6, 8 and 10 ticks on, each one's 10 damage queued with it (it shows the next tick).
test("the overload's five shocks come every other tick from two after the sip", async (t) => {
  const player = actor(t, 99);
  await sip(player);
  let cycle = 0;
  const shocks = [], hits = [];
  t.mock.method(player.p, "performAnimation", () => shocks.push(cycle));
  t.mock.method(player.p.getCombat().getHitQueue(), "addPendingDamage", () => hits.push(cycle));
  for (; cycle < 16; cycle++) PM.emitPlayerProcess({ player: player.p });
  assert.deepEqual(shocks, [2, 4, 6, 8, 10]);
  assert.deepEqual(hits, [2, 4, 6, 8, 10]);
});
