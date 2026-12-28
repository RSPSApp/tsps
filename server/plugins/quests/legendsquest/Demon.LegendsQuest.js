/**
 * Legends' Quest: Nezikchened (3962) and his three fights, and what attacking Ungadulu does.
 *
 * Every message, kind, animation, sound, projectile value and tick gap below is the user's capture
 * "Legends' Quest" (rev 243) unless marked Wiki or Ours; the tick numbers are that recording's.
 *
 * `common.units.demon.summon(player, fight, tile, options)` is called by the unit whose box ends in him:
 * - "octagram" (t3393-3599): he rises on Ungadulu, one tile west of the shaman's tile, as Ungadulu falls
 *   (837, up again 11 ticks later). "Thy faith will help you little here." overhead and in chat, "A sense
 *   of hopelessness fills your body...", the Prayer drain (55 -> 1). At 0 HP (t3582) he stays up: a tick
 *   later stage 12, his first line and "The demon starts to chant..."; +3 his second line; +3 the bolt
 *   (projectile 127, 128 on him, sound 2340 three times); +1 his laugh; +3 the player is hit (13 through
 *   Protect from Magic) and let go as he plays 67 with sound 403; +6 "The demon vanishes..." and he is gone.
 * - "spring" (t6872-7122): three tiles west and one north of the Boulder's tile. "You feel a terrible sense
 *   of loss...", with the Holy Force "The Holy Force spell seems to weaken the demon.", "Perish, Vacu!",
 *   "A sense of loss and dread comes over you.", the drain (53 -> 27 with the Holy Force). One swing of the
 *   fight was a thrown dark dagger (t6957, dodged). At 0 HP (t7109): +1 stage 22, "The demon seems very
 *   angry now..." and an overhead only; +3 his second line and "You deliver a final, devastating blow.";
 *   +3 the last line, "Nezikchened's unearthly frame crumbles into dust.", 67 and 403; +6 gone.
 * - "totem" (t8014-8154): three tiles north of the pole's tile, stage 32. The player is held for 16 ticks
 *   while he speaks (t+0, +3, +8, +10, +14), screams (+6) and drains Prayer (+12, 46 -> 12); his swings in
 *   that time (t8015, t8020, t8026) all land as the hold ends (t8030). At 0 HP (t8135): +1 "You deliver the
 *   final killing blow to the foul demon." and stage 35; +3, +6, +9 his lines; +12 the player's "Yeah, yeah,
 *   whatever." as he plays 67; +6 "Heard it all before." and he is gone.
 *
 * Combat (t3397-3579, t6882-7109, t8015-8135): melee 64 with sound 400 every 5 ticks; out of reach, after a
 * while, projectile 195 every 5 ticks with area sound 132 (range 10) and animation 69, which Protect from
 * Magic turned into a splash (85, sound 227) 46 times out of 46. Block 65 and death 67 are his entry in
 * npc-combat-defs.json; his stats, max hit 18 and speed are the monster dump's (Wiki: Nezikchened).
 *
 * The totem on the dark path (Viyeldi slain): rsprox.com e3c9417b978a45c0ba8c3d662e8fe1f9 t2186-2553 and
 * fa746e61c0834004a78ca44d04ed3a17 t7889-8161. Speech and handoffs agree. Approach and fight lengths vary. He comes near the player, speaks as above for
 * six ticks, then chants (+6, +9, +12) and "The demon is summoning the dead heroes..." (+15); at +18 the player is let
 * go, his four swings of that time land, he is gone and the hero stands near the player with his first line. Two ticks
 * later the hero's second line, and he fights. A tick after a hero's last hit the player is held again; the hero, who has
 * no death, speaks (San Tojalon two ticks apart, the others three), swings on for show unless he is Ranalph and is gone with his last line.
 * Three ticks later the demon is back with the whole speech, for the next hero or, after the third, for his own fight.
 *
 * He is the player's own NPC. A fight that ends any other way than his defeat (logout, death, walking off,
 * too long) removes him and leaves the stage where it was, so the caller's step summons him again.
 *
 * Attacking Ungadulu inside the octagram (t3602-3610): two ticks after the click "Ungadulu casts a
 * spell!", his overhead, zap 82 and 707; a tick later the player is thrown out of the octagram (735); four
 * ticks later the messagebox and a hit of 9.
 */

const FIGHT = Object.freeze({ OCTAGRAM: "octagram", SPRING: "spring", TOTEM: "totem" });
const NAME = "Nezikchened";

/** Where his south-west tile is from the caller's tile: Ungadulu's (t3393), the Boulder's (t6872), the pole's (t8014). */
const SPAWN_OFFSET = Object.freeze({ octagram: [-1, 0], spring: [-3, 1], totem: [0, 3] });
/** The caller's tiles in the capture, used when a caller passes none. */
const DEFAULT_TILE = Object.freeze({ octagram: [2791, 9327, 0], spring: [2386, 4689, 0], totem: [2852, 2917, 0] });

const ANIM = Object.freeze({
  ATTACK: 64, // demon_attack
  CAST: 69, // demon_casting
  DEATH: 67, // demon_death
  RESET: -1,
  UNGADULU_FALLS: 837, // human_death_backwards
  UNGADULU_CASTS: 707, // human_castzap
  BLOWN_BACK: 735, // human_blown_middle
});
const SOUND = Object.freeze({
  ATTACK: 400, // demon_attack
  DEATH: 403, // demon_death
  CAST: 132, // earthstrike_cast_and_fire, an area sound of range 10 on his tile
  SPLASH: 227, // spellfail
  BOLT: 2340, // fire_bolt_all, three times
});
const GFX = Object.freeze({
  FLAMESTRIKE: 195, // nezik_flamestrike_travel
  SPLASH: 85, // failedspell_impact
  BOLT: 127, // firebolt_travel
  BOLT_IMPACT: 128, // firebolt_impact
  ZAP: 82,
});
/** Both projectiles: launched at 51, landing at 46 + 10 a tile from his south-west tile, 172 -> 124, angle 16, progress 64. */
const FLIGHT = Object.freeze({ delay: 0, speed: 20, startHeight: 43, endHeight: 31, angle: 16, progress: 64 });
const IMPACT_HEIGHT = 124;
const ZAP_HEIGHT = 100;
const CAST_SOUND_RANGE = 10;

