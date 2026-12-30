/**
 * Veos at Port Sarim: showing him wolf bones brings back his wolf Copper, and
 * Kharedst's memoirs prompt Veos to explain where he got the book (Wiki transcripts).
 * Accepting the collar hunt changes the bones talk until the collar is handed over.
 */
const { startTranscript } = require("../quests/QuestRuntime");

// Port Sarim / Lumbridge and Piscarilius forms his varbits show (the ids the quest plugins use), plus the bases.
const VEOS_IDS = new Set([1063, 8632, 2147, 8484, 8630, 10723, 10724, 10726, 10727]);
const MEMOIRS = [21760, 21761];
const COLLAR = 21263;
const HUNT_ATTRIBUTE = "veos:collar-hunt";
const RETURNED_ATTRIBUTE = "veos:collar-returned";
const HUNT_OPTION = "I can help! I'll search for Copper's collar.";
const COLLAR_GIVEN_ACTION = "(Player gives copper's crimson collar to Veos)";

let api = null;

module.exports = {
  name: "Veos",
  description: "Veos tells his wolf story when shown wolf bones.",
  register(pluginApi) {
    api = pluginApi;
    api.persistAttribute(HUNT_ATTRIBUTE, false);
    api.persistAttribute(RETURNED_ATTRIBUTE, false);
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      if (!player || event.handled || !VEOS_IDS.has(npcId)) return;
      const hunt = player.getAttribute(HUNT_ATTRIBUTE) === true;
      const returned = player.getAttribute(RETURNED_ATTRIBUTE) === true;
      const variant = itemId === COLLAR
        ? "using-items-on-veos-using-copper-s-crimson-collar-on-veos"
        : itemId === api.core.ItemIdentifiers.WOLF_BONES
          ? (hunt && !returned
            ? "using-items-on-veos-using-wolf-bones-on-veos-before-returning-the-collar"
            : "using-items-on-veos-using-wolf-bones-on-veos")
          : MEMOIRS.includes(itemId) ? "using-items-on-veos-using-kharedst-s-memoirs-on-veos" : null;
      if (!variant) return;
      event.handled = startTranscript(api, player, npcId, "Veos",
        variant, null, event.target ?? event.npc ?? null) !== false;
    });
    api.onCustomEvent("npc-dialogue:choice", (event) => {
      if (event?.option !== HUNT_OPTION || !VEOS_IDS.has(event.npcId) || !event.player) return;
      event.player.setAttribute(HUNT_ATTRIBUTE, true);
    });
    api.onCustomEvent("npc-dialogue:action", (event) => {
      if (event?.text !== COLLAR_GIVEN_ACTION || !VEOS_IDS.has(event.npcId) || !event.player) return;
      event.player.getInventory().deleteNumber(COLLAR, 1);
      event.player.setAttribute(RETURNED_ATTRIBUTE, true);
    });
  },
};
