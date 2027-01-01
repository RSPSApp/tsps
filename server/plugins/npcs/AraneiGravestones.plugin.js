"use strict";
/**
 * The Aranei scout by the portal in Castle Drakan's courtyard on Vampyrium, who moves a player's grave to them for a vial
 * of blood, 150 stymphike feathers or 50,000 coins (Wiki: Aranei scout, Vial of blood; docs/aranei-scouts.md). He is
 * spawned as the multi-NPC 15748, which varbit vampyrium_gravestone_aranei_met shows as 15749 (Talk-to) before the first
 * talk and as 15750 (Retrieve-gravestone and Give-feathers too) after it.
 *
 * The words are the Wiki's transcript. The one recording of him, rsprox.net 4269 (rev 239, ticks 125-149), has his first two
 * lines. Give-feathers belongs to the venators and does nothing here.
 */
const { loadTranscripts, startTranscript } = require("../quests/QuestRuntime");
const { stillTalking } = require("./StillTalking");

const PAGE = "Aranei scout";
const SCOUTS = [15749, 15750];
const RETRIEVE_CLICK = 3;
const MET_VARBIT = "vampyrium_gravestone_aranei_met"; // 15448
const MET = "aranei-scout:met-gravestones";
const TALK = "talking-to-the-scout-in-vampyrium-s-castle-drakan-";
const FIRST_TALK = `${TALK}initial-dialogue`;
const LATER_TALK = `${TALK}subsequent-dialogue`;
const HELLO = "Hello there. What do you do around here?";
const HELLO_HEAD = 588; // rsprox 4269, tick 148
const EXPLAINED = "Thanks, I'll keep that in mind.";
const RETRIEVE = "Could you retrieve my gravestone for me?";
const FETCHED = "The scout collects your gravestone and leaves it nearby.";
const FEATHERS = 150;
const COINS = 50000;

let api = null;

function bindApi(pluginApi) {
  api = pluginApi;
}

function sendState({ player }) {
  player.getPacketSender().sendVarbit(api.core.CacheDefinitions.getVarbitId(MET_VARBIT), player.getAttribute(MET) ? 1 : 0);
}

/** "none", "outside" (Vampyrium) or "inside", for the player's standing grave. */
function graveOf(player) {
  const state = { player, grave: null };
  api.emitCustomEvent("gravestones:state", state);
  if (!state.grave) return "none";
  const { x, y, z } = state.grave.location;
  const realm = { player, area: "vampyrium", location: new api.core.Location(x, y, z), inside: false };
  api.emitCustomEvent("food:area", realm);
  return realm.inside ? "inside" : "outside";
}

/** The items he takes, in the order he names them. Coins are his last choice. */
function itemPayment(player) {
  const { VIAL_OF_BLOOD_2, STYMPHIKE_FEATHER } = api.core.ItemIdentifiers;
  return [[VIAL_OF_BLOOD_2, 1], [STYMPHIKE_FEATHER, FEATHERS]].find(([id, amount]) => player.getInventory().getAmount(id) >= amount) ?? null;
}

/** The coins from the first of Death's Coffer, the inventory and the bank that covers them all; `check` takes nothing. */
function coins(player, check = false) {
  const request = { player, amount: COINS, check };
  api.emitCustomEvent("gravestones:pay-fee", request);
  return request;
}

function canPay(player) {
  return itemPayment(player) != null || coins(player, true).source != null;
}

/** Takes his price; false, and nothing taken, when it can't be paid. */
function pay(player) {
  const items = itemPayment(player);
  if (items) {
    const inventory = player.getInventory();
    inventory.deleteNumber(...items);
    inventory.refreshItems();
    return true;
  }
  const { source, message } = coins(player);
  if (source === "bank") player.sendMessage(message);
  return source != null;
}

const CONDITIONS = new Map([
  ["If the player does not have an active gravestone:", (player) => graveOf(player) === "none"],
  ["If the player has an active gravestone inside Vampyrium, but cannot afford the payment:", (player) => graveOf(player) === "inside" && !canPay(player)],
  ["If the player has an active gravestone inside Vampyrium and can afford the payment:", (player) => graveOf(player) === "inside" && canPay(player)],
  ["If the player has an active gravestone outside of Vampyrium:", (player) => graveOf(player) === "outside"],
]);

function answer({ player, playing, text }) {
  return playing?.page === PAGE ? CONDITIONS.get(text)?.(player) ?? null : null;
}

/** The transcript's steps for the retrieval, without the player's own question: its four conditions. */
function retrieval() {
  const steps = loadTranscripts(api)[PAGE].variants[FIRST_TALK];
  return steps.find((step) => step.type === "choice").options.find((option) => option.text === RETRIEVE).steps.slice(1);
}

/**
 * His "Of course." has been read: he is paid and the grave moves. If it went in the meantime, he says so instead; if the
 * player or he left, nothing happens.
 */
function fetchGrave(event) {
  const { player, playing, text } = event;
  if (event.kind !== "message" || playing?.page !== PAGE || text !== FETCHED) return;
  if (!stillTalking(player, event.npc)) {
    event.end = true;
    return;
  }
  if (graveOf(player) !== "inside" || !pay(player)) {
    event.steps = retrieval();
    return;
  }
  api.emitCustomEvent("gravestones:move", { player, location: player.getLocation() });
  event.box = { statement: true };
}

/** The player's lines of his first talk: the recorded head for the first, and past the last one they know him. */
function firstTalkLine(event) {
  const { player, playing, step } = event;
  if (playing?.page !== PAGE || playing.variant !== FIRST_TALK) return;
  if (step?.player === HELLO) event.expression = HELLO_HEAD;
  if (step?.player === EXPLAINED && !player.getAttribute(MET)) event.after = () => {
    if (!stillTalking(player, event.npc)) return;
    player.setAttribute(MET, true);
    sendState({ player });
  };
}

function talk(event) {
  const { player, npc, npcId, clickType } = event;
  if (!SCOUTS.includes(npcId) || (clickType !== 1 && clickType !== RETRIEVE_CLICK)) return;
  event.handled = true;
  const retrieve = clickType === RETRIEVE_CLICK;
  const variant = retrieve || !player.getAttribute(MET) ? FIRST_TALK : LATER_TALK;
  startTranscript(api, player, npcId, PAGE, variant, retrieve ? retrieval : null, npc);
}

module.exports = {
  name: "AraneiGravestones",
  description: "The Aranei scout by Castle Drakan's portal on Vampyrium brings a player's gravestone to them, for a vial of blood, stymphike feathers or coins.",
  members: true,
  register(pluginApi) {
    bindApi(pluginApi);
    pluginApi.persistAttribute(MET, false);
    pluginApi.onPlayerLogin(sendState);
    pluginApi.onNpcInteraction(talk);
    pluginApi.onNpcDialogueCondition(answer);
    pluginApi.onCustomEvent("npc-dialogue:line", firstTalkLine);
    pluginApi.onCustomEvent("npc-dialogue:action", fetchGrave);
  },
};
