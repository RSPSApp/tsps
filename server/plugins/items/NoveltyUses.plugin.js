/**
 * One-off item uses the Wiki records and nothing else handled:
 * - Saradomin's light, Consume: confirmed, then spent for good (Wiki: Saradomin's light). The
 *   darkness it lifts in Zamorak's Fortress is not drawn here, so only the flag is kept.
 * - A gold ring used on the Volcanic Forge is lost ("My Precious!!! NOOOOO!!!", Wiki: Gold ring;
 *   the punching goblin is not spawned).
 * - A herring used on the Grand Tree's doors: "It can't be done." (Wiki: Grand Tree).
 * - Purple sweets used on a ghast are eaten by it (ours: the Wiki gives no line).
 * Each emits "novelty:used" { player, use }.
 */
const LIGHT = 13256;
const LIGHT_ATTRIBUTE = "saradomins-light:consumed";
const GOLD_RING = 1635;
const FORGE_LOC = "wilderness_volcanoforge";
const HERRINGS = [345, 347];
const GRAND_TREE_DOORS = [1967, 1968];
const PURPLE_SWEETS = [4561, 10476];

const ASK = "As you commune with the holy star, you feel the light of Saradomin preparing to fill your mind and "
  + "enlighten your vision. If you submit, it will help you see through the darkness of Zamorak's evil.";
const SUBMITTED = "You submit to the light of Saradomin. Zamorak's darkness will henceforth have no effect on you.";

let api;
let core;

function used(player, use) {
  api.emitCustomEvent("novelty:used", { player, use });
}

function submit(player) {
  if (player.getAttribute(LIGHT_ATTRIBUTE) || player.getInventory().getAmount(LIGHT) < 1) return;
  player.getInventory().deleteNumber(LIGHT, 1);
  player.setAttribute(LIGHT_ATTRIBUTE, true);
  player.sendMessage(SUBMITTED);
  used(player, "saradomins-light");
}

function consumeLight({ player }) {
  if (player.getAttribute(LIGHT_ATTRIBUTE)) {
    player.sendMessage("You have already consumed the light.");
    return true;
  }
  player.sendMessage(ASK);
  api.sendMultiChatboxPrompt(player, "Submit to the light?", "Yes.", () => submit(player), "No.", () => {});
  return true;
}

function onObject(event) {
  const { player, itemId, object } = event;
  if (event.handled) return;
  const id = object?.getId?.();
  if (itemId === GOLD_RING && id === core.CacheDefinitions.getLocId(FORGE_LOC)) {
    event.handled = true;
    player.getInventory().deleteNumber(GOLD_RING, 1);
    player.sendMessage("My Precious!!! NOOOOO!!!");
    used(player, "ring-destroyed");
  } else if (HERRINGS.includes(itemId) && GRAND_TREE_DOORS.includes(id)) {
    event.handled = true;
    player.sendMessage("It can't be done.");
    used(player, "herring-on-grand-tree");
  }
}

function onNpc(event) {
  const { player, itemId } = event;
  if (!PURPLE_SWEETS.includes(itemId) || event.definition?.getName?.() !== "Ghast") return;
  event.handled = true;
  player.getInventory().deleteNumber(itemId, 1);
  player.sendMessage("The ghast gobbles up your sweet.");
  used(player, "ghast-fed");
}

module.exports = {
  name: "NoveltyUses",
  description: "Consuming Saradomin's light, a gold ring in the Volcanic Forge, a herring on the Grand Tree and sweets for a ghast.",
  _test: { submit },
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(LIGHT_ATTRIBUTE, false);
    api.onItemAction("Saradomin's light", { Consume: consumeLight });
    api.onItemOnObject(onObject);
    api.onItemOnNpc(onNpc);
  },
};
