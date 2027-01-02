/**
 * Eggs and the three araxytes: hatching, minion attacks, the Mirrorback's damage reflection
 * and the Ruptura's burst.
 *
 * As captured: eggs settle with 11506 and block their 2x2 with an invisible loc (47348) a
 * tick later, hatch on the fight's standard count (Wiki: first after 3 standards, then every
 * 6) into a fresh minion at the egg's tile (hatch mark 2927/2928/2929 + 11503, the loc
 * swapped for the non-blocking 29733), which goes for the player 3 ticks later. Acidic spits
 * (11498, projectile 1560, sound 9378), Mirrorback melees (11500) and reflects half of every
 * non-halberd, non-ranged, non-magic hit from melee distance back at its attacker, Ruptura never attacks: it
 * runs at its target and explodes (11504 + graphic 2925), hurting Araxxor 80/64/48/33 by
 * distance two ticks later and going two ticks after that.
 *
 * Eggs and araxytes: the Wiki's max-hit setups (noxious halberd, crush style at top
 * accuracy, heavy ranged) always max-hit hatched araxytes, while unhatched eggs roll
 * normally; eggs keep their remaining health when they hatch (Wiki strategy: hitting
 * the eggs weakens the spiders).
 */
const Shared = require("./Shared.Araxxor");
const CombatAchievements = require("./CombatAchievements.Araxxor");
const { attackWeaponName } = require("../../combat/effects/AttackWeapon");

let api = null;
let core = null;
let BonusManager = null;

const HATCH_ANIMATION = 11503;
const EGG_ANIMATION = 11506;
const EGG_DEATH_ANIMATION = 11508;
const RUPTURA_BURST_ATTRIBUTE = "araxxor:ruptura-burst";
/** Captured: a Ruptura bursts two ticks after it stops by its target. */
const RUPTURA_PRIME_TICKS = 2;
/** Tiles from its target at which a Ruptura stops. */
const RUPTURA_REACH = 2;
/** Captured: each araxyte's death with the boss, as [animation, ticks until it goes]. */
const BOSS_DEATH = Object.freeze({
  [Shared.MINION_ID.mirrorback]: Object.freeze([11510, 2]),
  [Shared.MINION_ID.acidic]: Object.freeze([Shared.EXPLODE_ANIMATION, 2]),
  [Shared.MINION_ID.ruptura]: Object.freeze([Shared.EXPLODE_ANIMATION, 4]),
});
const INSTANT_KILL_WEAPONS = ["noxious halberd", "crossbow", "ballista"];

function alive(entity) {
  return !!entity?.isRegistered?.() && (entity.getHitpoints?.() ?? 1) > 0;
}

function later(ticks, target, execFunc) {
  class DelayedTask extends core.Task {
    constructor() {
      super(Math.max(1, ticks), target, false);
    }

    execute() {
      this.stop();
      execFunc();
    }
  }
  core.TaskManager.submit(new DelayedTask());
}

function sessionOf(npc) {
  return npc?.getAttribute?.(Shared.ATTR_ENCOUNTER) ?? null;
}

/** The nine eggs of the fight, one per pattern tile. */
function spawnEggs(session) {
  const area = session.npc.getPrivateArea?.() ?? null;
  for (let index = 0; index < session.pattern.length; index++) {
    const type = session.pattern[index];
    const [x, y] = Shared.EGG_TILES[index];
    const egg = core.NPC.create(Shared.EGG_ID[type], new core.Location(x, y, 0));
    egg.__skipDefaultRespawn = true;
    egg.setHitpoints?.(Shared.EGG_HITPOINTS);
    // Eggs sit where they were laid: the radius stops wandering, and scripted
    // movement stops the retaliation chase (Combat keeps pursuing transient
    // denials like a canPursue refusal, so the flag is what actually pins them).
    egg.getMovementCoordinator?.().setRadius?.(0);
    egg.setScriptedMovement?.(true);
    egg.performAnimation(new core.Animation(EGG_ANIMATION));
    egg.setAttribute?.(Shared.ATTR_ENCOUNTER, session);
    area?.add?.(egg);
    core.World.getAddNPCQueue().push(egg);
    session.eggs.push({ type, x, y, npc: egg, block: null });
  }
  later(1, session.npc, () => {
    if (area?.isDestroyed?.() === true) return;
    for (const entry of session.eggs) {
      if (!alive(entry.npc) && !core.World.getAddNPCQueue().includes(entry.npc)) continue;
      entry.block = placeObject(Shared.EGG_BLOCKING_OBJECT, entry.x, entry.y, area);
    }
  });
}

