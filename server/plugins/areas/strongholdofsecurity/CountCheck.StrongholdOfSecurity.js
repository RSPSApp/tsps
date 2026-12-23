/**
 * Count Check's teleport to the Stronghold's entrance (Transcript:Count Check, Count Check).
 *
 * Wiki: main game worlds lost it on 3 November 2026 ("No!"). In an alternate mode such as a league he still offers it,
 * once, to a player who has never entered the Stronghold. Rsprox 234/03275 ticks 361-364 (Grid Master) and 227/910391
 * ticks 4737-4740 (Leagues V): the standard teleport on the click, and three ticks later the arrival on 3081,3421
 * with sos_teleported_by_count set.
 */
const { inGridMaster } = require("../../items/EchoItems");
const Data = require("./Data.StrongholdOfSecurity");

const COUNT_CHECK = 7414;
const OFFER = "If the player hasn't been teleported to Barbarian Village by him before:";
const NO_OFFER = "If the player is on a main game world or has already been teleported by him:";
const TELEPORT_STEP = "4cY9XO";
const ENTRANCE = [3081, 3421, 0];
const TELEPORTED_ATTRIBUTE = "sos.teleported-by-count";
const ENTERED_ATTRIBUTE = "sos.entered";
const TELEPORTED_VARBIT = "sos_teleported_by_count";

let api;

function offers(player) {
  if (player.getAttribute(TELEPORTED_ATTRIBUTE) || player.getAttribute(ENTERED_ATTRIBUTE) || Data.claimed(player).size > 0) return false;
  const query = { player, league: null };
  api.emitCustomEvent("league:profile", query);
  return query.league !== null || inGridMaster(api, player);
}

function condition({ player, npcId, text }) {
  if (npcId !== COUNT_CHECK || (text !== OFFER && text !== NO_OFFER)) return null;
  return offers(player) === (text === OFFER);
}

function teleport(event) {
  if (event.npcId !== COUNT_CHECK || event.stepId !== TELEPORT_STEP) return;
  const { player } = event;
  event.handled = true;
  if (!offers(player) || player.isTeleportingReturn()) return;
  const { TeleportHandler, TeleportType } = api.core;
  TeleportHandler.teleport(player, Data.toLocation(ENTRANCE), TeleportType.NORMAL, false, () => {
    player.setAttribute(TELEPORTED_ATTRIBUTE, true);
    restore({ player });
  });
}

/** The entrance was used: he no longer offers the trip. */
function entered(player) {
  player.setAttribute(ENTERED_ATTRIBUTE, true);
}

function restore({ player }) {
  const id = api.core.CacheDefinitions.getVarbitId(TELEPORTED_VARBIT);
  if (Number.isInteger(id) && player.getAttribute(TELEPORTED_ATTRIBUTE)) player.getPacketSender().sendVarbit(id, 1);
}

function attach(pluginApi) {
  api = pluginApi;
  api.persistAttribute(TELEPORTED_ATTRIBUTE, false);
  api.persistAttribute(ENTERED_ATTRIBUTE, false);
  api.onNpcDialogueCondition(condition);
  api.onCustomEvent("npc-dialogue:action", teleport);
  api.onPlayerLogin(restore);
}

module.exports = { attach, entered };
