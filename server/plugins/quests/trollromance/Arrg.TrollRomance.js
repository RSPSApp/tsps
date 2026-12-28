/**
 * Troll Romance: the fight with Arrg in the troll arena.
 *
 * Tiles, animations, the thrown rock, the sounds and the hint arrow are from five recorded fights
 * (rsprox.com 0fa27169aa2042b38b4e7adc9fb0ff7b ticks 26548-26662, 6a2e12566b9e46298af1fce846130f3c
 * 4272-4279, 8fa6a7185b82467daaa48024ce01b99b 2369-2375, b42dff9d4d424090bf7645134461ba64 2650-2777,
 * 78796958eaa94c7f876c99f2734fd7cf 6386-6509); max hits from the Wiki.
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
/** It lands `endCycle` plus one cycle a tile on; the height is sent times four (146). */
const ROCK = { graphic: 276, startCycle: 31, endCycle: 46, height: 36.5, angle: 8, progress: 128 };
/** A rock is heard where Arrg stands and, on the same tick, where the challenger does. */
const ROCK_SOUND = { thrown: 870, landing: 860, radius: 10 };
/** What the challenger alone hears. */
const SOUND = { melee: 2567, death: 866 };
/**
 * Not settled: 47 of the 93 swings in the five recorded fights were rocks (a 95% interval of 0.400 to
 * 0.611), and the Wiki's Troll Romance page says he "primarily uses" melee.
 */
const ROCK_CHANCE = 0.4;
/** current_hint_arrow, and its value for an arrow over an NPC. */
const HINT_VARBIT = 14192;
const HINT_NPC = 7;

module.exports = function attachArrgFight(api, { onDefeated }) {
  const { Animation, CombatFactory, CombatMethod, CombatType, Location, PendingHit, Projectile, Sounds } = api.core;
  /** The fight each challenger is in: { npc, state }, "fighting", "killed" (the last hit) or "fallen". */
  const fights = new Map();
  const hear = (player, sound) => player.getPacketSender().sendSoundEffect(sound, 1, 0, 0);

  function throwRock(npc, target) {
    npc.performAnimation(new Animation(ANIMATION.rockThrow));
    const from = npc.getLocation();
    const to = target.getLocation();
    const tiles = Math.max(Math.abs(to.getX() - from.getX()), Math.abs(to.getY() - from.getY()));
    const rock = Projectile.createProjectile(npc, target, ROCK.graphic, ROCK.startCycle, ROCK.endCycle + tiles, ROCK.height, ROCK.height);
    rock.withAngle(ROCK.angle).withProgress(ROCK.progress).sendProjectile();
    for (const [soundId, at] of [[ROCK_SOUND.thrown, from], [ROCK_SOUND.landing, to]]) {
      Sounds.playAreaSound({ soundId, x: at.getX(), y: at.getY(), level: at.getZ(), radius: ROCK_SOUND.radius, source: npc });
    }
  }

  function swing(npc, target) {
    npc.performAnimation(new Animation(ANIMATION.melee));
    if (target.isPlayer?.()) hear(target, SOUND.melee);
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
      else swing(npc, target);
    }

    hits(npc, target) {
      const ranged = this.stance === CombatType.RANGED;
      const hit = new PendingHit(npc, target, this, ranged ? 1 : 0);
      CombatFactory.applyStyleDamage(hit, ranged ? MAX_HIT.ranged : MAX_HIT.melee);
      return [hit];
    }
  }

  function setHint(player, npc) {
    player.getPacketSender().sendVarbit(HINT_VARBIT, npc ? HINT_NPC : 0);
    if (npc) player.getPacketSender().sendEntityHint(npc);
    else player.getPacketSender().sendEntityHintRemoval();
  }

  /** The challenger is gone: Arrg goes too, unless he is dying already, and then the win still counts. */
  function end(player) {
    const fight = fights.get(player);
    if (!fight) return;
    fights.delete(player);
    setHint(player, null);
    if (fight.state === "killed") onDefeated(player);
    else if (fight.state === "fighting") api.removeNpc(fight.npc);
  }

  /** Arrg and the challenger go to the arena, with a hint arrow over him from the same tick. */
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
    // He follows his challenger all over the arena: to 2901,3619, with the challenger on 2897,3619 (rsprox 243/923636
    // t4336-4372, 243/923733 t2460-2496), 13 tiles from where he starts.
    npc.setFlag("combat:keep-target");
    fights.set(player, { npc, state: "fighting" });
    npc.onRemove = () => handleGone(player, npc);
    setHint(player, npc);
    api.core.TaskManager.submit(new api.core.CountdownTask({}, 1, () => {
      if (fights.get(player)?.npc !== npc || player.isRegistered?.() === false) return;
      npc.getCombat().attack(player);
    }));
  }

  /** [challenger, fight] of the fight this Arrg was spawned for. */
  const fightOf = (npc) => [...fights].find(([, fight]) => fight.npc === npc);

  /** The last hit: he falls on a later tick, and leaving in between keeps the win. */
  function handleKilled({ npc }) {
    const found = fightOf(npc);
    if (found) found[1].state = "killed";
  }

  /** He falls: his cry, his sound and the quest's stage come with the animation. */
  function handleFall({ npc }) {
    const found = fightOf(npc);
    if (!found) return;
    const [player, fight] = found;
    npc.forceChat("Arrg!");
    hear(player, SOUND.death);
    fight.state = "fallen";
    onDefeated(player);
  }

  /**
   * He is out of the world, whatever killed him: a ring of recoil's or Vengeance's damage is credited to
   * nobody, so onNpcDeath never comes for it. Live sends nothing here and leaves current_hint_arrow as it
   * is; the arrow is taken down so that it cannot show over another NPC given his index.
   */
  function handleGone(player, npc) {
    if (fights.get(player)?.npc !== npc) return;
    fights.delete(player);
    player.getPacketSender().sendEntityHintRemoval();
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
  api.onNpcBeforeDeath(handleKilled);
  api.onNpcDeathAnimation(handleFall);
  api.onPlayerMapSquareChange(handleSquareChange);
  api.onPlayerLogout(({ player }) => player && end(player));
  api.onCustomEvent("player:died", ({ player }) => player && end(player));

  return { start };
};

module.exports._test = { ARRG, ARENA, ARENA_ENTRY, ARRG_SPAWN };
