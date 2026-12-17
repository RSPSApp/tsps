// Elsie (Varrock church, upstairs): holding a cup of tea, Talk-to and using the tea on her both open
// her tea transcript (rsprox 1723, and Talk-to with tea in 3220 and 1000359), and "Yes, you can
// have it." takes the cup (1723 t10857) for her story.
const ELSIE_ID = 2900;
const VARIANT = {
  tea: "using-items-on-elsie-talking-while-holding-a-cup-of-tea",
  other: "using-items-on-elsie-any-other-item",
};
const TAKES_TEA = "Ahh, there's nothing like a nice cuppa tea.";

let core;
const teas = () => [core.ItemIdentifiers.CUP_OF_TEA, core.ItemIdentifiers.CUP_OF_TEA_2];
const heldTea = (player) => teas().find((id) => player.getInventory().getAmount(id) > 0);

module.exports = {
  name: "Elsie",
  description: "Elsie takes a cup of tea and tells her story.",
  register(api) {
    core = api.core;
    api.onNpcDialogueVariant(({ player, npcId }) => (npcId === ELSIE_ID && heldTea(player) !== undefined ? VARIANT.tea : null));
    api.onItemOnNpc((event) => {
      if (event.handled || event.npcId !== ELSIE_ID) return;
      event.handled = true;
      api.emitCustomEvent("npc-dialogue:start", {
        player: event.player, npc: event.target, npcId: ELSIE_ID,
        variant: teas().includes(event.itemId) ? VARIANT.tea : VARIANT.other, handled: false,
      });
    });
    // The event fires as the option's lines are queued; `before` runs when this one is reached.
    api.onCustomEvent("npc-dialogue:line", (request) => {
      if (request.npcId !== ELSIE_ID || !String(request.text).startsWith(TAKES_TEA)) return;
      const prior = request.before;
      request.before = () => {
        prior?.();
        const tea = heldTea(request.player);
        if (tea !== undefined) request.player.getInventory().deleteNumber(tea, 1);
      };
    });
  },
};
