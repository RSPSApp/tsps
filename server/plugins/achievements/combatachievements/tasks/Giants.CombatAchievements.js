/**
 * Into the Den of Giants (task 398, Wiki: Combat Achievements/Easy): kill a hill giant, a moss
 * giant and a fire giant in the Giants' Den in Shayzien.
 *
 * The den is the dungeon reached from the Catacombs of Kourend vine; its spawns are the slayer
 * area "Giants' Den" (area 48 in skills/data/slayer-areas.json), 1408-1472 x 9856-9920 on plane 0.
 * The cache task's kill count is conditioned on the place, so Kills.CombatAchievements leaves it
 * to this unit rather than counting the monster "Giants".
 */
const TASK = "Into the Den of Giants";
const KILLED_ATTRIBUTE = "combat-achievements:den-of-giants";
/** slayer-areas.json area 48, inclusive bounds. */
const DEN = { minX: 1408, maxX: 1472, minY: 9856, maxY: 9920, plane: 0 };
const SPECIES = new Map([["hill giant", "hill"], ["moss giant", "moss"], ["fire giant", "fire"]]);

let api;

function inDen(location) {
    if (!location || location.getZ?.() !== DEN.plane) return false;
    const x = location.getX?.();
    const y = location.getY?.();
    return Number.isInteger(x) && Number.isInteger(y)
        && x >= DEN.minX && x <= DEN.maxX && y >= DEN.minY && y <= DEN.maxY;
}

function died({ npc, killer }) {
    if (!killer?.isPlayer?.()) return;
    const name = npc?.getCurrentDefinition?.()?.getName?.() ?? npc?.getDefinition?.()?.getName?.();
    const species = SPECIES.get(String(name ?? "").toLowerCase());
    if (!species || !inDen(npc?.getLocation?.())) return;
    const killed = new Set(killer.getAttribute(KILLED_ATTRIBUTE) ?? []);
    killed.add(species);
    killer.setAttribute(KILLED_ATTRIBUTE, [...killed]);
    if (killed.size === SPECIES.size) {
        api.emitCustomEvent("combat-achievements:complete", { player: killer, task: TASK });
    }
}

module.exports = function attachGiantDenTasks(pluginApi) {
    api = pluginApi;
    api.persistAttribute(KILLED_ATTRIBUTE, []);
    api.onNpcDeath(died);
};

Object.assign(module.exports, { TASK, KILLED_ATTRIBUTE, DEN, inDen, died });
