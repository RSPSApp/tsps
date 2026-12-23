/**
 * Saradomin's blessed sword (https://oldschool.runescape.wiki/w/Saradomin%27s_blessed_sword?oldid=15186426,
 * https://oldschool.runescape.wiki/w/Saradomin%27s_tear?oldid=15367073).
 *
 * Saradomin's tear on a Saradomin sword makes the full sword (12808) after the Wiki's warning. It has 10,000
 * charges; every attack uses one, as the tentacle's do (the Wiki's "400 minutes of continuous combat" is
 * 10,000 four-tick attacks, so misses count). The first use makes it the partly used sword (12809); at none
 * the sword is consumed and the tear stays in the weapon slot. Revert gives the tear back on the item's destroy
 * prompt (the Wiki infobox's destroy text), and an unprotected death fully degrades it into the tear, which is
 * then lost like any tradeable item.
 *
 * No source gives the Check message, the Revert question, a creation animation or sound: Check says the count plainly, and the
 * combine asks the tentacle's captured question after the Wiki's warning.
 */
const CHARGES_META_KEY = "saradomins-blessed-sword";
const MAX_CHARGES = 10000;
const REVERT_NOTE = "This will destroy your sword immediately. Only Saradomin's Tear will be returned.";
const PRESET_TEXT = "Preset items cannot be used for this.";
const COMBINE_WARNING = "A blessed Saradomin sword is untradeable, with an Attack requirement of 75.<br>"
  + "After 10,000 hits, the sword crumbles to dust, and you get the Tear back.";

let core = null;
let api = null;
let FULL = -1;
let USED = -1;
let TEAR = -1;
let SWORD = -1;
/** Player -> the sword whose last charge their current swing spent. */
const spent = new WeakMap();

function isBlessedSword(item) {
  const id = item?.getId?.();
  return id === FULL || id === USED;
}

/** Preset (and other untradeable or unbankable) copies keep their restrictions, so they never combine. */
function restricted(item) {
  const Item = core.Item;
  return item.isPresetItem?.() === true
    || item.getMetaValue?.(Item.PRESET_META) === true
    || item.getMetaValue?.(Item.UNTRADEABLE_META) === true
    || item.getMetaValue?.(Item.UNBANKABLE_META) === true;
}

function combine({ player, usedItem, usedWithItem, usedItemSlot, usedWithItemSlot }) {
  const tearFirst = usedItem.getId() === TEAR;
  const tear = tearFirst ? usedItem : usedWithItem;
  const sword = tearFirst ? usedWithItem : usedItem;
  const tearSlot = tearFirst ? usedItemSlot : usedWithItemSlot;
  const swordSlot = tearFirst ? usedWithItemSlot : usedItemSlot;
  // The cache also names other variants "Saradomin sword" and "Saradomin's tear".
  if (tear.getId() !== TEAR || sword.getId() !== SWORD) return false;
  if (restricted(tear) || restricted(sword)) {
    player.sendMessage(PRESET_TEXT);
    return true;
  }

  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = core;
  const chain = new DialogueChainBuilder();
  chain.add(new StatementDialogue(0, COMBINE_WARNING));
  chain.add(new ActionDialogue(1, {
    execute: () => api.sendMultiChatboxPrompt(player, "Are you sure you wish to do this?",
      "Yes, bless the sword.", () => {
        const inventory = player.getInventory();
        const items = inventory.getItems();
        if (items[swordSlot] !== sword || items[tearSlot] !== tear || sword.getId() !== SWORD ||
          tear.getId() !== TEAR || sword.getAmount() !== 1 || tear.getAmount() < 1) return;
        inventory.deleteAtSlot(tearSlot, 1, false);
        sword.setId(FULL);
        inventory.refreshItems();
      },
      "No, keep the sword.", () => {}),
  }));
  player.getDialogueManager().startDialogues(chain);
  return true;
}

/** A sword with no saved count (spawned, or from before charges were tracked) is full. */
function charges(item) {
  const saved = Number(item?.getMetaValue?.(CHARGES_META_KEY));
  return Number.isFinite(saved) ? Math.max(0, Math.min(MAX_CHARGES, Math.floor(saved))) : MAX_CHARGES;
}

function check({ player, item }) {
  if (!isBlessedSword(item)) return false;
  player.sendMessage(`Your Saradomin's blessed sword has ${charges(item).toLocaleString("en-US")} charges remaining.`);
  return true;
}

