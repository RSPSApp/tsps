/**
 * Gold and silver jewellery at a furnace (Family Crest's 'perfect' ruby ring and necklace through the gold menu), and stringing
 * amulets.
 *
 * Wiki (Crafting#Jewellery): a gold bar used on a furnace with a ring, necklace, amulet or
 * bracelet mould makes the plain gold piece, or the gem-set one when the matching cut gem
 * is carried too. The bar and the gem are used up; the mould is a tool and is kept.
 * Amulets are made unstrung, (u).
 *
 * rsprox captures (recordings 102, 1102, 1105 and 35 more): the furnace's Smelt option opens
 * crafting_gold (446) or silver_crafting (6) instead of the bars menu when the player carries
 * the bar and a mould for it; using the bar on the furnace does the same. silver_crafting opens in
 * the main modal. Choosing an item closes it, plays human_furnace and sound 2725, and makes the
 * first item 2 ticks later, then one every 3 ticks with the animation and sound replayed; no
 * message. The gold menu (446) works the same way; both read the make-quantity from varp 2224
 * (cache scripts 429, 2928 and 3599): All sends its 28 cap, not 0 (which selects X and shows
 * its "?" — script 2929), and each menu remembers the last quantity chosen, or opens on All
 * when none has been chosen (Update: Halloween 2017 & Make-All; honor the per-menu choice
 * until disconnect). The click also stores the button in
 * `crafting_gold_item_lasttype` (gold) or `crafting_silver_item_lasttype` (silver) as its value in
 * enum 4318 or 4319, which the menus' own scripts (crafting_gold_checkgem,
 * silver_crafting_*_draw) read to highlight the last item and give it the space key
 * (recordings 1851, 1102 and more).
 *
 * A ball of wool on an unstrung amulet strings it on the tick after the click, with "You put some
 * string on your amulet." (spam) and no animation (recordings 91, 1105, 1135, 1843, 1854, 1858).
 * With more than one pair held the skillmulti menu asks "How many would you like to string?" up
 * to the number of pairs (recording 4211: jade amulets; rev 243 Haunted Mine run, ticks 2388 and
 * 2418: salve amulets); the first is strung on the tick after the choice and one every 2 ticks
 * after it (ticks 2390-2397). Silver products, levels and moulds are cache script
 * 1596's; XP is the Wiki's (Crafting#Silver jewellery, Crafting#Silver, Silvthrill rod,
 * Demonic sigil, Conductor, Silver bolts (unf)). Recipes are in data/crafting.json.
 */
const Shared = require("./Shared.Crafting");
const { recipeItemFacts, recipeOutput, recipeGranted } = require("../SkillActions");

/** Every loc that works as a furnace (data/furnaces.json): Clay forge, Lava forge ... too. */
const FURNACE_NAMES = new Set(require("../data/furnaces.json").names);
/** human_furnace and the smelting sound, as captured for silver. */
const FURNACE_ANIMATION_ID = 899;
const FURNACE_SOUND = 2725;

const STRING_MENU_TITLE = "How many would you like to string?";
const STRING_INTERVAL_TICKS = 2;
const GOLD_CRAFTING_INTERFACE = 446;
const SILVER_CRAFTING_INTERFACE = 6;
const MAIN_MODAL_TARGET_UID = (161 << 16) | 16;
const MAKE_QUANTITY_VARP = 2224;
/** The highest quantity the menu offers; its All button writes this cap to varp 2224 (script 2930). */
const ALL_QUANTITY = 28;
const JEWELLERY_MENU_ATTRIBUTE = "crafting:jewellery-menu";
/** player -> Map(menu group -> chosen quantity); remembered until disconnect, like the anvil's. */
const SELECTED_QUANTITY = new Map();
/** Each menu's button -> last-item value enum and varbit (cache scripts 429 and silver_crafting_*_draw). */
const LAST_ITEM = {
  [GOLD_CRAFTING_INTERFACE]: { enumId: 4318, varbit: "crafting_gold_item_lasttype" },
  [SILVER_CRAFTING_INTERFACE]: { enumId: 4319, varbit: "crafting_silver_item_lasttype" },
};


let tables = null;

/** Quantity button component -> amount ("x" asks), from a crafting.json `quantities` object. */
function quantities(entries) {
  return new Map(Object.entries(entries).filter(([key]) => key !== "$comment")
    .map(([component, amount]) => [Number(component), amount]));
}

