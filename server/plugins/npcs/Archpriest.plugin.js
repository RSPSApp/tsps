/**
 * The Archpriest of the Unicorn: showing him a Ring of endurance earns his
 * blessing talk, charged or uncharged (Wiki transcripts).
 */
const { startTranscript } = require("../quests/QuestRuntime");

let api = null;

module.exports = {
  name: "Archpriest",
  description: "The Archpriest of the Unicorn blesses a shown Ring of endurance.",
  register(pluginApi) {
    api = pluginApi;
    const { ItemIdentifiers, NpcIdentifiers } = api.core;
    const rings = new Map([
      [ItemIdentifiers.RING_OF_ENDURANCE_UNCHARGED_, "uncharged"],
      [ItemIdentifiers.RING_OF_ENDURANCE, "charged"],
      [ItemIdentifiers.RING_OF_ENDURANCE_2, "charged"],
    ]);
    // The transcript's charge branches: the handler above already kept only the shown
    // ring's branch, so the surviving condition answers true.
    api.onNpcDialogueCondition?.(({ text }) => {
      if (text === "If the ring of endurance is uncharged:") return true;
      if (text === "If the ring of endurance is charged:") return true;
      return null;
    });
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      const state = rings.get(itemId);
      if (!player || event.handled || npcId !== NpcIdentifiers.ARCHPRIEST_OF_THE_UNICORN || !state) return;
      // The transcript branches on the ring's charge; keep only the matching branch.
      const wanted = state === "uncharged"
        ? "If the ring of endurance is uncharged:" : "If the ring of endurance is charged:";
      event.handled = startTranscript(api, player, npcId, "Archpriest of the Unicorn",
        "upon-using-a-ring-of-endurance-on-the-archpriest",
        (steps) => steps.flatMap((step) => {
          if (step.type !== "condition") return [step];
          return step.text === wanted ? step.steps : [];
        }), event.target ?? event.npc ?? null) !== false;
    });
  },
};
