// A crewmate on a trawling net (rsprox 907, 940, 941, 944 and 987; videos in
// docs/deep-sea-trawling.md): with a shoal in range and the net down they roll every 5 ticks at a flat
// 4%, whatever their stats: a pull, and on the next tick another, the roll and what they call out.
// The captain gets a share of the net's Sailing XP a roll by their Deckhandiness, and what they catch
// goes into the captain's nets; no Fishing XP, no paint and no pets. The captain lowers and raises
// their net from the side panel.
const common = require("./Common.Crew");
const trawling = require("../trawling/Common.Trawling");
const catches = require("../trawling/Catch.Trawling");
const depths = require("../trawling/Depth.Trawling");
const lines = require("../trawling/Lines.Trawling");
const nets = require("../trawling/Nets.Trawling");
const shoals = require("../trawling/Shoals.Trawling");
const storage = require("../trawling/Storage.Trawling");
const { hasKeg } = require("../Kegs.Sailing");
const { scaledTicks } = require("../../SkillActions");

/** `crew_facility` of trawling nets (table 176). */
const CREW_FACILITY_NET = 10;
const ROLL_TICKS = 5;
const CATCH_CHANCE = 0.04;
/**
 * Share of a roll's Sailing XP by Deckhandiness. 4 is the Wiki's (10.5 of a cotton net's 15). Ours: 1 to
 * 3, as the crew's trimming, since the Wiki says only that it grows with Deckhandiness.
 */
const XP_SHARE = [0, 0.4, 0.5, 0.6, 0.7];
const WATCHING = "You gain some experience by watching your crew work.";
/** The line comes every 25 ticks (video w-AbsPku-TM, 55.5 s to 160.5 s). */
const WATCHING_GAP_TICKS = 25;
/** Video _sWbT4kc-DU at 205 s, and Jolly Jim's transcript. */
const WRONG_DEPTH = "This net doesn't look like it's at the right depth, Captain.";
/** The two others his transcript has (Wiki, Transcript:Jolly Jim 15423020); nobody else's are known. */
const JOLLY_JIM = "generic_4";
const JIM_WORKING = "I'm gonna be haulin' up the biggest catch ye've ever laid eyes on!";
const JIM_CATCH = "Woaaah, look at the size o' that fish!";
/** Ours: how often he says the first, a roll; as often as a crewmate at a hook talks. */
const CHATTER_CHANCE = 1 / 72;
const WORDLESS = "ghost_jenkins";

/** Everyone at a net, by their NPC. */
const workers = new Map();
/** When each captain was last told that their crew's work teaches them. */
const lastWatched = new WeakMap();

function watched(captain) {
  const now = trawling.clock();
  if (now - (lastWatched.get(captain) ?? -Infinity) < WATCHING_GAP_TICKS) return;
  lastWatched.set(captain, now);
  lines.spam(captain, WATCHING);
}

/** A line over a crewmate's head; Jenkins only ever woos. */
function say(member, text) {
  if (member.crew.key === WORDLESS) require("./Lines.Crew").say(member.npc, member.crew, "idle");
  else member.npc.forceChat(text);
}

function chatter(member, text) {
  if (member.crew.key === JOLLY_JIM) member.npc.forceChat(text);
}

function land(worker, shoal) {
  const { player, boat, owned, member } = worker;
  const haul = catches.haul(shoal, {
    most: worker.net.kind.most, wrongDepth: nets.depthOf(boat, worker.net.hotspot) !== shoal.depth,
    baited: shoal.baited.has(player), keg: hasKeg(owned, "trawlers_trust"),
  });
  // Rounded away (amount 0) reads as a full net, as it does for the player.
  const fitted = storage.add(player, boat, haul.itemId, haul.amount);
  if (fitted === 0) {
    player.sendMessage(lines.noSpace(haul.itemId));
    return;
  }
  if (haul.extra) lines.spam(player, lines.EXTRA_FISH);
  if (haul.rare) common.core().PluginManager.emitCustomEvent("collection-log:obtain", { player, itemId: haul.itemId, amount: 1 });
  lines.caught(player, member.crew.name, haul.itemId, fitted);
  chatter(member, JIM_CATCH);
}

