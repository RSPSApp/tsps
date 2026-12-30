/**
 * The cabin boy: once the player owns an emerald lens (in inventory or bank), his
 * Talk-to runs the hypnotised-girl variant instead of the stowaway chat (Wiki
 * transcript). Lunar Diplomacy owns the crew talks from its start on, symbols
 * reminder included, but only aboard the ship (his 6162 placeholder): the
 * on-island boy at Lunar Isle arrival and after the quest keeps the lens talk.
 */
const VARIANT = "standard-dialogue-if-the-player-already-has-an-emerald-lens";
/** Lunar Diplomacy's started stage: from here its crew selector answers for him aboard ship. */
const LUNAR_STARTED = 10;
/** His landed stage: from here the on-island boy's lens talk applies again. */
const LUNAR_ISLE = 125;
/** The shipboard placeholder form (the island spawn is the base 3856). */
const CABIN_BOY_SHIP = 6162;

let api = null;

module.exports = {
  name: "CabinBoy",
  description: "The cabin boy talks about the hypnotised girl once the player has an emerald lens.",
  register(pluginApi) {
    api = pluginApi;
    const { EMERALD_LENS, EMERALD_LENS_2 } = api.core.ItemIdentifiers;
    api.onNpcDialogueVariant(({ player, npcId, npc }) => {
      if (!player || npcId !== api.core.NpcIdentifiers.CABIN_BOY) return null;
      const lunar = { player, key: "lunar_diplomacy", stage: null };
      api.emitCustomEvent("quest:get-stage", lunar);
      const locked = Number(lunar.stage);
      const aboard = npc?.getId?.() === CABIN_BOY_SHIP;
      if (locked >= LUNAR_STARTED && (aboard || locked < LUNAR_ISLE)) return null;
      const lens = [EMERALD_LENS, EMERALD_LENS_2].some(
        (id) => player.getInventory().getAmount(id) > 0 || api.core.Bank.owns(player, id));
      return lens ? { page: "Cabin boy", variant: VARIANT } : null;
    });
  },
};
