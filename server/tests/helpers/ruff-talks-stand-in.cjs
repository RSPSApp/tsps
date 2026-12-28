"use strict";

/**
 * For a quest played on a stand-in player and api: what NpcDialogues does with "npc-dialogue:start", a named variant or a question of
 * the quest's own, played on the player's real DialogueManager. `ask(player, title, pairs)` shows a menu.
 */
module.exports = function playRequest(api, request, ask) {
  const { player, npcId, variant, steps, select } = request;
  request.cancel = () => { player.getDialogueManager().reset(); return true; };
  if (variant) {
    request.handled = require("../../plugins/quests/QuestRuntime").startTranscript(api, player, npcId, variant.page, variant.variant, select, null, { scoped: true });
    return;
  }
  const [{ prompt, options }] = steps;
  ask(player, prompt, options.flatMap(({ text, steps: [first] }) => [text, () => { first.play(player); request.cancel(); }]));
  request.handled = true;
};
/** The parts of a PacketSender and Player that the talks of A Ruff Situation ask about: nothing else is open. */
module.exports.sender = {
  getChatboxGroupId: () => -1, getChatboxOwner: () => undefined, hasInputPrompt: () => false, getOpenSubInterfaces: () => [],
  getSubInterfaceAt: () => undefined, closeChatboxFor: () => false, withChatboxOwner: (_owner, run) => run(), isBusyModal: () => false,
};
module.exports.player = { getInterfaceId: () => -1, getCreationMenu: () => null };
/** An inventory of a Map's items by slot, one kind to a slot. */
module.exports.slots = (items) => {
  const kinds = () => [...items.keys()];
  const copies = new Map();
  function copy(id) {
    if (!copies.has(id)) copies.set(id, { getId: () => id });
    return copies.get(id);
  }
  return {
    slot: (id) => kinds().indexOf(id),
    getItems: () => kinds().map((id) => (items.get(id) > 0 ? copy(id) : null)),
    deleteAtSlot: (slot, amount) => items.set(kinds()[slot], items.get(kinds()[slot]) - amount),
  };
};
