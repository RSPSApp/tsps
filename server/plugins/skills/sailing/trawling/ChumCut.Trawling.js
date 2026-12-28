// Cutting raw fish at a chum station: a fish used on it cuts all of its kind the player carries, two,
// three or four a tick by the station, with one Cooking XP drop for each tick's lot (videos 60dQi92DAH4
// 129 s, 4 December 2025, and P27vxnrrLTI 425 s, 5 April 2026). A secondary is rolled once a lot and pays for
// every fish in it (Wiki, Chum station 15369742). What a fish gives is the knife's (RawFish.Cooking.js), so
// without the Cooking plugin a station cuts nothing. Cutting leaves a crewmate at the station to their work, as
// the second video has it, and ends what the player themselves was at.
const common = require("./Common.Trawling");
const chum = require("./Chum.Trawling");
const { cutUp, fishTable } = require("../../cooking/RawFish.Cooking");
const { HANDS_TAKEN_EVENTS, later } = require("../SailingContent.Sailing");
const { scheduledTicks } = require("../../SkillActions");

/** Between two lots; only a world slower than the game makes it more. */
const LOT_TICKS = 1;

/** human_cut_food_quick, restarted every tick. Inferred: it fits the filmed chop a tick best. */
const SEQ_CUT = 13137;

/** What each player cuts, so that a new use replaces the old. */
const sessions = new WeakMap();
/** The tick each player's next lot may come on, whatever is used on the station. */
const nextLots = new WeakMap();

/** Cuts one lot; false when there is nothing left to cut. */
function cutLot(player, fish, most) {
  const inventory = player.getInventory();
  const count = Math.min(most, inventory.getAmount(fish.fishId));
  if (count <= 0) return false;
  player.performAnimation(new (common.core().Animation)(SEQ_CUT));
  cutUp(player, fish, count);
  return inventory.contains(fish.fishId);
}

/** This tick's lot; false when it was the last. */
function nextLot(player, { fish, station }) {
  nextLots.set(player, common.clock() + scheduledTicks(common.api(), player, common.core().Skill.COOKING, LOT_TICKS));
  return cutLot(player, fish, station.kind.cuts);
}

function work(player, session) {
  const { boat, stance, station } = session;
  const there = sessions.get(player) === session && player.isRegistered() && player.getHitpoints() > 0
    && player.getMovementQueue().size() === 0 && player.getLocation().equals(stance)
    && chum.stationOn(boat)?.loc.id === station.loc.id;
  // Keyed on the session: a cancelTasks(player) elsewhere would leave it behind, and a next use would only change its fish.
  if (there && (common.clock() < (nextLots.get(player) ?? 0) || nextLot(player, session))) later(session, 1, () => work(player, session));
  else if (sessions.get(player) === session) sessions.delete(player);
}

function useFish(event) {
  const { player, itemId } = event;
  const clicked = chum.clickedStation(event);
  const fish = clicked && fishTable().get(itemId);
  if (!fish) return;
  event.handled = true;
  const { boat, owned, station } = clicked;
  const refused = chum.refusal(player, owned, station);
  if (refused) {
    player.sendMessage(refused);
    return;
  }
  // Cutting already: another use changes nothing but the fish.
  const session = sessions.get(player);
  if (session?.boat === boat && session.stance.equals(player.getLocation())) {
    session.fish = fish;
    return;
  }
  common.core().PluginManager.emitCustomEvent("sailing:hands-taken", { player });
  const started = { boat, station, fish, stance: player.getLocation().clone() };
  sessions.set(player, started);
  work(player, started);
}

/** The player took something else in hand. */
function tookOther({ player, by = player, hotspot }) {
  if (sessions.get(by)?.station.hotspot !== hotspot) sessions.delete(by);
}

/** An attack or the player's teleport ends it, as they do the knife's; eating goes on beside it. */
function interactionCleared({ player, reason }) {
  if (reason === "attack" || reason === "teleport") sessions.delete(player);
}

function attach(api) {
  api.onItemOnObject(useFish, { noted: false });
  api.onCustomEvent("player:interaction-cleared", interactionCleared);
  for (const event of HANDS_TAKEN_EVENTS) api.onCustomEvent(event, tookOther);
}

module.exports = { attach };
