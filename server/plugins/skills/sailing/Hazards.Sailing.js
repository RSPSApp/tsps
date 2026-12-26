"use strict";

// Sea hazards: stormy seas, jagged reefs, crystal-flecked, profane, sunbaked, fetid, icy and scalding
// waters, kelp, the eternal cold, and the edge of the charted sea (docs/sailing.md, Sea hazards). Every player's own boat is checked once a tick,
// after the boats move. In a hazard its parts don't protect it from, the boat is held to half a tile
// a tick at once (not by storms), the crew panic, and the hazard's message and damage come as it
// enters and then every so many ticks. That count runs on outside: leaving and coming straight back
// neither adds a hit nor skips one (rsprox 3467 ticks 10112-10117).
// The units are in ./hazards/: where the hazards are, what each does, the crew, and the sea's edge.
// Ours: guests aboard suffer what the captain does, and the line a blocked prayer gives.
const areas = require("./hazards/Areas.Hazards");
const { KINDS, RED, SPOTANIM_FROZEN } = require("./hazards/Kinds.Hazards");
const crew = require("./hazards/Crew.Hazards");
const border = require("./hazards/Border.Hazards");
const { removeDeckNpc } = require("./SailingContent.Sailing");

const LIMIT = "hazard";
/** Half a tile a tick, in fine units. */
const HAZARD_SPEED = 64;
const FINE = 128;
/** How far off the boat's middle crystals shatter, in tiles (rsprox: 2 or 3). */
const SHATTER_RANGE = 2;
/** How long the lightning stands on the deck (rsprox 3834 ticks 535 to 537). */
const DECK_STRIKE_TICKS = 2;
/** How long the cold's hold is set for at a time: renewed as it runs out, as each change restarts the buff bar's. */
const HOLD_TICKS = 10;
const PRAYERS_BLOCKED = "You can't use prayers in these profane waters.";

let pluginApi;
/** Per boat: { area, counts: effect -> { due, hits } (the tick its next is due, how many came), frozen: player -> the tick its hold runs out }. */
const states = new WeakMap();

function core() {
  return pluginApi.core;
}

function clock() {
  return core().World.processCycle | 0;
}

function stateOf(boat) {
  let state = states.get(boat);
  if (!state) {
    state = { area: undefined, counts: new Map(), frozen: new Map() };
    states.set(boat, state);
  }
  return state;
}

/** Whether a boat's parts keep it safe in a hazard. */
function protectedFrom(owned, hazard) {
  const { resistance } = KINDS[hazard];
  return resistance !== undefined && require("./BoatParts.Sailing").boatStats(owned)[resistance] > 0;
}

/** The hazard area at a point of the sea (world tiles) that this boat isn't safe in, or undefined. */
function unsafeAt(owned, x, y) {
  const area = areas.areaAt(x, y);
  return area && !protectedFrom(owned, area.hazard) ? area : undefined;
}

/** Whether a boat can't salvage a wreck: the wreck or the boat is in waters unsafe for it. */
function unsafeToSalvage(boat, owned, wreck) {
  if (!owned) return false;
  return Boolean(unsafeAt(owned, boat.fineX / FINE, boat.fineY / FINE) ?? unsafeAt(owned, wreck.x + 0.5, wreck.y + 0.5));
}

function aboard(player, boat) {
  return [player, ...core().Sailing.guestsOf(boat)];
}

/** Carrying what helps against the desert's heat, which doesn't here (Wiki). */
function hasHeatProtection(player) {
  const request = { player, found: false };
  pluginApi.emitCustomEvent("desert-heat:carries-protection", request);
  return request.found;
}

function hurt(player, kind, hit) {
  const { HitDamage, HitMask, Skill } = core();
  if (player.getHitpoints() <= 0) return;
  const skills = player.getSkillManager();
  const prayer = skills.getCurrentLevel(Skill.PRAYER);
  player.getCombat().getHitQueue().addPendingDamage([new HitDamage(kind.player(prayer, hit), HitMask.RED)]);
  if (kind.prayerDrain && prayer > 0) skills.decreaseCurrentLevel(Skill.PRAYER, kind.prayerDrain, 0);
}

