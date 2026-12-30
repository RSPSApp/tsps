/**
 * Ghosts whose words only come through a ghostspeak amulet (or Morytania legs 2+):
 * Larran and Raulyn talk plainly then, and only wail otherwise (Wiki transcripts).
 */
const Barrier = require("../areas/PortPhasmatysBarrier.plugin");

const LARRAN = 8699;
const RAULYN = 5790;
const TALKS = {
  [LARRAN]: { page: "Larran", variant: "standard-dialogue-if-the-player-has-a-ghostspeak-amulet-equipped" },
  [RAULYN]: { page: "Raulyn", variant: "standard-dialogue-if-the-player-has-a-ghostspeak-amulet-or-morytania-legs-2-equipped" },
};

module.exports = {
  name: "GhostspeakTalks",
  description: "Larran and Raulyn speak plainly to a player who understands ghosts (ghostspeak amulet or Morytania legs 2+).",
  register(api) {
    api.onNpcDialogueVariant(({ player, npcId }) => {
      if (!player || !TALKS[npcId] || !Barrier.understandsGhosts(player)) return null;
      return TALKS[npcId];
    });
    // Larran's "I've got your key." option (both his talks carry it).
    api.onNpcDialogueCondition(({ player, text }) => {
      if (!player || text !== "If the player has a Larran's key in their inventory:" || !api.core) return null;
      const { LARRANS_KEY_2, LARRANS_KEY_3 } = api.core.ItemIdentifiers;
      return player.getInventory().getAmount(LARRANS_KEY_2) + player.getInventory().getAmount(LARRANS_KEY_3) > 0;
    });
  },
};
