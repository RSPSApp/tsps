/**
 * The Coral Nurseries under the Great Conch's eastern dock (Wiki: Coral Nurseries, Chet, Coral nursery (patch)): who may
 * use the two coral patches, Chet's first talk and Trade, and walking only. The steps are rows of
 * world/data/loc-teleports.json; his menu and Pay are the Farming plugin's (Gardeners.Farming, Services.Farming).
 *
 * Chet is the multinpc 15061: varbit 18334 (conch_coral_patches_unlocked) shows him as 15062, who only talks, or as
 * 15063, the farmer with Pay (east), Pay (west) and Trade. The words are Transcript:Chet's.
 *
 * Ours, since no recording on rsprox.net or rsprox.com goes down there: his first talk after the quest sets the varbit.
 * RSProx 235/3456 still has it at 0 for the 184 ticks it runs on after completing the quest, and that talk is where the
 * Wiki has him say the player may now use the nurseries. The patches themselves need only the finished quest, as the
 * Wiki says.
 */
const Gardeners = require("../../skills/farming/Gardeners.Farming");

const CHET = "Chet";
const CHET_STRANGER_ID = 15062;
const VARBIT_PATCHES_UNLOCKED = 18334; // conch_coral_patches_unlocked
const GREETED_ATTRIBUTE = "troubled-tortugans:chet-greeted";
const V_LEAVE_ALONE = "before-completing-troubled-tortugans-trying-to-use-the-coral-nurseries";
const V_FIRST_TALK = "after-completing-troubled-tortugans-initial-dialogue";
const NURSERIES = { minX: 3264, maxX: 3327, minY: 8832, maxY: 8895, levels: [1] };
const WALK_ONLY_SOURCE = "coral-nurseries";

module.exports = function createCoralNurseries({ api, getQuest, startTranscript, loadTranscripts }) {
  const greeted = (player) => getQuest().isComplete(player) && player.getAttribute(GREETED_ATTRIBUTE) === true;

  function sync(player) {
    player.getPacketSender().sendVarbit(VARBIT_PATCHES_UNLOCKED, greeted(player) ? 1 : 0);
  }

  /** The first talk after the quest: his one-off line, then the farmer's menu. Any other talk is not ours. */
  function talk(event) {
    const { player, npc } = event;
    if (!getQuest().isComplete(player) || greeted(player)) return false;
    event.handled = true;
    player.setAttribute(GREETED_ATTRIBUTE, true);
    sync(player);
    const greeting = loadTranscripts(api)[CHET].variants[V_FIRST_TALK].filter((step) => step.npc);
    Gardeners.play(player, npc, npc.getCurrentDefinition(player), [...greeting, ...Gardeners.menu(CHET)]);
    return true;
  }

  /** The generated shops.json binds the other farmers' Trade to this shop and has no row for him. */
  function trade(event) {
    const { ShopDefinition, ShopManager } = api.core;
    const shop = ShopDefinition.all().find((entry) => entry.getName() === Gardeners.SHOP);
    if (!shop || !ShopManager.open(event.player, shop.getId(), true)) return false;
    event.handled = true;
    return true;
  }

  function canUsePatch(event) {
    const { player, patch } = event;
    if (patch.type !== "CORAL" || getQuest().isComplete(player)) return;
    event.allowed = false;
    startTranscript(api, player, CHET_STRANGER_ID, CHET, V_LEAVE_ALONE);
  }

  api.persistAttribute(GREETED_ATTRIBUTE, false);
  api.onNpcInteraction(CHET, { "Talk-to": talk, Trade: trade });
  api.onCustomEvent("farming:can-use-patch", canUsePatch);
  // Wiki (Coral Nurseries): the player can only walk there, whatever they wear.
  api.onZoneEnter(NURSERIES, ({ player }) => player.setWalkOnly(WALK_ONLY_SOURCE, true));
  api.onZoneExit(NURSERIES, ({ player }) => player.setWalkOnly(WALK_ONLY_SOURCE, false));

  return { sync };
};
