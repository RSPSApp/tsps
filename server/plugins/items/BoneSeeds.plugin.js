/**
 * Bone seeds' Open (Wiki: Bone seeds, Skeleton Mage (Bone Seed)): a non-attackable Skeleton Mage (NPC 4318) appears on a tile
 * beside the player, performs a random emote, then dies. The pot stays: the Wiki says it can be opened again. Ours: the emote
 * animations are the player emote tab's (855-866), the mage's lifetime a few ticks and the death a removal; no recording shows
 * it. Announces "bone-seeds:opened" { player } for Leagues' "Spawn a Skeletal Mage".
 */
const BONE_SEEDS = 7950;
const SKELETON_MAGE = 4318;
const EMOTES = [855, 856, 857, 858, 859, 860, 861, 862, 863, 864, 865, 866];
const LIFETIME_TICKS = 6;
const OFFSETS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];

module.exports = {
  name: "BoneSeeds",
  description: "Opening a pot of bone seeds raises a Skeleton Mage that does a random emote and dies.",
  register(api) {
    const { core } = api;
    api.onItemAction("Bone seeds", {
      Open({ player }) {
        const at = player.getLocation();
        const spot = OFFSETS.map(([dx, dy]) => new core.Location(at.getX() + dx, at.getY() + dy, at.getZ()))
          .find((tile) => !core.RegionManager.blocked(tile, player.getPrivateArea())) ?? at;
        const npc = api.spawnNpc({ id: SKELETON_MAGE, x: spot.getX(), y: spot.getY(), z: spot.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
        if (!npc) return false;
        npc.performAnimation(new core.Animation(EMOTES[Math.floor(Math.random() * EMOTES.length)]));
        core.TaskManager.submit(new core.CountdownTask(null, LIFETIME_TICKS, () => api.removeNpc(npc)));
        api.emitCustomEvent("bone-seeds:opened", { player });
        return true;
      },
    });
  },
};