const ATTACK_SPEED = 5; // Wiki: Nezikchened
const MAX_HIT = 18; // Wiki: Nezikchened ("Melee & Magic")
const MAGIC_RANGE = 10;
/**
 * Ours: he starts casting once the player has been out of his reach this long. The capture's two waits
 * were 22 ticks after his last swing (t3407 -> t3429) and 26 after his last step (t8036 -> t8062).
 */
const CAST_AFTER_TICKS = 20;

/**
 * The Prayer he takes as he appears, of the points the player has: floor(points * percent / 100) + plus.
 * Capture: 55 -> 1 in the octagram, 53 -> 27 at the spring with the Holy Force, 46 -> 12 at the totem.
 */
const DRAIN = Object.freeze({
  // Wiki: Legends' Quest ("90%"). Ours: the five points more, which the capture's 55 -> 1 needs.
  octagram: { percent: 90, plus: 5 },
  // Wiki: Legends' Quest ("At the start of the battle, your Prayer will be halved").
  springHolyForce: { percent: 50, plus: 0 },
  // Ours: without the Holy Force no source gives the amount; the totem's.
  spring: { percent: 75, plus: 0 },
  totem: { percent: 75, plus: 0 },
});

/** Ours: no source gives how often he throws the dagger; the capture's fight had one throw in 46 swings. */
const DAGGER_CHANCE = 1 / 40;
/** Wiki: Nezikchened ("25% of your current Hitpoints"). */
const DAGGER_PERCENT = 25;
/** Wiki: Nezikchened, the dodge chart (low 0, high 254 of 256, by Agility level). */
const DAGGER_DODGE = Object.freeze({ low: 0, high: 254 });

/** Ours: the bolt's hit. The capture's was 13 through Protect from Magic; Wiki: Nezikchened says "upwards of 20". */
const BOLT_HIT = Object.freeze([1, 20]);
/** Ours: one sample (t3609); Wiki: Transcript of Legends' Quest says "a small amount of damage". */
const UNGADULU_HIT = 9;
const DEATH_TICKS = 6;
const UNGADULU_DOWN_TICKS = 11;
const UNGADULU_ZAP_DELAY = 2;
/** The totem fight's hold: his lines at +0 and +3, then the gaps below, and the hold ends 2 after the last. */
const TOTEM_HOLD_TICKS = 16;

/** Ours: Wiki: Legends' Quest says only that he resets "if you don't kill [him] fast enough"; the capture's longest fight took 238 ticks. */
const TIMEOUT_TICKS = 1000;
/** Ours: he goes when the player is this far from him (out of sight) or on another plane. */
const LEAVE_RANGE = 20;

/**
 * The octagram's floor (the fire walls 2908/2909 round (2792.5, 9328.5)): the square and its four points.
 */
const OCTAGRAM = Object.freeze({ minX: 2789, maxX: 2796, minY: 9325, maxY: 9332, plane: 0 });
const OCTAGRAM_POINTS = Object.freeze([[2788, 9328], [2788, 9329], [2797, 9328], [2797, 9329], [2792, 9324], [2793, 9324], [2792, 9333], [2793, 9333]]);
/**
 * Where Ungadulu's spell lands the player: (2797, 9323) from (2795, 9326) in the capture (t3605).
 * Ours: the other three quarters of the octagram land on that tile mirrored through its centre lines.
 */
const BLOWN_TO = Object.freeze({ west: 2788, east: 2797, south: 9323, north: 9334 });
/** exactmove delay1 = 31, delay2 = 73 (t3605); the animation starts 30 cycles in. */
const BLOWN_SPEED = Object.freeze([31, 73]);
const BLOWN_ANIM_DELAY = 30;
const BLOWN_TICKS = 4;

/** Wiki: Legends' Quest ("from the strongest to weakest in terms of combat level"). */
const HERO_ORDER = Object.freeze(["SAN_TOJALON", "IRVIG_SENAY", "RANALPH_DEVERE"]);
/**
 * Heroes beaten at the totem, one bit each in HERO_ORDER. Wiki: Legends' Quest ("if you kill the three undead warriors and then
 * leave, you will not have to fight them again upon returning"). Ours: each one alone is kept as well, and counts however he
 * is brought to 0 (recoil, poison, Vengeance): he is the player's own NPC and no source has a rule for it.
 */
const HEROES_ATTRIBUTE = "legends-quest:totem-heroes";
/** From a hero's coming to his second line and his fight (e3c9417b t2204-2206), and from his going to the demon's (t2274-2277). */
const HERO_SPEAKS_TICKS = 2;
const DEMON_BACK_TICKS = 3;
/**
 * How far from the player he and the heroes appear on the dark path. Ours: any such tile he can get at them from;
 * the fourteen recorded ones are one to three tiles off, with no order to them, and none keeps him behind the pole.
 */
const NEAR_TILES = 3;
// Both observed offsets from the player for each chant. The final return is at the same tile
// relative to the pole in both recordings (2851,2919 at t2537/8144).
const CHANT_OFFSETS = Object.freeze({
  SAN_TOJALON: [[-3, 2], [-2, 0]],
  IRVIG_SENAY: [[-1, 3], [1, 2]],
  RANALPH_DEVERE: [[-1, 0], [1, -1]],
});
const FINAL_OFFSET = [-1, 2];
/** In tiles, as the cache has them. */
const SIZE = Object.freeze({ DEMON: 3, HERO: 1 });
const HERO_SWING = Object.freeze({ SOUND: 776 /* skeleton_attack */, TICKS: 4 });

