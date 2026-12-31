/**
 * The undead cows of the Haunted Woods (Morytania): milking one gets the
 * refusal (Wiki, Transcript:Undead cow, "Using a bucket on the cow").
 */
let api = null;

module.exports = {
  name: "UndeadCow",
  description: "Undead cows refuse to be milked, udders having fallen off.",
  register(pluginApi) {
    api = pluginApi;
    const { ItemIdentifiers, NpcIdentifiers } = api.core;
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      if (!player || event.handled || npcId !== NpcIdentifiers.UNDEAD_COW || itemId !== ItemIdentifiers.BUCKET) return;
      event.handled = true;
      player.sendMessage("You can't milk this cow, as its udders seem to have fallen off at some point.");
    });
  },
};
