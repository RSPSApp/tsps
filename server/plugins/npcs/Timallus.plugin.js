/**
 * Timallus at the Ruins of Unkah: eggs horrify him, raw salmon baffles him and a cooked
 * salmon is eaten (Wiki transcripts).
 */
const { startTranscript } = require("../quests/QuestRuntime");

const TIMALLUS = 10616;
const SPOOKY_EGGS = [27491, 27492, 27493];
const DAMP_EGGS = [25571, 25572, 25573];
const RAW_SALMON = 331;
const SALMON = 329;
const SALMON_GIVEN_MESSAGE = "You give the salmon to Timallus.";

let api = null;

/** The salmon each player has offered in their current talk, by item instance. */
const offers = new WeakMap();

module.exports = {
  name: "Timallus",
  description: "Timallus reacts to offered eggs and salmon.",
  register(pluginApi) {
    api = pluginApi;
    api.onItemOnNpc((event) => {
      const { player, itemId, slot } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      if (!player || event.handled || npcId !== TIMALLUS) return;
      const variant = SPOOKY_EGGS.includes(itemId) ? "using-items-on-him-spooky-egg"
        : DAMP_EGGS.includes(itemId) ? "using-items-on-him-damp-egg"
        : itemId === RAW_SALMON ? "using-items-on-him-raw-salmon"
        : itemId === SALMON ? "using-items-on-him-salmon" : null;
      if (!variant) return;
      offers.delete(player);
      if (itemId === SALMON) {
        // Bind the handover to the salmon actually offered, in the slot used.
        const item = player.getInventory().getItems()[slot];
        if (item?.getId() !== SALMON) return;
        offers.set(player, item);
      }
      event.handled = startTranscript(api, player, npcId, "Timallus", variant, null, event.target ?? event.npc ?? null) !== false;
      if (!event.handled) offers.delete(player);
    });
    // The cooked salmon changes hands at the transcript's message step, and only
    // the salmon offered in this conversation: revalidate it before taking it.
    api.onCustomEvent("npc-dialogue:action", (event) => {
      if (event?.kind !== "message" || event.text !== SALMON_GIVEN_MESSAGE || !event.player) return;
      if (event.npcId !== undefined && event.npcId !== TIMALLUS) return;
      if (event.playing && event.playing.page !== "Timallus") return;
      const offered = offers.get(event.player);
      offers.delete(event.player);
      const inventory = event.player.getInventory();
      const at = offered ? inventory.getItems().indexOf(offered) : -1;
      if (at < 0 || offered.getId() !== SALMON) {
        // No valid handover: neither the giving line nor his thanks may play.
        event.handled = true;
        event.end = true;
        event.player.getDialogueManager().reset();
        event.player.getPacketSender().sendInterfaceRemoval();
        return;
      }
      inventory.deleteAtSlot(at, 1);
    });
  },
};
