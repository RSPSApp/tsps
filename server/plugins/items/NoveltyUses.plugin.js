/**
 * One-off item uses the Wiki records and nothing else handled:
 * - Saradomin's light, Consume: confirmed, then spent for good (Wiki: Saradomin's light). The
 *   godwars_saradomin_light varbit removes the Zamorak Fortress darkness.
 * - A gold ring used on the Volcanic Forge is lost ("My Precious!!! NOOOOO!!!", Wiki: Gold ring;
 *   the punching goblin is not spawned).
 * - A herring used on the Grand Tree's doors: "It can't be done!" (Wiki: Grand Tree).
 * - A herring (raw or cooked) used on a tree: "This is not the mightiest tree in the forest" (Wiki: Herring, Trivia;
 *   the blisterwood tree's own line). The Wiki's fully grown Farming Guild redwood line is not done. The Draynor
 *   guard's tree answers for itself.
 * - A Clueless scroll read: "You attempt to make out the text, but it makes no sense whatsoever." (Wiki: Clueless scroll).
 * - A swamp toad, Remove-legs: toad's legs in its slot, with the line in the filter (Wiki: Swamp toad (item) and its
 *   26 July 2018 change). No recording of it was found, so there is no animation or sound.
 * - Purple sweets used on a ghast: nothing happens (rsprox 237/01149 tick 2130, "Nothing interesting happens.", the
 *   generic answer). The ghast-sweets league task is awarded when a ghast rots the sweets, by NatureSpirit.
 * Each emits "novelty:used" { player, use }.
 */
const LIGHT = 13256; // Saradomin's light
const LIGHT_ATTRIBUTE = "saradomins-light:consumed";
const LIGHT_VARBIT = 4733; // GODWARS_SARADOMIN_LIGHT
const LIGHT_EFFECT_SCRIPT = 1068; // saradomin_light_effect
const LIGHT_SUBMIT_SOUND = 1306;

const ASK = "As you commune with the holy star, you feel the light of Saradomin preparing to fill your mind and "
  + "enlighten your vision. If you submit, it will help you see through the darkness of Zamorak's evil.";
const ALREADY_CONSUMED = "You have already been enlightened by the light of Saradomin. Perhaps you could give it to someone else.";
const PROMPT_TITLE = "Submit to the light of Saradomin?";
const SUBMIT_OPTION = "Yes, let the light in.";
const CANCEL_OPTION = "No, cancel.";
const SUBMITTED = "You submit to the light of Saradomin. Zamorak's darkness will henceforth have no effect on you.";

let api;
let core;

function used(player, use) {
  api.emitCustomEvent("novelty:used", { player, use });
}

function syncLightVarbit(player) {
  const value = player.getAttribute(LIGHT_ATTRIBUTE) === true ? 1 : 0;
  player.getPacketSender().sendVarbit(LIGHT_VARBIT, value);
}

function restoreLight({ player }) {
  syncLightVarbit(player);
}

function showLightDialogue(player, text, after) {
  const chain = new core.DialogueChainBuilder()
    .add(new core.ItemStatementDialogue(0, LIGHT, text));
  chain.add(after
    ? new core.ActionDialogue(1, { execute: after })
    : new core.EndDialogue(1));
  player.getDialogueManager().startDialogues(chain);
}

function showSubmitPrompt(player) {
  api.sendMultiChatboxPrompt(player, PROMPT_TITLE,
    SUBMIT_OPTION, () => submit(player), CANCEL_OPTION, () => {});
}

function submit(player) {
  if (player.getAttribute(LIGHT_ATTRIBUTE) || player.getInventory().getAmount(LIGHT) < 1) return;
  player.getInventory().deleteNumber(LIGHT, 1);
  player.setAttribute(LIGHT_ATTRIBUTE, true);
  syncLightVarbit(player);
  const sender = player.getPacketSender();
  sender.sendClientScript(LIGHT_EFFECT_SCRIPT);
  sender.sendSound(LIGHT_SUBMIT_SOUND, 1, 0);
  showLightDialogue(player, SUBMITTED);
  used(player, "saradomins-light");
}

function consumeLight({ player }) {
  if (player.getAttribute(LIGHT_ATTRIBUTE)) {
    showLightDialogue(player, ALREADY_CONSUMED);
    return true;
  }
  showLightDialogue(player, ASK, () => showSubmitPrompt(player));
  return true;
}