/** An invisible 2x2 loc on the instance, as the eggs' blocking locs are. */
function placeObject(id, x, y, area) {
  const object = new core.GameObject(id, new core.Location(x, y, 0), 10, 0, area);
  core.ObjectManager.register(object, true);
  area?.add?.(object);
  return object;
}

/** Frees an egg's tiles once it hatches or crumbles: the blocking loc goes. */
function unblockEgg(entry) {
  if (!entry?.block) return;
  core.ObjectManager.deregister(entry.block, true);
  entry.block = null;
}

/** Hatches the next living egg in the pattern on the fight's hatch beat. */
function hatchNext(bossNpc) {
  const session = sessionOf(bossNpc);
  if (!session || bossNpc.getAttribute?.(Shared.ATTR_DYING) === true) return;
  const entry = session.eggs.find((egg) => alive(egg.npc) && egg.npc.getId() === Shared.EGG_ID[egg.type]);
  if (!entry) return;
  const remaining = entry.npc.getHitpoints?.() ?? Shared.EGG_HITPOINTS;
  core.World.getRemoveNPCQueue().push(entry.npc);
  unblockEgg(entry);
  // Overdamaged eggs despawn instead of hatching (Wiki): the next egg waits a full beat.
  if (remaining <= Shared.EGG_HITPOINTS - Shared.MINION_HITPOINTS) {
    return;
  }
  const area = bossNpc.getPrivateArea?.() ?? null;
  if (area?.isDestroyed?.() === true) return;
  const minion = core.NPC.create(Shared.MINION_ID[entry.type], new core.Location(entry.x, entry.y, 0));
  minion.__skipDefaultRespawn = true;
  minion.setHitpoints?.(Math.max(1, remaining));
  minion.performAnimation(new core.Animation(HATCH_ANIMATION));
  minion.performGraphic(new core.Graphic(Shared.HATCH_GFX[entry.type]));
  minion.setAttribute?.(Shared.ATTR_ENCOUNTER, session);
  minion.setFlag?.(core.NPC.WALK_THROUGH_ENTITIES_FLAG, true);
  // Like Vorkath's spawn: a roaming radius, so the engine's pursuit actually walks it in.
  minion.getMovementCoordinator?.().setRadius?.(30);
  minion.setMultiCombat?.(true);
  area?.add?.(minion);
  core.World.getAddNPCQueue().push(minion);
  session.minions.push(minion);
  const target = session.fighter ?? null;
  if (target) {
    // Captured: the hatchling holds for three ticks, then goes for the player; the engine's
    // own pursuit walks it in (through bodies, flag above), like Vorkath's spawn.
    later(3, minion, () => {
      if (!alive(minion) || !alive(target)) return;
      minion.setTarget?.(target);
      minion.getCombat?.().attack?.(target);
    });
  }
}

/** Points every idle araxyte back at the fighter: hatching with no target, a dead
 * target, or a stalled pursuit must never leave a minion wandering its radius.
 * Only engages while the fighter is alive in the same instance; engaged minions
 * are untouched so attack delays are never reset. */