const TEXT = Object.freeze({
  FAITH: "Thy faith will help you little here.",
  HOPELESS: "A sense of hopelessness fills your body...",
  // Wiki: Transcript of Legends' Quest (Ungadulu soaked in holy water before the book).
  SMOKING: "The holy water starts smoking on the demon's skin.",
  BURNS: "Argh! It burns...!",
  RETURN: "Ha ha ha... I shall return for thee when the time is right.",
  CHANT: "The demon starts to chant...",
  TASTE: "But I will leave thee with a taste of my power...",
  BOLT: "As he finishes the incantation, a powerful bolt of energy strikes you.",
  // Live puts his name in the overhead as well (t3590).
  LAUGH: "Nezikchened: Ha ha ha ha ha!",
  VANISHES: "The demon vanishes, leaving nothing but a pile of ashes where he stood.",
  LOSS: "You feel a terrible sense of loss...",
  WEAKENED: "The Holy Force spell seems to weaken the demon.",
  PERISH: "Perish, Vacu!",
  DREAD: "A sense of loss and dread comes over you.",
  DAGGER: "The demon takes out a dark dagger and throws it at you.",
  DAGGER_DODGED: "But you neatly manage to dodge the attack.",
  // Wiki: Transcript of Legends' Quest.
  DAGGER_HIT: "The dagger hits you with an agonising blow.",
  ANGRY: "The demon seems very angry now...",
  FOUL: "Argh! Foul Vacu!",
  CHALLENGE: "Still thou seekst to challenge me?!",
  FINAL_BLOW: "You deliver a final, devastating blow.",
  NOT_OVER: "This isn't over, Vacu...",
  CRUMBLES: "Nezikchened's unearthly frame crumbles into dust.",
  DEFILE: "And now thou seekst to defile my sanctuary...",
  LESSON: "I will teach thee a final lesson!",
  RAGE: "The demon screams in rage...",
  GRAAARGH: "Graaaaargh!",
  KILL_THEE: "I'll kill thee myself!",
  GREAT_LOSS: "You feel a great sense of loss...",
  KILLING_BLOW: "You deliver the final killing blow to the foul demon.",
  NOOO: "Noooooooooo...",
  MORTAL: "To be beaten by a mere mortal...",
  REVENGE: "I will have... my... revenge...",
  WHATEVER: "Yeah, yeah, whatever.",
  HEARD_IT: "Heard it all before.",
  // e3c9417b t2192-2206; the spaces are live's.
  HERO_CHANT: "The demon begins to chant...",
  PROTECTORS: "Protectors of the sacred water, ye alive in death, ",
  DO_NOT_REST: "do not rest while this Vacu draws breath!",
  HERO_SUMMONING: "The demon is summoning the dead heroes from the Viyeldi caves!",
  HERO_CORRUPTED: "Corrupted are we now Viyeldi is slain..",
  // Overhead and in chat live words it differently.
  HERO_SLAVES: "Slaves to this demon, forced to bring pain...",
  HERO_SLAVES_CHAT: "Slaves to this demon and forced to bring pain...",
  UNGADULU_SPELL: "Ungadulu casts a spell!",
  UNGADULU_SHAMAN: "Hey! That's no way to treat a shaman.",
  UNGADULU_BOLT: "Ungadulu unleashes a bolt of magical energy at you. You're knocked out of the octagram by the power of the spell.",
  // Wiki: Transcript of Legends' Quest ("Attempting to attack Ungadulu", possessed and freed).
  UNGADULU_DIE: "Ha ha ha ha! Die, Vacu!",
  UNGADULU_FOOLISH: "Foolish Vacu... come for me again and thou shalt taste more of my power!",
  UNGADULU_ELDERS: "I hope that teaches you to respect your elders!",
  UNGADULU_FLAMES: "You feel certain that your weapon would melt if you tried to attack through these magical flames.",
});

/**
 * Each hero's end (e3c9417b t2270-2274, t2414-2423, t2525-2534): the game messages, what he says overhead and in chat, and
 * the chat line he goes with, `gap` ticks apart. The spaces are live's.
 */
const HERO_END = Object.freeze({
  SAN_TOJALON: {
    name: "San Tojalon", gap: 2,
    messages: ["A nerve tingling scream echoes around you as you slay San Tojalon."],
    lines: ["Argh!"],
    last: "San Tojalon: I beg you... slay the beast! Free me from this torment!",
  },
  IRVIG_SENAY: {
    name: "Irvig Senay", gap: 3,
    messages: ["A nerve tingling scream echoes around you", "as you slay Irvig Senay."],
    lines: ["Argh!", "Doomed! Doomed to eternal torment..."],
    last: "Irvig Senay: until the beast is slain...",
  },
  RANALPH_DEVERE: {
    name: "Ranalph Devere", gap: 3,
    messages: ["A nerve tingling scream echoes around you ", "as you slay Ranalph Devere."],
    lines: ["Argh!", "Forever will I languish in torment..."],
    last: "Ranalph Devere:... until the beast is slain!",
  },
});

let api = null;
let common = null;
/** Each player's fight: { kind, npc, player, phase, since, hero, heroKey, swing, leaving, held }. On the dark path `npc` or `hero` is there, never both. */
const fights = new Map();
/** The fight an NPC (the demon or a hero) belongs to. */
const fightOf = new WeakMap();
/** Each demon's reach: the cycle he last could swing at his target, and whether he is casting. */
const reach = new WeakMap();

const PHASE = Object.freeze({ OPENING: "opening", FIGHTING: "fighting", HERO: "hero", FALLEN: "fallen", ENDING: "ending" });

// ---- small helpers ----------------------------------------------------------------------------

const cycle = () => api.core.World.getProcessCycle();
const tileOf = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY(), mobile.getLocation().getZ()];
const alive = (npc) => npc?.isRegistered?.() !== false;

function inOctagram(player) {
  const [x, y, z] = tileOf(player);
  if (z !== OCTAGRAM.plane) return false;
  if (x >= OCTAGRAM.minX && x <= OCTAGRAM.maxX && y >= OCTAGRAM.minY && y <= OCTAGRAM.maxY) return true;
  return OCTAGRAM_POINTS.some(([px, py]) => px === x && py === y);
}

/** A line of his: overhead, and the same words in the player's chat under his name. */
const says = (player, fight, text) => common.shout(player, fight.npc, NAME, text);

function drainPrayer(player, { percent, plus }) {
  const { Skill } = api.core;
  const skills = player.getSkillManager();
  const points = skills.getCurrentLevel(Skill.PRAYER);
  const left = Math.max(0, points - Math.floor((points * percent) / 100) - plus);
  if (left < points) skills.setCurrentLevel(Skill.PRAYER, left, true);
}

/**
 * A projectile of his from his south-west tile; returns the client cycle it lands on. The player's own
 * demon is drawn for that player alone, and so is what he throws.
 */
function launch(npc, target, id) {
  const { Projectile } = api.core;
  const projectile = new Projectile(npc.getLocation(), target.getLocation(), target, id, FLIGHT.delay, FLIGHT.speed,
    FLIGHT.startHeight, FLIGHT.endHeight, npc.getPrivateArea?.() ?? null)
    .withSource(npc).withAngle(FLIGHT.angle).withProgress(FLIGHT.progress);
  const { startCycleOffset, endCycleOffset } = projectile.getTiming();
  const owner = npc.isOwnerOnly?.() ? npc.getOwner?.() : null;
  if (owner) {
    const lockon = target.isPlayer?.() ? -(target.getIndex() + 1) : target.getIndex() + 1;
    owner.getPacketSender().sendProjectile(npc.getLocation(), target.getLocation(), 0, endCycleOffset, id, FLIGHT.startHeight,
      FLIGHT.endHeight, lockon, startCycleOffset, FLIGHT.angle, FLIGHT.progress, npc.getIndex() + 1);
  } else {
    projectile.sendProjectile();
  }
  return endCycleOffset;
}

