"use strict";

/**
 * The three levers, their mixers and the mixing vessel.
 *
 * rsprox captures (recordings 4184, 4186, 4187, 4191, 4197, 1107):
 * - A lever (Operate) pushes its paste into mixer slot 0 (varbit 11324; 1 mox, 2 aga, 3 lye),
 *   moving the older pulls along to slots 1 and 2: human_alchemy01_lever01_interact01,
 *   synth 2400 (delay 2), the lever's interact loop and an animation on all three mixers
 *   (machinery_alchemy01_mixer_clear_to_blue01, blue_to_green01 ...; mox is blue, aga green, lye
 *   red): one that keeps its colour fills again from clear, and an empty one gets its clear loop
 *   again. With all three slots set, the vessel shows that potion (varbit 11339, enum 5542's
 *   index) and plays vessel01_filling01 on every pull, also when the potion stays the same (4187,
 *   tick 69). A fourth pull just pushes the oldest out, so no paste is spent until the vessel is
 *   emptied (Wiki). The levers' idle loops follow on the next tick; with another pull on that
 *   tick they come first, then the pull's own animations (4186, tick 141; 4187, ticks 69-70).
 *   The player faces the lever, or from the aga lever, whose tile they stand on, the mixers
 *   (4187, ticks 68-70; 4191, ticks 128-130).
 * - The vessel (Take-from): human_pickuptable_walkmerge, then a tick later synth 2582,
 *   vessel01_emptying01, every set mixer back to clear, the slots cleared (the vessel's varbit
 *   only on the tick after, so the emptying plays on the full vessel), 10 paste per letter taken
 *   from the hopper (one varbit change per letter), the unfinished potion and "You collect some
 *   <col=6800bf>Mammoth-might mix</col> from the mixing vessel."
 *   Short of paste, a message box lists what is missing: "You don't currently have enough
 *   reagents to mix that potion. You<br>are missing the following:<br>10 Mox<br>10 Aga".
 *   An empty vessel: "The mixing vessel is currently empty."
 */

const Shared = require("./Shared.Mixology");

const SLOT_COLOUR = ["clear", "blue", "green", "red"];
const EMPTY_SLOT = 0;
const REAGENT_SLOT = { mox: 1, aga: 2, lye: 3 };
const SOUND_LEVER = 2400;
const SOUND_LEVER_DELAY = 2;
const SOUND_COLLECT = 2582;
const LEVER_IDLE_FIELD = "leverIdleTick";
/** Where a pull of the aga lever turns the player: south, past the mixers. */
const AGA_LEVER_FACES = { x: 1394, y: 9322 };
/** Live holds varbit busy while the missing-reagents box is up (4184 t268-269, 4187 t80-88). */
const BUSY_VARBIT = 12393;
/** Players with the missing-reagents box up: its close, by any route, clears busy. */
const missingBox = new WeakSet();
const MESSAGE = {
  EMPTY: "The mixing vessel is currently empty.",
  MISSING: "You don't currently have enough reagents to mix that potion. You<br>are missing the following:",
  /** Not captured. */
  LEVEL: (level) => `You need a Herblore level of ${level} to mix that potion.`,
  /** Not captured. */
  NO_SPACE: "You don't have enough inventory space.",
};

function slots(player) {
  return Shared.VARBIT.MIXER_SLOT.map((varbit) => Shared.get(player, varbit));
}

function counts(values) {
  const result = { mox: 0, aga: 0, lye: 0 };
  for (const value of values) {
    const reagent = Shared.REAGENTS[value - 1];
    if (reagent) result[reagent]++;
  }
  return result;
}

function mixerChange(player, slot, from, to) {
  const start = from === to ? EMPTY_SLOT : from;
  const change = to === EMPTY_SLOT && start === EMPTY_SLOT ? "clear_idle01" : `${SLOT_COLOUR[start]}_to_${SLOT_COLOUR[to]}01`;
  Shared.animateLoc(player, Shared.LOC.MIXER[slot], `machinery_alchemy01_mixer_${change}`);
}

function setSlots(player, next) {
  const previous = slots(player);
  next.forEach((value, slot) => {
    Shared.set(player, Shared.VARBIT.MIXER_SLOT[slot], value);
    mixerChange(player, slot, previous[slot], value);
  });
}

/** The potion the three mixers make, or null while one is empty. */
function mixedPotion(player) {
  const values = slots(player);
  return values.includes(EMPTY_SLOT) ? null : Shared.potionFor(counts(values));
}

/** The vessel empties with its mixers: a tick after a potion is taken, or at login if they left in between. */
function settleVessel(player) {
  if (!mixedPotion(player)) Shared.set(player, Shared.VARBIT.VESSEL_READY, 0);
}

