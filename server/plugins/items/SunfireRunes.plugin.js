"use strict";

/**
 * What sunfire runes do (Wiki: Sunfire rune, https://oldschool.runescape.wiki/w/Sunfire_rune). How a cast comes to spend
 * them is CombinationRunes.plugin.js; how they are made is Sunfire.Runecrafting.js.
 *
 * An offensive fire spell cast with them deals at least 10% of its maximum on a hit. "Whenever you consume one, that spell
 * will gain a 10% minimum hit" (Update: Varlamore: Part One - Overview), so one is enough, and a cast whose runes a weapon
 * saved gains nothing (our reading of "consume": no source has that case). The minimum is a tenth of the maximum before
 * the tome of fire's boost, rounded down (Wiki: Maximum magic hit).
 *
 * 100 of them make a burnt page a searing page (Wiki: Searing page), which gives a tome of fire the same minimum
 * (Combat.ElementalTomes). Ours: one page a use, and no chat line, sound or animation, since we found no recording of it.
 */
const ElementalSpells = require("../combat/elementalspells/Common.ElementalSpells");

const CAST_DATA_KEY = "sunfire-runes:cast";
/** Common.ElementalSpells.element's number for the fire spells. */
const FIRE = 4;
const RUNES_PER_PAGE = 100;

/** Player -> `{ cost, tick }`: the last `magic:spell-cost`, whose items are the cast's runes once its listeners are done. */
const costs = new WeakMap();

function rememberCost(api, cost) {
  if (cost?.player && cost.spell) costs.set(cost.player, { cost, tick: api.core.World.getProcessCycle() });
}

/** `magic:cast-committed` follows its own cost in the same call, so the last one is this cast's. */
function castCommitted(api, { player, spell, context, runesSaved }) {
  const { core } = api;
  const last = costs.get(player);
  costs.delete(player);
  if (runesSaved || last?.cost.spell !== spell || last.tick !== core.World.getProcessCycle()) return;
  if (ElementalSpells.element(player, spell) !== FIRE) return;
  if (last.cost.items.some((item) => item.getId() === core.ItemIdentifiers.SUNFIRE_RUNE)) context.data.set(CAST_DATA_KEY, true);
}

/** `combat:magic-hit-bounds`: `beforeTome` is there when a tome has already raised the maximum. */
function raiseMinimum(request) {
  if (request.context?.data?.get(CAST_DATA_KEY) !== true) return;
  request.minHit = Math.max(request.minHit, Math.floor((request.beforeTome ?? request.maxHit) / 10));
}

/** A preset loadout's copies (Item.isPresetItem) never become a real page. */
const realSlots = (inventory, itemId) => inventory.getItems().flatMap((item, slot) =>
  item && item.getId() === itemId && item.isPresetItem?.() !== true ? [slot] : []);

function makeSearingPage(api, { player }) {
  const { core } = api;
  const { BURNT_PAGE, SEARING_PAGE, SUNFIRE_RUNE } = core.ItemIdentifiers;
  const inventory = player.getInventory();
  const [page] = realSlots(inventory, BURNT_PAGE), [runes] = realSlots(inventory, SUNFIRE_RUNE);
  if (page === undefined || runes === undefined || inventory.getItems()[runes].getAmount() < RUNES_PER_PAGE) {
    player.sendMessage(`You need ${RUNES_PER_PAGE} sunfire runes to make a searing page.`);
    return;
  }
  // Judged with both taken: the last of either stack frees the slot for the page.
  const made = new core.Item(SEARING_PAGE, 1);
  const spend = (from, refresh) => {
    from.deleteAtSlot(page, 1, refresh);
    from.deleteAtSlot(runes, RUNES_PER_PAGE, refresh);
  };
  const preview = new core.Inventory(player).setItems(inventory.getCopiedItems());
  spend(preview, false);
  if (preview.getAddableAmount(made) < 1) {
    inventory.full();
    return;
  }
  spend(inventory, true);
  inventory.addItem(made);
}

module.exports = {
  name: "SunfireRunes",
  description: "Sunfire runes: a minimum hit of 10% on offensive fire spells cast with them, and 100 of them on a burnt page for a searing page.",
  members: true,
  register(api) {
    api.onCustomEvent("magic:spell-cost", rememberCost.bind(null, api));
    api.onCustomEvent("magic:cast-committed", castCommitted.bind(null, api));
    api.onCustomEvent("combat:magic-hit-bounds", raiseMinimum);
    api.onItemOnItem("Sunfire rune", "Burnt page", makeSearingPage.bind(null, api), { noted: false });
  },
};