// ---- combat -----------------------------------------------------------------------------------

/** Whether he is casting: the player has been out of his reach for CAST_AFTER_TICKS. */
function casting(npc) {
  const { CombatRange, CombatFactory } = api.core;
  const now = cycle();
  let state = reach.get(npc);
  if (!state) reach.set(npc, state = { reached: now, checked: -1, casting: false });
  if (state.checked === now) return state.casting;
  state.checked = now;
  const target = npc.getCombat().getTarget() ?? fightOf.get(npc)?.player;
  if (!target || CombatRange.canReach(npc, CombatFactory.MELEE_COMBAT, target)) {
    state.reached = now;
    state.casting = false;
  } else if (now - state.reached >= CAST_AFTER_TICKS) {
    state.casting = true;
  }
  return state.casting;
}

function dodgesDagger(player) {
  const level = player.getSkillManager().getCurrentLevel(api.core.Skill.AGILITY);
  const { low, high } = DAGGER_DODGE;
  const chance = (1 + Math.floor((low * (99 - level)) / 98 + (high * (level - 1)) / 98 + 0.5)) / 256;
  return Math.random() < chance;
}

/** The spring's thrown dagger, in place of a swing's damage (t6957: his swing's animation and sound, the two messages, a zero). */
function throwDagger(player) {
  common.message(player, TEXT.DAGGER);
  if (dodgesDagger(player)) {
    common.message(player, TEXT.DAGGER_DODGED);
    return;
  }
  common.message(player, TEXT.DAGGER_HIT);
  common.hit(player, Math.max(1, Math.floor((player.getHitpoints() * DAGGER_PERCENT) / 100)), { attack: true });
}

function createCombatMethod() {
  const { Animation, CombatFactory, CombatMethod, CombatRange, CombatType, Graphic, PendingHit, PrayerHandler, Sounds } = api.core;

  return class NezikchenedCombat extends CombatMethod {
    constructor(npc) {
      super();
      this.style = npc && casting(npc) ? CombatType.MAGIC : CombatType.MELEE;
      this.dagger = false;
      this.landing = 0;
    }

    type() {
      return this.style;
    }

    attackSpeed() {
      return ATTACK_SPEED;
    }

    attackDistance() {
      return this.style === CombatType.MAGIC ? MAGIC_RANGE : 1;
    }

    playsOwnAttackSound() {
      return true;
    }

    start(npc, target) {
      // Ours: a caster swings again once the player is beside him.
      if (this.style === CombatType.MAGIC && CombatRange.canReach(npc, CombatFactory.MELEE_COMBAT, target)) this.style = CombatType.MELEE;
      const player = target.isPlayer?.() ? target : null;
      if (this.style === CombatType.MELEE) {
        npc.performAnimation(new Animation(ANIM.ATTACK));
        player?.getPacketSender().sendSoundEffect(SOUND.ATTACK, 1, 0);
        // Held through his speech the player blocks all the same (e3c9417b t2187-2202, fa746e61 t7892-7902); a stall keeps the pose.
        if (player?.getCombat().isHeldStall()) common.anim(player, player.getBlockAnim());
        const fight = fightOf.get(npc);
        this.dagger = fight?.kind === FIGHT.SPRING && fight.phase === PHASE.FIGHTING && player != null && Math.random() < DAGGER_CHANCE;
        return;
      }
      npc.performAnimation(new Animation(ANIM.CAST));
      this.landing = launch(npc, target, GFX.FLAMESTRIKE);
      const at = npc.getLocation();
      Sounds.playAreaSound({ soundId: SOUND.CAST, x: at.getX(), y: at.getY(), level: at.getZ(), radius: CAST_SOUND_RANGE, source: npc });
    }

    hits(npc, target) {
      if (this.style === CombatType.MELEE) {
        const hit = new PendingHit(npc, target, this, 0);
        if (this.dagger) {
          hit.setTotalDamage(0);
          throwDagger(target);
        } else {
          CombatFactory.applyStyleDamage(hit, MAX_HIT);
        }
        return [hit];
      }
      const hit = new PendingHit(npc, target, this, api.core.Projectile.ticksToLand(this.landing));
      CombatFactory.applyStyleDamage(hit, MAX_HIT);
      const prayed = PrayerHandler.isActivated(target, PrayerHandler.PROTECT_FROM_MAGIC);
      if (prayed || !hit.isAccurate()) {
        // 46 casts onto Protect from Magic, 46 splashes and no hitsplat (t3429-3579, t8062-8132).
        hit.setTotalDamage(0);
        hit.withoutHitsplat();
        target.performGraphic?.(Graphic.delayed(GFX.SPLASH, this.landing, IMPACT_HEIGHT));
        target.getPacketSender?.()?.sendSoundEffect(SOUND.SPLASH, 1, this.landing);
      }
      return [hit];
    }
  };
}

// ---- a fight's life ---------------------------------------------------------------------------

/** Who stands in the fight now: he or a hero, or null in the held ticks between the two. */
const standing = (fight) => fight.hero ?? fight.npc;

function active(player) {
  const fight = fights.get(player);
  if (!fight) return false;
  return standing(fight) ? alive(standing(fight)) : fight.held != null;
}

/** Removes him (and a hero) and forgets the fight; the stage is whatever the fight had reached. */
function end(player) {
  const fight = fights.get(player);
  if (!fight) return;
  fights.delete(player);
  for (const npc of [fight.npc, fight.hero, fight.leaving]) {
    if (npc && alive(npc)) api.removeNpc(npc);
  }
  // ObstacleRunner releases any forced movement when stopped. These speeches own no move.
  const move = fight.pole && player.getForceMovement();
  if (move && fight.ending) {
    fight.ending.stop();
    player.setForceMovement(move);
  }
  if (!fight.held) return;
  player.getCombat?.()?.releaseFullStall?.();
  // A teleport under way moves the player itself, and its landing ends the steps; stopping them here would cut its animation.
  if (player.isTeleportingReturn?.() !== true) fight.held.stop();
  if (move) player.setForceMovement(move);
}