/** The gold, silver, 'perfect' and stringing recipes from crafting.json, with cache ids, built on first use. */
function data() {
  if (tables) return tables;
  const { Animation, Sound } = Shared.getCore();
  const { gold, silver, perfect, strungAmulets } = Shared.DATA;
  return tables = {
    goldGems: gold.gems.map((name) => (name === null ? null : Shared.itemId(name))),
    goldTypes: gold.types.map((type) => ({
      ...type,
      mouldId: Shared.itemId(type.mould),
      products: type.products.map(([item, level, xp]) => [Shared.itemId(item), level, xp]),
    })),
    slayerRing: {
      ...gold.slayerRing,
      mouldId: Shared.itemId(gold.slayerRing.mould),
      products: gold.slayerRing.products.map(([gem, item]) => [Shared.itemId(gem), Shared.itemId(item)]),
    },
    goldQuantities: quantities(gold.quantities),
    silver: new Map(silver.products.map((product) => [product.component, {
      ...product,
      itemId: Shared.itemId(product.item),
      mouldId: Shared.itemId(product.mould),
      extra: (product.extra ?? []).map(Shared.itemId),
      amount: product.amount ?? 1,
    }])),
    silverQuantities: quantities(silver.quantities),
    perfect: perfect.recipes.map((recipe) => ({
      ...recipe, itemId: Shared.itemId(recipe.item), mouldId: Shared.itemId(recipe.mould),
    })),
    strung: new Map(strungAmulets.pairs.map(([unstrung, strung, noun = "amulet", material = "BALL_OF_WOOL", xp = strungAmulets.xp, message = null]) =>
      [`${Shared.itemId(material)}:${Shared.itemId(unstrung)}`,
        { itemId: Shared.itemId(strung), noun, xp, message: message ?? `You put some string on your ${noun}.` }])),
    stringXp: strungAmulets.xp,
    animation: new Animation(FURNACE_ANIMATION_ID),
    sound: new Sound(FURNACE_SOUND, 1, 0, 0),
  };
}

function isFurnace(object) {
  return FURNACE_NAMES.has(object?.getDefinition?.()?.getName?.());
}

/** One furnace product: `bar` plus `extra` used up, `mouldId` kept, `amount` made. */
function hasFurnaceMaterials(player, product) {
  const inventory = player.getInventory();
  return inventory.contains(product.bar) && inventory.contains(product.mouldId) &&
    product.extra.every((id) => inventory.contains(id));
}

function recipeKey(itemId) {
  return `crafting:gold-jewellery:${itemId}`;
}

function collectRecipes({ recipes }) {
  const { goldTypes, goldGems } = data();
  for (const { mouldId, products } of goldTypes) {
    for (const [index, [itemId, level]] of products.entries()) {
      const facts = recipeItemFacts(Shared.getApi(), itemId);
      if (!facts) continue;
      recipes.push({ ...facts, key: recipeKey(itemId), itemId, skill: "crafting", level,
        source: "gold-jewellery", mouldId, gemId: goldGems[index] ?? null, amount: 1 });
    }
  }
}

function craftFurnaceProduct(player, product) {
  const { PluginManager, Item, Inventory } = Shared.getCore();
  if (Shared.craftingLevel(player) < product.level) {
    player.sendMessage(`You need a Crafting level of at least ${product.level} to craft this.`);
    return false;
  }
  if (!hasFurnaceMaterials(player, product) ||
      PluginManager.emitCanUseItem(player, product.itemId, "craft") === false) return false;
  const inventory = player.getInventory();
  const itemId = recipeOutput(Shared.getApi(), player, recipeKey(product.itemId), product.itemId, product.amount);
  const output = new Item(itemId, product.amount);
  // Check the whole batch after the inputs have freed their slots.
  const preview = new Inventory(player).setItems(inventory.getCopiedItems());
  preview.deleted(product.bar, 1, false);
  for (const id of product.extra) preview.deleted(id, 1, false);
  if (preview.getAddableAmount(output) < product.amount) {
    inventory.full();
    return false;
  }
  inventory.deleteNumber(product.bar, 1);
  for (const id of product.extra) inventory.deleteNumber(id, 1);
  inventory.addItem(output);
  recipeGranted(Shared.getApi(), player, recipeKey(product.itemId), product.itemId, itemId, product.amount);
  Shared.addCraftingXp(player, product.xp);
  // `bar`: the bar's name, "Silver bar" (a league's "Craft 20 Silver items using Silver Bars").
  Shared.getApi().emitCustomEvent("crafting:made", { player, itemId: product.itemId, furnace: true, bar: Shared.getCore().ItemDefinition.forId(product.bar)?.getName?.() ?? null });
  Shared.produced(player, itemId, product.amount, product.xp, "jewellery", [[product.bar, 1], ...product.extra.map((id) => [id, 1])]);
  return true;
}

