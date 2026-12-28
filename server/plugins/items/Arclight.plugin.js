/** Wiki Arclight: altar creation, shard charges and per-sword infusion for Emberlight. */
const BankCharges = require('./BankCharges');

const ARC_META = 'arclight';
const MAX_CHARGES = 10000;
let core;
let pluginApi;
/** Hit -> the charge it paid: { sword, infused } (whether it raised the infusion). */
const paidHits = new WeakMap();

function state(item) {
  const saved = item.getMetaValue(ARC_META);
  return {
    charges: Math.max(0, Math.min(MAX_CHARGES, saved?.charges ?? (item.getId() === core.ItemIdentifiers.ARCLIGHT ? 1000 : 0))),
    infusion: Math.max(0, Math.min(MAX_CHARGES, saved?.infusion ?? 0)),
  };
}

function refresh(player) {
  player.getInventory().refreshItems();
  player.getEquipment().refreshItems();
}

/**
 * rsprox 3333: the text goes to the chat as a mesbox line, and a box shows it. The refusal is an
 * OBJECTBOX_DOUBLE (interface 11) with the shard and Darklight; the made box is an OBJECTBOX (interface 193) with Arclight.
 */
function box(player, entry) {
  const { DialogueChainBuilder, EndDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(entry, new EndDialogue(1)));
}

/** Darklight on the Catacombs altar (rsprox 3333 ticks 4099-4105): asks first, then combines in place. */
function enhance(event) {
  const { player, item, objectId } = event, I = core.ItemIdentifiers;
  if (objectId !== core.ObjectIdentifiers.ALTAR_52) return false;
  if (player.getInventory().getAmount(I.ANCIENT_SHARD) < 3) {
    player.sendMessage('You need three ancient shards to enhance Darklight.');
    return;
  }
  pluginApi.sendMultiChatboxPrompt(
    player,
    'Combine Darklight with three ancient shards?',
    'Yes.',
    () => combine(player, item),
    'No.',
    () => {},
  );
}

/** The answer is Yes: checked again, as the shards or the sword may have gone while the question was open. */
function combine(player, item) {
  const I = core.ItemIdentifiers;
  // The very object that was clicked: wielding it meanwhile leaves it detached and still saying Darklight.
  if (!player.getInventory().getItems().includes(item) || item.getId() !== I.DARKLIGHT
      || player.getInventory().getAmount(I.ANCIENT_SHARD) < 3) return;
  player.getInventory().deleteNumber(I.ANCIENT_SHARD, 3);
  item.setId(I.ARCLIGHT).setMetaValue(ARC_META, { charges: 1000, infusion: 0 });
  refresh(player);
  box(player, new core.ItemStatementDialogue(0, I.ARCLIGHT,
    'You combine Darklight with the shards and it seems to glow in your hands creating Arclight. Your Arclight has 1000 charges.'));
}

const SHARD_CHARGES = 333;

/** Wiki, Arclight: an ancient shard gives 333 charges, and three at once 1,000. */
function shardsWorth(shards) {
  return Math.floor(shards / 3) * 1000 + (shards % 3) * SHARD_CHARGES;
}

function charge(event) {
  const I = core.ItemIdentifiers, ids = [event.usedItemId, event.usedWithItemId];
  if (!ids.includes(I.ANCIENT_SHARD)) return;
  if (ids.includes(I.DARKLIGHT)) {
    // Away from the altar (rsprox 3333 tick 3081); on it, the altar's own use asks first.
    event.handled = true;
    box(event.player, new core.DoubleItemStatementDialogue(0, I.ANCIENT_SHARD, I.DARKLIGHT,
      'You require additional power from the catacombs altar to create Arclight.'));
    return;
  }
  const sword = [event.usedItem, event.usedWithItem].find(i => [I.ARCLIGHT, I.ARCLIGHT_INACTIVE_].includes(i.getId()));
  if (!sword) return;
  event.handled = true;
  const current = state(sword), inventory = event.player.getInventory();
  if (current.charges >= MAX_CHARGES) {
    event.player.sendMessage('Your Arclight is already fully charged.');
    return;
  }
  const shards = Math.min(inventory.getAmount(I.ANCIENT_SHARD), BankCharges.fewestLots(MAX_CHARGES - current.charges, SHARD_CHARGES, shardsWorth));
  if (!shards) return;
  inventory.deleteNumber(I.ANCIENT_SHARD, shards);
  current.charges = Math.min(MAX_CHARGES, current.charges + shardsWorth(shards));
  sword.setId(I.ARCLIGHT).setMetaValue(ARC_META, current);
  refresh(event.player);
}

function check({ player, item }) {
  const current = state(item);
  player.sendMessage(`Your Arclight has ${current.charges} charges and ${Math.floor(current.infusion / 100)}% infusion.`);
}

