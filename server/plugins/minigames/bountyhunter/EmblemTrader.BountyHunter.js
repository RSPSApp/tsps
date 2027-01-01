"use strict";

const Interactions = require("./Interactions.BountyHunter");

/**
 * The Emblem Trader (OSRS Wiki: Emblem Trader and its transcript).
 *
 * Talk-to plays the imported transcript (NpcDialogues); this unit picks the Daimon's Crater
 * version for the crater's trader, answers its conditions, fills in the target band, sets the
 * band (varbit bh_combat_band, read by target matching), and gives the PK skull. Rewards opens
 * the Bounty Hunter Store in the crater (the transcript's "trade for rewards" branch) and refuses
 * outside it; Skull goes straight to the skull branch. Using an esoteric emblem on him sells it
 * for its points. The Revenant Caves' trader's artefact exchange is Artefacts.Revenants.js.
 */

const Points = require("./Points.BountyHunter");
const Emblems = require("./Emblems.BountyHunter");

const BAND_ATTRIBUTE = "bounty-hunter:combat-band";
const VARBIT_COMBAT_BAND = "bh_combat_band"; // 5, 10 or 15 levels
const BANDS = [5, 10, 15];

const CRATER_VARIANT = "standard-dialogue-within-daimon-s-crater";
const RIGHT_CLICK_REWARDS_VARIANT = "standard-dialogue-right-click-rewards";
const TRADE_OPTION = "Let's trade for rewards.";
const SKULL_OPTION = "Can I have a PK skull, please?";
const EXTEND_SKULL_OPTION = "Can you make my PK skull last longer?";
const BAND_LINE = "You may be assigned Targets up to [value] levels stronger than you.";
const SKULL_MESSAGES = new Set(["You are now skulled.", "Your PK skull will now last for the full 20 minutes."]);

const PK_SKULL_SECONDS = 20 * 60;

let core;
let pluginApi;
let TRADER_IDS;
let CRATER_TRADER;

function band(player) {
  const value = Number(player.getAttribute(BAND_ATTRIBUTE));
  return BANDS.includes(value) ? value : BANDS[0];
}

function syncBand({ player }) {
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(VARBIT_COMBAT_BAND), band(player));
}

function fullSkullTicks() {
  return Math.ceil(core.Misc.getTicks(PK_SKULL_SECONDS));
}

/** The steps of the transcript option with this text, searching every nested menu. */
function findOption(steps, text) {
  for (const step of steps ?? []) {
    for (const option of step.options ?? []) {
      if (option.text === text) return option.steps ?? [];
      const nested = findOption(option.steps, text);
      if (nested) return nested;
    }
    const nested = findOption(step.steps, text);
    if (nested) return nested;
  }
  return null;
}

/** Plays one option's branch of the crater transcript, as if the player had picked it. */
function playOption(player, npc, npcId, text) {
  if (!Interactions.free(player)) return;
  const valid = Interactions.answerable(player);
  function follow() {
    Interactions.follow(player, player.getDialogueManager().getOwner());
  }
  const request = {
    player, npc, npcId, variant: CRATER_VARIANT, handled: false, select: (steps) => findOption(steps, text),
    beforeSelect: valid, afterSelect: follow,
  };
  pluginApi.emitCustomEvent("npc-dialogue:start", request);
  if (request.handled) follow();
}

function selectVariant({ npcId }) {
  return npcId === CRATER_TRADER ? CRATER_VARIANT : null;
}

function answerCondition({ player, npcId, text }) {
  if (!TRADER_IDS.includes(npcId)) return null;
  const answers = {
    "If the player is not skulled": !player.isSkulled(),
    "If the player is skulled": player.isSkulled(),
    "If the skull can be extended": player.getSkullTimer() < fullSkullTicks(),
    "If the skull can not be extended": player.getSkullTimer() >= fullSkullTicks(),
    "If the player is not on a Deadman Mode world": true,
    "If the player is on a Deadman Mode world": false,
  };
  const key = String(text).replace(/:\s*$/, "");
  return Object.hasOwn(answers, key) ? answers[key] : null;
}