/**
 * The cache's menu (script 2940) only gives a product its Craft option when the player has the
 * level and materials, so this is a guard: refuse before the menu closes or anything animates.
 */
function startFurnaceProduct(player, menu, product, buttonId) {
  if (Shared.craftingLevel(player) < product.level) {
    player.sendMessage(`You need a Crafting level of at least ${product.level} to craft this.`);
    return;
  }
  if (!hasFurnaceMaterials(player, product)) return;
  storeLastItem(player, buttonId);
  player.setAttribute(JEWELLERY_MENU_ATTRIBUTE, null);
  player.setInterfaceId(-1);
  player.getPacketSender().closeSubInterface(MAIN_MODAL_TARGET_UID);
  const { animation, sound } = data();
  Shared.startMaking(player, {
    amount: menu.amount, startTick: 0, firstTick: 2, interval: 3, animation, sound, kind: "jewellery",
    anchor: menu.location, resetAnimation: true,
    has: () => hasFurnaceMaterials(player, product),
    make: () => craftFurnaceProduct(player, product),
  });
}

/** The chosen button as the menu's last item, so it opens highlighted next time. */
function storeLastItem(player, buttonId) {
  const { CacheDefinitions } = Shared.getCore();
  const { enumId, varbit } = LAST_ITEM[buttonId >>> 16];
  const value = CacheDefinitions.getEnumValues(enumId).get(buttonId);
  const varbitId = CacheDefinitions.getVarbitId(varbit);
  if (Number.isInteger(value) && varbitId != null) player.getPacketSender().sendVarbit(varbitId, value);
}

/**
 * The gold bar a gold-menu product is made from. Family Crest's 'perfect' gold bar works as a gold bar (Wiki,
 * 'perfect' gold bar: other jewellery comes out without the prefix): it is used when it opened the menu, or when no
 * plain gold bar is carried. Ours: no recording holds both bars.
 */
function goldBarFor(player, menu) {
  const { ItemIds: I } = Shared.getCore();
  const inventory = player.getInventory();
  if (inventory.contains(I.PERFECT_GOLD_BAR) && (menu?.bar === I.PERFECT_GOLD_BAR || !inventory.contains(I.GOLD_BAR))) {
    return I.PERFECT_GOLD_BAR;
  }
  return I.GOLD_BAR;
}

function goldProduct(player, component, menu) {
  const { ItemIds: I } = Shared.getCore();
  const { goldTypes, goldGems, slayerRing } = data();
  if (component === slayerRing.component) return slayerRingProduct(player, slayerRing, menu);
  const type = goldTypes.find(({ components }) => components.includes(component));
  if (!type) return null;
  const gemIndex = type.components.indexOf(component);
  const [itemId, level, xp] = type.products[gemIndex];
  const gemId = goldGems[gemIndex];
  const bar = goldBarFor(player, menu);
  // From a 'perfect' gold bar the ruby ring and necklace are the 'perfect' pieces (rsprox local recordings 1002252
  // ticks 1561-1574, 1002185 ticks 9330-9342: no message).
  if (bar === I.PERFECT_GOLD_BAR && gemId === I.RUBY) {
    const perfect = data().perfect.find((recipe) => recipe.mouldId === type.mouldId);
    if (perfect) return { itemId: perfect.itemId, level: perfect.level, xp: perfect.xp, bar,
      mouldId: perfect.mouldId, extra: [I.RUBY], amount: 1 };
  }
  return { itemId, level, xp, bar, mouldId: type.mouldId,
    extra: gemId === null ? [] : [gemId], amount: 1 };
}

/** Ours: the Wiki gives no message for trying it without Ring bling. */
const SLAYER_RING_LOCKED = "You need to unlock the ability to craft slayer rings from a Slayer master.";

