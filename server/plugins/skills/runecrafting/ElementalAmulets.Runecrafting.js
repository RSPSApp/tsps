"use strict";

/**
 * Elemental amulets (Wiki: Amulet of air, water, earth, fire, Elemental amulet).
 *
 * Using an element's gem on its own elemental altar with an amulet of magic and 100 of that
 * element's runes makes that element's amulet: air 18 Runecraft and 50 XP, water 19 and 75,
 * earth 20 and 100, fire 21 and 125. Using any of the four amulets on any elemental altar
 * combines them into the elemental amulet for 30 Runecraft and 175 XP, spending all four
 * amulets and 500 of each elemental rune. The altar plays the rune-crafting animation, graphic
 * and sound.
 *
 * The Wiki recipes give the levels, XP and materials. It has no transcript for a refused use,
 * so the two refusal lines below are ours.
 */

/** One recipe per elemental altar, by its ObjectIdentifiers name and the item names it uses. */
const RECIPES = [
  { altar: "ALTAR_33", gem: "AIR_DIAMOND", rune: "AIR_RUNE", amulet: "AMULET_OF_AIR", level: 18, xp: 50, element: "air" },
  { altar: "ALTAR_35", gem: "WATER_SAPPHIRE", rune: "WATER_RUNE", amulet: "AMULET_OF_WATER", level: 19, xp: 75, element: "water" },
  { altar: "ALTAR_36", gem: "EARTH_EMERALD", rune: "EARTH_RUNE", amulet: "AMULET_OF_EARTH", level: 20, xp: 100, element: "earth" },
  { altar: "ALTAR_37", gem: "FIRE_RUBY", rune: "FIRE_RUNE", amulet: "AMULET_OF_FIRE", level: 21, xp: 125, element: "fire" },
];

const ELEMENTAL_LEVEL = 30;
const ELEMENTAL_XP = 175;
const ELEMENTAL_RUNES = ["AIR_RUNE", "WATER_RUNE", "EARTH_RUNE", "FIRE_RUNE"];
const ELEMENTAL_RUNE_AMOUNT = 500;
const AMULET_OF_MAGIC_AMOUNT = 1;
const ELEMENT_RUNE_AMOUNT = 100;

let core, byAltar, byGem, amuletIds, elementalRunes, amuletOfMagic, elementalAmulet;
let craftGraphic, craftAnimation;

function init() {
  const I = core.ItemIdentifiers, O = core.ObjectIdentifiers;
  byAltar = new Map();
  byGem = new Map();
  for (const recipe of RECIPES) {
    const built = {
      ...recipe,
      altarId: O[recipe.altar],
      gemId: I[recipe.gem],
      runeId: I[recipe.rune],
      amuletId: I[recipe.amulet],
    };
    byAltar.set(built.altarId, built);
    byGem.set(built.gemId, built);
  }
  amuletIds = RECIPES.map((recipe) => I[recipe.amulet]);
  elementalRunes = ELEMENTAL_RUNES.map((name) => I[name]);
  amuletOfMagic = I.AMULET_OF_MAGIC;
  elementalAmulet = I.ELEMENTAL_AMULET;
  craftGraphic = new core.Graphic(186, 0, 92);
  craftAnimation = new core.Animation(791);
}

function craftEffect(player) {
  player.performGraphic(craftGraphic);
  player.performAnimation(craftAnimation);
  core.Sounds.sendSound(player, core.Sound.CRAFT_RUNES);
}

function craftAmulet(event, recipe) {
  const { player } = event;
  const inventory = player.getInventory();
  if (player.getSkillManager().getCurrentLevel(core.Skill.RUNECRAFTING) < recipe.level) {
    player.sendMessage(`You need a Runecrafting level of at least ${recipe.level} to craft this.`);
    return;
  }
  if (!inventory.contains(amuletOfMagic) || inventory.getAmount(recipe.runeId) < ELEMENT_RUNE_AMOUNT) {
    player.sendMessage(`You need an amulet of magic and ${ELEMENT_RUNE_AMOUNT} ${recipe.element} runes to craft this.`);
    return;
  }
  inventory.deleteNumber(recipe.gemId, 1);
  inventory.deleteNumber(amuletOfMagic, AMULET_OF_MAGIC_AMOUNT);
  inventory.deleteNumber(recipe.runeId, ELEMENT_RUNE_AMOUNT);
  inventory.addItem(new core.Item(recipe.amuletId, 1));
  craftEffect(player);
  player.getSkillManager().addExperiences(core.Skill.RUNECRAFTING, recipe.xp);
}

function combineAmulets(event) {
  const { player } = event;
  const inventory = player.getInventory();
  if (player.getSkillManager().getCurrentLevel(core.Skill.RUNECRAFTING) < ELEMENTAL_LEVEL) {
    player.sendMessage(`You need a Runecrafting level of at least ${ELEMENTAL_LEVEL} to craft this.`);
    return;
  }
  if (!amuletIds.every((id) => inventory.contains(id))
    || !elementalRunes.every((id) => inventory.getAmount(id) >= ELEMENTAL_RUNE_AMOUNT)) {
    player.sendMessage(`You need all four elemental amulets and ${ELEMENTAL_RUNE_AMOUNT} of each elemental rune to craft this.`);
    return;
  }
  for (const id of amuletIds) inventory.deleteNumber(id, 1);
  for (const id of elementalRunes) inventory.deleteNumber(id, ELEMENTAL_RUNE_AMOUNT);
  inventory.addItem(new core.Item(elementalAmulet, 1));
  craftEffect(player);
  player.getSkillManager().addExperiences(core.Skill.RUNECRAFTING, ELEMENTAL_XP);
}

function onItemOnObject(event) {
  const altar = byAltar.get(event.objectId);
  if (!altar) return;
  const recipe = byGem.get(event.itemId);
  const isAmulet = amuletIds.includes(event.itemId);
  // A gem only works on its own element's altar; any of the four amulets works on any of them.
  if (!recipe && !isAmulet) return;
  if (recipe && recipe.altarId !== event.objectId) return;
  event.handled = true;
  if (!core.WorldDefinition.isMembersWorld()) {
    require("../../modes/FreeToPlay.plugin").refuseItem(event.player);
    return;
  }
  if (isAmulet) combineAmulets(event);
  else craftAmulet(event, recipe);
}

function attach(pluginApi) {
  core = pluginApi.core;
  init();
  pluginApi.onItemOnObject(onItemOnObject, { noted: false });
}

module.exports = { attach, RECIPES, ELEMENTAL_LEVEL, ELEMENTAL_XP };