function bandLine(request) {
  if (!TRADER_IDS.includes(request.npcId) || request.text !== BAND_LINE) return;
  const { player, npc, npcId } = request;
  request.text = BAND_LINE.replace("[value]", band(player));
  // The transcript's own menu cannot show the current band ("[value]"), so this one replaces it.
  request.after = () => Interactions.ask(player, `Current maximum: ${band(player)} levels higher`,
    ...BANDS.flatMap((levels) => [`Set maximum to ${levels} levels higher`, () => setBand(player, npc, npcId, levels)]));
}

function setBand(player, npc, npcId, levels) {
  player.setAttribute(BAND_ATTRIBUTE, levels);
  syncBand({ player });
  playOption(player, npc, npcId, `Set maximum to ${levels} levels higher`);
}

function skull(message) {
  if (!TRADER_IDS.includes(message.npcId) || message.kind !== "message" || !SKULL_MESSAGES.has(message.text)) return;
  const { player } = message;
  player.setSkullType(core.SkullType.WHITE_SKULL);
  player.setSkullTimer(fullSkullTicks());
  player.getUpdateFlag().flag(core.Flag.APPEARANCE);
  message.box = { statement: true };
}

function rewards({ player, npc, npcId }) {
  if (npcId === CRATER_TRADER) {
    playOption(player, npc, npcId, TRADE_OPTION);
  } else {
    pluginApi.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, variant: RIGHT_CLICK_REWARDS_VARIANT, handled: false });
  }
}

function skullOption({ player, npc, npcId }) {
  playOption(player, npc, npcId, player.isSkulled() ? EXTEND_SKULL_OPTION : SKULL_OPTION);
}

// Best guess: the transcript only has the Deadman archaic-emblem sale; this follows its wording.
function sellEmblem(event) {
  const { player, itemId, slot, npcId } = event;
  const tier = Emblems.tierOfItem(itemId);
  if (tier <= 0 || event.definition?.getName?.() !== "Emblem Trader") return;
  event.handled = true;
  const emblem = player.getInventory().get(slot);
  if ((event.item && event.item !== emblem) || emblem?.getId() !== itemId || emblem.getAmount() !== 1) return;
  Interactions.ask(player, "Sell your esoteric emblem?",
    "Yes.", () => completeSale(player, npcId, itemId, tier, emblem),
    "No.", () => {});
}

function completeSale(player, npcId, itemId, tier, emblem) {
  // The offered emblem itself, in whatever slot it has been dragged to.
  const slot = player.getInventory().getItems().indexOf(emblem);
  if (slot < 0 || emblem.getId() !== itemId || emblem.getAmount() !== 1) return;
  const points = Emblems.POINT_VALUES[tier - 1];
  if (Points.getPoints(player) > 2_147_483_647 - points) {
    player.sendMessage("You can't hold that many points."); // Ours: not captured.
    return;
  }
  Emblems.setTier(player, slot, 0);
  Points.addPoints(player, points);
  Interactions.show(player, new core.DialogueChainBuilder()
    .add(new core.ItemStatementDialogue(0, itemId, `The trader awards you ${points} points.`))
    .add(new core.NpcDialogue(1, npcId, "Thank you. My master in the north will be very pleased.")));
}

module.exports = function attachBountyHunterEmblemTrader(api) {
  core = api.core;
  pluginApi = api;
  const Npcs = core.NpcIdentifiers;
  CRATER_TRADER = Npcs.EMBLEM_TRADER_2;
  TRADER_IDS = [Npcs.EMBLEM_TRADER, Npcs.EMBLEM_TRADER_2, Npcs.EMBLEM_TRADER_3];
  api.persistAttribute(BAND_ATTRIBUTE, BANDS[0]);
  api.onPlayerLogin(syncBand);
  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:line", bandLine);
  api.onCustomEvent("npc-dialogue:action", skull);
  api.onNpcInteraction("Emblem Trader", { Rewards: rewards, Skull: skullOption });
  api.onItemOnNpc(sellEmblem);
};
Object.assign(module.exports, { band, findOption, answerCondition });
