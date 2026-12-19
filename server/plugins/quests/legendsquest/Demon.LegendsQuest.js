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
/** Heroes beaten at the totem, one bit each in HERO_ORDER; Wiki: Legends' Quest ("you will not have to fight them again upon returning"). */
const HEROES_ATTRIBUTE = "legends-quest:totem-heroes";
/** Ours: the gaps between a hero's lines and the next chant; no capture has the heroes. */
const HERO_LINE_TICKS = 2;
const HERO_NEXT_TICKS = 4;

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
  // Wiki: Transcript of Legends' Quest ("If Viyeldi was slain" and "Upon defeating each hero").
  HERO_CHANT: "The demon begins to chant...",
  PROTECTORS: "Protectors of the sacred water, ye alive in death,",
  DO_NOT_REST: "do not rest while this Vacu draws breath!",
  HERO_CORRUPTED: "Corrupted we are now Viyeldi was slain..",
  HERO_SLAVES: "Slaves to this demon and forced to bring pain...",
  HERO_ARGH: "Argh!",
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
 * Wiki: Transcript of Legends' Quest, each hero's end: the game messages, then his overheads with the chat
 * copy as the Wiki has it (Ranalph's copies are spelt "Deverey" there).
 */
const HERO_END = Object.freeze({
  SAN_TOJALON: {
    name: "San Tojalon",
    messages: ["A nerve tingling scream echoes around you as you slay San Tojalon."],
    lines: [["Argh!", "San Tojalon"], ["I beg you... slay the beast! Free me from this torment!", "San Tojalon"]],
  },
  IRVIG_SENAY: {
    name: "Irvig Senay",
    messages: ["A nerve tingling scream echoes around you", "as you slay Irvig Senay."],
    lines: [["Argh!", "Irvig Senay"], ["Doomed! Doomed to eternal torment...", "Irvig Senay"]],
  },
  RANALPH_DEVERE: {
    name: "Ranalph Devere",
    messages: ["A nerve tingling scream echoes around you", "as you slay Ranalph Devere."],
    lines: [["Argh!", "Ranalph Devere"], ["Forever will I languish in torment...", "Ranalph Deverey"], ["...until the beast is slain!", "Ranalph Deverey"]],
  },
});

let api = null;
let common = null;
/** Each player's fight: { kind, npc, player, phase, since, hero, heroKey, held }. */
const fights = new Map();
/** The fight an NPC (the demon or a hero) belongs to. */
const fightOf = new WeakMap();
/** Each demon's reach: the cycle he last could swing at his target, and whether he is casting. */
const reach = new WeakMap();

const PHASE = Object.freeze({ OPENING: "opening", FIGHTING: "fighting", DORMANT: "dormant", ENDING: "ending" });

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
  common.hit(player, Math.max(1, Math.floor((player.getHitpoints() * DAGGER_PERCENT) / 100)));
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

function active(player) {
  const fight = fights.get(player);
  return fight != null && alive(fight.npc);
}

/** Removes him (and a hero) and forgets the fight; the stage is whatever the fight had reached. */
function end(player) {
  const fight = fights.get(player);
  if (!fight) return;
  fights.delete(player);
  for (const npc of [fight.npc, fight.hero]) {
    if (npc && alive(npc)) api.removeNpc(npc);
  }
  if (fight.held) player.getCombat?.()?.releaseFullStall?.();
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
  const npc = common.spawn(player, common.NPC.NEZIKCHENED, [x + dx, y + dy, z]);
  if (!npc) return null;
  const fight = { kind, npc, player, phase: PHASE.FIGHTING, since: cycle(), hero: null, held: false };
  fights.set(player, fight);
  fightOf.set(npc, fight);
  npc.setPositionToFace?.(player.getLocation());
  OPENING[kind](player, fight, options);
  engage(player, fight);
  common.later(player, 1, watch);
  return npc;
}

function engage(player, fight) {
  if (!alive(fight.npc) || fight.phase === PHASE.ENDING || fight.phase === PHASE.DORMANT) return;
  if (fight.npc.getCombat().getTarget() !== player) fight.npc.getCombat().attack(player);
}

/** Each tick of a fight: he goes if the player died, left or took too long, and he keeps at the player. */
function watch(player) {
  const fight = fights.get(player);
  if (!fight) return;
  if (!alive(fight.npc) || player.getHitpoints() <= 0) return end(player);
  const [px, py, pz] = tileOf(player);
  const [nx, ny, nz] = tileOf(fight.npc);
  if (pz !== nz || Math.max(Math.abs(px - nx), Math.abs(py - ny)) > LEAVE_RANGE) return end(player);
  if (fight.phase === PHASE.FIGHTING) {
    if (cycle() - fight.since > TIMEOUT_TICKS) return end(player);
    casting(fight.npc);
  }
  engage(player, fight);
  common.later(player, 1, watch);
}

function quiet(player, fight) {
  fight.npc.getCombat().reset();
  if (player.getCombat().getTarget() === fight.npc) player.getCombat().reset();
}

/** At 0 HP he does not die: his fight's end plays from the next tick. */
function demonDying(event) {
  const fight = fightOf.get(event.npc);
  if (!fight) return;
  const player = event.npc.getOwner?.();
  if (fight.hero === event.npc) return heroDying(player, fight);
  if (fight.npc !== event.npc || fights.get(player) !== fight) return;
  event.preventDeath = true;
  if (fight.phase === PHASE.ENDING) return;
  fight.phase = PHASE.ENDING;
  quiet(player, fight);
  common.later(player, 1, ENDING[fight.kind]);
}

/** Nobody fights him while he speaks, stands by for a hero or goes; nobody else's NPCs are touched. */
function canAttack(event) {
  const fight = fightOf.get(event.target) ?? fightOf.get(event.attacker);
  if (!fight || fight.hero === event.target || fight.hero === event.attacker) return;
  if (fight.phase === PHASE.ENDING || fight.phase === PHASE.DORMANT) event.allow = false;
  else if (fight.phase === PHASE.OPENING && fightOf.get(event.target) === fight) event.allow = false;
}

function playerLeft({ player }) {
  if (player) end(player);
}

/** He plays his death and is gone DEATH_TICKS later; `after` runs as he goes. */
function dies(player, fight, after) {
  fight.npc.setEnabledOps?.(0);
  common.anim(fight.npc, ANIM.DEATH);
  common.sound(player, SOUND.DEATH);
  common.later(player, DEATH_TICKS, () => {
    if (fights.get(player) !== fight) return;
    end(player);
    after?.(player);
  });
}

/** Plays an ending's held steps; cut short (death, logout, a teleport) he goes at once. */
function ending(player, fight, steps) {
  common.run(player, steps, { onFinish: (completed) => { if (!completed && fights.get(player) === fight) end(player); } });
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
      common.hit(player, BOLT_HIT[0] + Math.floor(Math.random() * (BOLT_HIT[1] - BOLT_HIT[0] + 1)));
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
      dies(player, fight, (who) => common.units.lower?.demonDefeated?.(who, FIGHT.SPRING));
    } },
  ]);
}

