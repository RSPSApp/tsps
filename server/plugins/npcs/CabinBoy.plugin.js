/**
 * The cabin boy: once the player owns an emerald lens (in inventory or bank), his
 * Talk-to runs the hypnotised-girl variant instead of the stowaway chat (Wiki
 * transcript). Lunar Diplomacy owns the crew talks from its start on, symbols
 * reminder included, so this yields to that route while the quest is under way.
 */
const VARIANT = "standard-dialogue-if-the-player-already-has-an-emerald-lens";
/** Lunar Diplomacy's started stage: from here its crew selector answers for him. */
const LUNAR_STARTED = 10;

let api = null;

module.exports = {
  name: "CabinBoy",
  description: "The cabin boy talks about the hypnotised girl once the player has an emerald lens.",
  register(pluginApi) {
    api = pluginApi;
    const { EMERALD_LENS, EMERALD_LENS_2 } = api.core.ItemIdentifiers;
    api.onNpcDialogueVariant(({ player, npcId }) => {
      if (!player || npcId !== api.core.NpcIdentifiers.CABIN_BOY) return null;
      const lunar = { player, key: "lunar_diplomacy", stage: null };
      api.emitCustomEvent("quest:get-stage", lunar);
      if (Number(lunar.stage) >= LUNAR_STARTED) return null;
      // Bank.owns counts the lens carried, worn or banked, as the transcript's condition does.
      const lens = [EMERALD_LENS, EMERALD_LENS_2].some((id) => api.core.Bank.owns(player, id));
      return lens ? { page: "Cabin boy", variant: VARIANT } : null;
    });
  },
};