/** 446:16: the eternal ring when an eternal gem is carried, else the enchanted-gem ring; needs Ring bling. */
function slayerRingProduct(player, slayerRing, menu) {
  const { ItemIds: I, CacheDefinitions } = Shared.getCore();
  const varbit = CacheDefinitions.getVarbitId(slayerRing.unlockVarbit);
  if (varbit == null || player.getPacketSender().getVarbit(varbit) !== 1) {
    player.sendMessage(SLAYER_RING_LOCKED);
    return null;
  }
  const inventory = player.getInventory();
  const [gemId, itemId] = slayerRing.products.find(([gem]) => inventory.contains(gem)) ?? slayerRing.products.at(-1);
  return { itemId, level: slayerRing.level, xp: slayerRing.xp, bar: goldBarFor(player, menu), mouldId: slayerRing.mouldId,
    extra: [gemId], amount: 1 };
}

function silverProduct(component) {
  const product = data().silver.get(component);
  if (!product || (product.members && !Shared.isMembersWorld())) return null;
  return { ...product, bar: Shared.getCore().ItemIds.SILVER_BAR };
}

function selectedQuantity(player, group) {
  return SELECTED_QUANTITY.get(player)?.get(group) ?? ALL_QUANTITY;
}

function rememberQuantity(player, group, amount) {
  let byGroup = SELECTED_QUANTITY.get(player);
  if (!byGroup) SELECTED_QUANTITY.set(player, byGroup = new Map());
  byGroup.set(group, amount);
}

function disconnect({ player }) {
  SELECTED_QUANTITY.delete(player);
}

/** A quantity or product click on the open gold or silver menu. */
function handleJewelleryButton(event) {
  const { player, buttonId } = event;
  const group = buttonId >>> 16;
  if ((group !== GOLD_CRAFTING_INTERFACE && group !== SILVER_CRAFTING_INTERFACE) || player.getInterfaceId() !== group) return;
  const menu = player.getAttribute(JEWELLERY_MENU_ATTRIBUTE);
  if (!menu || player.getLocation().getDistance(menu.location) > 2) return;
  const component = buttonId & 0xffff;
  const amount = (group === GOLD_CRAFTING_INTERFACE ? data().goldQuantities : data().silverQuantities).get(component);
  event.handled = true;
  if (amount === "x") {
    // An entered X amount is varp 2224 = min(value, 28): script 2928 shows a custom value below
    // the bar cap in its extra quantity button, while 0 selects the X button as "?" (script 2929).
    player.setEnteredAmountAction({ execute: (value) => {
      if (!Number.isInteger(value) || value <= 0 || player.getAttribute(JEWELLERY_MENU_ATTRIBUTE) !== menu
          || player.getInterfaceId() !== group) return;
      const next = Math.min(value, ALL_QUANTITY);
      menu.amount = next;
      rememberQuantity(player, group, next);
      player.getPacketSender().sendConfig(MAKE_QUANTITY_VARP, next);
    } });
    player.getPacketSender().sendEnterAmountPrompt("How many would you like to make?");
  } else if (amount !== undefined) {
    menu.amount = amount;
    rememberQuantity(player, group, amount);
    player.getPacketSender().sendConfig(MAKE_QUANTITY_VARP, amount);
  } else {
    const product = group === GOLD_CRAFTING_INTERFACE ? goldProduct(player, component, menu) : silverProduct(component);
    if (product) startFurnaceProduct(player, menu, product, buttonId);
  }
}

/** `bar`: the bar used on the furnace to open it, if any. */
function openFurnaceMenu(player, group, bar = null) {
  Shared.stopCrafting(player);
  const amount = selectedQuantity(player, group);
  // All is stored as its 28 cap; opening shows min(28, bars carried), as live does (recs 1001757,
  // 1002732, 1001630) and the anvil does. The client highlights All when that equals its bar cap.
  // A 'perfect' gold bar has no plain gold bar count: live opens on 1 and makes one per click
  // (recs 1002252 t1561, 1002185 t9330), so never send its 0 to the client (0 selects X).
  const { ItemIds } = Shared.getCore();
  const bars = player.getInventory().getAmount(
    group === GOLD_CRAFTING_INTERFACE ? ItemIds.GOLD_BAR : ItemIds.SILVER_BAR);
  const shown = amount === ALL_QUANTITY ? Math.max(1, Math.min(ALL_QUANTITY, bars)) : amount;
  const menuAmount = amount === ALL_QUANTITY && bars === 0 ? 1 : amount;
  player.setAttribute(JEWELLERY_MENU_ATTRIBUTE, { amount: menuAmount, location: player.getLocation().clone(), bar });
  player.setInterfaceId(group);
  player.getPacketSender().sendConfig(MAKE_QUANTITY_VARP, shown).sendSubInterface(MAIN_MODAL_TARGET_UID, group, 0);
}

