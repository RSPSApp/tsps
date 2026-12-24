"use strict";

/**
 * A TzKal slayer helmet shown to TzHaar-Ket-Keh
 * (https://oldschool.runescape.wiki/w/Tzkal_slayer_helmet_(i), /w/Transcript:TzHaar-Ket-Keh): from then on the player has
 * "the slayer helm's accuracy and damage bonus in the Inferno and Fight Caves while the helm is equipped, without needing
 * to be on a TzKal-Zuk or TzTok-Jad Slayer task. No Slayer XP will be gained ... and the boosted pet chance will not
 * apply". So it answers the helmet's own question ("slayer-helmet:off-task"), never "slayer:on-task".
 *
 * Ours, as no recording shows it: he endorses the player as his "Very well" line is continued past, for good; shown a
 * helmet again he says it all again.
 */

const KET_KEH = "TzHaar-Ket-Keh";
const VARIANT = "upon-using-a-tzkal-slayer-helmet-on-him";
const ENDORSING_LINE = /^Very well\. I shall be the one to endorse/;
const ATTR_ENDORSED = "inferno:ket-keh-endorsed";
const TALK_DISTANCE = 5;
const isTzkalHelmet = (item) => /^tzkal slayer helmet/i.test(item?.getDefinition?.()?.getName?.() ?? "");

let api;

function showHelmet(event) {
  if (event.handled || event.definition?.getName?.() !== KET_KEH || !isTzkalHelmet(event.item)) return;
  const request = { player: event.player, npc: event.target, npcId: event.npcId, variant: VARIANT, exact: true, handled: false };
  api.emitCustomEvent("npc-dialogue:start", request);
  event.handled = request.handled;
}

/** Whether the player is still with him: a death or a move other than a walk closes no chatbox. */
function stillWith(player, npc) {
  return player.isRegistered() && player.getHitpoints() > 0 && npc.isRegistered() && npc.getPrivateArea() === player.getPrivateArea()
    && player.getLocation().isWithinDistance(npc.getLocation(), TALK_DISTANCE);
}

function endorse(line) {
  if (line.playing?.variant !== VARIANT || line.playing.page !== KET_KEH || !ENDORSING_LINE.test(line.text)) return;
  const { player, npc } = line;
  line.after = () => {
    if (stillWith(player, npc)) player.setAttribute(ATTR_ENDORSED, true);
  };
}

/** Wiki (Combat Achievements): a tier's rewards are disabled while the player no longer has its points. */
function hasGrandmaster(player) {
  const request = { player, tier: "Grandmaster", claimed: false, currentThresholdMet: false };
  api.emitCustomEvent("combat-achievements:tier", request);
  return request.claimed && request.currentThresholdMet;
}

/** "slayer-helmet:off-task" { player, npc, active }: a creature of the player's own Inferno or Fight Cave run. */
function boostsInRun(query) {
  const { player, npc } = query;
  if (!npc?.__infernoRun && !npc?.__fightCaveRun) return;
  if (npc.getOwner?.() !== player || player.getAttribute(ATTR_ENDORSED) !== true) return;
  if (isTzkalHelmet(player.getEquipment().get(api.core.Equipment.HEAD_SLOT)) && hasGrandmaster(player)) query.active = true;
}

function bind(pluginApi) {
  api = pluginApi;
}

module.exports = function attachSlayerHelmet(pluginApi) {
  bind(pluginApi);
  api.persistAttribute(ATTR_ENDORSED, false);
  api.onItemOnNpc(showHelmet, { noted: false });
  api.onCustomEvent("npc-dialogue:line", endorse);
  api.onCustomEvent("slayer-helmet:off-task", boostsInRun);
};
