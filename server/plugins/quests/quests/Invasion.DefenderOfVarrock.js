"use strict";

/**
 * Defender of Varrock: the zombie-invaded Varrock Palace.
 *
 * Live OSRS keeps a second copy of central Varrock in the map at a fixed offset of
 * (+704, +1472): the palace and its grounds overrun by Zemouregal's army, with its own
 * NPCs (Captain Rovin, Reldo, King Roald, Aeonisig, Sir Prysin, the Varrock guards and the
 * armoured zombies, data/definitions/npc-spawns.json), the library scrolls (50118) and a
 * second Varrock Census (50116). From the end of the Dream Theatre until the shield
 * finds its bearer, walking north into the palace grounds moves the player into that copy
 * and walking back out moves them back.
 *
 * The user's revision 243 recording: at tick 3240 the player reaches (3213, 3442) on the
 * road north of Varrock Square; the screen fades out (fade_overlay 174, script 948
 * 0,255,0,0,50) and three ticks later they stand on (3917, 4914), the same tile plus the
 * offset. The next tick the red tint (interface 79, script 7057 0,0,40,180,50,5177345)
 * fades in, and on that first arrival the quest moves from 36 to 38 and the player says
 * "Oh this is not good! I need to find Elias and Captain Rovin!". Walking out at tick 3977
 * from (3918, 4906) fades the tint away (7057 40,180,0,0,50,...), and three ticks later
 * they are on (3214, 3434), the fade overlay clearing (948 0,0,0,255,50). The finale's
 * cutscene plays in a private copy of the same chunks (Scenes.DefenderOfVarrock.js), so
 * nothing here moves the player while one is running.
 */

const { died } = require("../../world/Landing");

const OFFSET_X = 704;
const OFFSET_Y = 1472;

/**
 * The real-world palace road and grounds that lead into the copy. The capture enters twice on
 * (3213,3442), walking north from the square, and later walks from Horvik's shop (3229,3435) to
 * the museum (3251,3447) without entering, so the box stops at the palace's east wall and keeps
 * clear of the West bank.
 */
const REAL_ZONE = { minX: 3200, maxX: 3227, minY: 3442, maxY: 3500 };
/** The whole copied map (regions 60-61 x 76-77), for "is this player in the copy at all". */
const COPY_MAP = { minX: 3840, maxX: 3967, minY: 4864, maxY: 4991 };
/** The copy above its south exit: walking out southwards (y 4906) leaves the invasion. */
const COPY_ZONE = {
  minX: COPY_MAP.minX,
  maxX: COPY_MAP.maxX,
  minY: REAL_ZONE.minY + OFFSET_Y - 7,
  maxY: COPY_MAP.maxY,
};

const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;
const TINT_OVERLAY = 79;
const TINT_SCRIPT = 7057;
const TINT_COLOUR = 5177345;
const MOVE_TICKS = 3;

const ARRIVAL_VARIANT = "the-true-descendant-upon-entering-varrock-palace";

let api;
let quest;
let hooks;
const moving = new WeakSet();

function init(pluginApi, context) {
  api = pluginApi;
  quest = context.quest;
  hooks = context;
}

function inBox(location, box) {
  const x = location.getX();
  const y = location.getY();
  return x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
}

function inCopy(player) {
  return inBox(player.getLocation(), COPY_MAP);
}

/** The invasion is on from the end of the Dream Theatre until the shield's cutscene. */
function invasionActive(player) {
  const stage = quest.getStage(player);
  return !quest.isComplete(player) && stage >= hooks.STAGE_DREAM && stage < hooks.STAGE_CUTSCENE;
}

function fade(player, out) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
}

function tint(player, on) {
  const args = on ? [0, 0, 40, 180, FADE_CYCLES, TINT_COLOUR] : [40, 180, 0, 0, FADE_CYCLES, TINT_COLOUR];
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, TINT_OVERLAY, 1, { postScripts: [{ scriptId: TINT_SCRIPT, args }] });
}

/**
 * Closes the tint for a player who is out of the copy without having walked out, by a teleport. Only the tint itself:
 * the walk out and the scenes have put their own fade in its place. Ours, at once: no recording leaves the copy this way.
 */
