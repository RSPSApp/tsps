"use strict";

/**
 * The elemental plinths turn the desiccated pages (30640) Royal Titans and the Fractured Archive
 * drop into tome pages: Book of Eternal Flame (55990, Arceuus) burnt, Book of Storms (55992, Ruins
 * of Unkah) soaked, Book of Earthen Might (55991, south of Quetzacalli Gorge) soiled. 50 Runecraft,
 * not boostable, and 50 Runecraft XP a page (https://oldschool.runescape.wiki/w/Desiccated_page).
 *
 * Reinvigorate plays the Wiki's scenery transcripts (Transcript:Book of Eternal Flame, Storms,
 * Earthen Might): none held, an item box; one, converted at once; more, "How many Burnt pages would
 * you like to create? (0 - N)" first. All three transcripts ask for "Burnt pages" and ours does too.
 * Not in any rsprox capture. Ours: the Runecraft refusal, the full-inventory refusal, and a desiccated
 * page used on a plinth doing what Reinvigorate does.
 */
const { actionExperience } = require("../../skills/SkillActions");

const LEVEL = 50;
const XP = 50;
const PLINTHS = [
  { loc: 55990, page: "BURNT_PAGE", name: "Burnt" },
  { loc: 55992, page: "SOAKED_PAGE", name: "Soaked" },
  { loc: 55991, page: "SOILED_PAGE", name: "Soiled" },
];

let api;
let core;

function plinthOf(locId) {
  return PLINTHS.find((plinth) => plinth.loc === locId) ?? null;
}

function held(player) {
  return player.getInventory().getAmount(core.ItemIdentifiers.DESICCATED_PAGE);
}

function itemBox(player, text) {
  const { DialogueChainBuilder, ItemStatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new ItemStatementDialogue(0, core.ItemIdentifiers.DESICCATED_PAGE, text)));
}

function convert(player, plinth, wanted) {
  const amount = Math.min(Math.floor(wanted), held(player));
  if (!(amount > 0)) return;
  const inventory = player.getInventory();
  const page = new core.Item(core.ItemIdentifiers[plinth.page], amount);
  // The pages stack, so only a part-used desiccated stack with no page stack yet needs a free slot.
  if (inventory.getAddableAmount(page) < amount && amount < held(player)) {
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  inventory.deleteNumber(core.ItemIdentifiers.DESICCATED_PAGE, amount);
  inventory.adds(page.getId(), amount);
  const xp = actionExperience(api, player, "RUNECRAFTING", page.getId(), XP * amount);
  player.getSkillManager().addExperiences(core.Skill.RUNECRAFTING, xp);
  player.sendMessage(amount === 1
    ? `You reinvigorate 1 Desiccated page into a ${plinth.name} page.`
    : `You reinvigorate ${amount} Desiccated pages into ${amount} ${plinth.name} pages.`);
}

function reinvigorate(player, plinth) {
  const pages = held(player);
  if (pages === 0) {
    itemBox(player, `You need a desiccated page to reinvigorate it into a ${plinth.name.toLowerCase()} page.`);
    return true;
  }
  if (player.getSkillManager().getMaxLevel(core.Skill.RUNECRAFTING) < LEVEL) {
    player.sendMessage(`You need a Runecraft level of at least ${LEVEL} to reinvigorate desiccated pages.`);
    return true;
  }
  if (pages === 1) {
    convert(player, plinth, 1);
    return true;
  }
  player.setEnteredAmountAction({ acceptsZero: true, execute: (count) => convert(player, plinth, Number(count) || 0) });
  player.getPacketSender().sendEnterAmountPrompt(`How many Burnt pages would you like to create? (0 - ${pages})`);
  return true;
}

function onPlinth({ player, object }) {
  const plinth = plinthOf(object?.getId?.());
  return plinth ? reinvigorate(player, plinth) : false;
}

function pageOnPlinth(event) {
  const plinth = plinthOf(event.object?.getId?.() ?? event.objectId);
  return plinth ? reinvigorate(event.player, plinth) : false;
}

function initialize(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

function attach(pluginApi) {
  pluginApi.onObjectClick(PLINTHS.map((plinth) => plinth.loc), 1, onPlinth);
  for (const name of ["Book of Eternal Flame", "Book of Storms", "Book of Earthen Might"]) {
    pluginApi.onItemOnObject("Desiccated page", name, pageOnPlinth, { noted: false });
  }
}

module.exports = { initialize, attach, reinvigorate, convert, PLINTHS };
