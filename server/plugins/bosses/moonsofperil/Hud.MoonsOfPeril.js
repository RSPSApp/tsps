/**
 * The Moons' HUD (`pmoon_hud`, 869) all over Neypotzli (docs/moons-of-peril.md), as recs 226/01693
 * and 228/02278, 02282 and 02287 show it: open in the antechamber, the caverns and the arenas once
 * the player may face the Moons - Perilous Moons from Eyatlalli's glyph line on (stage 28, which the
 * quest answers on moons-of-peril:hud-open), and after the quest. It shows which Moons are subdued
 * (pmoon_hud_update reads pmoon_boss_*_dead on its timer); a fight adds its health
 * (Fight.MoonsOfPeril).
 * - A fade or the portal overlay on the atmosphere layer (a tunnel, a statue, the exit stairs, a
 *   kill, the quest's scenes) closes it on the tick it opens; it opens again once the overlay has
 *   gone, if the player is still in Neypotzli (live: that tick or the next, 1-4 ticks after the move).
 * - Leaving Neypotzli any other way (a teleport, a death, a walk out of the caverns' HUD area) closes it on the tick of
 *   the move; walking or teleporting into the area opens it on that tick.
 * - A login in Neypotzli opens it (rec 228/02287 tick 6, line 3079, as the game screen comes up). Ours: a
 *   tick after the login.
 * - Teumo's basement under Cam Torum lies inside the caverns' bounds but has no HUD (rec 232/03128: stage
 *   36, into the basement at tick 1403 without it), so the HUD's area leaves it out (data `neypotzli.notHud`).
 */
const Camps = require("./Camps.MoonsOfPeril");
const Common = require("./Common.MoonsOfPeril");

const QUEST = "perilous_moons";
const LOGIN_TICKS = 1;

/** The players whose HUD waits for a fade or the portal to go. */
const waiting = new WeakSet();

/** After the quest, or during it once the quest says so (moons-of-peril:hud-open). */
function allowed(player) {
  const done = { player, key: QUEST, complete: false };
  Common.api.emitCustomEvent("quest:is-complete", done);
  if (done.complete) return true;
  const during = { player, open: false };
  Common.api.emitCustomEvent("moons-of-peril:hud-open", during);
  return during.open === true;
}

/** Neypotzli, less the rooms inside its bounds that show no HUD. */
function inHudArea(location) {
  if (!Camps.inNeypotzli(location)) return false;
  return !Common.data.neypotzli.notHud.some(({ x, y, z }) =>
    location.getZ() === z && location.getX() >= x[0] && location.getX() <= x[1] && location.getY() >= y[0] && location.getY() <= y[1]);
}

/** Opens or closes the HUD for where the player stands; true while an overlay holds it back. */
function settle(player, location = player.getLocation()) {
  if (!player.isRegistered()) return false;
  if (!Common.alive(player)) {
    Common.closeHud(player);
    return false;
  }
  if (!inHudArea(location) || !allowed(player)) {
    Common.closeHud(player);
    return false;
  }
  if (Common.screenCovered(player)) return true;
  Common.openHud(player);
  return false;
}

/** Settles the HUD now, or every tick from now until the overlay covering the screen has gone. */
function refresh(player, location) {
  if (!settle(player, location) || waiting.has(player)) return;
  waiting.add(player);
  const { Task, TaskManager } = Common.core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, null, false);
    }
    execute() {
      if (settle(player)) return;
      waiting.delete(player);
      this.stop();
    }
  })());
}

/** A fade or the portal overlay: the HUD makes way for it. */
function onInterfaceOpened({ player, targetUid }) {
  if (!player || targetUid !== Common.OVERLAY_ATMOSPHERE_UID) return;
  Common.closeHud(player);
  refresh(player);
}

/** A step or teleport that crosses the HUD's area edge, wherever that runs (the basement's box spans two regions). */
function onMove({ player, previous, location }) {
  if (player && inHudArea(previous) !== inHudArea(location)) refresh(player, location);
}

function onLogin({ player }) {
  Common.later(LOGIN_TICKS, () => refresh(player));
}

/** The quest reaching the glyph line (or done, or reset). */
function onStageChanged({ player, key }) {
  if (player && key === QUEST) refresh(player);

}
/** A fight ended (leaving the arena, a death, a kill's landing): re-settle where the player stands. */
function onFightEnded({ player }) {
  if (player) refresh(player);
}
function attachHud(api) {
  api.onCustomEvent("interface:opened", onInterfaceOpened);
  api.onPlayerLocationChange(onMove);
  api.onPlayerLogin(onLogin);
  api.onCustomEvent("quest:stage-changed", onStageChanged);
  api.onCustomEvent("moons-of-peril:fight-ended", onFightEnded);
}

module.exports = { attachHud };