/** The jewellery menu a furnace opens for what the player carries: gold first, else silver, else none. */
function furnaceMenuFor(player) {
  const I = Shared.getCore().ItemIds;
  const inventory = player.getInventory();
  const { goldTypes, silver } = data();
  if (inventory.contains(I.GOLD_BAR) && goldTypes.some(({ mouldId }) => inventory.contains(mouldId))) {
    return GOLD_CRAFTING_INTERFACE;
  }
  // A 'perfect' gold bar is a gold bar here, once the 'perfect' ore is all smelted: live's Smelt with a bar and an ore
  // still held smelts the ore (recording 1002252 tick 1531), and opens the menu only after (1573).
  if (inventory.contains(I.PERFECT_GOLD_BAR) && !inventory.contains(I.PERFECT_GOLD_ORE)
    && goldTypes.some(({ mouldId }) => inventory.contains(mouldId))) {
    return GOLD_CRAFTING_INTERFACE;
  }
  if (inventory.contains(I.SILVER_BAR) && [...silver.values()].some(({ mouldId }) => inventory.contains(mouldId))) {
    return SILVER_CRAFTING_INTERFACE;
  }
  return null;
}

/** Smelt on a furnace: the jewellery menu when a bar and its mould are carried, else Smithing's bars menu. */
function smeltAtFurnace(event) {
  const group = furnaceMenuFor(event.player);
  if (group === null) return false;
  openFurnaceMenu(event.player, group);
}

/** A gold or silver bar on a furnace opens the cache's jewellery menu for it. */
function handleBarOnFurnace(event) {
  const { player, object, itemId } = event;
  const I = Shared.getCore().ItemIds;
  if (!isFurnace(object)) return;
  if (itemId === I.GOLD_BAR || itemId === I.PERFECT_GOLD_BAR) {
    event.handled = true;
    openFurnaceMenu(player, GOLD_CRAFTING_INTERFACE, itemId);
  } else if (itemId === I.SILVER_BAR) {
    event.handled = true;
    openFurnaceMenu(player, SILVER_CRAFTING_INTERFACE);
  }
}

/** A selected string material used on unstrung jewellery, in either order. */
function stringAmulet(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const { Item } = Shared.getCore();
  const recipes = data().strung;
  let materialId = usedItemId, unstrungId = usedWithItemId;
  let strung = recipes.get(`${materialId}:${unstrungId}`);
  if (!strung) {
    materialId = usedWithItemId;
    unstrungId = usedItemId;
    strung = recipes.get(`${materialId}:${unstrungId}`);
  }
  if (!strung) return;

  event.handled = true;
  const inventory = player.getInventory();
  const has = () => inventory.contains(materialId) && inventory.contains(unstrungId);
  const make = () => {
    if (!has()) return false;
    inventory.deleteNumber(materialId, 1);
    inventory.deleteNumber(unstrungId, 1);
    inventory.addItem(new Item(strung.itemId, 1));
    Shared.addCraftingXp(player, strung.xp);
    Shared.spam(player, strung.message);
    Shared.produced(player, strung.itemId, 1, strung.xp, "string", [[unstrungId, 1], [materialId, 1]]);
    return true;
  };
  const pairs = Math.min(inventory.getAmount(materialId), inventory.getAmount(unstrungId));
  if (pairs <= 1) {
    Shared.nextTick(player, make);
    return;
  }
  Shared.openMakeMenu(player, {
    title: STRING_MENU_TITLE,
    items: [{ itemId: strung.itemId }],
    maxAmount: pairs,
    choose: (_item, amount) => Shared.startMaking(player, {
      amount, firstTick: 1, interval: STRING_INTERVAL_TICKS, has, make, kind: "string",
    }),
  });
}

module.exports = function attach(api) {
  for (const name of FURNACE_NAMES) api.onObjectInteraction(name, { Smelt: smeltAtFurnace });
  api.onItemOnObject(handleBarOnFurnace, { noted: false });
  api.onInterfaceActionClick(handleJewelleryButton);
  api.onItemOnItem(stringAmulet, { noted: false });
  api.onCustomEvent("skilling:recipe-catalog", collectRecipes);
  api.onPlayerDisconnect(disconnect);
};
