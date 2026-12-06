/**
 * Bone seeds' Open (Wiki: Bone seeds, Skeleton Mage (Bone Seed)): a non-attackable Skeleton Mage (NPC 4318) appears on a tile
 * beside the player, performs a random emote, then dies. The pot stays: the Wiki says it can be opened again, but not while a
 * mage is out (ours). The pot-open animation (swan_pot_open) and spotanim 664 play on the player. Ours: the emote animations are
 * the player emote tab's (855-866) and the mage lives for the longest of them (7 ticks) before dying through its own death;
 * no recording shows it. Announces "bone-seeds:opened" { player } for Leagues' "Spawn a Skeletal Mage".
 */
const BONE_SEEDS = 7950;
const SKELETON_MAGE = 4318;
const EMOTES = [855, 856, 857, 858, 859, 860, 861, 862, 863, 864, 865, 866];
const LIFETIME_TICKS = 7; // emote 866, the longest
const POT_OPEN_SPOTANIM = 664;
const OFFSETS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];

let api = null;
const out = new Set(); // players with a mage standing

function open({ player }) {
  if (out.has(player)) return true; // handled, nothing more happens while a mage is out
  const { core } = api;
  const at = player.getLocation();
  const spot = OFFSETS.map(([dx, dy]) => new core.Location(at.getX() + dx, at.getY() + dy, at.getZ()))
    .find((tile) => !core.RegionManager.blocked(tile, player.getPrivateArea())) ?? at;
  const npc = api.spawnNpc({ id: SKELETON_MAGE, x: spot.getX(), y: spot.getY(), z: spot.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
  if (!npc) return false;
  const potOpen = core.CacheDefinitions.getSeqId("swan_pot_open");
  if (potOpen != null && potOpen >= 0) player.performAnimation(new core.Animation(potOpen));
  player.performGraphic(new core.Graphic(POT_OPEN_SPOTANIM));
  npc.performAnimation(new core.Animation(EMOTES[Math.floor(Math.random() * EMOTES.length)]));
  out.add(player);
  core.TaskManager.submit(new core.CountdownTask(null, LIFETIME_TICKS, () => {
    out.delete(player);
    if (!npc.isRegistered()) return;
    npc.setOwner?.(null);
    npc.setHitpoints(0);
  }));
  api.emitCustomEvent("bone-seeds:opened", { player });
  return true;
}

module.exports = {
  name: "BoneSeeds",
  description: "Opening a pot of bone seeds raises a Skeleton Mage that does a random emote and dies.",
  members: true,
  register(registry) {
    api = registry;
    registry.onItemAction("Bone seeds", { Open: open });
  },
};