/** Frozen to the spot as long as the boat is in the cold; at the helm they can still steer it out (ours). */
function freeze(player, boat) {
  const { Graphic } = core();
  const { frozen } = stateOf(boat);
  if (frozen.has(player)) return;
  player.getMovementQueue().reset();
  player.performGraphic(new Graphic(SPOTANIM_FROZEN));
  hold(player, frozen);
}

/** Called every tick in the cold: renews the hold on its last tick, never shortening a longer freeze of something else's. */
function hold(player, frozen) {
  const { FREEZE } = core().TimerKey;
  if (frozen.has(player) && player.getTimers().getTicks(FREEZE) > 1) return;
  player.getTimers().extendOrRegister(FREEZE, HOLD_TICKS);
  frozen.set(player, clock() + HOLD_TICKS);
}

/** Out of the cold, or off the boat. */
function thaw(boat, players) {
  const { FREEZE } = core().TimerKey;
  const frozen = states.get(boat)?.frozen;
  if (!frozen?.size) return;
  for (const player of players ?? [...frozen.keys()]) {
    const end = frozen.get(player);
    // One that ends later is something else's.
    if (frozen.delete(player) && clock() + player.getTimers().getTicks(FREEZE) <= end) player.getTimers().cancel(FREEZE);
  }
}

function messageFor(player, kind) {
  return kind.heatMessage && hasHeatProtection(player) ? kind.heatMessage : kind.message;
}

function shatter(player, boat, spotanim) {
  const { Graphic, Location } = core();
  const off = () => Math.floor(Math.random() * (2 * SHATTER_RANGE + 1)) - SHATTER_RANGE;
  player.getPacketSender().sendGraphic(new Graphic(spotanim), new Location(boat.tileX + off(), boat.tileY + off(), 0));
}

/** Lightning on the deck: an NPC by the boat's middle, where its HP bar's stands (rsprox 3834, 1002175). */
function strikeDeck(player, boat, npcId) {
  const { BoatManager, CountdownTask, NPC, Sailing, TaskManager } = core();
  const deck = BoatManager.getDeck(boat);
  const spec = require("./seacombat/BoatHp.SeaCombat").HP_NPCS[Sailing.activeBoat(player)?.type];
  if (!deck || !spec) return;
  const npc = pluginApi.spawnNpc({ id: npcId, x: boat.deckBaseX + spec.tile.x, y: boat.deckBaseY + spec.tile.y, z: 0, owner: player });
  if (!npc) return;
  npc.setFlag?.(NPC.WALK_THROUGH_ENTITIES_FLAG, true);
  deck.enter(npc);
  TaskManager.submit(new CountdownTask(npc, DECK_STRIKE_TICKS, () => removeDeckNpc(pluginApi, boat, npc)));
}

/** The hazard's message and damage. */
function strike(player, boat, area, kind, hit) {
  const everyone = aboard(player, boat);
  for (const each of everyone) {
    each.sendMessage(RED + messageFor(each, kind));
    if (kind.sound) each.getPacketSender().sendSoundEffect(kind.sound, 1, 0);
    if (kind.player) hurt(each, kind, hit);
    if (kind.freezes) freeze(each, boat);
    // Reapplied, the disease is back at its worst (Wiki), its drain still coming.
    if (kind.disease) pluginApi.emitCustomEvent("disease:inflict", { player: each, value: kind.disease, keepClock: true });
    if (kind.burns) pluginApi.emitCustomEvent("combat:burn", { target: each });
  }
  if (kind.spotanim) shatter(player, boat, kind.spotanim);
  if (kind.deckNpc) strikeDeck(player, boat, kind.deckNpc);
  if (!kind.ship) return;
  // As with the rapids: a boat lost on a trial only sends the player back.
  const onTrial = require("./barracudatrials/Common.BarracudaTrials").runs.has(player);
  require("./ShipCombat.Sailing").damagePlayerBoat(player, kind.ship(area, hit), { losesCargo: !onTrial });
}