function dropTint({ player }) {
  const sender = player?.getPacketSender();
  if (sender?.getSubInterfaceAt?.(OVERLAY_ATMOSPHERE_UID)?.groupId === TINT_OVERLAY) sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID);
}

/** Moves the player by the copy offset (sign +1 into the copy, -1 out), keeping the plane. */
function shift(player, sign) {
  const { Location } = api.core;
  const at = player.getLocation();
  player.moveTo(new Location(at.getX() + sign * OFFSET_X, at.getY() + sign * OFFSET_Y, at.getZ()));
}

function transition(player, entering) {
  if (moving.has(player)) return;
  moving.add(player);
  const { Task, TaskManager } = api.core;
  const movement = player.getMovementQueue();
  movement.setBlockMovement(true);
  movement.reset();
  if (entering) fade(player, true);
  else tint(player, false);
  let ticks = 0;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      ticks++;
      if (!player.isRegistered()) return void this.stop();
      if (ticks < MOVE_TICKS) return;
      if (died(player)) {
        if (entering) fade(player, false);
        else tint(player, true);
        return void this.stop();
      }
      shift(player, entering ? 1 : -1);
      if (entering) {
        tint(player, true);
        arrive(player);
      } else {
        fade(player, false);
      }
      this.stop();
    }
    stop() {
      movement.setBlockMovement(false);
      moving.delete(player);
      super.stop();
    }
  })());
}

/** The first arrival is the quest's step to 38, with the player's own line. */
function arrive(player) {
  if (quest.getStage(player) !== hooks.STAGE_DREAM) return;
  hooks.ensureStage(player, hooks.STAGE_INVASION);
  hooks.play(player, hooks.ELIAS_CHATHEAD, ARRIVAL_VARIANT);
}

function enterRealZone({ player }) {
  if (!player || moving.has(player) || hooks.inCutscene(player)) return;
  if (!invasionActive(player)) return;
  transition(player, true);
}

function leaveCopy({ player }) {
  if (!player || moving.has(player) || hooks.inCutscene(player)) return;
  if (!inCopy(player)) return; // a teleport out: dropTint
  transition(player, false);
}

/**
 * Login: the copy has no exit but its south edge, and the real palace is out of bounds
 * during the invasion, so put the player where the quest says they belong.
 */
function placeOnLogin(player) {
  if (hooks.inCutscene(player)) return;
  const active = invasionActive(player);
  if (inCopy(player) && !active) {
    shift(player, -1);
    return;
  }
  if (active && inCopy(player)) {
    tint(player, true);
    return;
  }
  if (active && inBox(player.getLocation(), REAL_ZONE)) {
    shift(player, 1);
    tint(player, true);
  }
}

function registerArmyRivalry() {
  const cache = api.core.CacheDefinitions;
  const zombies = ["melee", "ranged"].flatMap((style) => Array.from({ length: 5 }, (_, index) =>
    cache.getNpcId(`dov_armoured_zombie_varrock_${style}_${index + 1}`)));
  const defenders = ["m_1", "m_2", "m_3", "f_1", "f_2", "f_3", "captain"]
    .map((name) => cache.getNpcId(`dov_varrock_guard_${name}`));
  zombies.push(cache.getNpcId("dov_arrav_combat"));
  api.emitCustomEvent("npc-rivalries:add", { name: "Varrock defenders and Zemouregal's army", sides: [zombies, defenders] });
}

function attach(pluginApi) {
  pluginApi.onServerStartup(registerArmyRivalry);
  pluginApi.onZoneEnter(REAL_ZONE, enterRealZone);
  pluginApi.onZoneExit(COPY_ZONE, leaveCopy);
  pluginApi.onZoneExit(COPY_MAP, dropTint);
}

module.exports = {
  init,
  attach,
  inCopy,
  invasionActive,
  placeOnLogin,
  arrive,
  fade,
  OFFSET_X,
  OFFSET_Y,
  REAL_ZONE,
  COPY_ZONE,
};