function loseRing(event) {
  const { player, itemId } = event;
  event.handled = true;
  player.getInventory().deleteNumber(itemId, 1);
  player.sendMessage("My Precious!!! NOOOOO!!!");
  used(player, "ring-destroyed");
}

function herringOnGrandTree(event) {
  event.handled = true;
  event.player.sendMessage("It can't be done!");
  used(event.player, "herring-on-grand-tree");
}

const TREE_LINE = "This is not the mightiest tree in the forest";
const BLISTERWOOD_LINE = "This is indeed a mighty tree. But alas, it is not the mightiest tree in the forest.";

/** Wiki (Herring, Trivia): trees with no herring line. Others that are no tree to chop (stumps, patches, roots, the house's Tree space, spirit trees) have no Chop down. */
const NO_HERRING_LINE = /bloodwood|darkwood|^(strong yew|tropical|a tropical|fallen|potted)|christmas|^(halloween|mac's) evergreen/i;
/** The cache spells the woodcutting option many ways: Chop, Chop down, Chop-down, Cut down, Cut-Down, Cut. */
const CHOP = /^(chop|cut)([ -]?down)?$/i;

function herringOnTree(event) {
  if (event.handled || event.objectId === core.CacheDefinitions.getLocId("wom_tree")) return;
  const { RAW_HERRING, HERRING } = core.ItemIdentifiers;
  if (![RAW_HERRING, HERRING].includes(event.itemId)) return;
  const definition = core.ObjectDefinition.forPlayer(event.objectId, event.player);
  const name = definition?.getName?.() ?? "";
  const options = (definition?.getActions?.() ?? definition?.actions ?? []).map((option) => String(option ?? "").toLowerCase());
  if (!/\btree\b/i.test(name) || /door|stump|patch|roots|space/i.test(name) || NO_HERRING_LINE.test(name) || !options.some((option) => CHOP.test(option))) return;
  event.handled = true;
  event.player.sendMessage(/blisterwood/i.test(name) ? BLISTERWOOD_LINE : TREE_LINE);
  used(event.player, "herring-on-tree");
}

/** Ponts's two branches after "Huh?": the Free-to-play world and Dragon Slayer II conditions (Wiki, Ponts the Bridgemaster). */
function pontsCondition({ npcId, player, text }) {
  if (npcId !== 7951 || !/Dragon Slayer II/.test(String(text ?? ""))) return null;
  const query = { player, name: "Dragon Slayer II", complete: false };
  api.emitCustomEvent("quest:is-complete", query);
  const finished = query.complete === true && core.WorldDefinition.isMembersWorld();
  return /has not finished/.test(text) ? !finished : finished;
}

function readCluelessScroll({ player }) {
  player.sendMessage("You attempt to make out the text, but it makes no sense whatsoever.");
}

const TOAD_LEGS_LINE = "You pull the legs off the toad. Poor toad. At least they'll grow back.";

function removeToadLegs({ player, itemId, slot }) {
  const inventory = player.getInventory();
  const toad = inventory.getItems()[slot];
  if (toad?.getId() !== itemId) return;
  // The legs keep the toad's meta, as an emptied container does: a preset toad (PvP presets) gives preset legs.
  const meta = toad.getMeta?.();
  inventory.setItem(slot, new core.Item(core.ItemIdentifiers.TOADS_LEGS, 1, meta ? JSON.parse(JSON.stringify(meta)) : undefined)).refreshItems();
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, TOAD_LEGS_LINE);
}

module.exports = {
  name: "NoveltyUses",
  description: "Consuming Saradomin's light, a gold ring in the Volcanic Forge, a herring on the Grand Tree and pulling a swamp toad's legs off.",
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(LIGHT_ATTRIBUTE, false);
    api.onItemAction("Saradomin's light", { Consume: consumeLight });
    api.onPlayerLogin(restoreLight);
    api.onItemOnObject("Gold ring", "Volcanic Forge", loseRing, { noted: false });
    for (const herring of ["Raw herring", "Herring"]) api.onItemOnObject(herring, "Tree Door", herringOnGrandTree, { noted: false });
    api.onItemOnObject(herringOnTree, { noted: false });
    api.onItemAction("Clueless scroll", { Read: readCluelessScroll });
    api.onItemAction("Swamp toad", { "Remove-legs": removeToadLegs });
    api.onNpcDialogueCondition(pontsCondition);
  },
};
