"use strict";

/**
 * The Moon Clan and the Seal of Passage. On Lunar Isle a clan member deals only with a player who carries or wears the
 * seal, or has done the elite Fremennik Diary (Wiki: Seal of Passage, Lunar Isle). Anyone else is asked what they are
 * doing there and sent back to Rellekka.
 *
 * rsprox 227/01754 t4022-t4025 (Baba Yaga's Trade) and 227/910352 t4216-t4219 (the Oneiromancer's Talk-to): the first two
 * lines and their chat animations. Both players walk off there, so the rest is the Wiki's (Transcript:Selene, the same
 * words as Transcript:Bouquet Mac Hyacinth). In 227/910352 the Oneiromancer still hands out her clue's challenge and
 * takes its answer, so clue talks go first: this file loads after the Treasure Trails.
 *
 * The Wiki's Rellekka page puts the landing in "the Rellekka marketplace"; the exact tile, where the Fremennik sea boots
 * land, is ours. So is that the ship's crew, 'Birds-Eye' Jack, the port master, Cyrisus and Bob don't ask.
 */
const { startTranscript } = require("../quests/QuestRuntime");

const PAGE = "Selene";
const VARIANT = "standard-dialogue-without-the-seal-of-passage";
const SENT_BACK_STEP = "1toZah"; // "The player is teleported to Rellekka."
const RELLEKKA_MARKETPLACE = [2645, 3672, 0];
/** The recorded faces of "Hi, I..." (chatneu1) and "What are you doing here, Fremennik?!" (chatang1). */
const FACES = [588, 614];
/** The clan member can wander a tile or two during the talk. */
const STILL_WITH_THEM = 3;
/** The island, and the inside of Baba Yaga's house: west, south, east, north. */
const PLACES = [[2050, 3840, 2175, 3965], [2440, 4635, 2465, 4660]];

let api = null;
let clan = new Set();

const onIsle = (location) => PLACES.some(([west, south, east, north]) => location.getX() >= west && location.getX() <= east
  && location.getY() >= south && location.getY() <= north);

function welcome(player) {
  const seal = api.core.ItemIdentifiers.SEAL_OF_PASSAGE;
  if (player.getInventory().contains(seal) || player.getEquipment().contains(seal)) return true;
  const diary = { player, diary: "fremennik", tier: "elite", complete: false };
  api.emitCustomEvent("diary:is-complete", diary);
  return diary.complete === true;
}

function challenge(event) {
  const { player, npc, npcId } = event;
  if (!clan.has(npcId) || !onIsle(player.getLocation()) || welcome(player)) return;
  event.handled = true;
  startTranscript(api, player, npcId, PAGE, VARIANT,
    (steps) => steps.map((step, i) => (FACES[i] === undefined ? step : { ...step, expression: FACES[i] })), npc);
}

function sendBack(event) {
  if (event.stepId !== SENT_BACK_STEP) return;
  event.handled = true;
  const { player, npc } = event;
  // Whatever holds them (a stun, a scene) keeps them here too.
  const marketplace = new api.core.Location(...RELLEKKA_MARKETPLACE);
  if (player.busy() || !player.getMovementQueue().getMobilityIgnoringFreeze().canMove() || !npc
    || !player.getLocation().isWithinDistance(npc.getLocation(), STILL_WITH_THEM) || !api.core.TeleportHandler.destinationAllowed(player, marketplace)) {
    event.end = true;
    return;
  }
  player.moveTo(marketplace);
}

module.exports = {
  name: "MoonClanSeal",
  description: "Lunar Isle's Moon Clan sends a player without a Seal of Passage back to Rellekka instead of talking, trading or banking.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    const { NpcIdentifiers: N } = api.core;
    clan = new Set([N.ONEIROMANCER, N.BABA_YAGA, N.PAULINE_POLARIS, N.METEORA, N.MELANA_MOONLANDER, N.SELENE,
      N.RIMAE_SIRSALIS, N.SIRSAL_BANKER, N.BOUQUET_MAC_HYACINTH]);
    api.onBeforeNpcInteraction(challenge);
    api.onCustomEvent("npc-dialogue:action", sendBack);
  },
};
