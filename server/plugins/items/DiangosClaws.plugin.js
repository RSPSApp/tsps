"use strict";

// Diango's claws (https://oldschool.runescape.wiki/w/Diango's_claws, rev 15429926): Emote slashes four times
// with the real Dragon claws' sounds, and not in the Wilderness, which covers the dangerous parts of a PvP world.
// Ours: no recording has the emote. Its animation is the cache's own dragon_claws, which puts the claws in the
// player's hands by itself; the sounds keep their special attack's timing; the refusal is the emote tab's line.
const EMOTE_ANIMATION = 5283;

let api;

function emote({ player }) {
  const { Animation, Sound, Sounds, Wilderness } = api.core;
  if (player.getCombat().isAnimationStalled()) return true;
  if (player.busy() || api.getCombatFactory().inCombat(player) || Wilderness.isIn(player)) {
    player.sendMessage("You cannot do this right now.");
    return true;
  }
  player.getSkillManager().stopSkillable();
  player.getMovementQueue().reset();
  player.setFollowing(null);
  player.performAnimation(new Animation(EMOTE_ANIMATION));
  for (const swing of [1, 2, 3, 4]) Sounds.playAreaSoundAt(player, Sound[`DRAGON_CLAWS_SPECIAL_${swing}`]);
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
