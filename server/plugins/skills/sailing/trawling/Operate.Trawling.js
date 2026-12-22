// A player at a trawling net: Operate starts the work, which goes on until they walk off, take
// another facility or leave the boat. Several can work one net, each rolling for themselves.
// Every 3 ticks with a shoal in range the net rolls, and gives its Sailing XP whether it catches
// or not; clicking Operate again rolls at once when 2 ticks have passed, so a click every tick
// makes it every 2 (Wiki 15435465; videos w-AbsPku-TM and OzvQgErl4Gg: the XP comes with the line).
const common = require("./Common.Trawling");
const access = require("./Access.Trawling");
const catches = require("./Catch.Trawling");
const lines = require("./Lines.Trawling");
const nets = require("./Nets.Trawling");
const shoals = require("./Shoals.Trawling");
const storage = require("./Storage.Trawling");
const { hasKeg } = require("../Kegs.Sailing");
const { outwardFrom } = require("../Salvaging.Sailing");
const { PANEL, VARBIT } = require("../seacombat/Common.SeaCombat");
const { HANDS_TAKEN_EVENTS, SIDEPANEL_FACILITIES_CHILD, SIDEPANEL_GROUP, facilityRowSlot } = require("../SailingContent.Sailing");
const { actionExperience, scaledTicks } = require("../../SkillActions");

const { DEPTH, species } = common;

const ROLL_TICKS = 3;
const CLICKED_ROLL_TICKS = 2;
/** Five minutes without a word from the player's client end the work (update of 15 July 2026). */
const IDLE_TICKS = 500;
const ANGLERS_PAINT = 32096;
/** One in this many catches, a mixed shoal's more often (Wiki, Angler's paint 15370630). */
const PAINT_ONE_IN = 18000;
const PAINT_ONE_IN_MIXED = 16200;
/** The buttons of a net's row on the side panel (db rows 8143 to 8145), after its picture. */
const PANEL_LOWER = 1;
const PANEL_RAISE = 2;
/** Ours: the wording; no recording or video has a Fishing level too low for the shoal. */
const fishingLine = (kind) => `You need a Fishing level of ${kind.level} to catch fish from the nearby ${kind.name} shoal.`;
const NO_FURTHER = "The net won't go any deeper.";
const ALREADY_RAISED = "The net is already out of the water.";

/** Everyone at a net: { boat, owned, net, stance, told, since }. */
const sessions = new Map();
/** The tick each player's last roll came on, which a new click cannot shorten. */
const lastRolls = new WeakMap();

/** The boat the player is aboard as its captain or a guest, with its saved record. */
function boatOf(player) {
  const { BoatManager, Sailing } = common.core();
  const boat = BoatManager.getBoatAboard(player);
  const owned = boat && Sailing.ownedOf(boat);
  return owned ? { boat, owned } : undefined;
}

function shoalInReach(boat, net) {
  return shoals.inReach(boat, net.loc);
}

function animate(player, seq) {
  player.performAnimation(new (common.core().Animation)(seq));
}

/** Lets go of the net, with its reset unless a sequence of their own shows what the player does next. */
function stop(player, reset = true) {
  const session = sessions.get(player);
  if (!session) return;
  sessions.delete(player);
  const sender = player.getPacketSender();
  sender.sendVarbit(VARBIT.HOTSPOT_NUMBER, 0);
  sender.sendVarbit(PANEL.playerAtFacility(session.net.hotspot), 0);
  if (reset && !player.getAnimation()) animate(player, session.net.kind.seqs.reset);
}

/** Whether the player is still where they took the net, not on their way out by a teleport, and it still theirs to work. */
function stillAt(player, { boat, net, stance }) {
  return player.isRegistered?.() !== false && player.getHitpoints() > 0 && !player.isTeleportingReturn()
    && player.getMovementQueue().size() === 0
    && player.getLocation().equals(stance) && boatOf(player)?.boat === boat
    && nets.netAt(boat, net.hotspot)?.loc.id === net.loc.id;
}