function roll(worker, shoal, depth) {
  const { player, owned, member, net } = worker;
  const { Skill } = common.core();
  depths.rolled(player, worker, member.crew.name, depth, shoal);
  const share = XP_SHARE[common.statOf(owned, member.crew, common.STAT.DECKHANDINESS)] ?? 0;
  player.getSkillManager().addExperiences(Skill.SAILING, (net.kind.xp / (depth === shoal.depth ? 1 : 2)) * share);
  watched(player);
  const wrongDepth = depth !== shoal.depth;
  if (wrongDepth) say(member, WRONG_DEPTH);
  if (Math.random() < CATCH_CHANCE) land(worker, shoal);
  else if (!wrongDepth && Math.random() < CHATTER_CHANCE) chatter(member, JIM_WORKING);
}

/** Ours: they fish only what the captain has the level for, as they salvage only what the captain can. */
function captainMay({ player, owned, net }, shoal) {
  const { Skill } = common.core();
  const skills = player.getSkillManager();
  return skills.getCurrentLevel(Skill.SAILING) >= nets.levelOf(owned, net.hotspot)
    && skills.getCurrentLevel(Skill.FISHING) >= shoal.kind.level;
}

/**
 * The shoal in the net's reach, by where both were on the last tick or are now, if the captain may fish it and is not on
 * their way ashore.
 */
function shoalFor(worker, now) {
  if (storage.restsForLanding(worker.player, worker.boat)) return undefined;
  const shoal = shoals.inReach(worker.boat, worker.net.loc, now);
  return shoal && captainMay(worker, shoal) ? shoal : undefined;
}

/**
 * A tick at a net. They pull as soon as a shoal is in reach, and pull again, roll and call out on the next tick
 * (rsprox 907 ticks 1548 and 1549; video E6_TMkNIGV0 361 s has the call, the line and the XP together). So a roll
 * takes two ticks at least, whatever the world's speed.
 */
function workNet(npc, worker) {
  const { boat, net } = worker;
  if (npc.isRegistered?.() === false || nets.netAt(boat, net.hotspot)?.loc.id !== net.loc.id) {
    workers.delete(npc);
    return;
  }
  const depth = nets.depthOf(boat, net.hotspot);
  const near = shoalFor(worker, true);
  const now = trawling.clock();
  if (depth !== trawling.DEPTH.raised) {
    const shoal = now - worker.pulled === 1 ? shoalFor(worker) : undefined;
    if (shoal) roll(worker, shoal, depth);
    else if (near && now - worker.pulled >= scaledTicks(trawling.api(), "Sailing", ROLL_TICKS)) worker.pulled = now;
  } else {
    worker.told = undefined;
  }
  nets.pose(npc, net, depth, near !== undefined && now - worker.pulled > 1);
}

/** Every tick, once boats and shoals have moved. */
function tick() {
  trawling.eachSession("a crewmate's net", workers, workNet);
}

/** Works the net on `hotspot` until the job stops. */
function work(player, boat, owned, member, hotspot) {
  const net = nets.netAt(boat, hotspot);
  if (!net) return undefined;
  const worker = { player, boat, owned, member, net, pulled: -Infinity, told: undefined };
  workers.set(member.npc, worker);
  return {
    stop: () => {
      if (workers.get(member.npc) !== worker) return;
      workers.delete(member.npc);
      member.npc.performAnimation(common.core().Animation.DEFAULT_RESET_ANIMATION);
    },
  };
}

/** The captain has the crewmate at a net lower or raise it, from the side panel. */
function changeDepth(player, boat, net, down) {
  const worker = [...workers.values()].find((one) => one.boat === boat && one.player === player && one.net.hotspot === net.hotspot);
  if (!worker) return;
  nets.move(player, boat, net, down, {
    worker: worker.member.npc, who: worker.member.crew.name, shoal: shoals.inReach(boat, net.loc),
  });
}

function attach(api) {
  common.init(api);
}

module.exports = attach;
module.exports.work = work;
module.exports.tick = tick;
module.exports.changeDepth = changeDepth;
module.exports.watched = watched;
module.exports.CREW_FACILITY_NET = CREW_FACILITY_NET;
