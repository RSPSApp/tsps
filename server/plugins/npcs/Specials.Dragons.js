"use strict";

/**
 * Adamant and rune dragons: their ranged and magic attacks and their two specials each, on top
 * of the bite and the breath every metallic dragon has (Dragons.plugin.js). Values live in
 * data/metallic-dragon-specials.json; docs/metallic-dragon-specials.md has the sources.
 *
 * Wiki (Adamant dragon): a poison projectile "lands on the player's position and splits into two
 * more projectiles", 14-25 each, 4-8 under any poison protection, dodged by moving three squares
 * away; and a ranged attack with the Blood Forfeit effect of enchanted ruby bolts: the dragon
 * gives up 10% of its current hitpoints to deal 20% of the player's, through Protect from Missiles.
 * Wiki (Rune dragon): two electric bolts land around the player and hone in on them, 4-7 a tick,
 * 1-2 with insulated boots; and Life Leech, a ranged attack up to 40 through Protect from Missiles
 * that heals the dragon for the damage it deals.
 *
 * rsprox recordings 579 (adamant) and 1851 (rune) give the rest: every attack starts with
 * animation 81; the projectiles, their shapes and flight times; the poison bolt landing 5 ticks
 * after launch with its two splits on random tiles beside it 1 and 2 ticks later, each hitting
 * the 3x3 around it; the two sparks (NPC rune_dragon_electovortex) landing on a random tile within
 * 1 of the player 3 ticks after launch and on one exactly 2 away a tick later, chasing the player
 * a step a tick, hitting when within 1 tile, gone after 4 ticks; neither special lands or spawns
 * anything once the dragon is dead; the bolt specials' graphic on the player (754 Blood Forfeit, 753 Life Leech),
 * the dragon's own Blood Forfeit hit a tick after launch and the leech's heal splat at launch.
 */
const fs = require("fs");
const path = require("path");

const INSULATED_BOOTS_NAME = "Insulated boots";
/** The chosen attack: the bite and the breath are Dragons.plugin.js's own. */
const Attack = Object.freeze({
  MELEE: "melee",
  DRAGONFIRE: "dragonfire",
  MAGIC: "magic",
  RANGED: "ranged",
  BOLT: "bolt",
  TILE: "tile",
});

let api = null;
let DATA = null;
/** npc id -> "adamant" | "rune" */
let KIND_BY_ID = null;

function core() {
  return api.core;
}

function data() {
  DATA ??= JSON.parse(fs.readFileSync(path.join(__dirname, "data", "metallic-dragon-specials.json"), "utf8"));
  return DATA;
}

/** npc id -> its kind, from the data's ids (the house's rune dragon, 8027, is not among them). */
function kindsById() {
  if (KIND_BY_ID) return KIND_BY_ID;
  KIND_BY_ID = new Map();
  for (const [kind, dragon] of Object.entries(data().dragons)) {
    for (const id of dragon.ids) KIND_BY_ID.set(id, kind);
  }
  return KIND_BY_ID;
}

function dragonIds() {
  return [...kindsById().keys()];
}

function kindOf(npc) {
  return kindsById().get(npc?.getId?.()) ?? null;
}

function alive(entity) {
  return !!entity?.isRegistered?.() && (entity.getHitpoints?.() ?? 0) > 0;
}

/** The tiles a mobile covers: [minX, minY, maxX, maxY]. */
function footprint(mobile) {
  const at = mobile.getLocation();
  const size = Math.max(1, mobile.getSize?.() ?? 1);
  return [at.getX(), at.getY(), at.getX() + size - 1, at.getY() + size - 1];
}

/** Tiles between the two bodies (0 under it, 1 touching, diagonals too). */
function gap(npc, target) {
  const [ax, ay, bx, by] = footprint(npc);
  const [cx, cy, dx, dy] = footprint(target);
  return Math.max(0, cx - bx, ax - dx, cy - by, ay - dy);
}

