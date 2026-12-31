/**
 * Renu, the player's quetzal, as RSProx recordings 1695 (revision 226) and 237/1105 play her:
 *
 * - Each site's quetzal is a multi-NPC on its site's varbit (quetzal_fortis, quetzal_teomat ...):
 *   0 hidden (Fortis: no ops), 1 Renu wants feeding (Fortis only), then a colour of Renu with
 *   Travel / Last-destination. Twilight's Promise sets them through `quetzal:introduce` (Regulus
 *   hands over the feed) and `quetzal:unlock` (Renu is fed), and opens the map with
 *   `quetzal:open`.
 * - Travel opens the map (quetzal_menu) in the main modal; busy follows a tick later. Its icons
 *   (quetzal_menu:icons, 874:12 in rev 237 and the current cache) come back with the row's
 *   index as the sub. A site sets quetzal_last_destination to its id, closes the map, plays the
 *   flight sound and fades out; the minimap goes a tick later, the player lands four ticks after
 *   the click and the screen fades back in on the fifth (the overlay closed two ticks later).
 * - Pet (RSProx 237/1098): at Fortis the player walks one tile east to Renu's south centre as
 *   busy goes on (9659), then faces north and both headpat sequences play (9661). At the
 *   Hunter Guild the player is already at the south centre and both sequences play on click
 *   (10352), with busy on the next tick. Both clear busy five ticks after the headpat.
 *   The league task completes on the headpat. Travel during the hold is dropped. No message,
 *   sound or dialogue.
 */
const Common = require("./Common.Quetzals");
const Boarding = require("./Boarding.Quetzals");
const { taken } = require("../Landing");
const { maySetOff, isThere, tileOf } = require("../LastClick");

const { sceneLayers } = require("../AtmosphereOverlay");

const MENU = "quetzal_menu";
const FLIGHT_SOUND = 8501;
const FLIGHT_SOUND_LOOPS = 3;
const FLIGHT_SOUND_DELAY = 55;
const FADE_MESSAGE = (174 << 16) | 4;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const HUD_NPC = 1683;
const HUD_EXTRA = 5991;
const FADE_CYCLES = 50;
const MINIMAP_OFF = 2;
const MINIMAP_TICKS = 1;
const LAND_TICKS = 4;
const FIRST_WINGS_TICKS = 2;
const FIRST_WINGS_DELAY = 25;
const FIRST_LAND_TICKS = 6;
const FIRST_RETURN_TICKS = 7;
const FIRST_WELCOME_TICKS = 9;
const FADE_IN_TICKS = 5;
const CLOSE_OVERLAY_TICKS = 7;
const TWILIGHTS_PROMISE = "twilights_promise";
const FORTIS_SITE = 1;
/** The Fortis quetzal: 1 is Renu waiting for her feed, 2 the travelling Renu. */
const FORTIS_FEED = 1;
const FORTIS_TRAVEL = 2;

const PET_SEQUENCES = { player: "human_quetzal_headpat", renu: "npc_quetzal_headpat" };
const PET_ANIMATE_TICKS = 2;
const PET_HOLD_TICKS = 5;

const flights = new Map();
const petting = new WeakSet();

/** Regulus hands over the feed: the Fortis quetzal becomes Renu, waiting to be fed. */
function introduce({ player }) {
  const current = Common.varbit(player, Common.SITE_VARBITS[FORTIS_SITE]);
  if (current < FORTIS_FEED) Common.setVarbits(player, { [Common.SITE_VARBITS[FORTIS_SITE]]: FORTIS_FEED });
}

/** Renu is fed: her appearance, the sites that come with the system, and the Fortis Renu travels. */
function unlock({ player }) {
  const values = { [Common.BASE_APPEARANCE]: 1 };
  // Live enables the remote sites in reverse map order (world 504, tick 15789).
  // The shared rows must stay in icon order for both maps.
  for (const site of Common.landingSites().toReversed()) {
    const name = Common.SITE_VARBITS[site.id];
    if (!name || site.id === FORTIS_SITE) continue;
    if ((site.autoUnlocked || Common.siteBuilt(player, site)) && Common.varbit(player, name) === 0) values[name] = 1;
  }
  values[Common.SITE_VARBITS[FORTIS_SITE]] = FORTIS_TRAVEL;
  Common.setVarbits(player, values);
}

/** A finished Twilight's Promise means Renu is the player's, however the quest was finished. */
function unlockOnLogin({ player }) {
  if (!player) return;
  if (!Common.renuUnlocked(player)) {
    if (Common.questComplete(player, TWILIGHTS_PROMISE)) unlock({ player });
    return;
  }
  const appearance = Common.varbit(player, Common.BASE_APPEARANCE);
  const values = {};
  for (const site of Common.landingSites()) {
    const name = Common.SITE_VARBITS[site.id];
    if (!site.autoUnlocked || site.id === FORTIS_SITE || !name || Common.varbit(player, name) !== 0) continue;
    values[name] = appearance;
  }
  if (Object.keys(values).length > 0) Common.setVarbits(player, values);
}

