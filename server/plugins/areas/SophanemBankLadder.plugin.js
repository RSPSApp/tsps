"use strict";

/**
 * The Ladder down from Sophanem's bank basement into the Sophanem Dungeon
 * (contact_bank_fixed_ladder_top, 2800,5159): the Doomsayer's "Contact Dungeon Ladder" warning
 * (cws_warning_2, interface 562), then the Bank Guard's "Be careful down there!", then the climb.
 * docs/sophanem-bank-ladder.md has the captured timeline.
 *
 * rsprox captures (rsprox.net 3015, rev 231; 1757, rev 227, Leagues V; 331, rev 230):
 * - The screen's question (562:14) and answers (562:17, 18) depend on what the player carries:
 *   - a light source and a tinderbox: the cache's own text, nothing rewritten (3015 tick 512);
 *   - a light source, no tinderbox: the tinderbox question (1757 tick 19860);
 *   - no light source: the dark question (3015 tick 860).
 * - Yes: on the click's tick the screen closes and the Bank Guard (chat head 3881, chatscared1)
 *   says "Be careful down there!"; on its continue the climb animation (827) plays, and the
 *   player lands at 2166,4409,2 the tick after (3015 ticks 557-560, 1077-1080, 1219-1223).
 *   Walking off instead of continuing leaves the player upstairs (1757 tick 19865).
 * - No: the player says "I'll come back when I'm better prepared." (chatneu1) and stays (3015 tick 523).
 * - The screen's Close button closes it and nothing else (1757 ticks 19890, 19895).
 * WarningScreens counts each showing in the varbit and hides the screen once it is toggled off; then the
 * guard's line and the climb follow at once.
 */

const Darkness = require("../world/Darkness.plugin");

const LADDER_GAMEVAL = "contact_bank_fixed_ladder_top";
const LADDER_TILE = { x: 2800, y: 5159, z: 0 };
const LANDING = [2166, 4409, 2];
/** cws_warning_2 (562), "Contact Dungeon Ladder". */
const WARNING = 2;
const QUESTION = 14; // cws_test_warning
const YES = 17; // warn1
const NO = 18; // warn2
/** A light source but no tinderbox (rsprox.net 1757 tick 19860). */
const NO_TINDERBOX_TEXTS = {
  [QUESTION]: "If your light source goes out down there, you'll be in trouble. Are you sure you want to go in without a tinderbox?",
  [YES]: "Yes. I'll be fine without a tinderbox.",
  [NO]: "No. I'll come back with a tinderbox.",
};
/** No light source (rsprox.net 3015 tick 860). */
const NO_LIGHT_TEXTS = {
  [QUESTION]: "The dungeon below is very dark and you don't have a light source. Are you sure you want to go down there?",
  [YES]: "Yes. I'm not scared of the dark.",
  [NO]: "No. I'm scared of the dark.",
};
const GUARD_LINE = "Be careful down there!";
const GUARD_NAME = "Bank Guard";
const GUARD_EXPRESSION = "chatscared1";
const STAY_LINE = "I'll come back when I'm better prepared.";
const STAY_EXPRESSION = "chatneu1";
const CLIMB_ANIMATION = 827; // human_pickupfloor
/** The landing comes the tick after the climb animation (rsprox.net 3015 ticks 559-560). */
const CLIMB_TICKS = 1;

let api = null;
let core = null;

/** The interaction's `location` is the loc's tile as plain { x, y, z }. */
function isLadder(objectId, location) {
  return objectId === core.CacheDefinitions.getLocId(LADDER_GAMEVAL)
    && location?.x === LADDER_TILE.x && location.y === LADDER_TILE.y && (location.z ?? 0) === LADDER_TILE.z;
}

function hasTinderbox(player) {
  const { ItemIdentifiers: Items } = core;
  return [Items.TINDERBOX, Items.GOLDEN_TINDERBOX].some((id) => player.getInventory().contains(id));
}

/** The screen's text for what the player carries; null keeps the cache's own. */
function warningTexts(player) {
  if (!Darkness.hasLightSource(player)) return NO_LIGHT_TEXTS;
  if (!hasTinderbox(player)) return NO_TINDERBOX_TEXTS;
  return null;
}

function canClimb(player, start) {
  return player.isRegistered() && player.getHitpoints() > 0 && !player.isDyingReturn()
    && player.getLocation().equals(start);
}

/**
 * Plays the climb and lands the player the tick after. Movement is held over that tick, as
 * LocTeleports' runSteps holds it, so a walk sent with the continue can't drop the climb; a death
 * in between (a poison or combat hit in the same tick) cancels the landing.
 */
function climb(player, start) {
  if (!canClimb(player, start)) return;
  const movement = player.getMovementQueue();
  movement.setBlockMovement(true).reset();
  player.performAnimation(new core.Animation(CLIMB_ANIMATION));
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(CLIMB_TICKS, player, false); }
    execute() {
      this.stop();
      if (!canClimb(player, start)) return;
      player.moveTo(new core.Location(...LANDING));
    }
    stop() {
      movement.setBlockMovement(false);
      super.stop();
    }
  })());
}

/** The Bank Guard's line; its continue climbs down. */
function guardWarns(player, start) {
  const { DialogueChainBuilder, NpcDialogue, ActionDialogue, NpcIdentifiers, CacheDefinitions } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new NpcDialogue(0, NpcIdentifiers.SOPHANEM_GUARD, GUARD_LINE, GUARD_NAME, CacheDefinitions.getSeqId(GUARD_EXPRESSION)))
    .add(new ActionDialogue(1, { execute: () => climb(player, start) })));
}

function stayUpstairs(player) {
  const { DialogueChainBuilder, PlayerDialogue, CacheDefinitions } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new PlayerDialogue(0, STAY_LINE, CacheDefinitions.getSeqId(STAY_EXPRESSION))));
}

function climbDown(event) {
  const { player, objectId, location } = event;
  if (!isLadder(objectId, location)) return false;
  event.handled = true;
  const start = player.getLocation().clone();
  const warning = {
    player,
    warning: WARNING,
    texts: warningTexts(player),
    proceed: () => guardWarns(player, start),
    stayOut: (answer) => { if (answer === "no") stayUpstairs(player); },
  };
  api.emitCustomEvent("warning-screen:show", warning);
  if (!warning.handled) guardWarns(player, start);
  return true;
}

module.exports = {
  name: "SophanemBankLadder",
  description: "The Sophanem bank basement's ladder down to the Sophanem Dungeon: the Contact Dungeon Ladder warning screen (its light source and tinderbox questions), the Bank Guard's line, then the climb.",
  members: true,
  register(registry) {
    api = registry;
    core = registry.core;
    registry.onObjectInteraction("Ladder", { "Climb-down": climbDown });
  },
  _test: { climbDown, warningTexts, NO_LIGHT_TEXTS, NO_TINDERBOX_TEXTS, LANDING, GUARD_LINE, STAY_LINE },
};
