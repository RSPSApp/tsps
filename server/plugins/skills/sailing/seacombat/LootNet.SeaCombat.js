/**
 * The net a player throws from the deck at something afloat beyond their reach, to drag it in: a dead sea creature
 * (Loot.SeaCombat) or a lost crate (LostCrate.Sailing). The throw is the same for both in rsprox; what follows isn't.
 */
const common = require("./Common.SeaCombat");

const ANIM_PICK_UP = 827; // human_pickupfloor
const ANIM_NET = 13273; // sailing_human_loot_net_cast_01
const GRAPHIC = Object.freeze({ NET_CAST: 3519, NET_PROJECTILE: 3520, NET_IMPACT: 3521, NET_DRAG: 3522, NET_DESPAWN: 3523 });
/** rsprox prints map_projanim_v2 heights four times over: 128 there is 32. */
const NET_PROJECTILE = Object.freeze({ delay: 30, cycles: 90, angle: 255, progress: 112, startHeight: 32, endHeight: 0 });

/** The spotanim slots they play in (rsprox): the throw, and what the net does when it lands. */
const SLOT = Object.freeze({ THROW: 1, CATCH: 5 });

/** The player throws the net at the NPC: it lands 90 cycles (3 ticks) later. */
function castNet(player, npc) {
  const { Animation, Graphic, Projectile, BoatManager } = common.core();
  player.performAnimation(new Animation(ANIM_NET));
  player.performGraphicInSlot(SLOT.THROW, new Graphic(GRAPHIC.NET_CAST));
  new Projectile(BoatManager.rootLocation(player), Projectile.centreOf(npc), npc, GRAPHIC.NET_PROJECTILE,
    NET_PROJECTILE.delay, NET_PROJECTILE.cycles, NET_PROJECTILE.startHeight, NET_PROJECTILE.endHeight, null)
    .withAngle(NET_PROJECTILE.angle).withProgress(NET_PROJECTILE.progress).sendProjectile();
}

module.exports = { ANIM_PICK_UP, ANIM_NET, GRAPHIC, SLOT, castNet };