const openMap = Boarding.open;

/** Renu flies to the sites the system has (client script 5015), once she is the player's. */
function canFly(player, site) {
  return Common.renuUnlocked(player) && Common.siteUsable(player, site);
}

/** Both fades blank the message and clear the empty health container. Leave a live bar alone. */
function flightDisplay(player, fromMap) {
  const sender = player.getPacketSender(), layers = sceneLayers(player), scope = {};
  function fade(out) {
    const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
    sender.sendString("", FADE_MESSAGE);
    const mount = sender.mountSubInterface(Common.OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, {
      postScripts: [{ scriptId: FADE_SCRIPT, args }],
    });
    if (sender.getVarp(HUD_NPC) <= 0 && sender.getVarp(HUD_EXTRA) <= 0) {
      Common.api.emitCustomEvent("boss-hud:reset", { player, scope, clearValues: out && fromMap });
    }
    return mount;
  }
  layers.darken(() => fade(true));
  return { lift: () => layers.lift(() => fade(false), false), close: layers.close };
}

/**
 * The captured flight: fade out on the click, land four ticks later, fade back in a tick after.
 * Primio's first trip has a longer fade. Regulus starts speaking two ticks after
 * the return fade, unless the player has moved on or another window intervened.
 */
function fly(player, site, { recordDestination = true, firstTrip } = {}) {
  if (flights.has(player) || !player.isRegistered() || player.isLeavingWorld?.() || taken(player) || Common.forced(player)) return;
  const { Task, TaskManager, Location } = Common.core;
  const sender = player.getPacketSender(), movement = player.getMovementQueue();
  const fromMap = !!Boarding.mapFor(player);
  if (recordDestination) Common.setVarbits(player, { [Common.LAST_DESTINATION]: site.id });
  let releaseBusy = Boarding.close(player, true);
  const initialWrite = sender.getBusyWrites?.();
  const opens = sender.getInterruptibleInterfaceOpens?.(), logical = player.getInterfaceOpens?.();
  if (!firstTrip) sender.sendSoundEffect(FLIGHT_SOUND, FLIGHT_SOUND_LOOPS, FLIGHT_SOUND_DELAY, 255);
  const display = flightDisplay(player, fromMap);
  movement.setBlockMovement(true).reset();
  const generation = movement.getBlockMovementGeneration?.();
  const starts = player.getTeleportStarts?.();
  let serial = player.getTeleportSerial?.(), at = tileOf(player);
  let tick = 0, minimapWrite = null, released = false;

  let landed = false, welcomed = false, releasedAt;
  function release() {
    if (released) return;
    released = true;
    if (minimapWrite !== null && minimapWrite === sender.getMinimapStateWrites?.()
        && Common.varbit(player, "minimap_state") === MINIMAP_OFF) Common.minimap(player, false);
    if (movement.getBlockMovementGeneration?.() === generation) movement.setBlockMovement(false);
    releasedAt = movement.getBlockMovementGeneration?.();
    releaseBusy?.();
    // Even a disconnect between landing and the return fade must retain the visit.
    if (landed) firstTrip?.arrive(player);
  }

  const flight = new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      if (!player.isRegistered() || player.isLeavingWorld?.() || taken(player) || Common.forced(player)
          || (!released && generation !== movement.getBlockMovementGeneration?.() && movement.isMovementBlocked())
          || starts !== player.getTeleportStarts?.() || serial !== player.getTeleportSerial?.()
          || !isThere(player, { from: at })) return this.stop();
      tick++;
      if (tick === MINIMAP_TICKS) {
        if (!Common.varbit(player, "minimap_state")) {
          Common.minimap(player, true);
          minimapWrite = sender.getMinimapStateWrites?.();
        }
        if (!releaseBusy && initialWrite === sender.getBusyWrites?.()) releaseBusy = Boarding.keepBusy(player);
      } else if (firstTrip && tick === FIRST_WINGS_TICKS) {
        sender.sendSoundEffect(FLIGHT_SOUND, FLIGHT_SOUND_LOOPS, FIRST_WINGS_DELAY, 255);
      } else if (tick === (firstTrip ? FIRST_LAND_TICKS : LAND_TICKS)) {
        landed = true;
        player.moveTo(new Location(site.x, site.y, site.z));
        serial = player.getTeleportSerial?.();
        at = tileOf(player);
        Common.api.emitCustomEvent("quetzals:flown", { player, site: site.name });
      } else if (tick === (firstTrip ? FIRST_RETURN_TICKS : FADE_IN_TICKS)) {
        release();
        display.lift();
      } else if (tick === (firstTrip ? FIRST_WELCOME_TICKS : CLOSE_OVERLAY_TICKS)) {
        if (firstTrip && releasedAt === movement.getBlockMovementGeneration?.()
            && opens === sender.getInterruptibleInterfaceOpens?.() && logical === player.getInterfaceOpens?.()
            && !sender.hasInputPrompt?.() && !movement.size?.() && !movement.isMovementBlocked?.()) {
          const talk = firstTrip.welcome(player);
          if (talk) {
            // The recorded overlay closes when the player leaves the welcome.
            talk.onEnd = display.close;
            welcomed = true;
          }
        }
        this.stop();
      }
    }
    stop() {
      super.stop();
      if (flights.get(player) !== this) return;
      flights.delete(player);
      release();
      if (!welcomed) display.close();
    }
  })();
  flights.set(player, flight);
  TaskManager.submit(flight);
}