function ensureTargets(session) {
  const fighter = session?.fighter ?? null;
  if (!fighter || !alive(fighter)) return;
  if (session.area != null && fighter.getPrivateArea?.() !== session.area) return;
  for (const minion of session.minions ?? []) {
    if (!alive(minion)) continue;
    minion.getCombat?.().getLastAttack?.().reset?.();
    const current = minion.getCombat?.().getTarget?.() ?? null;
    if (current && alive(current)) continue;
    minion.setTarget?.(fighter);
    minion.getCombat?.().attack?.(fighter);
  }
}

/**
 * Eggs neither move nor turn: retaliation keeps handing them a mobile
 * interaction (which the client renders as turning to face the attacker as
 * they walk), so the fight engine clears it and the combat target every tick.
 */
function pinEggs(session) {
  for (const entry of session?.eggs ?? []) {
    const egg = entry?.npc ?? null;
    if (!egg?.isRegistered?.()) {
      // An egg killed before it hatched frees its tiles too.
      if (entry?.block && !core.World.getAddNPCQueue().includes(egg)) unblockEgg(entry);
      continue;
    }
    if (egg.getInteractingMobile?.() != null) egg.setMobileInteraction?.(null);
    egg.getCombat?.().reset?.();
    // Eggs never attack, so the engine would always see their last attack as
    // ancient and heal them; keep the stopwatch fresh while the fight runs.
    egg.getCombat?.().getLastAttack?.().reset?.();
  }
}

/**
 * Her brood dies with her (captured, ticks from her death animation; rsprox 550, 1768, 788, 3280,
 * 3347): every living araxyte plays its death animation on that tick and goes (Acidic 11504 and the
 * Mirrorback 11510 two ticks later, Ruptura 11504 four), with no acid splash or blast; the eggs
 * crumble (11508) the tick after and go two ticks later, freeing their tiles then. They stop at
 * once; `afterDeathAnimation(ticks, action)` runs an action that many ticks after her death animation.
 */
function dieWithBoss(bossNpc, afterDeathAnimation) {
  const session = sessionOf(bossNpc);
  if (!session) return;
  const minions = session.minions.filter(alive);
  session.minions.length = 0;
  for (const minion of minions) {
    // Nothing more from them: no attack, no burst, no step.
    minion.setAttribute?.(RUPTURA_BURST_ATTRIBUTE, true);
    minion.getCombat?.().reset?.();
    minion.setMobileInteraction?.(null);
    minion.getMovementQueue?.().setBlockMovement?.(true);
  }
  const eggs = session.eggs.filter((entry) => alive(entry.npc));
  afterDeathAnimation(0, () => {
    for (const minion of minions) {
      if (!minion.isRegistered?.()) continue;
      const [animation, removeAfter] = BOSS_DEATH[minion.getId?.()] ?? [Shared.EXPLODE_ANIMATION, 2];
      minion.performAnimation(new core.Animation(animation));
      later(removeAfter, minion, () => core.World.getRemoveNPCQueue().push(minion));
    }
  });
  afterDeathAnimation(1, () => {
    for (const entry of eggs) {
      if (!entry.npc.isRegistered?.()) continue;
      entry.npc.performAnimation(new core.Animation(EGG_DEATH_ANIMATION));
      later(2, entry.npc, () => {
        unblockEgg(entry);
        core.World.getRemoveNPCQueue().push(entry.npc);
      });
    }
  });
}

/**
 * Edge-to-edge distance between the minion's footprint and its target: the engine stops a
 * pursuer at this distance, so the Ruptura's burst must measure it the same way or never
 * fires (base-to-base distance stays larger than its 2-tile reach).
 */
function edgeDistance(npc, target) {
  const base = npc.getLocation();
  const size = Math.max(1, npc.getSize?.() ?? 1);
  const pos = target.getLocation();
  const maxX = base.getX() + size - 1;
  const maxY = base.getY() + size - 1;
  const dx = pos.getX() < base.getX() ? base.getX() - pos.getX()
    : pos.getX() > maxX ? pos.getX() - maxX : 0;
  const dy = pos.getY() < base.getY() ? base.getY() - pos.getY()
    : pos.getY() > maxY ? pos.getY() - maxY : 0;
  return Math.max(dx, dy);
}