/**
 * "combat:hit-queued": the charge is paid on the attack's tick, as the amulet of blood fury's is recorded to be
 * (docs/blood-fury.md). An emptied sword turns inactive when the hit has landed, so the last one counts in full.
 */
function hitQueued({ player, hit }) {
  if (!hit.isAccurate() || hit.getTotalDamage() <= 0 || hit.getCombatType() !== core.CombatType.MELEE) return;
  if (hit.getCombatMethod() === core.CombatSpecial.getById('arclight')?.getCombatMethod()) return;
  const sword = player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
  if (sword?.getId() !== core.ItemIdentifiers.ARCLIGHT) return;
  // Content may spare the charge (a league fragment): the same question every melee weapon with charges asks.
  // `extra`: charges given back on top (Demonic Pacts' Regenerate above 100%), up to the sword's most.
  const consume = { player, itemId: sword.getId(), skip: false, extra: 0 };
  pluginApi?.emitCustomEvent('combat:melee-charge', consume);
  pluginApi?.emitCustomEvent('combat:consume-charge', consume);
  if (consume.skip) {
    if (consume.extra > 0) {
      const current = state(sword);
      current.charges = Math.min(MAX_CHARGES, current.charges + consume.extra);
      sword.setMetaValue(ARC_META, current);
      refresh(player);
    }
    return;
  }
  const current = state(sword);
  if (current.charges > 0) paidHits.set(hit, { sword, infused: current.infusion < MAX_CHARGES });
  current.charges = Math.max(0, current.charges - 1);
  current.infusion = Math.min(MAX_CHARGES, current.infusion + 1);
  sword.setMetaValue(ARC_META, current);
}

/** Turns an emptied sword inactive. */
function deactivate(player, sword) {
  if (sword?.getId() !== core.ItemIdentifiers.ARCLIGHT || state(sword).charges > 0) return;
  sword.setId(core.ItemIdentifiers.ARCLIGHT_INACTIVE_);
  refresh(player);
  player.sendMessage('Your Arclight has run out of charges. Its infusion is preserved.');
}

/** Every emptied one the player has turns inactive. */
function deactivateCarried(player) {
  for (const item of [...player.getEquipment().getItems(), ...player.getInventory().getItems()]) deactivate(player, item);
}

/** "combat:attack-started": a last hit that never landed (its target died first) has left the sword emptied. */
function attackStarted({ attacker }) {
  if (attacker?.isPlayer?.()) deactivate(attacker.getAsPlayer(), attacker.getAsPlayer().getEquipment().getItems()[core.Equipment.WEAPON_SLOT]);
}

/** The hit has landed. Ours: one that came to nothing (an immunity, an absorption) gets its charge back. */
function hitResolved({ attacker, hit }) {
  const paid = paidHits.get(hit);
  if (!paid) return;
  paidHits.delete(hit);
  const { sword, infused } = paid;
  if (hit.getTotalDamage() > 0) {
    if (state(sword).charges <= 0) deactivateCarried(attacker.getAsPlayer());
    return;
  }
  if (![core.ItemIdentifiers.ARCLIGHT, core.ItemIdentifiers.ARCLIGHT_INACTIVE_].includes(sword.getId())) return;
  const current = state(sword);
  current.charges = Math.min(MAX_CHARGES, current.charges + 1);
  if (infused) current.infusion = Math.max(0, current.infusion - 1);
  sword.setId(core.ItemIdentifiers.ARCLIGHT).setMetaValue(ARC_META, current);
  refresh(attacker.getAsPlayer());
}

const BANK_CHARGES = {
  group: 4339, attribute: 'bank-charges:arclight', max: MAX_CHARGES, step: SHARD_CHARGES, worth: shardsWorth, materials: [['ANCIENT_SHARD', 1]],
  read: (item) => state(item).charges,
  write: (item, charges) => item.setMetaValue(ARC_META, { ...state(item), charges }),
};

function attach(api) {
  core = api.core;
  pluginApi = api;
  api.onItemOnObject('Darklight', 'Altar', enhance, { noted: false });
  api.onItemOnItem(charge, { noted: false });
  api.onItemAction('Arclight', { Check: check });
  api.onItemAction('Arclight (inactive)', { Check: check });
  api.onCustomEvent('combat:attack-started', attackStarted);
  api.onCustomEvent('combat:hit-queued', hitQueued);
  api.onCombatHitResolved(hitResolved);
  BankCharges.register(api, BANK_CHARGES);
}

module.exports = { name: 'Arclight', description: 'Arclight: made at an altar from the Darklight, charged with ancient shards, and infused per sword for extra damage against demons.', members: true, state, register(api) { attach(api); }, _test: { enhance, charge, hitQueued, attackStarted, hitResolved } };