function leave({ player }) {
  flights.get(player)?.stop();
}

function shutdown() {
  for (const flight of flights.values()) flight.stop();
}

function chooseSite(event) {
  const site = Common.clickedSite(event, MENU);
  if (site === undefined) return;
  const { player } = event, map = Boarding.mapFor(player);
  if (!map || map.whistle) return;
  if (map.mount && "clickedMount" in event && event.clickedMount !== map.mount) return;
  if (!map.current() || !maySetOff(player, { from: map.at, menu: Common.menu(MENU).group })) {
    Boarding.close(player);
    return;
  }
  if (site && !flights.has(player) && canFly(player, site)) fly(player, site);
}

function travel({ player }) {
  if (!Boarding.reached(player) || petting.has(player) || flights.has(player)) return true;
  openMap({ player });
  return true;
}

function travelToLastDestination({ player }) {
  if (!Boarding.reached(player) || petting.has(player) || flights.has(player)) return true;
  const site = Common.siteById(Common.varbit(player, Common.LAST_DESTINATION));
  if (!site || !canFly(player, site)) {
    openMap({ player });
    return true;
  }
  fly(player, site, { recordDestination: false });
  return true;
}

function animate(entity, sequence) {
  const id = Common.core.CacheDefinitions.getSeqId(sequence);
  if (Number.isInteger(id)) entity.performAnimation(new Common.core.Animation(id));
}

/** Petting Renu, as captured (see the head); `quetzals:renu-petted` { player, npc } on the headpat. */
function pet({ player, npc }) {
  if (petting.has(player) || flights.has(player) || !npc.isRegistered()) return true;
  const at = player.getLocation();
  const origin = npc.getLocation().clone();
  if (at.getZ() !== origin.getZ()) return true;
  const { Location } = Common.core;
  const centreX = origin.getX() + (npc.getSize() >> 1);
  const tile = new Location(centreX, origin.getY() - 1, origin.getZ());
  const distance = Math.max(Math.abs(tile.getX() - at.getX()), Math.abs(tile.getY() - at.getY()));
  if (distance > 1) {
    // Approaches outside the recorded southern tiles use ordinary pathfinding.
    player.getMovementQueue().walkToTile(tile, () => {
      if (npc.getLocation().equals(origin)) pet({ player, npc });
    }, undefined, { failWhenUnreachable: true });
    return true;
  }

  const headpat = () => {
    if (!npc.isRegistered() || !npc.getLocation().equals(origin) || !player.getLocation().equals(tile)) return;
    player.setPositionToFace(new Location(centreX, origin.getY(), origin.getZ()));
    animate(player, PET_SEQUENCES.player);
    animate(npc, PET_SEQUENCES.renu);
    Common.api.emitCustomEvent("quetzals:renu-petted", { player, npc });
  };
  petting.add(player);
  const aligned = distance === 0;
  const sender = player.getPacketSender();
  const initialWrite = sender.getBusyWrites?.();
  let releaseBusy;
  function acquireBusy() {
    if (sender.getBusyWrites?.() !== initialWrite) return;
    Common.busy(player, true);
    const write = sender.getBusyWrites?.();
    releaseBusy = () => {
      if (sender.getBusyWrites?.() === write) Common.busy(player, false);
    };
  }
  if (aligned) headpat();
  else acquireBusy();
  const steps = aligned ? { 1: acquireBusy } : { [PET_ANIMATE_TICKS]: headpat };
  steps[(aligned ? 0 : PET_ANIMATE_TICKS) + PET_HOLD_TICKS] = () => releaseBusy?.();
  Common.timeline(player, steps, {
    initialStep: aligned ? undefined : tile,
    onCancel: () => releaseBusy?.(),
    onEnd: () => petting.delete(player),
  });
  return true;
}

function attach(api) {
  api.onPlayerLogin(unlockOnLogin);
  api.onNpcInteraction("Renu", { Travel: travel, "Last-destination": travelToLastDestination, Pet: pet });
  api.onInterfaceActionClick(chooseSite);
  Boarding.attach(api);
  api.onPlayerDeath(leave);
  api.onPlayerLogout(leave);
  api.onServerShutdown(shutdown);
  api.onCustomEvent("quetzal:introduce", introduce);
  api.onCustomEvent("quetzal:unlock", unlock);
  api.onCustomEvent("quetzal:open", openMap);
}

module.exports = { attach, introduce, unlock, unlockOnLogin, openMap, chooseSite, fly, canFly, travelToLastDestination, pet, flying: (player) => flights.has(player) };