/** A shoal and its depth, as the player was last told of them. */
const depthKey = (shoal) => `${shoal.route.name} ${shoal.depth}`;

/** What the net does at the shoal nearby (videos: the line after "You begin operating"; none without a shoal). */
function describe(player, session) {
  const { boat, net } = session;
  const depth = nets.depthOf(boat, net.hotspot);
  if (depth === DEPTH.raised) {
    player.sendMessage(lines.NEEDS_LOWERING);
    return;
  }
  const shoal = shoalInReach(boat, net);
  if (!shoal) return;
  lines.netDepth(player, undefined, depth, shoal);
  session.shoalDepth = depthKey(shoal);
  session.told = session.shoalDepth;
}

/** The net a player clicked, when it is one of the boat they are on. */
function clickedNet(event) {
  const aboard = nets.kindOf(event.objectId) && boatOf(event.player);
  if (!aboard) return undefined;
  const { boat, owned } = aboard;
  const net = nets.netsOn(boat).find(({ loc }) => loc.id === event.objectId
    && boat.deckBaseX + loc.x === event.location.x && boat.deckBaseY + loc.y === event.location.y);
  return net && { boat, owned, net };
}

function refused(player, { boat, owned, net }) {
  const line = access.refusal(player, boat, owned, net.hotspot);
  if (line) player.sendMessage(line);
  return line !== undefined;
}

function operate(event) {
  const clicked = clickedNet(event);
  if (!clicked) return false;
  const { player } = event;
  const { boat, owned, net } = clicked;
  if (refused(player, clicked)) {
    stop(player);
    return true;
  }
  const { PluginManager, Sailing } = common.core();
  let session = sessions.get(player);
  if (session?.boat !== boat || session.net.hotspot !== net.hotspot) {
    stop(player);
    // A crewmate at the net leaves it to the player, as at a hook: the captain's crew, whoever takes it.
    PluginManager.emitCustomEvent("sailing:hook-taken", { player: Sailing.ownerOf(boat), by: player, boat, hotspot: net.hotspot });
    session = { boat, owned, net, stance: player.getLocation().clone(), told: undefined, since: common.clock() };
    sessions.set(player, session);
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT.HOTSPOT_NUMBER, net.hotspot + 1);
    sender.sendVarbit(PANEL.playerAtFacility(net.hotspot), 1);
    player.setPositionToFace(outwardFrom(boat, net.loc, owned, net.hotspot));
  }
  player.sendMessage(lines.OPERATE);
  describe(player, session);
  session.clicked = true;
  session.since = common.clock();
  return true;
}

/** Lowers or raises a net the player stands at, from its options or the side panel. */
function changeDepth(player, { boat, net }, down) {
  const session = sessions.get(player);
  const moved = nets.move(player, boat, net, down, { worker: player, shoal: shoalInReach(boat, net) });
  if (!moved) player.sendMessage(down ? NO_FURTHER : ALREADY_RAISED);
  else if (session) session.told = undefined;
}

/** Ours: the net's own Lower and Raise work for whoever stands by it, working it or not. */
function moveByOption(down) {
  return (event) => {
    const clicked = clickedNet(event);
    if (!clicked) return false;
    if (!refused(event.player, clicked)) changeDepth(event.player, clicked, down);
    return true;
  };
}

function collectFrom(event) {
  const clicked = clickedNet(event);
  if (!clicked) return false;
  storage.collect(event.player, clicked.boat);
  return true;
}

/** The side panel's arrows, which it enables for the net the player works (cache script 8732). */
function onPanelClick(event) {
  if (event.groupId !== SIDEPANEL_GROUP || event.childId !== SIDEPANEL_FACILITIES_CHILD) return;
  const session = sessions.get(event.player);
  if (!session) return;
  const { hotspot } = session.net;
  const button = [PANEL_LOWER, PANEL_RAISE].find((one) => event.slot === facilityRowSlot(hotspot, one));
  if (button === undefined) return;
  event.handled = true;
  if (!refused(event.player, session)) changeDepth(event.player, session, button === PANEL_LOWER);
}

