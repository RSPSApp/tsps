"use strict";

/**
 * Swamp bubbles (Suck): fills the player's ogre bellows with swamp gas, one pair at a time.
 *
 * rsprox local 1003234 (rev 243, a normal world; docs/quests/big-chompy-bird-hunting/README.md, "Bellows on the
 * bubbles"): with three empty pairs a Suck fills the first pair in the pack only (ticks 488, 495 and 500, slots
 * 11, 12 and 13), the tick after the click: filled_ogre_bellow3 (three loads), "You collect some gas from the
 * swamp." (spam), the bellows animation (human_chompybird_ogrebellows), graphic (ogre_bellows_use, height 64) and
 * sound 1454, all 30 client cycles late. A new click starts over. With no bellows that aren't full already (rsprox
 * 227/02173): "You don't have anything in your inventory to store the bubbles' fumes!" at once.
 *
 * Wiki (Ogre bellows): "your character will attempt to fill all the bellows in your inventory automatically", so
 * the player goes on to the next pair. Ours: the pause between two pairs, which is how long the animation takes;
 * the recording's player clicked again three ticks after each fill, before any next one came.
 *
 * Using bellows on the bubbles stays Big Chompy Bird Hunting's and Recipe for Disaster's (their own
 * lines and quest steps).
 * Each pair a Suck fills emits "swamp-bubbles:gas-collected" ({ player, filled: 1 }).
 */

const NO_BELLOWS = "You don't have anything in your inventory to store the bubbles' fumes!";
const COLLECTED = "You collect some gas from the swamp.";
const ANIMATION = "human_chompybird_ogrebellows";
const GRAPHIC = "ogre_bellows_use";
const GRAPHIC_HEIGHT = 64;
const SOUND = 1454;
const EFFECT_DELAY = 30;
const FILL_TICKS = 1;
/** From one pair to the next: the animation's 112 client cycles, after its 30 of delay. */
const NEXT_FILL_TICKS = 5;
/** Emitted with { player, filled: 1 } for each pair Suck fills. */
const GAS_COLLECTED_EVENT = "swamp-bubbles:gas-collected";

let api = null;
let core = null;

const FULL = () => core.CacheDefinitions.getObjId("filled_ogre_bellow3");
/** Bellows that can take more gas: empty, one load, two loads. */
function unfilled() {
  const C = core.CacheDefinitions;
  return [core.ItemIdentifiers.OGRE_BELLOWS, C.getObjId("filled_ogre_bellow1"), C.getObjId("filled_ogre_bellow2")];
}

/** The slot of the first pair in the pack that can take more gas, or -1. */
function slotToFill(player) {
  const ids = unfilled();
  return player.getInventory().getItems().findIndex((item) => item && ids.includes(item.getId()));
}

/** Fills the first unfilled pair, in its own slot; false when there is none (left). */
function fill(player) {
  const slot = slotToFill(player);
  if (slot < 0) return false;
  const inventory = player.getInventory();
  inventory.setItem(slot, new core.Item(FULL(), 1));
  inventory.refreshItems();
  const C = core.CacheDefinitions;
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, COLLECTED);
  player.performAnimation(new core.Animation(C.getSeqId(ANIMATION), EFFECT_DELAY));
  player.performGraphic(new core.Graphic(C.getSpotanimId(GRAPHIC), EFFECT_DELAY, GRAPHIC_HEIGHT));
  player.getPacketSender().sendSound(SOUND, 255, EFFECT_DELAY);
  api.emitCustomEvent(GAS_COLLECTED_EVENT, { player, filled: 1 });
  return true;
}

/** The task of each player's coming fill, which a new Suck replaces. */
const filling = new WeakMap();

/** Runs `then` once, `ticks` ticks on. Keyed to the player: another action (a walk click, a new walk-to) cancels it. */
function next(player, ticks, type, then) {
  const task = new (class extends core.Task {
    constructor() {
      super(ticks, player.getIndex(), false);
      this.type = type;
    }
    execute() {
      this.stop();
      then();
    }
  })();
  filling.set(player, task);
  api.getTaskManager().submit(task);
}

function fillAfter(player, ticks, tile) {
  stopFilling({ player });
  const { DEFAULT, WALK_TO } = core.TaskType;
  // The wait is an ordinary task, which runs before the tick's clicks. The fill itself is a WALK_TO task, which runs
  // after them on that same tick: a Suck clicked then replaces it (local 1003234 ticks 491-495). Only then, as a
  // WALK_TO task counts as an interaction about to happen (EquipmentStats' button waits for it).
  next(player, ticks, DEFAULT, () => next(player, 1, WALK_TO, () => {
    if (!player.isRegistered() || player.getHitpoints() <= 0 || !player.getLocation().equals(tile)) return;
    if (fill(player) && slotToFill(player) >= 0) fillAfter(player, NEXT_FILL_TICKS, tile);
  }));
}

/** An inventory action, an attack (auto-retaliate too) or a full stop ends the fills. */
function stopFilling({ player }) {
  filling.get(player)?.stop();
}

function suck({ player }) {
  if (slotToFill(player) < 0) {
    player.sendMessage(NO_BELLOWS);
    return true;
  }
  fillAfter(player, FILL_TICKS, player.getLocation().clone());
  return true;
}

function bind(registry) {
  api = registry;
  core = registry.core;
}

module.exports = {
  name: "SwampBubbles",
  description: "Lets players Suck on swamp bubbles to fill their ogre bellows with swamp gas, as in Big Chompy Bird Hunting.",
  members: true,
  register(registry) {
    bind(registry);
    registry.onObjectInteraction("Swamp bubbles", { Suck: suck });
    registry.onCustomEvent("player:interaction-cleared", stopFilling);
  },
  suck, fill, NO_BELLOWS, COLLECTED, GAS_COLLECTED_EVENT, NEXT_FILL_TICKS,
};