function chebyshev(a, b) {
  return Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY()));
}

/**
 * Picks the attack. Beside the body it bites a quarter of the time (rec 579: 266 of 1103,
 * rec 1851: 125 of 496); otherwise by the recorded mix, and a ranged shot is the bolt special at
 * the recorded share. `random` is Math.random, a parameter for the tests.
 */
function chooseAttack(kind, beside, random = Math.random) {
  const dragon = data().dragons[kind];
  if (beside && random() < data().meleeChanceBeside) return Attack.MELEE;
  const weights = Object.entries(dragon.weights);
  const total = weights.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  let chosen = weights[weights.length - 1][0];
  for (const [name, weight] of weights) {
    if (roll < weight) {
      chosen = name;
      break;
    }
    roll -= weight;
  }
  if (chosen === Attack.RANGED && random() < dragon.boltChance) return Attack.BOLT;
  return chosen;
}

/** Where its shots leave from: a tile from its centre toward the target (rec 579/1851 sources). */
function launchTile(npc, toward) {
  const centre = core().Projectile.centreOf(npc);
  return centre.transform(Math.sign(toward.getX() - centre.getX()), Math.sign(toward.getY() - centre.getY()));
}

/** The projectile's end cycle: fixed, or `base` + `perTile` a tile from where it leaves. */
function endCycle(shape, from, to) {
  return shape.end ?? shape.base + shape.perTile * chebyshev(from, to);
}

/**
 * Ticks from launch to the hit: the whole ticks in its end cycle (rec 579/1851, isolated attacks:
 * dragonfire end 56 -> 1, 86 -> 2, 116 -> 3; magic 56 -> 1, 61-86 -> 2; ranged 90 -> 3, the bolts
 * 60 -> 2). Projectile.ticksToLand rounds up, a tick late for these.
 */
function landTicks(end) {
  return Math.max(1, Math.floor(end / 30));
}

/** Sends a captured projectile shape; `lockon` is the target it follows, or null for a tile. */
function sendShape(npc, shape, from, to, lockon, end = endCycle(shape, from, to)) {
  const { Projectile } = core();
  // Heights are sent four times over (PacketSender.sendProjectile); the data holds captured values.
  new Projectile(from, to, lockon, shape.id, shape.start, end,
    shape.startHeight / 4, shape.endHeight / 4, npc.getPrivateArea?.() ?? null)
    .withAngle(shape.angle).withProgress(shape.progress).sendProjectile();
  return end;
}

function viewers(npc) {
  return npc.getPlayersWithinDistance?.(25) ?? [];
}

function tileGraphic(npc, id, tile) {
  const gfx = core().Graphic.delayed(id, 0);
  for (const viewer of viewers(npc)) viewer.getPacketSender().sendGraphic(gfx, tile);
}

/** A launch sound to the player under attack, as NpcCombatSounds sends one (rec 579/1851: `synth_sound` on the launch tick). */
function launchSound(target, sound) {
  if (!sound || target?.isPlayer?.() !== true) return;
  core().Sounds.sendSound(target, new (core().Sound)(sound.id, 1, sound.delay ?? 0, 0));
}

function areaSound(npc, sound, tile, delay = 0) {
  for (const viewer of viewers(npc)) {
    viewer.getPacketSender().sendAreaSound(sound.id, tile.getX(), tile.getY(), tile.getZ(), 1, delay, sound.range);
  }
}

/** Runs `execute(tick)` on each of the next `ticks` ticks (1-based) until it returns false. */
function everyTick(ticks, owner, execute) {
  const { Task, TaskManager } = core();
  let tick = 0;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1, owner, false);
    }

    execute() {
      tick++;
      if (execute(tick) === false || tick >= ticks) this.stop();
    }
  })());
}

function later(ticks, owner, execute) {
  everyTick(ticks, owner, (tick) => {
    if (tick < ticks) return true;
    execute();
    return false;
  });
}

