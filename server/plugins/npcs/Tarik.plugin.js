/**
 * Tarik at the Pyramid Plunder entrance: showing him the Pharaoh's sceptre starts an
 * argument about shares (Wiki transcript).
 */
const { startTranscript } = require("../quests/QuestRuntime");
const Sceptre = require("../items/pharaohssceptre/Common.PharaohsSceptre");

const TARIK_IDS = [1781, 11473];
// The charge-count sceptres of the old item set, noted and unnoted; the current
// forms are the sceptre plugin's.
const OLD_SCEPTRES = [9044, 9045, 9046, 9047, 9048, 9049, 9050];
const isSceptre = (id) => OLD_SCEPTRES.includes(id) || (Sceptre.ids !== null && Sceptre.isSceptre(id));

let api = null;

module.exports = {
  name: "Tarik",
  description: "Tarik argues about shares when shown the Pharaoh's sceptre.",
  register(pluginApi) {
    api = pluginApi;
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      if (!player || event.handled || !TARIK_IDS.includes(npcId) || !isSceptre(itemId)) return;
      event.handled = startTranscript(api, player, npcId, "Tarik",
        "using-items-on-him-pharaoh-s-sceptre", null, event.target ?? event.npc ?? null) !== false;
    });
  },
};
