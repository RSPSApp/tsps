/**
 * Unstable Ice, as captured with the Wiki's rules:
 * - She summons (11533) with "Amoxliatl forms some unstable ice blocks around you." and throws
 *   1-4 blocks (Wiki) near the player, as live lays them out: one connected shape on a 2-tile grid
 *   (R1140, R1695; see targets); 3 ticks later they stand there (13688, 11536).
 * - Only melee hurts them, and a melee hit on one is a max hit with no attack delay, at speed 1
 *   (Wiki). They have 10 hitpoints, so every hit breaks one: it bursts (11035) and is gone a tick
 *   later, leaving an icy pool where it stood (captured).
 * - In the ordinary post-quest fight, any left 14 ticks after forming shatter, each healing her
 *   16-25 with a hitsplat (R1140 ticks 7912-7927, 8788-8803) and leaving a 3x3 square of icy pools (Wiki).
 *   2 ticks before they shatter she winds up (11534; R1140 ticks 7924, 8800, 12433).
 */
const Common = require("./Common.Amoxliatl");

const NO_RETALIATE_FLAG = "combat:no-retaliate";

const key = (x, y) => `${x},${y}`;

/** How many blocks she means to throw, weighted as thrown in R1140 (2, 3 or 4). */
function rollCount() {
  const weights = Object.entries(Common.data.unstableIce.countWeights).map(([count, weight]) => [Number(count), weight]);
  let roll = Math.random() * weights.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [count, weight] of weights) {
    roll -= weight;
    if (roll < 0) return count;
  }
  return weights[weights.length - 1][0];
}

const pick = (options) => options[Math.floor(Math.random() * options.length)];

/**
 * The blocks' tiles, as thrown on live (R1140, R1695): one connected shape on a 2-tile grid. The
 * first block is on a free tile 1-3 tiles from the player; each next one is 2 tiles straight across
 * from a block already placed. A free tile is on the floor and not the player's, hers, the path's,
 * a pool's or another block's. With no room left the throw has fewer blocks.
 */
function targets(fight, count) {
  const { onFloor } = require("./Fight.Amoxliatl");
  const { RegionManager } = Common.core;
  const { anchorReach, spacing } = Common.data.unstableIce;
  const [px, py] = fight.playerTile();
  const [bx, by] = fight.session.worldTile(fight.boss.getLocation());
  const size = fight.boss.getSize();
  const taken = new Set([...fight.blocks].map((block) => key(...fight.session.worldTile(block.getLocation()))));
  const free = (x, y) => !(x === px && y === py) && onFloor(x, y) && !fight.onPath([x, y]) && !taken.has(key(x, y))
    && !fight.pools?.has(key(x, y)) && !(x >= bx && x < bx + size && y >= by && y < by + size)
    && !RegionManager.blocked(fight.session.tile([x, y, 0]), fight.session.area);
  const anchors = [];
  for (let dx = -anchorReach; dx <= anchorReach; dx++) {
    for (let dy = -anchorReach; dy <= anchorReach; dy++) {
      if (free(px + dx, py + dy)) anchors.push([px + dx, py + dy]);
    }
  }
  if (anchors.length === 0 || count <= 0) return [];
  const placed = [pick(anchors)];
  taken.add(key(...placed[0]));
  while (placed.length < count) {
    const next = [];
    for (const [x, y] of placed) {
      for (const [dx, dy] of [[spacing, 0], [-spacing, 0], [0, spacing], [0, -spacing]]) {
        if (free(x + dx, y + dy) && !next.some(([nx, ny]) => nx === x + dx && ny === y + dy)) next.push([x + dx, y + dy]);
      }
    }
    if (next.length === 0) break;
    const tile = pick(next);
    placed.push(tile);
    taken.add(key(...tile));
  }
  return placed;
}

/** The special: the summon, the throws, and the blocks a few ticks later. */
function launch(fight) {
  const { Animation, Projectile } = Common.core;
  const ice = Common.data.unstableIce;
  fight.boss.performAnimation(new Animation(ice.anim));
  const { message, shatterTicks } = Common.isPostQuestFight(fight.session) ? ice.postQuest : ice;
  fight.player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, message);
  const tiles = targets(fight, rollCount());
  const from = Projectile.centreOf(fight.boss);
  const spec = ice.projectile;
  for (const [x, y] of tiles) {
    const to = fight.session.tile([x, y, 0]);
    new Projectile(from, to, null, spec.id, spec.start, spec.end, spec.startHeight, spec.endHeight, fight.session.area)
      .withAngle(spec.angle)
      .withProgress(spec.progress)
      .sendProjectile();
    Common.tileGraphic(fight.player, to, ice.impactSpotanim, spec.end);
  }
  fight.at(ice.spawnTicks, () => {
    const formed = tiles.map(([x, y]) => form(fight, x, y)).filter(Boolean);
    if (formed.length === 0) return;
    const { shatterWindupAnim, shatterWindupTicks } = Common.data.unstableIce;
    fight.at(shatterTicks - shatterWindupTicks, () => {
      if (!fight.over && standing(fight, formed).length > 0) fight.boss.performAnimation(new Animation(shatterWindupAnim));
    });
    fight.at(shatterTicks, () => shatter(fight, formed));
  });
}