/** Damage that no prayer or roll touches, with the given hitmask, from `source` (its killer, if it kills). */
function damagePlayer(player, amount, mask, source) {
  if (!alive(player) || amount <= 0) return;
  const hit = new (core().HitDamage)(amount, mask).markMonsterHit();
  hit.setSource?.(source);
  player.getCombat().getHitQueue().addPendingDamage([hit]);
}

function roll([min, max]) {
  return core().Misc.randomInclusive(min, max);
}

function maxHitLabelled(npc, label) {
  const entry = (npc.getCurrentDefinition?.()?.getMaxHits?.() ?? [])
    .find((hit) => typeof hit.label === "string" && hit.label.toLowerCase() === label.toLowerCase());
  return Number.isInteger(entry?.maxHit) ? entry.maxHit : null;
}

function poisonProtected(player) {
  return player.getCombat?.().getPoisonClock?.().finished?.() === false;
}

function wearsInsulatedBoots(player) {
  const boots = player.getEquipment?.().get(core().Equipment.FEET_SLOT);
  return boots?.getDefinition?.()?.getName?.() === INSULATED_BOOTS_NAME;
}

/** The target still where the special was aimed: alive, logged in, on the dragon's floor. */
function stillThere(npc, player) {
  return alive(player) && player.getLocation().getZ() === npc.getLocation().getZ()
    && player.getPrivateArea?.() === npc.getPrivateArea?.();
}

/**
 * The poison bolt: lands on the player's tile 5 ticks after launch, then splits onto two random
 * tiles beside it a tick and two ticks later. Each landing hits the player if they are within a
 * tile of it: 14-25, 4-8 under poison protection (Wiki), as a poison splat; it never poisons
 * (Wiki: not poisonous; rec 579 tick 1244, unprotected, the poison varp stays 0).
 */
function poisonBolt(npc, player) {
  const tile = data().dragons.adamant.tile;
  const z = npc.getLocation().getZ();
  const centre = new (core().Location)(player.getLocation().getX(), player.getLocation().getY(), z);
  sendShape(npc, tile.projectile, launchTile(npc, centre), centre, null);
  launchSound(player, tile.launchSound);
  later(tile.landTicks, npc, () => {
    if (!alive(npc)) return; // rec 579 tick 9477: a dragon dead before the landing throws nothing
    land(npc, player, centre, tile);
    const beside = shuffledNeighbours(centre).slice(0, tile.splits.length);
    tile.splits.forEach((split, i) => {
      const to = beside[i];
      sendShape(npc, { ...tile.splitShape, start: split.start, end: split.end }, centre, to, null, split.end);
      // rec 579: a dragon dead on the landing tick lands neither split (15 of 15), dead a tick later only the first (26 of 26).
      later(split.landTicks, npc, () => alive(npc) && land(npc, player, to, tile));
    });
  });
}

function land(npc, player, at, tile) {
  tileGraphic(npc, tile.graphic, at);
  areaSound(npc, tile.sound, at);
  if (!stillThere(npc, player) || chebyshev(player.getLocation(), at) > tile.reach) return;
  const damage = roll(poisonProtected(player) ? tile.protectedDamage : tile.damage);
  damagePlayer(player, damage, core().HitMask.GREEN, npc);
}

function shuffledNeighbours(centre) {
  const tiles = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) if (dx || dy) tiles.push(centre.transform(dx, dy));
  }
  for (let i = tiles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
  }
  return tiles;
}

/** A random tile whose distance from `centre` is within [min, max] (rec 1851: 3x3, then the ring at 2). */
function tileInRing(centre, [min, max]) {
  const tiles = [];
  for (let dx = -max; dx <= max; dx++) {
    for (let dy = -max; dy <= max; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) >= min) tiles.push(centre.transform(dx, dy));
    }
  }
  return tiles[Math.floor(Math.random() * tiles.length)];
}

