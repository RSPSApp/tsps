/**
 * The cabin boy: once the player carries an emerald lens, his Talk-to runs
 * the hypnotised-girl variant instead of the stowaway chat (Wiki transcript).
 */
const VARIANT = "standard-dialogue-if-the-player-already-has-an-emerald-lens";

let core = null;

module.exports = {
  name: "CabinBoy",
  description: "The cabin boy talks about the hypnotised girl once the player has an emerald lens.",
  register(api) {
    core = api.core;
    api.onNpcDialogueVariant(({ player, npcId }) => {
      if (!player || npcId !== core.NpcIdentifiers.CABIN_BOY) return null;
      const lens = player.getInventory().getAmount(core.ItemIdentifiers.EMERALD_LENS) > 0
        || player.getInventory().getAmount(core.ItemIdentifiers.EMERALD_LENS_2) > 0;
      return lens ? { page: "Cabin boy", variant: VARIANT } : null;
    });
  },
};