/**
 * The Ruptura reaches its target (captured, rsprox 550 and 1768): it stops and stops facing it,
 * and two ticks later bursts.
 */
function primeRuptura(npc) {
  if (npc.getAttribute?.(RUPTURA_BURST_ATTRIBUTE) === true) return;
  npc.setAttribute?.(RUPTURA_BURST_ATTRIBUTE, true);
  // Live hides its menu options the tick after it stops by its target, one tick before the burst
  // (1087/1094/1095/1088: stops facing, options 0, explosion 11504, on consecutive ticks).
  later(1, npc, () => { if (alive(npc)) npc.setEnabledOps?.(0); });
  npc.getMovementQueue?.().setBlockMovement?.(true);
  npc.getMovementQueue?.().reset?.();
  npc.setMobileInteraction?.(null);
  npc.getCombat?.().reset?.();
  later(RUPTURA_PRIME_TICKS, npc, () => {
    if (!alive(npc)) return;
    explodeRuptura(npc);
  });
}

/**
 * The Ruptura's burst: 11504 with the 2925 explosion. The tick after, the blast reaches players
 * near it; the tick after that (captured) the boss, minions and idle eggs - the egg-lure tactic
 * works because a burst catches the next egg too. The araxyte goes two ticks after that.
 */
function explodeRuptura(npc) {
  npc.setAttribute?.(RUPTURA_BURST_ATTRIBUTE, true);
  npc.getMovementQueue?.().setBlockMovement?.(true);
  npc.performAnimation(new core.Animation(Shared.EXPLODE_ANIMATION));
  npc.performGraphic(new core.Graphic(Shared.RUPTURA_EXPLOSION_GFX));
  later(1, npc, () => {
    for (const player of npc.getPlayersWithinDistance?.(5) ?? []) {
      if (!alive(player)) continue;
      const distance = edgeDistance(npc, player);
      if (distance < Shared.RUPTURA_PLAYER_DAMAGE.length) {
        player.getCombat().getHitQueue().addPendingDamage([
          new core.HitDamage(Shared.RUPTURA_PLAYER_DAMAGE[distance], core.HitMask.RED).markAttack(),
        ]);
        CombatAchievements.avoidableDamage(player, Shared.RUPTURA_PLAYER_DAMAGE[distance], CombatAchievements.FAILURE.ruptura);
      }
    }
  });
  later(2, npc, () => {
    const session = sessionOf(npc);
    const boss = session?.npc ?? null;
    // A corpse keeps 1 HP so players can walk to it: never burst one.
    if (alive(boss) && boss.getAttribute?.(Shared.ATTR_DYING) !== true) {
      // Footprint-aware: 80 needs the blast overlapping his 7x7, 64 next to it.
      const feet = boss.getLocation();
      const from = npc.getLocation();
      const distance = Shared.edgeDistance(feet.getX(), feet.getY(), from.getX(), from.getY());
      if (distance < Shared.RUPTURA_BOSS_DAMAGE.length) {
        boss.getCombat().getHitQueue().addPendingDamage([
          new core.HitDamage(Shared.RUPTURA_BOSS_DAMAGE[distance], core.HitMask.BLUE),
        ]);
      }
    }
    let araxytesKilled = 0;
    for (const minion of session?.minions ?? []) {
      if (minion === npc || !alive(minion)) continue;
      const distance = edgeDistance(npc, minion);
      if (distance < Shared.RUPTURA_BOSS_DAMAGE.length) {
        const damage = Shared.RUPTURA_BOSS_DAMAGE[distance];
        if (damage >= (minion.getHitpoints?.() ?? Infinity)) araxytesKilled++;
        minion.getCombat().getHitQueue().addPendingDamage([
          new core.HitDamage(damage, core.HitMask.BLUE),
        ]);
      }
    }
    CombatAchievements.betrayal(session?.player ?? null, araxytesKilled);
    for (const entry of session?.eggs ?? []) {
      const egg = entry?.npc ?? null;
      if (!alive(egg)) continue;
      const distance = edgeDistance(npc, egg);
      if (distance < Shared.RUPTURA_BOSS_DAMAGE.length) {
        egg.getCombat().getHitQueue().addPendingDamage([
          new core.HitDamage(Shared.RUPTURA_BOSS_DAMAGE[distance], core.HitMask.BLUE),
        ]);
      }
    }
    later(2, npc, () => core.World.getRemoveNPCQueue().push(npc));
  });
}

