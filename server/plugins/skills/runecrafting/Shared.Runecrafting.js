"use strict";

/** What the ways of making runes share: the multipliers, the essence that binds, and taking it from the inventory. */

/**
 * What content multiplies a craft's runes by ("runecrafting:rune-multiplier" { player, runeId, altarId, multiplier },
 * a Deadman charm). 1 with no listener; only a whole number of at least 1 counts.
 */
function craftMultiplier(api, player, runeId, altarId) {
  const request = { player, runeId, altarId, multiplier: 1 };
  api.emitCustomEvent("runecrafting:rune-multiplier", request);
  return Number.isInteger(request.multiplier) && request.multiplier >= 1 ? request.multiplier : 1;
}

/** The runes an essence makes at `level`; `steps` are `[level, runes]`, lowest first. */
function levelMultiplier(level, steps) {
  let amount = 1;
  for (const [requiredLevel, multiplier] of steps) {
    if (level >= requiredLevel) {
      amount = multiplier;
    }
  }
  return amount;
}

/**
 * What content binds in place of pure essence, or with `dark` of Kourend's dark essence fragments
 * ("runecrafting:essence" { player, dark, pure }: push item ids to `pure`, a league relic's soul
 * shards).
 */
function standIns(api, player, dark = false) {
  const request = { player, dark, pure: [] };
  api.emitCustomEvent("runecrafting:essence", request);
  return [...new Set(request.pure.filter((id) => Number.isInteger(id) && id >= 0))];
}

/*
 * What a rune that is made by using an item on an altar takes from the inventory (the combination, aether and sunfire
 * runes). A preset loadout's copies (Item.isPresetItem) are never counted or taken, so they cannot become real runes;
 * the stacks are taken slot by slot for that reason.
 */

/** `[slot, amount]` for every real `id` in the inventory. */
function takeable(inventory, id) {
  return inventory.getItems().flatMap((item, slot) =>
    item && item.getId() === id && item.isPresetItem?.() !== true ? [[slot, item.getAmount()]] : []);
}

const total = (slots) => slots.reduce((sum, [, amount]) => sum + amount, 0);

/** Takes `amount` out of `slots`, in order, from `inventory` (the player's, or a preview of it). */
function takeFrom(inventory, slots, amount, refresh = true) {
  for (const [slot, have] of slots) {
    if (amount <= 0) return;
    const take = Math.min(have, amount);
    inventory.deleteAtSlot(slot, take, refresh);
    amount -= take;
  }
}

/** The item ids taking `amount` out of `slots` spends. */
function spent(inventory, slots, amount) {
  const ids = [];
  for (const [slot, have] of slots) {
    if (amount <= 0) break;
    const id = inventory.getItems()[slot].getId();
    if (!ids.includes(id)) ids.push(id);
    amount -= have;
  }
  return ids;
}

/**
 * `{ slots, daeyalt, stone }`: the essence the next use on `objectId` binds, with `others` in place of pure essence. Wiki
 * (Daeyalt essence): daeyalt binds first, for 1.5 times the experience; pure essence takes a second use, and what binds in
 * place of pure essence goes with it, after it.
 * "runecrafting:minigame-essence" { player, objectId, itemId, stone }: a minigame sets the essence of its own that binds at
 * this altar, before any other and alone, and the item each one that binds gives besides its rune (Guardians of the Rift).
 */
function essence(api, player, objectId, others) {
  const { DAEYALT_ESSENCE, PURE_ESSENCE } = api.core.ItemIdentifiers;
  const inventory = player.getInventory();
  const minigame = { player, objectId, itemId: null, stone: null };
  api.emitCustomEvent("runecrafting:minigame-essence", minigame);
  const own = takeable(inventory, minigame.itemId);
  if (own.length > 0) return { slots: own, daeyalt: false, stone: minigame.stone };
  const daeyalt = takeable(inventory, DAEYALT_ESSENCE);
  if (daeyalt.length > 0) return { slots: daeyalt, daeyalt: true };
  const ids = [PURE_ESSENCE, ...others.filter((id) => id !== PURE_ESSENCE && id !== DAEYALT_ESSENCE)];
  return { slots: ids.flatMap((id) => takeable(inventory, id)), daeyalt: false };
}

module.exports = { craftMultiplier, levelMultiplier, standIns, takeable, total, takeFrom, spent, essence, DAEYALT_XP_SCALE: 1.5 };