function fightFor(player, kind) {
  const { STAGE } = common;
  const stage = common.stage(player);
  if (kind === FIGHT.OCTAGRAM) return stage >= STAGE.SACRED_WATER && stage < STAGE.DEMON_FIRE;
  if (kind === FIGHT.SPRING) return stage >= STAGE.ECHNED && stage < STAGE.DEMON_SPRING;
  if (kind === FIGHT.TOTEM) return stage >= STAGE.TOTEM && stage < STAGE.DEMON_FINAL;
  return false;
}

/**
 * Summons him for `fight` ("octagram", "spring", "totem") on the tick the caller's box is continued.
 * `tile` is Ungadulu's tile, the Boulder's tile or the totem pole's tile. Options: `npc` (Ungadulu, who
 * falls), `holyForce` (the spring fight was started with the Holy Force spell). Returns him, the one
 * already there, or null when the player's stage has no such fight.
 */
function summon(player, kind, tile, options = {}) {
  if (!SPAWN_OFFSET[kind] || !fightFor(player, kind)) return null;
  if (active(player)) return fights.get(player).npc;
  end(player);
  const [x, y, z = 0] = tile ?? (options.npc ? tileOf(options.npc) : DEFAULT_TILE[kind]);
  const [dx, dy] = SPAWN_OFFSET[kind];
  const fight = { kind, npc: null, player, phase: PHASE.FIGHTING, since: cycle(), hero: null, held: null };
  if (kind === FIGHT.TOTEM && darkPath(player)) fight.pole = [x, y];
  const npc = appear(player, fight, fight.pole ? near(player, SIZE.DEMON, fight.pole) : [x + dx, y + dy, z]);
  if (!npc) return null;
  fights.set(player, fight);
  OPENING[kind](player, fight, options);
  engage(player, fight);
  common.later(player, 1, watch);
  return npc;
}

/** He rises for this fight on the tile, facing the player. */
function appear(player, fight, tile) {
  if (!tile) return null;
  const npc = common.spawn(player, common.NPC.NEZIKCHENED, tile);
  if (!npc) return null;
  fight.npc = npc;
  if (fight.pole) fight.appeared = cycle();
  fightOf.set(npc, fight);
  npc.setPositionToFace?.(player.getLocation());
  return npc;
}

function engage(player, fight) {
  const npc = standing(fight);
  if (!npc || !alive(npc) || fight.phase === PHASE.ENDING || fight.phase === PHASE.FALLEN) return;
  if (fight.phase === PHASE.HERO && cycle() - fight.since < HERO_SPEAKS_TICKS) return;
  if (fight.pole && fight.phase === PHASE.OPENING && cycle() === fight.appeared) return;
  // The usual random step off a player can keep a large NPC over them for the entire chant.
  // Walk to the clear edge first (e3c9 t2427 north, fa74 t7891 west), then engage on the next tick.
  if (fight.pole && fight.phase === PHASE.OPENING && api.core.CombatRange.overlapsEntities(npc, player)) {
    // An overlap on the first call steps on +2 (fa74 t7891), on a return on +1 (e3c9 t2427).
    if (cycle() - fight.appeared < 2 && heroesLeft(player)[0] === "SAN_TOJALON") return;
    const [x, y] = tileOf(npc);
    const step = stepOff(player, x, y);
    if (step) npc.getMovementQueue().setPursuitCheckpoint(npc.getLocation().transform(...step));
    return;
  }
  if (npc.getCombat().getTarget() !== player) npc.getCombat().attack(player);
}

/** Each tick of a fight: he goes if the player died, left or took too long, and he keeps at the player. */
function watch(player) {
  const fight = fights.get(player);
  if (!fight) return;
  if (!active(player) || player.getHitpoints() <= 0) return end(player);
  if (fight.pole && player.getForceMovement() != null) return end(player);
  if (fight.leaving && cycle() > fight.since) {
    if (alive(fight.leaving)) api.removeNpc(fight.leaving);
    fight.leaving = null;
  }
  const npc = standing(fight);
  if (npc) {
    const [px, py, pz] = tileOf(player);
    const [nx, ny, nz] = tileOf(npc);
    if (pz !== nz || Math.max(Math.abs(px - nx), Math.abs(py - ny)) > LEAVE_RANGE) return end(player);
  }
  const fighting = fight.phase === PHASE.FIGHTING || fight.phase === PHASE.HERO;
  if (fighting && cycle() - fight.since > TIMEOUT_TICKS) return end(player);
  if (fight.phase === PHASE.FIGHTING) casting(npc);
  if (fight.phase === PHASE.HERO) heroSpeaks(player, fight);
  if (fight.phase === PHASE.FALLEN) heroSwings(player, fight);
  engage(player, fight);
  common.later(player, 1, watch);
}

function quiet(player, fight) {
  const npc = standing(fight);
  npc.getCombat().reset();
  if (player.getCombat().getTarget() === npc) player.getCombat().reset();
}

/** At 0 HP he does not die: his fight's end plays from the next tick. */
function demonDying(event) {
  const fight = fightOf.get(event.npc);
  if (!fight) return;
  const player = event.npc.getOwner?.();
  if (fight.hero === event.npc) return heroDying(player, fight, event);
  if (fight.npc !== event.npc || fights.get(player) !== fight) return;
  event.preventDeath = true;
  if (fight.phase === PHASE.ENDING) return;
  fight.phase = PHASE.ENDING;
  quiet(player, fight);
  common.later(player, 1, ENDING[fight.kind]);
}

/** Nobody fights him while he speaks or goes, nor a hero who has fallen; nobody else's NPCs are touched. */
function canAttack(event) {
  const fight = fightOf.get(event.target) ?? fightOf.get(event.attacker);
  if (!fight) return;
  if (fight.phase === PHASE.ENDING || fight.phase === PHASE.FALLEN) event.allow = false;
  else if (fight.phase === PHASE.OPENING && fightOf.get(event.target) === fight) event.allow = false;
}

function playerLeft({ player }) {
  if (player) end(player);
}

/** He plays his death and is gone DEATH_TICKS later; `after` runs as he goes. */
function dies(player, fight, after) {
  fight.dying = true;
  fight.npc.setEnabledOps?.(0);
  common.anim(fight.npc, ANIM.DEATH);
  common.sound(player, SOUND.DEATH);
  common.later(player, DEATH_TICKS, () => {
    if (fights.get(player) !== fight) return;
    end(player);
    after?.(player);
  });
}