/** Each player's hit on a minion, as it was made -> its guaranteed max hit, or null. */
const guaranteed = new WeakMap();

function noteMax({ player, target, hit }) {
  if (Object.values(Shared.MINION_ID).includes(target?.getId?.())) guaranteed.set(hit, maxHitVsAraxyte(player, hit));
}

/** Wiki's bypass list for the Mirrorback's deflection: halberd, crossbow, ballista. */
function instantKillWeapon(player, hit = null) {
  const lowered = attackWeaponName(hit, player);
  return INSTANT_KILL_WEAPONS.some((entry) => lowered.includes(entry));
}

/** Wiki: crush weapons max-hit when crush is the attacker's top melee accuracy. */
function crushStyle(player) {
  if (!BonusManager) return false;
  const atk = player?.getBonusManager?.().getAttackBonus?.() ?? [];
  const crush = atk[BonusManager.ATTACK_CRUSH] ?? 0;
  return player?.getFightType?.()?.getBonusType?.() === BonusManager.ATTACK_CRUSH
    && crush > 0
    && crush >= (atk[BonusManager.ATTACK_STAB] ?? 0)
    && crush >= (atk[BonusManager.ATTACK_SLASH] ?? 0);
}

/** Wiki max hit against a hatched araxyte for this hit, or null to roll normally:
 * heavy ranged rolls ranged max, halberd/crush-style rolls melee max. Magic and
 * unlisted setups get no guarantee. */
function maxHitVsAraxyte(player, hit) {
  const type = hit.getCombatType?.();
  if (type === core.CombatType.MAGIC) return null;
  const lowered = attackWeaponName(hit, player);
  if (type === core.CombatType.RANGED) {
    if (!lowered.includes("crossbow") && !lowered.includes("ballista")) return null;
    return core.DamageFormulas.calculateMaxRangedHit(player);
  }
  if (!lowered.includes("noxious halberd") && !crushStyle(player)) return null;
  return core.DamageFormulas.calculateMaxMeleeHit(player);
}