/**
 * What the player is told as their net meets a depth: that the shoal moved, on the first roll after
 * it did, or once that the net is at the wrong depth, on a later one (w-AbsPku-TM: blue at 155.1 s,
 * red at 156.9; red alone when a crewmate's roll met the change first, 285.3).
 */
function tellDepth(player, session, depth, shoal) {
  const now = depthKey(shoal);
  if (session.shoalDepth === undefined || !session.shoalDepth.startsWith(shoal.route.name)) session.shoalDepth = now;
  if (session.shoalDepth !== now) {
    session.shoalDepth = now;
    session.told = undefined;
    lines.shoalMoved(player, undefined, depth, shoal);
    return;
  }
  if (depth === shoal.depth || session.told === now) return;
  session.told = now;
  lines.netDepth(player, undefined, depth, shoal);
}

/** Paint goes to the player at once (Wiki, Angler's paint 15370630). Ours: with a full inventory, onto the deck. */
function rollPaint(player, { mixed }) {
  if (Math.random() * (mixed ? PAINT_ONE_IN_MIXED : PAINT_ONE_IN) >= 1) return;
  const { Item, PluginManager } = common.core();
  player.getInventory().forceAdd(player, new Item(ANGLERS_PAINT, 1));
  PluginManager.emitCustomEvent("collection-log:obtain", { player, itemId: ANGLERS_PAINT, amount: 1 });
  player.sendMessage(lines.PAINT);
}

/**
 * The catch goes into the nets, with its XP and what else a catch can bring; nothing of it when there
 * is no room (ours, but for the line and the lost rare fish) or it was rounded away, which the game tells with the
 * same line (video x0dNC52h7k8 12 s, 30 November 2025). The lines come in this order on videos EMqawMDrDiY 466 s and
 * x0dNC52h7k8 8 s: the keg's, the Collection Log's, the paint's and the catch.
 */
function land(player, { boat }, shoal, haul) {
  const { PluginManager, Skill } = common.core();
  const { key, itemId, rare, amount, extra } = haul;
  if (amount === 0 || storage.count(player) >= storage.CAPACITY) {
    player.sendMessage(lines.noSpace(itemId));
    return;
  }
  if (extra) lines.spam(player, lines.EXTRA_FISH);
  const fitted = storage.add(player, boat, itemId, amount);
  // In the log from the catch on, collected or not, and once: not the keg's extra one (Wiki, the rare fish's pages).
  if (rare) PluginManager.emitCustomEvent("collection-log:obtain", { player, itemId, amount: 1 });
  rollPaint(player, shoal);
  lines.caught(player, undefined, itemId, fitted);
  PluginManager.emitCustomEvent("fishing:count-fish", { player, amount: fitted });
  player.getSkillManager().addExperiences(Skill.FISHING,
    actionExperience(common.api(), player, "FISHING", itemId, rare ? species[key].rareXp : species[key].xp));
  PluginManager.emitCustomEvent("fishing:clue-bottles", { player, base: species[key].petBase });
  PluginManager.emitCustomEvent("fishing:success", { player, skill: Skill.FISHING, itemId, amount: fitted, petBase: species[key].petBase });
}

function roll(player, session, shoal) {
  const { PluginManager, Skill } = common.core();
  const { boat, owned, net } = session;
  const depth = nets.depthOf(boat, net.hotspot);
  const skills = player.getSkillManager();
  if (skills.getCurrentLevel(Skill.FISHING) < shoal.kind.level) {
    if (session.tooLow !== shoal.kind.name) player.sendMessage(fishingLine(shoal.kind));
    session.tooLow = shoal.kind.name;
    return;
  }
  session.tooLow = undefined;
  lastRolls.set(player, common.clock());
  const wrongDepth = depth !== shoal.depth;
  tellDepth(player, session, depth, shoal);
  skills.addExperiences(Skill.SAILING, actionExperience(common.api(), player, "SAILING", null, net.kind.xp / (wrongDepth ? 2 : 1)));
  PluginManager.emitCustomEvent("sailing:success", { player, skill: Skill.SAILING, petChance: common.SOUP_ONE_IN });
  if (Math.random() >= catches.chanceOf(shoal.kind, skills.getCurrentLevel(Skill.FISHING))) return;
  land(player, session, shoal, catches.haul(shoal, {
    most: net.kind.most, wrongDepth, baited: shoal.baited.has(player), keg: hasKeg(owned, "trawlers_trust"),
  }));
}

