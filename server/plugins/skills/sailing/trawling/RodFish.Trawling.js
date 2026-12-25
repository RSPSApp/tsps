// Rod-fish on a shoal, from a boat's deck with a fishing rod: a roll every five ticks, an offcut a catch and a
// fifth of a net's Fishing XP (Wiki, Marlin shoal 15436518 and Deep sea trawling 15435465). It can bring up the
// rare fish, the pets and clue bottles, not Angler's paint. Nobody recorded or filmed it, so its lines and sequences
// are those of any rod's (Fishing.plugin.js); only the refusal at a facility is from rsprox 3467 (tick 13059). Its
// rolls go by the shared skilling timer, as any rod's (Wiki, Tick manipulation 15398541). The angler's outfit does
// nothing for it (Wiki, Angler's outfit 15364993).
const common = require("./Common.Trawling");
const catches = require("./Catch.Trawling");
const lines = require("./Lines.Trawling");
const shoals = require("./Shoals.Trawling");
const { isSalvaging, successChance } = require("../Salvaging.Sailing");
const { hotspotsOf } = require("../BoatFacilities.Sailing");
const { HANDS_TAKEN_EVENTS } = require("../SailingContent.Sailing");
const { PANEL, VARBIT } = require("../seacombat/Common.SeaCombat");
const { catchInterval, firstCatchTick, TOOLS } = require("../../Fishing.plugin");
const { actionExperience, modalPause, pauseForLevelUp } = require("../../SkillActions");
const SkillingTimer = require("../../SkillingTimer");

const { OFFCUTS, species } = common;

/** The rod ashore whose rolls these are timed as. */
const ROD = TOOLS.FISHING_ROD;
/** Of a net's Fishing XP. */
const XP_SHARE = 1 / 5;
/** Ours: a shoal can swim as far off as its option can be used from, before the line is lost. */
const REACH = 12;
const SEQ_CAST = 622;
const SEQ_ON_SPOT = 623;
const SOUND_FULL = 2277;

const LOCKED = "You can't rod fish from a shoal while locked into a facility.";
const CAST = "You cast out your line...";
const NO_ROD = "You don't have the right tool to fish there.";
const NO_BAIT = "You don't have any suitable bait left.";
const FULL = "You can't carry any more fish.";
const levelLine = (level) => `You need at least level ${level} Fishing to bait these fish.`;

/** Everyone with a line out: { boat, shoal, stance, nextRoll }. */
const sessions = new Map();

function box(player, text) {
  const { DialogueChainBuilder, EndDialogue, StatementDialogue } = common.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text), new EndDialogue(1)));
}

/** At the helm, a net, a cannon or a hook. */
function atFacility(player, boat) {
  if (boat.helmPlayerId === player.getIndex() || isSalvaging(player)) return true;
  const sender = player.getPacketSender();
  const owned = common.core().Sailing.ownedOf(boat);
  return Boolean(sender.getVarbit(VARBIT.HOTSPOT_NUMBER))
    || (owned !== undefined && hotspotsOf(owned.type).some(({ id }) => sender.getVarbit(PANEL.playerAtFacility(id))));
}

function hasRod(player) {
  const { FISHING_ROD, PEARL_FISHING_ROD } = common.core().ItemIdentifiers;
  return [FISHING_ROD, PEARL_FISHING_ROD].some((id) => player.getInventory().contains(id) || player.getEquipment().contains(id));
}

/** Asks the open containers (a tackle box, a fish barrel) through one of their events. */
function ask(event, request) {
  common.api().emitCustomEvent(event, request);
  return request;
}

/** An offcut the shoal's fish take, the plain first: carried, or in the tackle box (Wiki, Fish offcuts 15438131). */
function findBait(player, shoal) {
  const ids = shoal.own.bait.map((name) => OFFCUTS[name]);
  return ids.find((itemId) => player.getInventory().contains(itemId))
    ?? ids.find((itemId) => ask("storage:amount", { player, itemId, amount: 0 }).amount > 0);
}

function useBait(player, itemId) {
  if (player.getInventory().contains(itemId)) player.getInventory().deleteNumber(itemId, 1);
  else ask("storage:take", { player, itemId, amount: 1, taken: 0 });
}

function hasRoom(player, shoal) {
  const { Skill } = common.core();
  return player.getInventory().getFreeSlots() > 0
    || ask("storage:room", { player, itemId: shoal.own.fish, skill: Skill.FISHING, room: false }).room;
}

/** Why the player cannot fish the shoal, told to them; false when they can. */
function refused(player, shoal) {
  const { Skill } = common.core();
  if (player.getSkillManager().getCurrentLevel(Skill.FISHING) < shoal.kind.level) box(player, levelLine(shoal.kind.level));
  else if (!hasRod(player)) player.sendMessage(NO_ROD);
  else if (findBait(player, shoal) === undefined) box(player, NO_BAIT);
  else if (!hasRoom(player, shoal)) {
    player.getPacketSender().sendSoundEffect(SOUND_FULL, 1, 0, 1);
    box(player, FULL);
  } else return false;
  return true;
}

function stop(player, reset = true) {
  if (!sessions.delete(player) || !reset) return;
  const { Animation } = common.core();
  player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
}

/** Turns the player to the shoal, whose place on the sea is brought onto their own deck. */
function face(player, boat, shoal) {
  const { BoatManager, Location } = common.core();
  const root = BoatManager.rootLocation(player);
  const [dx, dy] = [shoal.boat.tileX - root.getX(), shoal.boat.tileY - root.getY()];
  const [sin, cos] = [Math.sin((boat.angle * Math.PI) / 1024), Math.cos((boat.angle * Math.PI) / 1024)];
  const here = player.getLocation();
  player.setPositionToFace(new Location(Math.round(here.getX() + dx * cos - dy * sin), Math.round(here.getY() + dx * sin + dy * cos), here.getZ()));
}