/** Max-hit setups, then the Mirrorback's reflection: half back at melee attackers in reach. */
function modifyHit(event) {
  const { npc, hit } = event;
  const id = npc?.getId?.();
  if (!id) return;
  const isEgg = id === Shared.EGG_ID.mirrorback || id === Shared.EGG_ID.ruptura || id === Shared.EGG_ID.acidic;
  const isMinion = id === Shared.MINION_ID.mirrorback || id === Shared.MINION_ID.ruptura || id === Shared.MINION_ID.acidic;
  if (!isEgg && !isMinion) return;
  const attacker = hit.getAttacker?.();
  const hits = hit.getHits?.() ?? [];
  if (hits.length === 0) return;
  if (isMinion && attacker?.isPlayer?.()) {
    const max = guaranteed.has(hit) ? guaranteed.get(hit) : maxHitVsAraxyte(attacker.getAsPlayer(), hit);
    if (max != null && max > 0) {
      for (let index = 0; index < hits.length; index++) {
        hits[index].setDamage(index === 0 ? max : 0);
      }
      hit.updateTotalDamage?.();
    }
  }
  if (id !== Shared.MINION_ID.mirrorback || !attacker?.isPlayer?.()) return;
  const player = attacker.getAsPlayer();
  if (instantKillWeapon(player, hit)) return;
  const type = hit.getCombatType?.();
  if (type === core.CombatType.MAGIC || type === core.CombatType.RANGED) return;
  // Wiki: only melee "within melee distance" recoils. A tile between the player and the
  // mirrorback (a two-tile melee weapon such as a scythe) negates the effect.
  if (edgeDistance(npc, player) > 1) return;
  const parts = hits.map((part) => part.getDamage?.() ?? 0);
  let damage = parts.reduce((total, part) => total + part, 0);
  if (player.hasVengeanceReturn?.()) {
    // Vengeance takes the first part's recoil: the message, "Taste vengeance!" and three quarters
    // of that part back on the Mirrorback; later parts still recoil (rsprox_transcripts/237/01179.txt
    // tick 223: 13 and 6, a 9 rebound, 3 on the player; 237/01180.txt tick 65: 29 and 3, 21 and 1).
    const first = parts.findIndex((part) => Math.floor(part * Shared.MIRRORBACK_RECOIL_FACTOR) > 0);
    if (first >= 0) {
      player.sendMessage(Shared.MIRRORBACK_VENGEANCE_MESSAGE);
      core.CombatFactory.handleVengeance(player, npc, parts[first]);
      damage -= parts[first];
    }
  }
  const recoil = Math.floor(damage * Shared.MIRRORBACK_RECOIL_FACTOR);
  if (recoil <= 0) return;
  player.getCombat().getHitQueue().addPendingDamage([
    new core.HitDamage(recoil, core.HitMask.RED),
  ]);
  CombatAchievements.avoidableDamage(player, recoil, CombatAchievements.FAILURE.reflected);
}

/** The eggs themselves are inert: no attacks, no retaliation, no pursuit. */
function eggClass() {
  const { CombatMethod, CombatType } = core;
  return class AraxyteEggCombat extends CombatMethod {
    canAttack() {
      return false;
    }

    start() {}

    hits() {
      return [];
    }

    attackDistance() {
      return 1;
    }

    attackSpeed() {
      return 1;
    }

    type() {
      return CombatType.MELEE;
    }
  };
}

function minionClass() {
  const { CombatMethod, CombatType } = core;
  return class AraxyteCombat extends CombatMethod {
    start(character, target) {
      const npc = character?.getAsNpc?.();
      this.npc = npc ?? null;
      if (!npc || !target) return;
      const id = npc.getId();
      if (id === Shared.MINION_ID.ruptura) {
        if (edgeDistance(npc, target) <= RUPTURA_REACH) {
          this.attack = "burst";
          primeRuptura(npc);
        }
        return;
      }
      if (id === Shared.MINION_ID.acidic) {
        this.attack = "ranged";
        npc.performAnimation(new core.Animation(11498));
        const shape = Shared.PROJECTILE.acidic;
        const from = core.Projectile.centreOf(npc);
        const end = Shared.projectileEnd(shape, from.getDistance(target.getLocation()));
        new core.Projectile(
          from, target.getLocation(), target, shape.id, shape.start, end, shape.startHeight, shape.endHeight,
          npc.getPrivateArea(),
        ).withSource(npc).withAngle(shape.angle).withProgress(shape.progress).sendProjectile();
        // Captured on the player's tile, heard within 5.
        if (target.isPlayer?.()) {
          const [sound, delay] = Shared.SOUND.acidic;
          const at = target.getLocation();
          target.getAsPlayer().getPacketSender?.()?.sendAreaSound(sound, at.getX(), at.getY(), at.getZ(), 1, delay, 5, 0);
        }
        this.shotDelay = Shared.landingTicks(end);
        return;
      }
      this.attack = "melee";
      npc.performAnimation(new core.Animation(11500));
    }

    hits(character, target) {
      if (!character || !target || !this.attack || this.attack === "burst") return [];
      const ranged = this.attack === "ranged";
      const hit = new core.PendingHit(character, target, this, ranged ? { delay: this.shotDelay ?? 1 } : 0);
      hit.setTotalDamage(Math.min(Shared.MINION_MAX, hit.getTotalDamage()));
      return [hit];
    }

    attackDistance() {
      return this.npc?.getId?.() === Shared.MINION_ID.acidic ? 7 : 2;
    }

    attackSpeed() {
      return this.npc?.getId?.() === Shared.MINION_ID.ruptura ? 2 : 6;
    }

    type() {
      return this.attack === "ranged" ? CombatType.RANGED : CombatType.MELEE;
    }
  };
}