/** Plays an ending's held steps; cut short (death, logout, a teleport) or finished unplayed by a server stop, he goes at once. */
function ending(player, fight, steps) {
  const task = common.run(player, steps, { onFinish: () => { if (!fight.dying && fights.get(player) === fight) end(player); } });
  if (fight.pole) fight.ending = task;
}

// ---- octagram ---------------------------------------------------------------------------------

function openOctagram(player, fight, { npc: ungadulu } = {}) {
  if (ungadulu && alive(ungadulu)) {
    common.anim(ungadulu, ANIM.UNGADULU_FALLS);
    common.worldLater(UNGADULU_DOWN_TICKS, () => { if (alive(ungadulu)) common.anim(ungadulu, ANIM.RESET); });
  }
  says(player, fight, TEXT.FAITH);
  common.message(player, TEXT.HOPELESS);
  drainPrayer(player, DRAIN.octagram);
  if (common.attr(player, common.ATTR.SOAKED)) {
    // Wiki: Transcript of Legends' Quest. What "weakened" takes from him is in no source, so nothing is taken.
    common.message(player, TEXT.SMOKING);
    says(player, fight, TEXT.BURNS);
  }
}

function endOctagram(player) {
  const fight = fights.get(player);
  if (!fight) return;
  const { npc } = fight;
  ending(player, fight, [
    { run: () => {
      common.advance(player, common.STAGE.DEMON_FIRE);
      says(player, fight, TEXT.RETURN);
      common.message(player, TEXT.CHANT);
      common.anim(npc, ANIM.RESET);
      player.setPositionToFace(npc.getLocation());
    } },
    { wait: 3 },
    { run: () => says(player, fight, TEXT.TASTE) },
    { wait: 3 },
    { run: () => {
      common.message(player, TEXT.BOLT);
      launch(npc, player, GFX.BOLT);
      // Live shows the impact on him, not on the player (t3589).
      common.gfx(npc, GFX.BOLT_IMPACT, IMPACT_HEIGHT, 66);
      common.sound(player, SOUND.BOLT, 0, 3);
    } },
    { wait: 1 },
    { run: () => {
      npc.forceChat(TEXT.LAUGH);
      common.message(player, TEXT.LAUGH);
    } },
    { wait: 3 },
    { run: () => {
      // Wiki: Legends' Quest ("This Fire Blast will hit through the Protect from Magic prayer").
      common.hit(player, BOLT_HIT[0] + Math.floor(Math.random() * (BOLT_HIT[1] - BOLT_HIT[0] + 1)), { attack: true });
      dies(player, fight, (who) => {
        common.message(who, TEXT.VANISHES);
        common.units.talk?.ungaduluFreed?.(who);
      });
    } },
  ]);
}

// ---- spring -----------------------------------------------------------------------------------

function openSpring(player, fight, { holyForce = false } = {}) {
  common.message(player, TEXT.LOSS);
  if (holyForce) common.message(player, TEXT.WEAKENED);
  says(player, fight, TEXT.PERISH);
  common.message(player, TEXT.DREAD);
  drainPrayer(player, holyForce ? DRAIN.springHolyForce : DRAIN.spring);
}

function endSpring(player) {
  const fight = fights.get(player);
  if (!fight) return;
  const { npc } = fight;
  ending(player, fight, [
    { run: () => {
      common.advance(player, common.STAGE.DEMON_SPRING);
      common.message(player, TEXT.ANGRY);
      npc.forceChat(TEXT.FOUL);
      common.anim(npc, ANIM.RESET);
    } },
    { wait: 3 },
    { run: () => {
      common.message(player, `${NAME}: ${TEXT.CHALLENGE}`);
      common.message(player, TEXT.FINAL_BLOW);
      npc.forceChat(TEXT.CHALLENGE);
    } },
    { wait: 3 },
    { run: () => {
      // The chat copy of his last line has no name (t7116).
      common.message(player, TEXT.NOT_OVER);
      common.message(player, TEXT.CRUMBLES);
      npc.forceChat(TEXT.NOT_OVER);
      dies(player, fight);
    } },
  ]);
}

// ---- totem ------------------------------------------------------------------------------------

const darkPath = (player) => common.attr(player, common.ATTR.VIYELDI) !== 0;
/** The heroes still to be beaten: none on the other path. */
const heroesLeft = (player) => (darkPath(player) ? HERO_ORDER.filter((_, index) => !common.hasFlag(player, HEROES_ATTRIBUTE, 1 << index)) : []);

function stepOff(player, x, y) {
  const [px, py, z] = tileOf(player);
  return [[-1, 0], [1, 0], [0, -1], [0, 1]].find(([dx, dy]) =>
    (px < x + dx || px >= x + dx + SIZE.DEMON || py < y + dy || py >= y + dy + SIZE.DEMON) &&
    api.core.RegionManager.canMove(x, y, x + dx, y + dy, z, SIZE.DEMON, SIZE.DEMON, player.getPrivateArea()));
}

/** Whether an NPC of this size on the tile comes to stand beside the player, walking as NPCs do: straight at them, round nothing. */
function reaches(player, x, y, size, final) {
  const { Location, PathFinder, RegionManager } = api.core;
  const [px, py, z] = tileOf(player), area = player.getPrivateArea();
  const can = ([dx, dy]) => (dx || dy) && RegionManager.canMove(x, y, x + dx, y + dy, z, size, size, area);
  const mover = { getLocation: () => new Location(x, y, z), getSize: () => size };
  const gap = (dx = 0, dy = 0) => Math.max(x + dx - px, px - x - dx - size + 1, 0) + Math.max(y + dy - py, py - y - dy - size + 1, 0);
  // Four attacks five ticks apart must fit before +18. The last speech starts swinging at +1.
  const limit = size === SIZE.HERO ? NEAR_TILES + size : final ? 1 : 3;
  for (let tick = 0; tick <= limit; tick++) {
    if (gap() === 1) return true;
    // On top of the player he has to have a side to step off to.
    if (gap() === 0) return !final && tick === 0 && size === SIZE.DEMON && stepOff(player, x, y) != null;
    const to = PathFinder.naiveEntityDestination(mover, player);
    const dx = Math.sign(to.getX() - x), dy = Math.sign(to.getY() - y);
    const step = [[dx, dy], [dx, 0], [0, dy]].find(can);
    if (!step) return false;
    x += step[0];
    y += step[1];
  }
  return false;
}