function pull(player, reagent) {
  if (!Shared.permitted(player)) return;
  tick(player, Shared.tick()); // the idle loops of a pull on the tick before
  const lever = Shared.LOC.LEVER[reagent];
  const [first, second] = slots(player);
  const next = [REAGENT_SLOT[reagent], first, second];
  if (reagent === "aga") {
    const { Location } = Shared.core();
    player.setPositionToFace(new Location(AGA_LEVER_FACES.x, AGA_LEVER_FACES.y, Shared.LAB.z));
  }
  Shared.animate(player, "human_alchemy01_lever01_interact01");
  Shared.sound(player, SOUND_LEVER, SOUND_LEVER_DELAY);
  Shared.animateLoc(player, lever, `machinery_alchemy01_${lever.anim}_interact01`);
  setSlots(player, next);
  const mixed = mixedPotion(player);
  if (mixed) {
    Shared.set(player, Shared.VARBIT.VESSEL_READY, mixed.index);
    Shared.animateLoc(player, Shared.LOC.VESSEL, "machinery_alchemy01_vessel01_filling01");
  }
  Shared.setField(player, LEVER_IDLE_FIELD, Shared.tick() + 1);
}

function pullMox({ player }) { pull(player, "mox"); }

function pullAga({ player }) { pull(player, "aga"); }

function pullLye({ player }) { pull(player, "lye"); }

/** What the hopper lacks for a potion, per reagent. */
function shortfall(player, entry) {
  const missing = [];
  for (const reagent of Shared.REAGENTS) {
    const need = entry.paste[reagent] * Shared.PASTE_PER_LETTER;
    const short = need - Shared.get(player, Shared.VARBIT.AVAILABLE[reagent]);
    if (short > 0) missing.push(`${Shared.formatNumber(short)} ${Shared.REAGENT_NAME[reagent]}`);
  }
  return missing;
}

function collect(player, entry, tile) {
  if (!player.isRegistered() || player.isDyingReturn() || !player.getLocation().equals(tile)) return;
  if (mixedPotion(player) !== entry || shortfall(player, entry).length) return;
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() < 1) {
    player.sendMessage(MESSAGE.NO_SPACE);
    return;
  }
  Shared.sound(player, SOUND_COLLECT);
  Shared.animateLoc(player, Shared.LOC.VESSEL, "machinery_alchemy01_vessel01_emptying01");
  setSlots(player, [EMPTY_SLOT, EMPTY_SLOT, EMPTY_SLOT]);
  Shared.later(1, () => settleVessel(player));
  for (const reagent of Shared.REAGENTS) {
    const varbit = Shared.VARBIT.AVAILABLE[reagent];
    for (let letter = 0; letter < entry.paste[reagent]; letter++) {
      Shared.set(player, varbit, Shared.get(player, varbit) - Shared.PASTE_PER_LETTER);
    }
  }
  inventory.adds(entry.unfinished, 1);
  inventory.refreshItems();
  player.sendMessage(`You collect some ${Shared.coloured(player, entry.name)} from the mixing vessel.`);
}

function takeFrom({ player }) {
  if (!Shared.permitted(player)) return;
  const entry = mixedPotion(player);
  if (!entry) {
    Shared.statement(player, MESSAGE.EMPTY);
    return;
  }
  if (Shared.herbloreLevel(player) < entry.level) {
    Shared.statement(player, MESSAGE.LEVEL(entry.level));
    return;
  }
  const missing = shortfall(player, entry);
  if (missing.length) {
    Shared.statement(player, [MESSAGE.MISSING, ...missing].join("<br>"));
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 1);
    missingBox.add(player);
    return;
  }
  if (player.getInventory().getFreeSlots() < 1) {
    player.sendMessage(MESSAGE.NO_SPACE);
    return;
  }
  Shared.animate(player, "human_pickuptable_walkmerge");
  const tile = player.getLocation().clone();
  Shared.later(1, () => collect(player, entry, tile));
}

/** The mixers as the player enters: empty ones settle on their clear loop. */
function showMixers(player) {
  slots(player).forEach((value, slot) => {
    if (value === 0) Shared.animateLoc(player, Shared.LOC.MIXER[slot], "machinery_alchemy01_mixer_clear_idle01");
  });
}

function tick(player, now) {
  const due = Shared.field(player, LEVER_IDLE_FIELD);
  if (due === null || now < due) return;
  Shared.setField(player, LEVER_IDLE_FIELD, null);
  for (const lever of Object.values(Shared.LOC.LEVER)) {
    Shared.animateLoc(player, lever, `machinery_alchemy01_${lever.anim}_idle01`);
  }
}

/**
 * The vessel shows eleven names (one per potion), so it is matched by its multiloc's id; its
 * one option is Take-from (op1).
 */
function vessel(event) {
  if (event.handled || event.objectId !== Shared.OBJECT.VESSEL_MULTI || event.clickType !== 1) return;
  event.handled = true;
  takeFrom(event);
}

function boxClosed({ player }) {
  if (!player || !missingBox.delete(player)) return;
  player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
}

module.exports = function attachMixer(api) {
  api.onObjectInteraction(Shared.OBJECT.MOX_LEVER, { Operate: pullMox });
  api.onObjectInteraction(Shared.OBJECT.AGA_LEVER, { Operate: pullAga });
  api.onObjectInteraction(Shared.OBJECT.LYE_LEVER, { Operate: pullLye });
  api.onObjectInteraction(vessel);
  api.onCustomEvent("interface:closed", boxClosed);
};

Object.assign(module.exports, { showMixers, settleVessel, tick, slots, counts });