/**
 * Her eggs and the araxytes from them on a Slayer task (Wiki, Araxxor and Slayer task/Spiders): on task whenever she is,
 * for the Slayer helmet and their Slayer experience, but no kill off the count. Seven araxytes on a Spiders task paid 58
 * each and left the count alone (rsprox 1094 ticks 172-425, 1095 ticks 116 and 250), and so did two eggs, 65 each, on an
 * Araxytes task (rsprox 1179 ticks 118 and 168). The cache gives them all the Spiders task's id.
 */
const BROOD = new Set([...Object.values(Shared.EGG_ID), ...Object.values(Shared.MINION_ID)]);

/** "slayer:target-eligible" */
function broodNotCounted(query) {
  if (BROOD.has(query.npc?.getId?.())) query.counted = false;
}

/** "slayer:on-task-match": asked as for Araxxor herself, where they are. */
function broodOnTask(request) {
  if (!BROOD.has(request.npcId)) return;
  const boss = { player: request.player, npcId: Shared.BOSS_ID, location: request.location, assignedOnly: true, onTask: false };
  api.emitCustomEvent("slayer:on-task", boss);
  if (boss.onTask) request.onTask = true;
}

/** Captured: every tick the Mirrorback takes a hit has area sound 4020 on its tile. */
function mirrorbackHitSound({ target }) {
  if (!target?.isNpc?.() || target.getId?.() !== Shared.MINION_ID.mirrorback) return;
  Shared.playHitSound(core, target, Shared.HIT_SOUND.mirrorback);
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  BonusManager = pluginApi.getBonusManager();
  pluginApi.onPlayerDealtDamage(noteMax);
  pluginApi.onNpcHitModify(modifyHit);
  pluginApi.onCustomEvent("combat:damage-apply", mirrorbackHitSound);
  pluginApi.onCustomEvent("slayer:target-eligible", broodNotCounted);
  pluginApi.onCustomEvent("slayer:on-task-match", broodOnTask);
  pluginApi.registerNpcCombatMethodProvider(
    [core.NpcIdentifiers.EGG_10, core.NpcIdentifiers.EGG_11, core.NpcIdentifiers.EGG_12],
    eggClass(),
    { singleton: true },
  );
  pluginApi.registerNpcCombatMethodProvider(
    [core.NpcIdentifiers.MIRRORBACK_ARAXYTE, core.NpcIdentifiers.RUPTURA_ARAXYTE, core.NpcIdentifiers.ACIDIC_ARAXYTE],
    minionClass(),
    { singleton: false },
  );
}

module.exports = {
  RUPTURA_PRIME_TICKS,
  RUPTURA_REACH,
  attach,
  spawnEggs,
  hatchNext,
  ensureTargets,
  pinEggs,
  dieWithBoss,
  primeRuptura,
  explodeRuptura,
  modifyHit,
  mirrorbackHitSound,
  instantKillWeapon,
  crushStyle,
  minionClass,
  eggClass,
  edgeDistance,
  _test: { instantKillWeapon, crushStyle, edgeDistance },
};