/** Rune dragon: two bolts land near the player and each becomes a spark (rec 1851). */
function electricBolts(npc, player) {
  const tile = data().dragons.rune.tile;
  const z = npc.getLocation().getZ();
  const centre = new (core().Location)(player.getLocation().getX(), player.getLocation().getY(), z);
  for (const bolt of tile.bolts) {
    const to = tileInRing(centre, bolt.ring);
    sendShape(npc, bolt.projectile, launchTile(npc, centre), to, null);
    // rec 1851: a dragon dead by the landing tick spawns nothing.
    later(bolt.landTicks, npc, () => alive(npc) && spark(npc, player, to, tile));
  }
}

/**
 * One spark for its 4 ticks: it hits on each of them when within a tile of the player, then
 * steps toward them (rec 1851: 373 sparks, all removed 4 ticks after they appeared). A spark
 * outlives its dragon; it stops hitting a player who has gone.
 */
function spark(npc, player, at, tile) {
  const npcSpark = api.spawnNpc({ id: tile.spark.npc, x: at.getX(), y: at.getY(), z: at.getZ(), wanderRadius: 0 });
  if (!npcSpark) return;
  if (npc.getPrivateArea?.()) npcSpark.setPrivateArea?.(npc.getPrivateArea());
  areaSound(npc, tile.spawnSound, at);
  const strike = () => {
    const here = npcSpark.getLocation();
    areaSound(npc, tile.crackleSound, here);
    if (!stillThere(npcSpark, player) || chebyshev(player.getLocation(), here) > tile.spark.reach) return;
    damagePlayer(player, roll(wearsInsulatedBoots(player) ? tile.insulatedDamage : tile.damage), core().HitMask.RED, npc);
  };
  strike();
  everyTick(tile.spark.lifeTicks, npcSpark, (tick) => {
    if (tick >= tile.spark.lifeTicks) {
      api.removeNpc(npcSpark);
      return false;
    }
    stepToward(npcSpark, player);
    strike();
    return true;
  });
}

/**
 * A step toward a tile beside the player, not diagonal to them (rec 1851: sparks end on the
 * player's edges, and one that lands on the player steps off). Diagonal steps first, as NPCs
 * chase, when the tile is free. The step is only queued: the spark moves in its own NPC turn, after
 * this tick's hit, which reads the tile it stood on (rec 1851: no hit on the 35 ticks a lone spark
 * walked into reach).
 */
function stepToward(npcSpark, player) {
  if (!stillThere(npcSpark, player)) return;
  const from = npcSpark.getLocation();
  const to = player.getLocation();
  const dx = to.getX() - from.getX();
  const dy = to.getY() - from.getY();
  const queue = npcSpark.getMovementQueue();
  const free = (stepX, stepY) => queue.canWalkTo(from.transform(stepX, stepY), from);
  let step = null;
  if (dx === 0 && dy === 0) {
    step = [[-1, 0], [1, 0], [0, -1], [0, 1]].sort(() => Math.random() - 0.5).find(([x, y]) => free(x, y));
  } else if (Math.abs(dx) + Math.abs(dy) === 1) {
    return;
  } else if (Math.abs(dx) === 1 && Math.abs(dy) === 1) {
    step = [[Math.sign(dx), 0], [0, Math.sign(dy)]].find(([x, y]) => free(x, y));
  } else {
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    const options = [[sx, sy], [sx, 0], [0, sy]].filter(([x, y]) => (x || y)
      && !(from.getX() + x === to.getX() && from.getY() + y === to.getY()));
    step = options.find(([x, y]) => free(x, y));
  }
  if (!step) return;
  queue.walkStep(step[0], step[1]);
}

/**
 * The attack method for adamant and rune dragons, built on the metallic dragon's so the bite and
 * the breath stay its own. One is made per attack (singleton: false).
 */