/** Inventory only (the worn sword's single option is Check). DestroyItem rechecks the item and slot on Yes. */
function revert({ player, item, slot, interfaceId }) {
  if (!isBlessedSword(item) || interfaceId === core.Equipment.INVENTORY_INTERFACE_ID) return false;
  const inventory = player.getInventory();
  if (inventory.getItems()[slot] !== item) return false;
  api.emitCustomEvent("destroy-item:confirm", {
    player, item, slot,
    question: "Are you sure you want to revert it?",
    note: REVERT_NOTE,
    confirm: () => {
      if (!isBlessedSword(item)) return;
      toTear(item);
      inventory.refreshItems();
    },
  });
  return true;
}

function toTear(item) {
  item.setId(TEAR);
  item.setMetaValue(CHARGES_META_KEY, undefined);
}

function wieldedSword(player) {
  const weapon = player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
  return isBlessedSword(weapon) ? weapon : null;
}

function refreshWeapon(player) {
  player.getEquipment().refreshItems();
  core.BonusManager.update(player);
  player.getUpdateFlag().flag(core.Flag.APPEARANCE);
  core.WeaponInterfaceManager.assign(player);
}

function useCharge(player, sword) {
  // Content may spare the charge (a league relic): the question every charged weapon asks.
  const consume = { player, itemId: sword.getId(), skip: false, extra: 0 };
  api.emitCustomEvent("combat:melee-charge", consume);
  api.emitCustomEvent("combat:consume-charge", consume);
  if (consume.skip) {
    if (consume.extra > 0) sword.setMetaValue(CHARGES_META_KEY, Math.min(MAX_CHARGES, charges(sword) + consume.extra));
    return;
  }
  const left = Math.max(0, charges(sword) - 1);
  sword.setMetaValue(CHARGES_META_KEY, left);
  if (left === 0) {
    // The swing still uses the sword's style, animation and special; it degrades after.
    spent.set(player, sword);
  } else if (sword.getId() === FULL) {
    sword.setId(USED);
    player.getEquipment().refreshItems();
  }
}

/** The charge goes when the swing is made, from the sword that made it. */
function onAttackStarted({ attacker, method }) {
  if (!attacker?.isPlayer?.() || method?.type?.() !== core.CombatType.MELEE) return;
  const player = attacker.getAsPlayer();
  const sword = wieldedSword(player);
  if (sword) useCharge(player, sword);
}

/** The last charge's swing is over: the sword is consumed, leaving the tear in the weapon slot. */
function onAttackFinished({ attacker }) {
  const player = attacker?.isPlayer?.() ? attacker.getAsPlayer() : null;
  const sword = player ? spent.get(player) : null;
  if (!sword) return;
  spent.delete(player);
  if (isBlessedSword(sword) && charges(sword) === 0) {
    toTear(sword);
    refreshWeapon(player);
  }
}

/** Unprotected, it fully degrades into the tear, which core then loses as the tradeable item it is. */
function onDeathItemDrop(event) {
  if (event.kept || event.shouldDropItems === false || !isBlessedSword(event.item)) return;
  toTear(event.item);
  // Core judged eligibility on the untradeable sword; the tear is a normal loss (a loot key takes it).
  event.dropEligible = event.item.isPlayerTradeable();
}

/** `items:lost-to-pvp-killer` { item, wildernessLevel, lost }: its tear falls. */
function answerLostToPvpKiller(query) {
  if (isBlessedSword(query.item)) query.lost = true;
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  const I = core.ItemIdentifiers;
  FULL = I.SARAS_BLESSED_SWORD_FULL_;
  USED = I.SARADOMINS_BLESSED_SWORD;
  TEAR = I.SARADOMINS_TEAR;
  SWORD = I.SARADOMIN_SWORD;
}

module.exports = {
  name: "SaradominsBlessedSword",
  description: "Saradomin's blessed sword: made from Saradomin's tear and a Saradomin sword, 10,000 charges (one per attack), Check, Revert, and the tear back when it runs out or is lost on death.",
  members: true,
  register(api) {
    api.onServerStartup(attach.bind(null, api));
    api.onItemOnItem("Saradomin's tear", "Saradomin sword", combine, { noted: false });
    api.onItemAction("Sara's blessed sword (full)", { Check: check, Revert: revert });
    api.onItemAction("Saradomin's blessed sword", { Check: check, Revert: revert });
    api.onCustomEvent("combat:attack-started", onAttackStarted);
    api.onCustomEvent("combat:attack-finished", onAttackFinished);
    api.onPlayerDeathItemDrop(onDeathItemDrop);
    api.onCustomEvent("items:lost-to-pvp-killer", answerLostToPvpKiller);
  },
  _test: { attach, combine, check, revert, onAttackStarted, onAttackFinished, onDeathItemDrop, charges, MAX_CHARGES },
};