/** One of the tiles within NEAR_TILES from which he gets at the player, at random. With no clear tile the pole can be tried again. */
function near(player, size, pole) {
  const { Location, RegionManager } = api.core;
  const [px, py, z] = tileOf(player), tiles = [];
  const offsets = size === SIZE.DEMON && CHANT_OFFSETS[heroesLeft(player)[0]];
  const final = size === SIZE.DEMON && !offsets;
  for (let x = px - NEAR_TILES; x <= px + NEAR_TILES; x++) for (let y = py - NEAR_TILES; y <= py + NEAR_TILES; y++) {
    if (x === px && y === py) continue;
    if (!RegionManager.blocked(new Location(x, y, z), player.getPrivateArea()) && reaches(player, x, y, size, final)) tiles.push([x, y, z]);
  }
  if (!tiles.length) return null;
  if (size === SIZE.HERO) return tiles[Math.floor(Math.random() * tiles.length)];
  // Ours: sample both approaches, and use the nearest reachable tile if the chosen one is blocked.
  const [ox, oy] = final ? pole : [px, py];
  const [dx, dy] = final ? FINAL_OFFSET : offsets[Math.floor(Math.random() * offsets.length)];
  const distance = ([x, y]) => Math.max(Math.abs(x - ox - dx), Math.abs(y - oy - dy));
  return tiles.reduce((best, tile) => distance(tile) < distance(best) ? tile : best);
}

/** The held steps from his scream to the fight (t8020-8030; e3c9417b t2543-2553). */
function rageSteps(player, fight) {
  return [
    { run: () => common.message(player, TEXT.RAGE) },
    { wait: 2 },
    { run: () => says(player, fight, TEXT.GRAAARGH) },
    { wait: 2 },
    { run: () => {
      says(player, fight, TEXT.KILL_THEE);
      // At +10, hold the next swing until the drain at +12. Three land at +16, the next at +17.
      if (fight.pole) fight.npc.getCombat().extendAttackDelay(2);
    } },
    { wait: 2 },
    { run: () => {
      common.message(player, TEXT.GREAT_LOSS);
      drainPrayer(player, DRAIN.totem);
    } },
    { wait: 2 },
    { run: () => says(player, fight, TEXT.FAITH) },
    { wait: 2 },
  ];
}

/** The held steps of a chant that calls a hero (e3c9417b t2192-2204). */
function chantSteps(player, fight) {
  return [
    { run: () => common.message(player, TEXT.HERO_CHANT) },
    { wait: 3 },
    { run: () => says(player, fight, TEXT.PROTECTORS) },
    { wait: 3 },
    { run: () => says(player, fight, TEXT.DO_NOT_REST) },
    { wait: 3 },
    { run: () => common.message(player, TEXT.HERO_SUMMONING) },
    { wait: 3 },
  ];
}

/**
 * Holds the player as live does while he speaks: no acting, and his hits wait for the end of it. Every step first asks
 * whether the fight is still theirs and they are still in it; if not, the fight is over.
 */
function held(player, fight, steps, then) {
  const here = () => {
    if (fights.get(player) !== fight) return false;
    if (!common.talks.gone(player)) return true;
    end(player);
    return false;
  };
  player.getCombat().holdFullStall(true);
  // The first step runs before `run` returns its task.
  fight.held = { stop() {} };
  // Check even on the final wait, before the runner releases movement.
  const guarded = steps.map((step) => (step.run ? { run: () => { if (here()) step.run(); } } : step));
  if (fight.pole) guarded.push({ run: here });
  const task = common.run(player, guarded, { onFinish: (completed) => {
    if (fights.get(player) !== fight) return;
    if (!completed) return end(player);
    if (!here()) return;
    // A server stop finishes the steps without running them, and can be called off. With the demon not brought back
    // there is nothing to go on from: the attempt ends, and the pole calls whoever is still to be beaten.
    if (!fight.npc) return end(player);
    fight.held = null;
    player.getCombat().releaseFullStall();
    then();
  } });
  if (fights.get(player) === fight) fight.held = task;
  else task.stop();
}

/** His speech, after `before`, and what comes of it: the next hero, or his own fight. */
function speech(player, fight, before = []) {
  const [next] = heroesLeft(player);
  held(player, fight, [
    ...before,
    { run: () => says(player, fight, TEXT.DEFILE) },
    { wait: 3 },
    { run: () => says(player, fight, TEXT.LESSON) },
    { wait: 3 },
    ...(next ? chantSteps(player, fight) : rageSteps(player, fight)),
  ], () => (next ? callHero(player, fight, next) : facePlayer(player, fight)));
}

function facePlayer(player, fight) {
  fight.phase = PHASE.FIGHTING;
  fight.since = cycle();
  engage(player, fight);
}

function openTotem(player, fight) {
  common.advance(player, common.STAGE.DEMON_TOTEM);
  fight.phase = PHASE.OPENING;
  speech(player, fight);
}

/** The hero comes and the demon is gone, out of sight now and out of the world next tick: the swings the player was held through land in between. */
function callHero(player, fight, key) {
  const tile = near(player, SIZE.HERO);
  const hero = tile && common.spawn(player, common.NPC[key], tile);
  if (!hero) return end(player);
  fight.npc.setVisible(false);
  Object.assign(fight, { leaving: fight.npc, npc: null, hero, heroKey: key, phase: PHASE.HERO, since: cycle() });
  fightOf.set(hero, fight);
  common.shout(player, hero, HERO_END[key].name, TEXT.HERO_CORRUPTED);
}

/** His second line. Until then he does not come for the player by himself. */
function heroSpeaks(player, fight) {
  if (cycle() - fight.since !== HERO_SPEAKS_TICKS || common.talks.gone(player)) return;
  fight.hero.forceChat(TEXT.HERO_SLAVES);
  common.message(player, `${HERO_END[fight.heroKey].name}:${TEXT.HERO_SLAVES_CHAT}`);
}

/** At 0 HP, whatever took the last of it, he is beaten for good; he does not die, his end plays from the next tick. */
function heroDying(player, fight, event) {
  event.preventDeath = true;
  if (fight.phase !== PHASE.HERO || fights.get(player) !== fight) return;
  fight.phase = PHASE.FALLEN;
  fight.swing = cycle() + Math.max(1, fight.hero.getCombat().getAttackDelay());
  common.setFlag(player, HEROES_ATTRIBUTE, 1 << HERO_ORDER.indexOf(fight.heroKey));
  quiet(player, fight);
  common.later(player, 1, () => heroFalls(player, fight));
}