/** Casts, or casts again after a busy modal. */
function cast(player, boat, shoal) {
  const { Animation } = common.core();
  sessions.set(player, { boat, shoal, stance: player.getLocation().clone(), nextRoll: firstCatchTick(player, ROD, common.clock()) });
  lines.spam(player, CAST);
  face(player, boat, shoal);
  player.performAnimation(new Animation(SEQ_CAST));
}

function rodFish(event) {
  const { player, objectId, location } = event;
  const shoal = shoals.all().find(({ boat }) => boat.containsDeckTile(location.x, location.y));
  if (!shoal || shoal.kind.loc !== objectId) return false;
  const { BoatManager, PluginManager } = common.core();
  const boat = BoatManager.getBoatAboard(player);
  if (!boat) return true;
  if (atFacility(player, boat)) {
    player.sendMessage(LOCKED);
    return true;
  }
  if (refused(player, shoal)) {
    // A line that is out at another shoal stays there.
    if (sessions.get(player)?.shoal === shoal) stop(player);
    return true;
  }
  PluginManager.emitCustomEvent("sailing:hands-taken", { player });
  cast(player, boat, shoal);
  return true;
}

function inReach(player, shoal) {
  const root = common.core().BoatManager.rootLocation(player);
  return Math.max(Math.abs(shoal.boat.tileX - root.getX()), Math.abs(shoal.boat.tileY - root.getY())) <= REACH;
}

function stillFishing(player, { boat, shoal, stance }) {
  return player.isRegistered() && player.getHitpoints() > 0 && player.getMovementQueue().size() === 0
    && player.getLocation().equals(stance) && common.core().BoatManager.getBoatAboard(player) === boat && inReach(player, shoal)
    && !atFacility(player, boat);
}

/** A catch: one fish, for one offcut. Ours: a rare one gives a fifth of its XP too. */
function land(player, shoal) {
  const { Item, PluginManager, Skill } = common.core();
  const { key, itemId, rare } = catches.haul(shoal, { most: 1 });
  const { petBase, rareXp, xp } = species[key];
  const bait = findBait(player, shoal);
  const experience = (rare ? rareXp : xp) * XP_SHARE;
  const { stored } = ask("storage:gather", { player, itemId, amount: 1, stored: 0, skill: Skill.FISHING, xp: experience });
  if (!stored) player.getInventory().forceAdd(player, new Item(itemId, 1));
  if (rare) PluginManager.emitCustomEvent("collection-log:obtain", { player, itemId, amount: 1 });
  lines.caught(player, undefined, itemId, 1);
  PluginManager.emitCustomEvent("fishing:count-fish", { player, amount: 1 });
  player.getSkillManager().addExperiences(Skill.FISHING, actionExperience(common.api(), player, "FISHING", itemId, experience));
  PluginManager.emitCustomEvent("fishing:clue-bottles", { player, base: petBase });
  PluginManager.emitCustomEvent("fishing:success", { player, skill: Skill.FISHING, itemId, amount: 1, petBase });
  useBait(player, bait);
}

function work(player, session) {
  if (!stillFishing(player, session)) {
    stop(player);
    return;
  }
  const { boat, shoal } = session;
  const pause = modalPause(session, player);
  if (pause === "paused") return;
  // Out of offcuts or room, or a mixed shoal that asks for more: on the tick after the catch, as at a fishing spot.
  if (refused(player, shoal)) {
    stop(player);
    return;
  }
  if (pause === "restart") {
    cast(player, boat, shoal);
    return;
  }
  const now = common.clock();
  if (now < session.nextRoll) return;
  session.nextRoll = now + catchInterval(player, ROD);
  SkillingTimer.roll(player, session.nextRoll, now);
  const { Animation, PluginManager, Skill } = common.core();
  const { kind } = shoal;
  face(player, boat, shoal);
  player.performAnimation(new Animation(SEQ_ON_SPOT));
  PluginManager.emitCustomEvent("sailing:success", { player, skill: Skill.SAILING, petChance: common.SOUP_ONE_IN });
  if (Math.random() < successChance(kind.rod[0], kind.rod[1], player.getSkillManager().getCurrentLevel(Skill.FISHING))) land(player, shoal);
}

/** Every tick, before its clicks. */
function tick() {
  SkillingTimer.step("shoal rods");
  common.eachSession("rod fishing", sessions, work, stop);
}

function leftWorld({ player }) {
  stop(player, false);
  SkillingTimer.clear(player);
}

/** Something else takes the player's hands, with a sequence of its own. */
function interrupted({ player, by = player }) {
  stop(by, false);
}

function attach(api) {
  for (const { name } of [...Object.values(species), ...Object.values(common.mixed)]) {
    api.onObjectInteraction(`<col=FFFF00>${name[0].toUpperCase()}${name.slice(1)} shoal</col>`, { "Rod-fish": rodFish });
  }
  for (const event of ["player:interaction-cleared", "player:emote", "sailing:left", "sailing:guest-left", ...HANDS_TAKEN_EVENTS]) {
    api.onCustomEvent(event, interrupted);
  }
  api.onCustomEvent("level-up:popup-opened", (event) => pauseForLevelUp(event, sessions, (player) => stop(player, false)));
  api.onCustomEvent("skills:delay", SkillingTimer.delay);
  api.onPlayerLogout(leftWorld);
}

module.exports = { attach, tick };
