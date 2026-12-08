/**
 * Smithing: smelting at furnaces and smithing at anvils. The units live in smithing/:
 * Data (cache products + data/smithing.json), Sessions (the make-X loops), Smelting, Anvil,
 * Cannonballs, Gear (ring of forging, Varrock armour), Godswords, DragonShields (dragon and
 * visage shields, the dragon forge), Spears (the barbarian anvil), CalcifiedDeposit,
 * Superheat and QuestFurnaces (furnaces a quest opens).
 * docs/smithing.md has the sources.
 */
const Core = require("./smithing/Core.Smithing");
const Data = require("./smithing/Data.Smithing");
const Sessions = require("./smithing/Sessions.Smithing");
const Smelting = require("./smithing/Smelting.Smithing");
const Anvil = require("./smithing/Anvil.Smithing");
const Cannonballs = require("./smithing/Cannonballs.Smithing");
const Gear = require("./smithing/Gear.Smithing");
const Repairs = require("./smithing/Repairs.Smithing");
const Godswords = require("./smithing/Godswords.Smithing");
const DragonShields = require("./smithing/DragonShields.Smithing");
const Spears = require("./smithing/Spears.Smithing");
const CalcifiedDeposit = require("./smithing/CalcifiedDeposit.Smithing");
const Superheat = require("./smithing/Superheat.Smithing");
const QuestFurnaces = require("./smithing/QuestFurnaces.Smithing");

const FURNACE_NAMES = new Set([...Smelting.FURNACE_NAMES, "Lovakite furnace"]);

function useItemOnObject(event) {
  const name = (event.definition ?? event.object.getDefinition()).getName();
  if (FURNACE_NAMES.has(name)) Cannonballs.useOnFurnace(event) || Smelting.useOnFurnace(event);
  else if (name === "Rusted anvil") Anvil.useOnAnvil(event);
  else if (Anvil.ANVIL_NAMES.includes(name)) {
    Repairs.useOnAnvil(event) || CalcifiedDeposit.useOnAnvil(event) || Godswords.useOnAnvil(event) || DragonShields.useOnAnvil(event) || Anvil.useOnAnvil(event);
  }
  else if (event.objectId === Core.CacheDefinitions.getLocId(DragonShields.SHIELD_MACHINE)) DragonShields.useOnShieldMachine(event);
}

function disconnect({ player }) {
  Sessions.stop(player, false);
  Anvil.forget(player);
}

/** An inventory action or an attack (auto-retaliate too) replaces the smelting or smithing. */
function interrupt({ player }) {
  Sessions.stop(player);
}

function startBotSmelting(player, recipe, amount) {
  return Smelting.startSmelting(player, recipe, amount);
}

// What furnaces smelt and anvils make, for a plugin that lists or plans smithing
// (smithing:describe). An anvil product is picked by its component on `interfaceId`.
function describeSmithing(event) {
  event.source = {
    interfaceId: Data.smithingInterface(), furnaceNames: [...FURNACE_NAMES], anvilNames: [...Anvil.ANVIL_NAMES],
    smelting: Data.SMELTING_RECIPES.filter((recipe) => !recipe.notInMenu).map((recipe) => ({
      name: recipe.name, barId: recipe.barId, level: recipe.level, xp: recipe.xp, crafting: !!recipe.skill, quest: recipe.quest ?? null,
      ingredients: recipe.ingredients.map(([id, amount]) => ({ id, amount })),
    })),
    anvil: Data.anvilBars().map((barId) => ({
      barId,
      products: Data.productsFor(barId).map((product) => ({
        component: product.component, itemId: product.itemId, label: product.label, level: product.level, bars: product.bars,
        amount: product.amount, xp: product.xp, quest: product.quest ?? null,
      })),
    })),
  };
}

module.exports = {
  name: "Smithing",
  description: "Smelting at furnaces and smithing at anvils, plus cannonballs, godswords, dragon and visage shields, barbarian spears, Varrock armour and Superheat Item.",
  SMELTING_RECIPES: Data.SMELTING_RECIPES,
  FURNACE_OBJECT_IDS: Smelting.FURNACE_OBJECT_IDS,
  SMITHING_BAR_TYPE_BY_ITEM_ID: Data.BAR_TYPE_BY_BAR,
  SMELTING_SKILLMULTI_OP_FLAGS: Smelting.SMELTING_SKILLMULTI_OP_FLAGS,
  quantityForSmeltAction: Smelting.quantityForSmeltAction,
  hasIngredients: Smelting.hasIngredients,
  consumeIngredients: Smelting.consumeIngredients,
  smeltingXp: Smelting.smeltingXp,
  resolveCatalyst: Smelting.resolveCatalyst,
  /** Fills SMELTING_RECIPES for a plugin that needs them before Smithing registers. */
  loadData: Data.load,
  startBotSmelting,
  isSmeltingActive: Smelting.isSmeltingActive,
  register(api) {
    Core.init(api);
    api.onPlayerDisconnect(disconnect);
    api.onCustomEvent("player:interaction-cleared", interrupt);
    api.onCustomEvent("level-up:popup-opened", Sessions.pause);
    api.onCustomEvent("smithing:describe", describeSmithing);
    api.onItemOnObject(useItemOnObject, { noted: false });
    QuestFurnaces(api);
    Sessions(api);
    Smelting(api);
    Anvil(api);
    Cannonballs(api);
    Gear(api);
    Repairs(api);
    Godswords(api);
    DragonShields(api);
    Spears(api);
    Superheat(api);
  },
};
