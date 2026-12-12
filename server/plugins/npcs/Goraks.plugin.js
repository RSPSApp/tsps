/** Gorak's exported Full/Gems tables; Wiki Gorak#Drops. The first Plane kill unlocks Gems. */
const GORAKS = new Set([1834, 3141]);
const PLANE_GORAK = 1834;
const PLANE_KILL_ATTRIBUTE = "goraks:plane-kill";
let api = null;
const gems = new WeakSet();

function chooseTable(request) {
  if (!GORAKS.has(request.npcId) || !request.player) return;
  const unlocked = request.player.getAttribute(PLANE_KILL_ATTRIBUTE) === 1;
  // isLocked is the engine's uninterruptible teleport/agility hold, not an open dialogue.
  const label = unlocked && !request.player.isLocked() ? "Gems" : "Full";
  const table = request.tables.find((candidate) => candidate.label === label);
  if (table) request.table = table;
}

/** Track the actual shared-table results, before Ironman/drop filters settle them. */
function sharedRolled({ npc, table, drops }) {
  if (table !== "gem" || !GORAKS.has(npc?.getId())) return;
  for (const drop of drops) gems.add(drop);
}

function generated({ player, npc, npcId, drops }) {
  if (!player || !GORAKS.has(npcId)) return;
  // GWD kills do not unlock the gem-only table. Match the existing Gorak Plane map zone.
  const spot = npc?.getLocation();
  if (npcId === PLANE_GORAK && spot && spot.getZ() === 0 &&
      spot.getX() >= 3009 && spot.getX() <= 3072 && spot.getY() >= 5312 && spot.getY() <= 5380) {
    player.setAttribute(PLANE_KILL_ATTRIBUTE, 1);
  }
  if (drops.some((drop) => gems.has(drop))) api.emitCustomEvent("gorak:gem-dropped", { player });
}


module.exports = {
  name: "Goraks",
  description: "Selects exported Gorak drops from the player's saved Gorak Plane kill and action hold.",
  members: true,
  register(registry) {
    api = registry;
    registry.persistAttribute(PLANE_KILL_ATTRIBUTE, 0);
    registry.onCustomEvent("npc-drops:table", chooseTable);
    registry.onCustomEvent("npc-drops:shared-rolled", sharedRolled);
    registry.onCustomEvent("npc-drops:generated", generated);
  },
  _test: { chooseTable, sharedRolled, generated, PLANE_KILL_ATTRIBUTE },
};