// ---- totem ------------------------------------------------------------------------------------

const heroesLeft = (player) => HERO_ORDER.filter((_, index) => !common.hasFlag(player, HEROES_ATTRIBUTE, 1 << index));

/** The held steps from his scream to the fight (t8020-8030). */
function rageSteps(player, fight) {
  return [
    { run: () => common.message(player, TEXT.RAGE) },
    { wait: 2 },
    { run: () => says(player, fight, TEXT.GRAAARGH) },
    { wait: 2 },
    { run: () => says(player, fight, TEXT.KILL_THEE) },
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

/**
 * The held steps of a chant that calls the next hero. Wiki: Transcript of Legends' Quest ("If Viyeldi was
 * slain"). Ours: the two-tick gaps, as between his other lines here, and the hero's tile (the player's).
 */
function chantSteps(player, fight, key) {
  return [
    { run: () => common.message(player, TEXT.HERO_CHANT) },
    { wait: 2 },
    { run: () => says(player, fight, TEXT.PROTECTORS) },
    { wait: 2 },
    { run: () => says(player, fight, TEXT.DO_NOT_REST) },
    { wait: 2 },
    { run: () => callHero(player, fight, key) },
  ];
}

function callHero(player, fight, key) {
  const hero = common.spawn(player, common.NPC[key], tileOf(player));
  if (!hero) return;
  fight.hero = hero;
  fight.heroKey = key;
  fightOf.set(hero, fight);
  const { name } = HERO_END[key];
  common.message(player, `${name}: ${TEXT.HERO_CORRUPTED}`);
  common.message(player, `${name}: ${TEXT.HERO_SLAVES}`);
}

/** Holds the player as live does while he speaks: no acting, and his hits wait for the end of it. */
function held(player, fight, steps, then) {
  fight.phase = PHASE.OPENING;
  fight.held = true;
  player.getCombat().holdFullStall(true);
  common.run(player, steps, { onFinish: (completed) => {
    if (fights.get(player) !== fight) return;
    fight.held = false;
    player.getCombat().releaseFullStall();
    if (!completed) return end(player);
    then();
  } });
}

function heroFight(player, fight) {
  if (!fight.hero) return facePlayer(player, fight);
  // Ours: he stands by while his hero fights (Wiki: Legends' Quest, "He will summon them one at a time").
  fight.phase = PHASE.DORMANT;
  quiet(player, fight);
  fight.hero.getCombat().attack(player);
}

function facePlayer(player, fight) {
  fight.phase = PHASE.FIGHTING;
  fight.since = cycle();
  engage(player, fight);
}

function openTotem(player, fight) {
  common.advance(player, common.STAGE.DEMON_TOTEM);
  says(player, fight, TEXT.DEFILE);
  // Wiki: Legends' Quest (the short path: "you will need to kill the three undead warriors").
  const [next] = common.attr(player, common.ATTR.VIYELDI) ? heroesLeft(player) : [];
  held(player, fight, [
    { wait: 3 },
    { run: () => says(player, fight, TEXT.LESSON) },
    { wait: 3 },
    ...(next ? chantSteps(player, fight, next) : rageSteps(player, fight)),
  ], () => (next ? heroFight(player, fight) : facePlayer(player, fight)));
}

/** A hero's end (Wiki), then the next chant, or his scream once all three are down. */
function heroDying(player, fight) {
  const key = fight.heroKey;
  const hero = fight.hero;
  if (!player || !key || fights.get(player) !== fight) return;
  fight.hero = null;
  fight.heroKey = null;
  common.setFlag(player, HEROES_ATTRIBUTE, 1 << HERO_ORDER.indexOf(key));
  const { messages, lines } = HERO_END[key];
  for (const text of messages) common.message(player, text);
  lines.forEach(([text, name], index) => common.later(player, index * HERO_LINE_TICKS, () => common.shout(player, hero, name, text)));
  common.later(player, HERO_NEXT_TICKS, () => {
    if (fights.get(player) !== fight || fight.phase !== PHASE.DORMANT) return;
    const [next] = heroesLeft(player);
    held(player, fight, next ? chantSteps(player, fight, next) : rageSteps(player, fight),
      () => (next ? heroFight(player, fight) : facePlayer(player, fight)));
  });
}

function endTotem(player) {
  const fight = fights.get(player);
  if (!fight) return;
  const { npc } = fight;
  ending(player, fight, [
    { run: () => {
      common.message(player, TEXT.KILLING_BLOW);
      common.advance(player, common.STAGE.DEMON_FINAL);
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
      player.forceChat(TEXT.WHATEVER);
      dies(player, fight, (who) => {
        who.forceChat(TEXT.HEARD_IT);
        common.units.jungle?.demonDefeated?.(who, FIGHT.TOTEM);
      });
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
  register, summon, active, common: () => common,
  FIGHT, TEXT, ANIM, SOUND, GFX, SPAWN_OFFSET, DEFAULT_TILE, DRAIN, HERO_ORDER, HERO_END, HEROES_ATTRIBUTE,
  ATTACK_SPEED, MAX_HIT, CAST_AFTER_TICKS, DEATH_TICKS, TIMEOUT_TICKS, LEAVE_RANGE, BLOWN_TO, UNGADULU_HIT, BOLT_HIT,
};