/** San and Irvig alone swing through their ends (Ranalph stops at t2524 / t8130), at their pace, and none of them lands (e3c9417b t2273, t2415-2423). */
function heroSwings(player, fight) {
  if (!fight.hero || fight.heroKey === "RANALPH_DEVERE" || cycle() < fight.swing) return;
  fight.swing = cycle() + HERO_SWING.TICKS;
  common.anim(fight.hero, fight.hero.getAttackAnim());
  common.sound(player, HERO_SWING.SOUND);
  common.anim(player, player.getBlockAnim());
}

/** A hero's end, the demon's return and his speech, in one hold. */
function heroFalls(player, fight) {
  if (fights.get(player) !== fight) return;
  if (common.talks.gone(player)) return end(player);
  const { name, gap, messages, lines, last } = HERO_END[fight.heroKey];
  const { hero } = fight;
  speech(player, fight, [
    { run: () => { for (const text of messages) common.message(player, text); } },
    { wait: gap },
    ...lines.flatMap((text) => [{ run: () => common.shout(player, hero, name, text) }, { wait: gap }]),
    { run: () => {
      common.message(player, last);
      api.removeNpc(hero);
      Object.assign(fight, { hero: null, heroKey: null, phase: PHASE.OPENING });
    } },
    { wait: DEMON_BACK_TICKS },
    { run: () => { if (!appear(player, fight, near(player, SIZE.DEMON, fight.pole))) end(player); } },
  ]);
}

function endTotem(player) {
  const fight = fights.get(player);
  if (!fight) return;
  const { npc } = fight;
  common.message(player, TEXT.KILLING_BLOW);
  common.advance(player, common.STAGE.DEMON_FINAL);
  // Ours: one who is being taken away by now (a teleport, a forced move) has won all the same, without the scene. One who
  // died on the tick he fell has not: `watch` has ended the fight before this runs, the stage stays 32 and he is fought again.
  if (common.talks.gone(player)) return end(player);
  ending(player, fight, [
    { run: () => {
      player.setPositionToFace(npc.getLocation());
    } },
    { wait: 3 },
    { run: () => says(player, fight, TEXT.NOOO) },
    { wait: 3 },
    { run: () => says(player, fight, TEXT.MORTAL) },
    { wait: 3 },
    { run: () => says(player, fight, TEXT.REVENGE) },
    { wait: 3 },
    { run: () => {
      if (fight.pole && player.getForceMovement() != null) return end(player);
      player.forceChat(TEXT.WHATEVER);
      dies(player, fight, (who) => { if (!common.talks.gone(who)) who.forceChat(TEXT.HEARD_IT); });
    } },
  ]);
}

const OPENING = Object.freeze({ octagram: openOctagram, spring: openSpring, totem: openTotem });
const ENDING = Object.freeze({ octagram: endOctagram, spring: endSpring, totem: endTotem });

// ---- attacking Ungadulu -----------------------------------------------------------------------

function attackUngadulu(event) {
  const { player, npc, npcId } = event;
  const { NPC } = common;
  if (!player || (npcId !== NPC.UNGADULU && npcId !== NPC.UNGADULU_POSSESSED)) return;
  event.handled = true;
  if (common.isBusy(player)) return;
  if (!inOctagram(player)) {
    // Wiki: Transcript of Legends' Quest ("Attempting to attack Ungadulu", outside the fire wall).
    common.mesbox(player, TEXT.UNGADULU_FLAMES);
    return;
  }
  player.setPositionToFace(npc.getLocation());
  common.later(player, UNGADULU_ZAP_DELAY, () => ungaduluCasts(player, npc));
}

function ungaduluCasts(player, npc) {
  if (common.isBusy(player) || !alive(npc) || !inOctagram(player) || player.getHitpoints() <= 0) return;
  const freed = common.stage(player) >= common.STAGE.DEMON_FIRE;
  const [x, y] = tileOf(player);
  const east = x * 2 > OCTAGRAM.minX + OCTAGRAM.maxX;
  const north = y * 2 > OCTAGRAM.minY + OCTAGRAM.maxY;
  const landing = [east ? BLOWN_TO.east : BLOWN_TO.west, north ? BLOWN_TO.north : BLOWN_TO.south];
  common.run(player, [
    { run: () => {
      common.message(player, TEXT.UNGADULU_SPELL);
      player.setPositionToFace(npc.getLocation());
      common.anim(player, ANIM.RESET);
      npc.forceChat(freed ? TEXT.UNGADULU_SHAMAN : TEXT.UNGADULU_DIE);
      common.gfx(npc, GFX.ZAP, ZAP_HEIGHT);
      npc.setPositionToFace(player.getLocation());
      common.anim(npc, ANIM.UNGADULU_CASTS);
    } },
    { wait: 1 },
    // The player keeps facing him as they fly (angle 512, west, from the east half).
    { move: landing, speed: BLOWN_SPEED, dir: east ? "west" : "east", anim: ANIM.BLOWN_BACK, delay: BLOWN_ANIM_DELAY, ticks: BLOWN_TICKS },
    { run: () => {
      common.hit(player, UNGADULU_HIT);
      common.chain(player, [
        { text: TEXT.UNGADULU_BOLT },
        { npc: common.NPC.UNGADULU, text: freed ? TEXT.UNGADULU_ELDERS : TEXT.UNGADULU_FOOLISH },
      ]);
    } },
    { wait: 1 },
  ]);
}

// ---- registration -----------------------------------------------------------------------------

function register(pluginApi, shared) {
  // One registration: the entry file's. A second call (a test's own) only republishes.
  if (api) {
    shared.units.demon = common.units.demon;
    return;
  }
  api = pluginApi;
  common = shared;
  common.units.demon = { summon, active, reset: end };

  api.persistAttribute(HEROES_ATTRIBUTE, 0);
  api.registerNpcCombatMethodProvider([common.NPC.NEZIKCHENED], createCombatMethod(), { singleton: false });
  api.onNpcBeforeDeath(demonDying);
  api.onCanAttack(canAttack);
  api.onNpcAttackOption(attackUngadulu);
  api.onPlayerLogout(playerLeft);
}

module.exports = {
  register, summon, active, near, SIZE, common: () => common,
  FIGHT, TEXT, ANIM, SOUND, GFX, SPAWN_OFFSET, DEFAULT_TILE, DRAIN, HERO_ORDER, HERO_END, HEROES_ATTRIBUTE,
  ATTACK_SPEED, MAX_HIT, CAST_AFTER_TICKS, DEATH_TICKS, TIMEOUT_TICKS, LEAVE_RANGE, BLOWN_TO, UNGADULU_HIT, BOLT_HIT,
};
