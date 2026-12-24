/**
 * The Return Orb in Lunar Isle's bank (https://oldschool.runescape.wiki/w/Return_Orb rev 15435052, its transcript rev
 * 15163269): with the elite Fremennik Diary's reward claimed it takes the player to Rellekka, on a Lunar teleport. The
 * cache shows the orb (loc 29712 as 30160, on fremennik_diary_elite_complete) from the tier's last task, before the claim.
 *
 * Teleport asks first, unless "Yes, and don't ask again." was chosen. The Wiki gives Ponder as the way that question can
 * be removed, with the one menu for both options.
 *
 * Ours, as there is no recording of the orb:
 * - Ponder always asks, and its plain "Yes." brings the question back to Teleport.
 * - The refusal before the claim.
 * - The exact landing: a free tile around where the Fremennik sea boots land. The Wiki's Rellekka page has the Moon Clan
 *   send a player to "the Rellekka marketplace", and the orb "can be used instead".
 */
const Rewards = require("./Common.DiaryRewards");

const QUESTION = "Would you like to be teleported back to Rellekka?";
const UNCLAIMED = "You need to claim the elite Fremennik Diary's reward to use the orb.";
const DONT_ASK_ATTRIBUTE = "diary-rewards:return-orb-dont-ask";
const RELLEKKA = Rewards.DATA.destinations.rellekka; // the marketplace
/** The Wilderness level above which a teleport is refused; Lunar Isle has none. */
const WILDERNESS_LEVEL = 20;
/** The orb is one tile: the player still stands beside it when they answer. */
const BESIDE = 1;

let api;
let core;

function claimed(player) {
  const request = { player, diary: "fremennik", tier: "elite", claimed: false };
  api.emitCustomEvent("diary:is-reward-claimed", request);
  return request.claimed === true;
}

function toRellekka(player) {
  const { TeleportHandler, TeleportType } = core;
  const tile = Rewards.landingTile(RELLEKKA);
  if (!TeleportHandler.checkReqs(player, tile, WILDERNESS_LEVEL)) return;
  TeleportHandler.confirm(player, tile, () => TeleportHandler.teleport(player, tile, TeleportType.LUNAR, false), WILDERNESS_LEVEL);
}

function ask(player, orb) {
  const answer = (dontAsk) => () => {
    player.getPacketSender().sendInterfaceRemoval();
    if (!player.getLocation().isWithinDistance(orb, BESIDE) || !claimed(player)) return;
    player.setAttribute(DONT_ASK_ATTRIBUTE, dontAsk);
    toRellekka(player);
  };
  api.sendMultiChatboxPrompt(player, QUESTION,
    "Yes.", answer(false),
    "Yes, and don't ask again.", answer(true),
    "No.", () => player.getPacketSender().sendInterfaceRemoval());
}

/** Refuses a player who hasn't claimed the reward; otherwise runs `use`. */
function whenClaimed(use) {
  return ({ player, location: { x, y, z } }) => {
    if (claimed(player)) use(player, new core.Location(x, y, z));
    else player.sendMessage(UNCLAIMED);
    return true;
  };
}

function teleport(player, orb) {
  if (player.getAttribute(DONT_ASK_ATTRIBUTE) === true) toRellekka(player);
  else ask(player, orb);
}

function describeTeleports({ list }) {
  list.push({ path: ["Diary rewards", "Return Orb"], key: "rellekka", name: "Rellekka", tile: [...RELLEKKA.tile] });
}

module.exports = function attachReturnOrb(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  api.persistAttribute(DONT_ASK_ATTRIBUTE, false);
  api.onObjectInteraction("Return Orb", { Teleport: whenClaimed(teleport), Ponder: whenClaimed(ask) });
  api.onCustomEvent("adminpanel:teleport-destinations", describeTeleports);
};
module.exports._test = { DONT_ASK_ATTRIBUTE, UNCLAIMED };
