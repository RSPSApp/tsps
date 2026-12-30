/**
 * Equipment that needs a quest finished before it can be worn or wielded: rune platebody
 * (Dragon Slayer I), dragon scimitar (Monkey Madness I), dragon longsword (Lost City) and the
 * rest in ./data/quest-equipment.json, from the OSRS Wiki. Some items need less than a whole
 * quest, or something else: hastae (Barbarian Training's Smithing part), the crystal halberd (a diary tier).
 *
 * The refusal is live OSRS's two lines (rsprox captures 3276 and 1768): "You have not earned
 * the right to wear this yet." ("wield" for an item whose option is Wield), then "You need to
 * complete the <quest> quest first."
 *
 * `alsoNeeds` is a custom event `{ player, complete }` asked once the quest is done, for an item that
 * needs something after it (the heavy ballista: Duke's combat training).
 * Account setup can grant that unlock through the matching `<alsoNeeds>-setup` event after quest completion.
 *
 * An entry with `needs` has no `quest`. It asks the custom event `needs.event`, sent with `needs.request`
 * and the player, and reads the reply's `needs.answer` field: true, or at least `needs.atLeast`.
 * Without a `message` it refuses with the first line only: no recording or Wiki page has the second for
 * anything but a whole quest.
 *
 * "quest:equipment-waived" { player, itemId, waived } waives either kind for whoever hands the item out: a game
 * mode without its training (the leagues' finished dragon hunter lance), a PvP Arena duel's load-out.
 *
 * Only putting an item on is checked. Someone already wearing one keeps it, and can take it off.
 *
 * world.json pluginConfig `"quests:equipment-requirements": false` disables the check;
 * it defaults to true when the Quests plugin is active, independently of PvP mode.
 *
 * Not gated: disabled or missing quests, so the item never becomes unwearable.
 */
const DATA = require("./data/quest-equipment.json");
const EQUIPMENT_REQUIREMENTS_CONFIG = "quests:equipment-requirements";

let pluginApi;
/** Item id -> { quest, message, alsoNeeds } or { needs } once built from the data file. */
let requirementByItem = null;

function requirements() {
  if (requirementByItem) return requirementByItem;
  const { ItemIdentifiers } = pluginApi.core;
  requirementByItem = new Map();
  for (const entry of [...DATA.quests, ...DATA.partial]) {
    for (const name of entry.items) {
      const id = ItemIdentifiers[name];
      if (typeof id !== "number") throw new Error(`quest-equipment.json: unknown item ${name}`);
      requirementByItem.set(id, entry);
    }
  }
  return requirementByItem;
}

/** True when the quest is done, or when this server has no such quest to do. */
function questComplete(player, quest) {
  const request = { player, name: quest, complete: null };
  pluginApi.emitCustomEvent("quest:is-complete", request);
  return request.complete !== false;
}

/** True when the entry has no further need, it is met, or nothing on this server answers for it. */
function furtherNeedMet(player, entry) {
  if (!entry.alsoNeeds) return true;
  const request = { player, complete: null };
  pluginApi.emitCustomEvent(entry.alsoNeeds, request);
  return request.complete !== false;
}

/** True when a `needs` entry is met, or nothing on this server answers for it. */
function partialNeedMet(player, { event, request, answer, atLeast }) {
  const asked = { ...request, player, [answer]: null };
  pluginApi.emitCustomEvent(event, asked);
  const reply = asked[answer];
  if (reply === null || reply === undefined) return true;
  return atLeast === undefined ? reply !== false : reply >= atLeast;
}

/** Whether a game mode or an arena lets this player use the item without its quest or `needs`. */
function waived(player, itemId) {
  const request = { player, itemId, waived: false };
  pluginApi.emitCustomEvent("quest:equipment-waived", request);
  return request.waived === true;
}

function requirementMet(player, entry) {
  if (entry.needs) return partialNeedMet(player, entry.needs);
  return questComplete(player, entry.quest) && furtherNeedMet(player, entry);
}

function verbFor(itemId) {
  const actions = pluginApi.core.CacheDefinitions.getItem(itemId)?.inventoryActions ?? [];
  return actions.includes("Wield") ? "wield" : "wear";
}

function refusalMessages(itemId, entry) {
  if (entry.message) return [entry.message];
  const refusal = `You have not earned the right to ${verbFor(itemId)} this yet.`;
  return entry.quest ? [refusal, `You need to complete the ${entry.quest} quest first.`] : [refusal];
}

/** quest:can-equip { player, item, allow, messages }: eligibility only, without equip actions. */
function checkEquipment(event) {
  if (pluginApi.getPluginConfig(EQUIPMENT_REQUIREMENTS_CONFIG, true) === false) return;
  const { player, item } = event;
  const itemId = item?.getId?.();
  const entry = requirements().get(itemId);
  if (!entry) return;
  if (requirementMet(player, entry) || waived(player, itemId)) return;
  event.allow = false;
  event.messages = refusalMessages(itemId, entry);
}

// Account setup only. The quest owns the extra unlock, including how it is saved.
function setupEquipment({ player, items }) {
  const entries = new Set(items.map(({ id }) => requirements().get(id)));
  for (const entry of entries) {
    if (entry?.alsoNeeds && questComplete(player, entry.quest) && !furtherNeedMet(player, entry)) {
      pluginApi.emitCustomEvent(`${entry.alsoNeeds}-setup`, { player });
    }
  }
}

function canEquip(event) {
  const request = { player: event.player, item: event.item, allow: true, messages: [] };
  checkEquipment(request);
  if (request.allow) return;
  event.allow = false;
  for (const message of request.messages) event.player.sendMessage(message);
}

module.exports = function attachEquipment(api) {
  pluginApi = api;
  api.onCanEquip(canEquip);
  api.onCustomEvent("quest:setup-equipment", setupEquipment);
  api.onCustomEvent("quest:can-equip", checkEquipment);
};

module.exports._test = { canEquip, requirements };
