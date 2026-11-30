/**
 * Troll Romance: the fight with Arrg in the troll arena.
 *
 * Tiles, animations, the thrown rock and its sound are from the recorded fight (rsprox
 * local capture 106000, ticks 26548-26662); max hits from the Wiki.
 */

const ARRG = 643;
/** Where the challenger and Arrg land. */
const ARENA_ENTRY = [2914, 3611, 0];
const ARRG_SPAWN = [2910, 3611, 0];
/** The arena floor: a challenger who leaves it ends the fight. */
const ARENA = { minX: 2890, maxX: 2935, minY: 3590, maxY: 3640 };

const ATTACK_SPEED = 4;
const MAX_HIT = { melee: 38, ranged: 30 };
const ANIMATION = { melee: 284, rockThrow: 1488 };
const ROCK = { graphic: 276, startCycle: 31, endCycle: 48, height: 36, angle: 8, progress: 128 };
const ROCK_SOUND = { id: 870, radius: 10 };
/** 11 of the 28 swings in the recorded fight were thrown rocks. */
const ROCK_CHANCE = 0.4;

module.exports = function attachArrgFight(api, { onDefeated }) {
  const { Animation, CombatFactory, CombatMethod, CombatType, Location, PendingHit, Projectile, Sounds } = api.core;
  /** The Arrg each challenger is fighting. */
  const fights = new Map();

  function throwRock(npc, target) {
    npc.performAnimation(new Animation(ANIMATION.rockThrow));
    const rock = Projectile.createProjectile(npc, target, ROCK.graphic, ROCK.startCycle, ROCK.endCycle, ROCK.height, ROCK.height);
    rock.withAngle(ROCK.angle).withProgress(ROCK.progress).sendProjectile();
    const at = npc.getLocation();
    Sounds.playAreaSound({ soundId: ROCK_SOUND.id, x: at.getX(), y: at.getY(), level: at.getZ(), radius: ROCK_SOUND.radius, source: npc });
  }

  class ArrgCombat extends CombatMethod {
    constructor() {
      super();
      this.stance = CombatType.MELEE;
    }

    type() {
      return this.stance;
    }

    attackSpeed() {
      return ATTACK_SPEED;
    }

    start(npc, target) {
      this.stance = Math.random() < ROCK_CHANCE ? CombatType.RANGED : CombatType.MELEE;
      if (this.stance === CombatType.RANGED) throwRock(npc, target);
      else npc.performAnimation(new Animation(ANIMATION.melee));
    }

    hits(npc, target) {
      const ranged = this.stance === CombatType.RANGED;
      const hit = new PendingHit(npc, target, this, ranged ? 1 : 0);
      CombatFactory.applyStyleDamage(hit, ranged ? MAX_HIT.ranged : MAX_HIT.melee);
      return [hit];
    }
  }

  function end(player) {
    const npc = fights.get(player);
    if (!npc) return;
    fights.delete(player);
    player.getPacketSender().sendEntityHintRemoval();
    api.removeNpc(npc);
  }

  /** Arrg and the challenger go to the arena, with a hint arrow over him. */
  function start(player) {
    end(player);
    player.moveTo(new Location(...ARENA_ENTRY));
    const npc = api.spawnNpc({
      id: ARRG,
      x: ARRG_SPAWN[0],
      y: ARRG_SPAWN[1],
      z: ARRG_SPAWN[2],
      wanderRadius: 0,
      owner: player,
      ownerOnly: true,
    });
    if (!npc) return;
    fights.set(player, npc);
    api.core.TaskManager.submit(new api.core.CountdownTask({}, 1, () => {
      if (fights.get(player) !== npc || player.isRegistered?.() === false) return;
      player.getPacketSender().sendEntityHint(npc);
      npc.getCombat().attack(player);
    }));
  }

  /** The winner is the challenger the dying Arrg was spawned for. */
  function handleDeath({ npc }) {
    for (const [player, arrg] of fights) {
      if (arrg !== npc) continue;
      fights.delete(player);
      npc.forceChat("Arrg!");
      player.getPacketSender().sendEntityHintRemoval();
      onDefeated(player);
      return;
    }
  }

  function leftArena(player) {
    const at = player.getLocation();
    return at.getZ() !== 0 || at.getX() < ARENA.minX || at.getX() > ARENA.maxX
      || at.getY() < ARENA.minY || at.getY() > ARENA.maxY;
  }

  /** Only a map square crossed or a teleport can take a challenger off the arena floor. */
  function handleSquareChange({ player }) {
    if (player && fights.has(player) && leftArena(player)) end(player);
  }

  api.registerNpcCombatMethodProvider([ARRG], ArrgCombat, { singleton: false });
  api.onNpcBeforeDeath(handleDeath);
  api.onPlayerMapSquareChange(handleSquareChange);
  api.onPlayerLogout(({ player }) => player && end(player));
  api.onCustomEvent("player:died", ({ player }) => player && end(player));

  return { start };
};

module.exports._test = { ARRG, ARENA, ARENA_ENTRY, ARRG_SPAWN };
