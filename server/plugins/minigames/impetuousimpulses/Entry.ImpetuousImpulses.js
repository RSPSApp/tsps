"use strict";

/**
 * Puro-Puro's way in and out. The Zanaris crop circle (object 24991 at 2427,4446), or the roaming
 * one's centre (24988, Gate), needs Hunter 17, non-boostable. It remembers the field the player entered from, which the exit
 * portal (object 25014) and a logout inside Puro-Puro return them to.
 *
 * Entering plays as rsprox database 92, 95, 163, 543, 1104, 1749, 1850 and 1858 all do: the
 * player, who arrived beside the circle, faces it, walks onto its centre tile on the next tick,
 * is drawn up by the portal two ticks after that and lands in Puro-Puro eleven ticks after the
 * step. The portal's sound comes with it, heard by anyone near the circle.
 */
const Movement = require("./Movement.ImpetuousImpulses");
const ENTRY_ATTRIBUTE = "impetuous-impulses:entry-field";
const DEFAULT_FIELD = [2427, 4446, 0];
const HUNTER_LEVEL = 17;
const DESTINATION = [2591, 4319, 0];
const ENTRY_ANIMATION = "ii_human_teleport";
const PORTAL_SPOTANIM = "ii_portal_spotanim";
/** An area sound at the circle, as captured (synth id, range 10). */
const PORTAL_SOUND = 3727;
const PORTAL_SOUND_RADIUS = 10;
/** Ticks from the click being handled (the capture's facing tick). */
const STEP_TICK = 1;
const PORTAL_TICK = 3;
const ARRIVE_TICK = 12;
// rsprox.com 2130b79ce0ba4d4b896e94f7ae2bd078 t2312-2322: exit plays the portal on the first tick.
const EXIT_TICK = 10;
const MINIMAP = 6719;
const HIDDEN = 2;
const mazeMaps = new WeakMap();

function restoreMap(player) {
  const write = mazeMaps.get(player);
  mazeMaps.delete(player);
  const sender = player.getPacketSender();
  if (write !== undefined && write === sender.getMinimapStateWrites()) sender.sendVarbit(MINIMAP, 0);
}

let core;

function init(api) {
  core = api.core;
}

function fieldOf(player) {
  const stored = player.getAttribute(ENTRY_ATTRIBUTE);
  if (Array.isArray(stored) && stored.length === 3 && stored.every((value) => Number.isInteger(value))) return stored;
  return DEFAULT_FIELD;
}

function enterCropCircle({ player, object }) {
  if (player.getSkillManager().getMaxLevel(core.Skill.HUNTER) < HUNTER_LEVEL) {
    player.sendMessage(`You need a Hunter level of ${HUNTER_LEVEL} to enter Puro-Puro.`);
    return true;
  }
  if (!Movement.canStart(player)) return true;
  const at = object.getLocation();
  player.setAttribute(ENTRY_ATTRIBUTE, [at.getX(), at.getY(), at.getZ()]);
  cross(player, at.clone(), false);
  return true;
}

/** Walks the player onto the circle and teleports them, held still until they land. */
function cross(player, centre, exiting) {
  const sender = player.getPacketSender();
  const mapWrite = sender.getMinimapStateWrites();
  const movement = player.getMovementQueue();
  movement.setBlockMovement(true).reset();
  player.setPositionToFace(centre);
  const start = player.getLocation().clone();
  let tick = 0;
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, player, false); this.hold = Movement.hold(player, this); }
    execute() {
      tick++;
      const at = player.getLocation();
      // Dead, gone, or moved somewhere else by something else.
      if (!this.hold.current() || !(at.equals(start) || at.equals(centre))) {
        this.stop();
        return;
      }
      if (tick === STEP_TICK) this.hold.beginBusy();
      if (!exiting && tick === STEP_TICK && !at.equals(centre)) {
        movement.stepWhileHeld(centre.getX() - at.getX(), centre.getY() - at.getY());
      } else if (tick === (exiting ? STEP_TICK : PORTAL_TICK)) {
        player.performAnimation(new core.Animation(core.CacheDefinitions.getSeqId(ENTRY_ANIMATION)));
        player.performGraphic(new core.Graphic(core.CacheDefinitions.getSpotanimId(PORTAL_SPOTANIM)));
        core.Sounds.playAreaSound({ soundId: PORTAL_SOUND, x: centre.getX(), y: centre.getY(), level: centre.getZ(),
          radius: PORTAL_SOUND_RADIUS });
      } else if (tick === (exiting ? EXIT_TICK : ARRIVE_TICK)) {
        this.stop();
        if (exiting) {
          restoreMap(player);
          const field = new core.Location(...fieldOf(player));
          // The recorded Zanaris landing is south-west of the centre. Keep roaming fields unchanged.
          player.moveTo(field.equals(new core.Location(...DEFAULT_FIELD)) ? field.transform(-1, -1) : field);
          return;
        }
        if (sender.getMinimapStateWrites() === mapWrite && !sender.getVarbit(MINIMAP)) {
          sender.sendVarbit(MINIMAP, HIDDEN);
          mazeMaps.set(player, sender.getMinimapStateWrites());
        }
        player.moveTo(new core.Location(...DESTINATION));
        // `impetuous-impulses:entered` { player, mainland }: arrived in Puro-Puro. `mainland` is a crop circle in
        // Gielinor, not the Zanaris one ("Enter Puro-Puro from Gielinor" excludes Zanaris; only Zanaris's exists here).
        core.PluginManager.emitCustomEvent("impetuous-impulses:entered", { player, mainland: !centre.equals(new core.Location(...DEFAULT_FIELD)) });
      }
    }
    stop() {
      this.hold.release();
      super.stop();
    }
  })());
}

function moveToField(player) {
  const [x, y, z] = fieldOf(player);
  player.moveTo(new core.Location(x, y, z));
}

/** Logout: no packets, the position that gets saved is what matters. */
function leaveAtField(player) {
  const [x, y, z] = fieldOf(player);
  player.setLocation(new core.Location(x, y, z));
}

function exit({ player, object }) {
  if (Movement.canStart(player)) cross(player, object.getLocation().clone(), true);
}

function investigate({ player }) {
  player.sendMessage("You investigate the portal. It seems to lead back to the crop circle you entered through.");
}

/** The portal's Exit and Investigate share this; the option text decides which one it is. */
function portalOption(event) {
  const option = event.definition?.getInteractions()?.[event.clickType - 1];
  if (option === "Exit") {
    exit(event);
    return true;
  }
  if (option === "Investigate") {
    investigate(event);
    return true;
  }
  return false;
}

function registerEntry(api) {
  init(api);
  Movement.register(api);
  // By id: other crop circles share the name, and "Portal" is everywhere.
  const O = core.ObjectIdentifiers;
  api.onObjectClick([O.CENTRE_OF_CROP_CIRCLE_2, O.CENTRE_OF_CROP_CIRCLE], 1, enterCropCircle);
  api.onObjectClick([O.PORTAL_64], 1, portalOption);
  api.onObjectClick([O.PORTAL_64], 2, portalOption);
}

module.exports = registerEntry;
Object.assign(module.exports, {
  init,
  restoreMap,
  enterCropCircle,
  fieldOf,
  moveToField,
  leaveAtField,
  portalOption,
  ENTRY_ATTRIBUTE,
  HUNTER_LEVEL,
  DEFAULT_FIELD,
  _test: { init, enterCropCircle, fieldOf, moveToField, leaveAtField, portalOption },
});