/**
 * The sequence of the work, as crewmates play it (rsprox 907, 944, 987): the raised net's idle and
 * the pull of a net without a shoal every tick, and at a shoal two pulls a roll.
 */
function pose(player, { net }, depth, shoal) {
  const { seqs } = net.kind;
  // A bite, a cut or an emote of this tick shows, which the net's sequence would replace.
  if (player.getAnimation()) return;
  if (depth === DEPTH.raised) animate(player, seqs.idle);
  else if (!shoal || common.clock() - (lastRolls.get(player) ?? 0) <= 1) animate(player, seqs.engage);
}

function workNet(player, session) {
  if (!stillAt(player, session) || refused(player, session)) {
    stop(player);
    return;
  }
  // Jagex's news post has it as no interaction "with the client", so any click or key counts, not the
  // net's alone. Mouse and camera movement are not sent to the server.
  if (common.clock() - Math.max(session.since, player.lastInputCycle ?? 0) >= IDLE_TICKS) {
    player.sendMessage(lines.NUMB);
    stop(player);
    return;
  }
  const { boat, net } = session;
  const depth = nets.depthOf(boat, net.hotspot);
  const shoal = storage.restsForLanding(player, boat) ? undefined : shoalInReach(boat, net);
  const clicked = session.clicked;
  session.clicked = false;
  if (shoal && depth !== DEPTH.raised) {
    const since = common.clock() - (lastRolls.get(player) ?? -Infinity);
    if (since >= scaledTicks(common.api(), "Sailing", clicked ? CLICKED_ROLL_TICKS : ROLL_TICKS)) roll(player, session, shoal);
  }
  pose(player, session, depth, shoal);
}

/** Every tick, once boats and shoals have moved. */
function tick() {
  common.eachSession("a player's net", sessions, workNet, stop);
}

/** Whether a player works the net on this hotspot. */
function playerAt(boat, hotspot) {
  return [...sessions.values()].some((session) => session.boat === boat && session.net.hotspot === hotspot);
}

function isWorking(player) {
  return sessions.has(player);
}

/** Aboard: how deep the boat's nets are, for the side panel. */
function boarded({ player, boat }) {
  nets.sendNets(player, boat);
}

function left({ player }) {
  stop(player);
}

/** The player took something else in hand. */
function tookOther({ player, by = player, hotspot }) {
  const session = sessions.get(by);
  if (session && session.net.hotspot !== hotspot) stop(by, false);
}

const NET_NAMES = ["Rope trawling net", "Linen trawling net", "Hemp trawling net", "Cotton trawling net"];

function attach(api) {
  const options = { Operate: operate, Raise: moveByOption(false), Lower: moveByOption(true), "Collect-from": collectFrom };
  for (const name of NET_NAMES) api.onObjectInteraction(name, options);
  api.onInterfaceActionClick(onPanelClick);
  api.onCustomEvent("sailing:boarded", boarded);
  api.onCustomEvent("sailing:guest-boarded", boarded);
  api.onCustomEvent("sailing:left", left);
  api.onCustomEvent("sailing:guest-left", left);
  for (const event of HANDS_TAKEN_EVENTS) api.onCustomEvent(event, tookOther);
  api.onPlayerLogout(left);
}

module.exports = { attach, tick, stop, playerAt, isWorking, shoalInReach };
