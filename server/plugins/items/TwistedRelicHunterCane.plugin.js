"use strict";

/**
 * Twisted cane (https://oldschool.runescape.wiki/w/Twisted_cane): its worn option "Twisted Relic Emote"
 * (cache param 451) plays the Twisted League relic unlock emote, but only with the full Twisted relic hunter
 * (t3) outfit worn.
 *
 * Live (rsprox_transcripts/229/00688.txt, normal world 367, flags 1): at tick 3438 the cane is worn without the
 * rest of the set, and the worn option (IF_BUTTON2 on wornitems:slot3) only sends the game message below, with no
 * animation. The Twisted emote itself (rsprox_transcripts/230/02843.txt tick 80, normal world 367, flags 1, from the
 * emote tab) plays human_relic_unlock (8524) with league_twisted_relic_unlock_spot (1749) at height 92 and the synth
 * sounds 4215, 4211, 4213 and 4212 at delays 8, 44, 80 and 104; 229/00688 tick 4220 has the Raging echoes cane's worn
 * option play the same animation, height and sounds with its own league's spotanim.
 */

const NOT_WEARING_SET = "You must be wearing the full set of Twisted Relic hunter (T3) to use this emote.";
const SET_NAMES = [
  "twisted_relic_hunter_hat_t3",
  "twisted_relic_hunter_top_t3",
  "twisted_relic_hunter_legs_t3",
  "twisted_relic_hunter_boots_t3",
];
const SEQUENCE = 8524; // human_relic_unlock
const SPOTANIM = "league_twisted_relic_unlock_spot";
/** [synth id, delay] as 230/02843 t80 sends them. */
const SOUNDS = [[4215, 8], [4211, 44], [4213, 80], [4212, 104]];

let core;
let api;

function wearsFullSet(player) {
  const worn = new Set(player.getEquipment().getItems().map((item) => item?.getId?.() ?? -1));
  return SET_NAMES.every((name) => worn.has(core.CacheDefinitions.getObjId(name)));
}

function relicEmote({ player }) {
  // The Emotes tab's gates (Emotes.plugin.js performEmote): a click during a cape emote's stall is ignored, and
  // busy or in combat refuses. The Wiki (Twisted cane): "This emote cannot be performed while in combat."
  if (player.getCombat().isAnimationStalled()) return true;
  if (player.busy() || api.getCombatFactory().inCombat(player)) {
    player.sendMessage("You cannot do this right now.");
    return true;
  }
  if (!wearsFullSet(player)) {
    player.sendMessage(NOT_WEARING_SET);
    return true;
  }
  const { Animation, Graphic, GraphicHeight } = core;
  player.getSkillManager().stopSkillable();
  player.getMovementQueue().reset();
  player.setFollowing(null);
  player.performAnimation(new Animation(SEQUENCE));
  const spotanim = core.CacheDefinitions.getSpotanimId(SPOTANIM);
  if (spotanim !== null && spotanim !== undefined) player.performGraphic(Graphic.atHeight(spotanim, GraphicHeight.SPELL_CAST));
  for (const [id, delay] of SOUNDS) player.getPacketSender().sendSound(id, 1, delay);
  return true;
}

module.exports = {
  name: "TwistedRelicHunterCane",
  description: "The worn Twisted cane's Twisted Relic Emote: refused with the live message unless the full Twisted relic hunter (t3) outfit is worn, and refused in combat.",
  members: true,
  _test: { relicEmote, NOT_WEARING_SET, SOUNDS },
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    api.onItemAction("Twisted cane", { "Twisted Relic Emote": relicEmote });
  },
};