/** Runs the hazard's count: an effect as the boat enters, or one the count had waiting. */
function runEffect(player, boat, state, kind) {
  const now = clock();
  let count = state.counts.get(kind);
  if (count && now < count.due) return;
  // One away for longer than a whole count starts over, with its warning.
  if (!count || now - count.due >= kind.interval) {
    count = { due: now, hits: 0 };
    state.counts.set(kind, count);
    if (kind.grace) {
      count.due = now + kind.grace;
      if (kind.warning) for (const each of aboard(player, boat)) each.sendMessage(RED + kind.warning);
      return;
    }
  }
  count.due = now + kind.interval;
  count.hits++;
  strike(player, boat, state.area, kind, count.hits);
}

function slow(boat, slows) {
  if (!slows) {
    boat.speedLimits.delete(LIMIT);
    return;
  }
  // The water takes the way off the boat at once (rsprox 940: 3 tiles a tick to half of one).
  boat.speedLimits.set(LIMIT, HAZARD_SPEED);
  boat.velocity = Math.max(-HAZARD_SPEED, Math.min(HAZARD_SPEED, boat.velocity));
}

function stopPrayers(player) {
  const { PrayerHandler } = core();
  if (player.getPrayerActive().some(Boolean)) PrayerHandler.deactivatePrayers(player);
}

/** A boat nobody of its own is sailing any more. */
function release(boat) {
  const state = states.get(boat);
  if (!state) return;
  state.area = undefined;
  thaw(boat);
  slow(boat, false);
  border.leave(boat, []);
}

function tickBoat(player, owned, boat) {
  const x = boat.fineX / FINE;
  const y = boat.fineY / FINE;
  border.tickBorder(boat, aboard(player, boat), x, y);
  const state = stateOf(boat);
  state.area = unsafeAt(owned, x, y);
  const kind = state.area && KINDS[state.area.hazard];
  slow(boat, kind?.slows === true);
  // One cold sea into another keeps them frozen.
  if (kind?.freezes || kind?.then?.freezes) [...state.frozen.keys()].forEach((each) => hold(each, state.frozen));
  else thaw(boat);
  if (!kind) {
    crew.settle(player, boat);
    return;
  }
  crew.panic(player, owned, boat, kind.freezesCrew === true);
  if (kind.blocksPrayer) aboard(player, boat).forEach(stopPrayers);
  runEffect(player, boat, state, kind);
  // The first may have sunk the boat.
  if (kind.then && core().Sailing.instanceAboard(player) === boat) runEffect(player, boat, state, kind.then);
}

function tickHazards() {
  const { BoatManager, World, Sailing } = core();
  for (const boat of BoatManager.all()) {
    if (boat.static) continue;
    const player = World.getPlayers().get(boat.ownerPlayerId);
    const owned = player && Sailing.instanceAboard(player) === boat ? Sailing.activeBoat(player) : undefined;
    if (owned) tickBoat(player, owned, boat);
    else release(boat);
  }
}

/** The hazard the boat a player is aboard suffers, or undefined. */
function hazardOf(player) {
  const { Sailing } = core();
  const boat = Sailing.instanceAboard(player) ?? Sailing.guestBoat(player);
  return boat && states.get(boat)?.area?.hazard;
}

/** Wiki: the profane waters prevent the use of any prayer. */
function blockPrayer(event) {
  const hazard = hazardOf(event.player);
  if (!hazard || !KINDS[hazard].blocksPrayer) return;
  event.disabled = true;
  event.message = PRAYERS_BLOCKED;
}

/** Anyone leaving a boat leaves the shaking of the sea's edge and the cold with it. */
function guestLeft({ player, boat }) {
  thaw(boat, [player]);
  border.calm(boat, player);
}

function boatLeft({ player, boat }) {
  border.leave(boat, [player]);
  release(boat);
}

function register(api) {
  pluginApi = api;
  crew.attach(api);
  api.onPrayerDisabled(blockPrayer);
  api.onCustomEvent("sailing:left", boatLeft);
  api.onCustomEvent("sailing:guest-left", guestLeft);
  api.core.BoatManager.onAfterTick(tickHazards);
  api.core.BoatManager.marksHazards((x, y) => areas.areaAt(x, y) !== undefined);
}

module.exports = { register, tickHazards, unsafeToSalvage, hazardOf, HAZARD_SPEED };