function createMethod(MetallicDragonCombatMethod) {
  return class AdamantRuneDragonCombatMethod extends MetallicDragonCombatMethod {
    constructor() {
      super();
      this.attack = Attack.MELEE;
      this.kind = null;
      this.landTicks = 1;
      this.endCycle = 0;
    }

    type() {
      switch (this.attack) {
        case Attack.MAGIC:
          return core().CombatType.MAGIC;
        case Attack.RANGED:
        case Attack.BOLT:
        case Attack.TILE:
          return core().CombatType.RANGED;
        default:
          return super.type();
      }
    }

    /** The bite and the breath are the base class's; this picks among all six. */
    selectAttack(character, target) {
      this.kind = kindOf(character);
      const beside = gap(character, target) <= 1;
      // Through the export, so a test can pick the attack.
      this.attack = this.kind ? module.exports.chooseAttack(this.kind, beside) : Attack.MELEE;
      // The specials aim at a player (their tiles, hitpoints, boots and poison protection).
      if (!target?.isPlayer?.() && (this.attack === Attack.TILE || this.attack === Attack.BOLT)) this.attack = Attack.RANGED;
      if (this.attack === Attack.MELEE || this.attack === Attack.DRAGONFIRE) {
        this.useDragonfire = this.attack === Attack.DRAGONFIRE && target?.isPlayer?.() === true;
        // Breath is for players (Dragons.plugin.js); at an NPC out of reach it shoots instead.
        if (this.attack === Attack.DRAGONFIRE && !this.useDragonfire) this.attack = beside ? Attack.MELEE : Attack.RANGED;
        this.currentAttackType = this.useDragonfire ? core().CombatType.MAGIC : core().CombatType.MELEE;
      } else {
        this.useDragonfire = false;
      }
    }

    sendDragonfire(character, target) {
      const shape = data().dragonfire.projectile;
      const from = launchTile(character, target.getLocation());
      const end = sendShape(character, shape, from, target.getLocation(), target);
      areaSound(character, data().launch.sound, core().Projectile.centreOf(character));
      return end;
    }

    dragonfireLandTicks(character, target) {
      const shape = data().dragonfire.projectile;
      return landTicks(endCycle(shape, launchTile(character, target.getLocation()), target.getLocation()));
    }

    /** Each attack sends its own launch sound below; there is no npc-combat-sounds entry to add. */
    playsOwnAttackSound() {
      return true;
    }

    start(character, target) {
      this.selectAttack(character, target);
      if (this.attack === Attack.MELEE) launchSound(target, data().biteSound);
      if (this.attack === Attack.MELEE || this.attack === Attack.DRAGONFIRE) {
        return this.launchSelected(character, target);
      }
      const dragon = data().dragons[this.kind];
      character.performAnimation(new (core().Animation)(data().launch.anim));
      const to = target.getLocation();
      const from = launchTile(character, to);
      if (this.attack === Attack.TILE) {
        if (dragon.tile.kind === "poison") poisonBolt(character, target.getAsPlayer());
        else electricBolts(character, target.getAsPlayer());
        return;
      }
      const shape = this.attack === Attack.MAGIC ? dragon.magic.projectile
        : this.attack === Attack.BOLT ? dragon.bolt.projectile : dragon.ranged.projectile;
      const end = sendShape(character, shape, from, to, target);
      // Life Leech's sound goes with its graphic, on a hit only (boltHit).
      if (this.attack !== Attack.BOLT) launchSound(target, this.attack === Attack.MAGIC ? dragon.magic.sound : dragon.ranged.sound);
      this.landTicks = landTicks(end);
      this.endCycle = end;
    }

    hits(character, target) {
      if (this.attack === Attack.MELEE || this.attack === Attack.DRAGONFIRE) return super.hits(character, target);
      if (this.attack === Attack.TILE) return [];
      const dragon = data().dragons[this.kind];
      if (this.attack === Attack.BOLT) return [this.boltHit(character, target, dragon.bolt)];
      const style = this.attack === Attack.MAGIC ? dragon.magic : dragon.ranged;
      const hit = new (core().PendingHit)(character, target, this, this.landTicks);
      const max = maxHitLabelled(character, style.label);
      if (max !== null && hit.isAccurate()) hit.setTotalDamage(core().Misc.randomInclusive(0, max));
      if (this.attack === Attack.MAGIC) {
        // rec 579/1851: the impact or the splash goes out at launch, delayed to the landing, height 92.
        const id = hit.isAccurate() ? style.impact : style.splash;
        target.performGraphic?.(core().Graphic.delayed(id, this.endCycle, style.impactHeight));
      }
      return [hit];
    }

    /**
     * Blood Forfeit and Life Leech: through Protect from Missiles (Wiki), the graphic and sound at launch
     * (rec 579/1851). Blood Forfeit always shows them (754 on 514 of 517 end-60 shots); Life Leech only
     * when it hits (753 and 205 on 51 of 206, and 141 of the 155 without them landed a 0).
     */
    boltHit(character, target, bolt) {
      const show = () => {
        target.performGraphic?.(core().Graphic.delayed(bolt.graphic, bolt.projectile.end));
        launchSound(target, bolt.sound);
      };
      if (bolt.kind === "bloodForfeit") {
        show();
        const hit = new (core().PendingHit)(character, target, this, { delay: this.landTicks, rollAccuracy: false });
        hit.setTotalDamage(Math.floor((target.getHitpoints?.() ?? 0) * bolt.targetPercent / 100));
        hit.markProtectionBypassed();
        // rec 579: the dragon's own hit lands a tick after launch, 10% of its current hitpoints (29 of 295),
        // taken then, so it can never kill it.
        later(1, character, () => {
          const cost = Math.floor((character.getHitpoints?.() ?? 0) * bolt.selfPercent / 100);
          if (alive(character) && cost > 0) {
            character.getCombat().getHitQueue().addPendingDamage([new (core().HitDamage)(cost, core().HitMask.RED)]);
          }
        });
        return hit;
      }
      const hit = new (core().PendingHit)(character, target, this, this.landTicks);
      const max = maxHitLabelled(character, bolt.label);
      // Capped at the player's hitpoints, as the roll would be: the heal is the damage dealt (Wiki).
      if (max !== null) {
        hit.setTotalDamage(hit.isAccurate() ? core().Misc.randomInclusive(0, max) : 0);
        hit.getHits()[0].capTo(target.getHitpoints?.() ?? Infinity);
        hit.updateTotalDamage();
      }
      hit.markProtectionBypassed();
      if (hit.isAccurate()) show();
      // rec 1851 tick 111: the heal splat on the dragon on the tick it shoots.
      heal(character, hit.getTotalDamage(), bolt.healSplat);
      return hit;
    }

    handleAfterHitEffects(hit) {
      if (this.attack === Attack.MELEE || this.attack === Attack.DRAGONFIRE) return super.handleAfterHitEffects(hit);
    }
  };
}

/** The leech's heal: up to its hitpoints, with the heal splat (rec 1851: at launch). */
function heal(npc, amount, splat) {
  if (!alive(npc) || amount <= 0) return;
  const max = npc.getMaxHitpoints();
  const healed = Math.min(amount, max - npc.getHitpoints());
  if (healed <= 0) return;
  npc.setHitpoints(npc.getHitpoints() + healed);
  npc.showHitsplat?.(healed, { mine: splat, others: splat });
}

function init(pluginApi) {
  api = pluginApi;
}

module.exports = {
  Attack,
  chooseAttack,
  launchSound,
  init,
  createMethod,
  dragonIds,
  _test: { chooseAttack, launchTile, endCycle, tileInRing, shuffledNeighbours, stepToward, kindOf, data },
};
