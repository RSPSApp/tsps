"use strict";

// Diango's claws (https://oldschool.runescape.wiki/w/Diango's_claws, rev 15429926): Emote slashes four times
// with the real Dragon claws' sounds, in combat too, but not in the Wilderness, which covers the dangerous parts of a
// PvP world. rsprox.net 3200 (revision 232, a normal world): the animation and graphic both start 10 cycles in, only
// the player is sent the sounds, and a click within 3 ticks of the last emote does nothing (played t5491, clicked
// t5492 and t5493, played t5494). Ours: the refusal is the emote tab's line.
const EMOTE_ANIMATION = 5283;
const CLAWS_GRAPHIC = 1171;
const START_DELAY = 10;
const LOCK_TICKS = 3;

let api;
/** Player -> the game tick of their last emote. */
const emotedAt = new WeakMap();

function emote({ player }) {
  const { Animation, Graphic, Sound, Sounds, Wilderness, World } = api.core;
  const now = World.getProcessCycle();
  if (player.getCombat().isAnimationStalled() || now - emotedAt.get(player) < LOCK_TICKS) return true;
  if (player.busy() || Wilderness.isIn(player)) {
    player.sendMessage("You cannot do this right now.");
    return true;
  }
  emotedAt.set(player, now);
  player.getSkillManager().stopSkillable();
  player.getMovementQueue().reset();
  player.setFollowing(null);
  player.performAnimation(new Animation(EMOTE_ANIMATION, START_DELAY));
  player.performGraphic(Graphic.delayed(CLAWS_GRAPHIC, START_DELAY));
  for (const swing of [1, 2, 3, 4]) Sounds.sendSound(player, Sound[`DRAGON_CLAWS_SPECIAL_${swing}`]);
  return true;
}

module.exports = {
  name: "DiangosClaws",
  description: "Diango's claws: the Emote option.",
  register(pluginApi) {
    api = pluginApi;
    api.onItemAction("Diango's claws", { Emote: emote });
  },
};
