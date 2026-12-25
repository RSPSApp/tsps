/**
 * Smithing: smelting at furnaces and smithing at anvils. The units live in smithing/:
 * Data (cache products + data/smithing.json), Sessions (the make-X loops), Smelting, Anvil,
 * Cannonballs, Gear (ring of forging, Varrock armour), Godswords, DragonShields (dragon and
 * visage shields, the dragon forge), Spears (the barbarian anvil), CalcifiedDeposit,
 * Superheat, QuestFurnaces (furnaces a quest opens), Repairs (broken drops, at an anvil or
 * the Giants' Foundry polishing wheel), Sailing (chainshot and incendiary cannonballs, large keel
 * parts, the dragon forge's nails and keel parts), Granite (granite cannonballs) and AquaniteHopper.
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
const Granite = require("./smithing/Granite.Smithing");
const AquaniteHopper = require("./smithing/AquaniteHopper.Smithing");

const FURNACE_NAMES = new Set([...Smelting.FURNACE_NAMES, "Lovakite furnace"]);

function useItemOnObject(event) {
  const name = (event.definition ?? event.object.getDefinition()).getName();
  if (FURNACE_NAMES.has(name)) Cannonballs.useOnFurnace(event) || Smelting.useOnFurnace(event);
  else if (name === "Rusted anvil") Anvil.useOnAnvil(event);
  else if (Anvil.ANVIL_NAMES.includes(name)) {
    Repairs.useOnAnvil(event) || AquaniteHopper.useOnAnvil(event) || CalcifiedDeposit.useOnAnvil(event) || Godswords.useOnAnvil(event) || DragonShields.useOnAnvil(event) || Anvil.useOnAnvil(event);
  }
  else if (event.objectId === Core.CacheDefinitions.getLocId(DragonShields.SHIELD_MACHINE)) DragonShields.useOnShieldMachine(event);
  // Repairs worked somewhere other than an anvil (Belle's folly at the Giants' Foundry polishing wheel).
  else Repairs.useOnFacility(event);
}

function disconnect({ player }) {
  Sessions.stop(player, false);
  Anvil.forget(player);
}

/** An inventory action or an attack (auto-retaliate too) replaces the smelting or smithing. */
function interrupt({ player }) {
  Sessions.stop(player);
}

module.exports = {
  name: "Smithing",
  config: {
    "Smithing:tickRateMultiplier": require("./SkillActions").tickRateConfig("smelting and smithing"),
  },
  description: "Smelting at furnaces and smithing at anvils, plus cannonballs, Sailing's anvil work and the dragon forge, godswords, dragon and visage shields, the aquanite hopper, barbarian spears, Varrock armour and Superheat Item.",
  SMELTING_RECIPES: Data.SMELTING_RECIPES,
  FURNACE_OBJECT_IDS: Smelting.FURNACE_OBJECT_IDS,
  SMITHING_BAR_TYPE_BY_ITEM_ID: Data.BAR_TYPE_BY_BAR,
  SMELTING_SKILLMULTI_OP_FLAGS: Smelting.SMELTING_SKILLMULTI_OP_FLAGS,
  quantityForSmeltAction: Smelting.quantityForSmeltAction,
  hasIngredients: Smelting.hasIngredients,
  recipeRefusal: Smelting.recipeRefusal,
  consumeIngredients: Smelting.consumeIngredients,
  smeltingXp: Smelting.smeltingXp,
  resolveCatalyst: Smelting.resolveCatalyst,
  /** Fills SMELTING_RECIPES for a plugin that needs them before Smithing registers. */
  loadData: Data.load,
  isSmeltingActive: Smelting.isSmeltingActive,
  register(api) {
    Core.init(api);
    api.onPlayerDisconnect(disconnect);
    api.onCustomEvent("player:interaction-cleared", interrupt);
    api.onCustomEvent("level-up:popup-opened", Sessions.pause);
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
    Granite(api);
    AquaniteHopper(api);
  },
};
