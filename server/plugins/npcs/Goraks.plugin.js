/**
 * Gorak drops (Wiki, Gorak: "goraks will always give a roll on the gem drop table instead of their
 * more expansive table", plus Big bones always). The dump has no table for either Gorak (1834 in the
 * Goraks' plane, 3141 in God Wars), so the kill's drops are added here on npc-drops:add.
 *
 * rsprox rec 75 t20851: a Gorak kill on the Goraks' plane drops Big bones (532) and an Uncut sapphire
 * (1623) together, and "Get a Gem from a Gorak" completes that tick; the task is that gem roll.
 * ponytail: the "full" table the Wiki gives a player's first Gorak-plane kill, and the tertiary rows,
 * are not rolled; add them when the dumper learns Gorak's two versions.
 */
const GORAKS = new Set([1834, 3141]);
const BIG_BONES = 532;

function addDrops(event) {
  const { player, npcId, drops } = event;
  if (!GORAKS.has(npcId) || !player || !Array.isArray(drops)) return;
  drops.push({ itemId: BIG_BONES, amount: 1 });
  const roll = { player, table: { entries: [{ always: true, shared_table: "gem" }] }, drops: [] };
  api.emitCustomEvent("npc-drops:roll-table", roll);
  if (!roll.drops.length) return;
  drops.push(...roll.drops);
  for (const drop of roll.drops) gems.add(drop);
}

/** After `npc-drops:roll` (an Ironman's shared kill leaves nothing): the task counts only a gem still there. */
function creditGem({ player, drops }) {
  if (drops?.some((drop) => gems.has(drop))) api.emitCustomEvent("gorak:gem-dropped", { player });
}

let api = null;
/** The gem rolls' own drop objects, to tell them from any other drop of the same kill. */
const gems = new WeakSet();

module.exports = {
  name: "Goraks",
  description: "Gorak kills drop Big bones and a roll on the gem drop table.",
  members: true,
  register(registry) {
    api = registry;
    registry.onCustomEvent("npc-drops:add", addDrops);
    registry.onCustomEvent("npc-drops:generated", creditGem);
  },
  _test: { addDrops, creditGem },
};
