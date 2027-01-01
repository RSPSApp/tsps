"use strict";

/**
 * Sq'irk juice: brewing the fruit and handing the glasses to Osman (or Selim).
 *
 * A pestle and mortar used on a sq'irk while the season's fruits and an empty beer glass
 * are in the inventory brews one glass for 5 Cooking XP; each season needs 5/4/3/2 fruit
 * (winter/spring/autumn/summer). Talking to Osman or Selim while carrying a glass gives
 * the Wiki's hand-in - every glass is taken and 350/1,350/2,350/3,000 Thieving XP
 * each is granted - and then the normal conversation runs. Without a glass the handler falls
 * through to the NPC's regular transcript.
 *
 * Wiki quirk the plugin cannot reach: sq'irkjuice has no Drink option in the cache's item
 * definitions, so the documented Thieving boost and run-energy restore are not wired.
 */

const Gardens = require("./Gardens.SorceresssGarden");

const {
  BEER_GLASS_ID,
  COOKING_XP_PER_BREW,
  PESTLE_AND_MORTAR_ID,
  SEASON_ORDER,
  SEASONS,
  seasonForFruit,
} = Gardens;

const SPYMASTER_NAMES = ["Osman", "Selim"];
const HELD_JUICE_CONDITION_ID = "XwQHGY";
/** The same question in Selim's transcript, with its opposite. */
const SELIM_HELD_JUICE_CONDITION_ID = "NHGOO5";
const SELIM_NO_JUICE_CONDITION_ID = "3-Vq49";

const TOO_FEW_FRUIT_LINE = "I think I should wait until I have enough fruit to make a full glass.";

let api;
let core;

function playerName(player) {
  return player.getDisplayName?.() ?? "friend";
}

/** The first juice held, in winter..summer order, or null. */
function heldJuice(player) {
  const inventory = player.getInventory();
  for (const key of SEASON_ORDER) {
    const season = SEASONS[key];
    if (inventory.getAmount(season.juiceId) > 0) return season;
  }
  return null;
}

/** The transcripts use these conditions before their juice hand-in lines. */
function answerCondition({ player, stepId } = {}) {
  if (!player) return null;
  if (stepId === HELD_JUICE_CONDITION_ID || stepId === SELIM_HELD_JUICE_CONDITION_ID) return heldJuice(player) !== null;
  if (stepId === SELIM_NO_JUICE_CONDITION_ID) return heldJuice(player) === null;
  return null;
}

function brew(event) {
  const ids = [event.usedItemId, event.usedWithItemId];
  if (!ids.includes(PESTLE_AND_MORTAR_ID)) return false;
  const season = ids.map(seasonForFruit).find(Boolean);
  if (!season) return false;
  const player = event.player;
  const inventory = player.getInventory();
  if (inventory.getAmount(season.fruitId) < season.fruits) {
    // rsprox captures (rev 227): the player says it, for every season.
    const { DialogueChainBuilder, PlayerDialogue } = core;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
      new PlayerDialogue(0, TOO_FEW_FRUIT_LINE),
    ));
    return true;
  }
  if (!inventory.contains(BEER_GLASS_ID)) {
    player.sendMessage("You need an empty beer glass to collect the juice.");
    return true;
  }
  inventory.delete(season.fruitId, season.fruits);
  inventory.delete(BEER_GLASS_ID, 1);
  inventory.adds(season.juiceId, 1);
  inventory.refreshItems();
  player.getSkillManager().addExperiences(core.Skill.COOKING, COOKING_XP_PER_BREW);
  player.sendMessage(`You squeeze the sq'irks into the beer glass and make ${season.juiceName}.`);
  return true;
}

function handIn(event) {
  const { player, npcId } = event;
  const inventory = player.getInventory();
  // Every glass carried goes at once (the league tasks "Turn in 10 ... in one go"), for one total.
  const handed = SEASON_ORDER.map((key) => SEASONS[key])
    .map((season) => ({ season, amount: inventory.getAmount(season.juiceId) }))
    .filter(({ amount }) => amount > 0);
  const xp = handed.reduce((sum, { season, amount }) => sum + season.handInXp * amount, 0);
  // The juice stays when the experience can't land (::lockxp, a world mode). At the experience cap he still
  // takes it, so a fully trained player can finish a league's "Turn in ... to Osman" tasks.
  const skills = player.getSkillManager();
  const capped = skills.getExperience(core.Skill.THIEVING) >= core.SkillManager.MAX_EXPERIENCE;
  if (!capped && !skills.canGainExperience(core.Skill.THIEVING, xp)) return void player.sendMessage("You cannot gain experience in that skill right now.");
  for (const { season, amount } of handed) inventory.delete(season.juiceId, amount);
  inventory.refreshItems();
  player.getSkillManager().addExperiences(core.Skill.THIEVING, xp);
  // `sorceress-garden:juice-handed-in` { player, season, amount }: glasses of a season given to Osman or Selim.
  for (const { season, amount } of handed) {
    api.emitCustomEvent("sorceress-garden:juice-handed-in", { player, season: season.name, amount });
  }
  player.sendMessage(
    `Osman imparts some Thieving advice to you (${xp} Thieving experience points) `
    + "as a reward for the sq'irk juice."
  );
  const { DialogueChainBuilder, NpcDialogue, PlayerDialogue } = core;
  const builder = new DialogueChainBuilder();
  builder.add(new PlayerDialogue(0, "I have some sq'irk juice for you."));
  builder.add(new NpcDialogue(1, npcId, `Thank you very much ${playerName(player)}. If you get some more sq'irks be sure to come back.`));
  builder.add(new PlayerDialogue(2, "I will. It's been a pleasure doing business with you."));
  player.getDialogueManager().startDialogues(builder);
}

function talkToSpymaster(event) {
  if (!heldJuice(event.player)) return false;
  handIn(event);
  return true;
}

module.exports = function registerJuice(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  for (const key of SEASON_ORDER) {
    api.onItemOnItem("Pestle and mortar", SEASONS[key].fruitName, brew);
  }
  api.onNpcDialogueCondition(answerCondition);
  api.onNpcsInteraction(SPYMASTER_NAMES, { "Talk-to": talkToSpymaster });
};

module.exports._test = {
  setCore(value) {
    core = value;
  },
  SPYMASTER_NAMES,
  HELD_JUICE_CONDITION_ID,
  heldJuice,
  answerCondition,
  brew,
  handIn,
  talkToSpymaster,
  _setApi(value) {
    api = value;
  },
};