/** One block on its tile: still, harmless, there to be broken. */
function form(fight, x, y) {
  if (fight.stopped || fight.over) return null;
  const { Animation } = Common.core;
  const ice = Common.data.unstableIce;
  const block = fight.session.spawn(Common.data.npcs.iceBlock, [x, y, 0], Common.core.Direction.SOUTH.getId());
  if (!block) return null;
  block.__amoxliatlIce = fight;
  block.setFlag(NO_RETALIATE_FLAG, true);
  block.getMovementQueue().setBlockMovement(true).reset();
  block.performAnimation(new Animation(ice.spawnAnim));
  Common.areaSound(fight.player, ice.spawnSound, block.getLocation());
  fight.blocks.add(block);
  return block;
}

/** A block bursts (broken or shattering): its animation and sound, gone a tick later. */
function burst(fight, block) {
  const { Animation } = Common.core;
  const ice = Common.data.unstableIce;
  fight.blocks.delete(block);
  block.performAnimation(new Animation(ice.breakAnim));
  Common.areaSound(fight.player, ice.breakSound, block.getLocation());
}

/** The blocks of a throw still standing. */
const standing = (fight, formed) => formed.filter((block) => fight.blocks.has(block) && block.isRegistered() && block.getHitpoints() > 0);

/** The remaining blocks burst and heal her. Their models disappear on the next tick. */
function shatter(fight, formed) {
  const left = standing(fight, formed);
  if (left.length === 0 || fight.over) return;
  fight.stats.shattered = true;
  const { shatterHeal: [min, max], postQuest, removeAfterBreakTicks } = Common.data.unstableIce;
  const ordinaryFight = Common.isPostQuestFight(fight.session);
  const { shatterHealSplat } = postQuest;
  let playedPoolSound = false;
  function placeShatterPools(x, y) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (fight.placePool(x + dx, y + dy, !ordinaryFight || !playedPoolSound)) playedPoolSound = true;
      }
    }
  }
  for (const block of left) {
    burst(fight, block);
    const heal = Common.randomInt(min, max);
    fight.boss.heal(heal);
    const [x, y] = fight.session.worldTile(block.getLocation());
    if (ordinaryFight) {
      fight.shatteringBlocks.add(block);
      fight.boss.showHitsplat(heal, { mine: shatterHealSplat, others: shatterHealSplat });
      placeShatterPools(x, y);
    }
    fight.at(removeAfterBreakTicks, () => {
      fight.shatteringBlocks.delete(block);
      if (block.isRegistered()) Common.api.removeNpc(block);
      if (!ordinaryFight) placeShatterPools(x, y);
    });
  }
}

/** Every block goes with the fight (her death, the chamber closing). */
function clear(fight) {
  for (const block of [...fight.blocks, ...fight.shatteringBlocks]) {
    if (block.isRegistered()) Common.api.removeNpc(block);
  }
  fight.blocks.clear();
  fight.shatteringBlocks.clear();
}

// ------------------------------------------------------------------ hooks

const isBlock = (mobile) => Boolean(mobile?.__amoxliatlIce);
const isMelee = (type) => type === Common.core.CombatType.MELEE;

/** A melee hit on a block is a max hit (Wiki). */
function blockHitRoll(roll) {
  if (!isBlock(roll.target) || !isMelee(roll.combatType)) return;
  roll.forceAccurate = true;
  roll.forceMaxHit = true;
}

/** onNpcImmune: only melee hurts them (Wiki), so any other style is a 0 as it is rolled. */
function blockImmune(event) {
  if (isBlock(event.npc) && !isMelee(event.combatType)) event.immune = true;
}

/** "magic:thrall-attack": so no thrall hurts them. */
function blockThrall(event) {
  if (isBlock(event.target)) event.cancelled = true;
}

/** The same as a hit lands. */
function blockHitModify({ npc, hit }) {
  if (!isBlock(npc) || isMelee(hit.getCombatType?.())) return;
  for (const part of hit.getHits()) part.setDamage(0);
  hit.updateTotalDamage();
}

/** Melee on a block ignores the weapon's delay, and leaves one of a tick (Wiki: attack speed 1). */
function blockAttackTiming(event) {
  if (!isBlock(event.target) || !event.attacker?.isPlayer?.() || !isMelee(event.method?.type?.())) return;
  event.ignoreDelay = true;
  event.keepDelay = true;
  event.minimumDelay = 1;
}

/** Broken: it bursts as it falls (the NPC's own death takes it a tick later). */
function blockBeforeDeath(event) {
  const fight = event.npc?.__amoxliatlIce;
  if (!fight || event.preventDeath || !fight.blocks.has(event.npc)) return;
  burst(fight, event.npc);
}

/** Gone: an icy pool where it stood (captured). */
function blockDeath(event) {
  const fight = event.npc?.__amoxliatlIce;
  if (!fight) return;
  const [x, y] = fight.session.worldTile(event.npc.getLocation());
  fight.placePool(x, y);
}

function attachUnstableIce(api) {
  api.onCombatHitRoll(blockHitRoll);
  api.onNpcImmune(Common.data.npcs.iceBlock, blockImmune);
  api.onCustomEvent("magic:thrall-attack", blockThrall);
  api.onNpcHitModify(blockHitModify);
  api.onAttackTiming(blockAttackTiming);
  api.onNpcBeforeDeath(blockBeforeDeath);
  api.onNpcDeath(blockDeath);
}

module.exports = { attachUnstableIce, launch, clear, targets, rollCount };
