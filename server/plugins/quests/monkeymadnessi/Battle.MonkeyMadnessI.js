/**
 * The final battle: the sigil, the squad's arrival and the Jungle Demon.
 *
 * Sources:
 * - rsprox capture local 1003132 (rev 243) ticks 8700-9124: the sigil's shake and teleport, the shot of
 *   the statue, the squad's tiles and attacks, the demon's attacks (every 6 ticks, the four wave spells
 *   in no order) and who stays once it is dead. The room is the real one, not a copy.
 * - Wiki, Jungle Demon: 170 hitpoints, both styles up to 32, melee that reaches two tiles, a demon that
 *   won't move until the player does, and a squad that can't finish it: a gnome's last blow gives it
 *   back 12-25% of its hitpoints.
 */
const CameraShake = require("../../interface/CameraShake.plugin");

const DEMON = 1443;
const GARKOR = 1434;
const ZOOKNOCK = 1442;
const ROOM = Object.freeze({ minX: 2671, maxX: 2749, minY: 9151, maxY: 9214, plane: 1 });
const PLAYER_TILE = [2702, 9173, 1];
const DEMON_TILE = [2702, 9180, 1];

const MELEE = Object.freeze({ animation: 12045, range: 1 });
const BOW = Object.freeze({ animation: 12043, range: 7, launch: { id: 18, height: 48 }, shot: { id: 9, start: 41, end: 51, perTile: 5, from: 40, to: 36, angle: 15, progress: 11 } });
const VIAL = Object.freeze({ animation: 1415, range: 7, shot: { id: 49, start: 25, end: 51, perTile: 5, from: 25, to: 50 }, impact: { id: 176, height: 200 } });
const FIRE = Object.freeze({ animation: 1415, range: 7, shot: { id: 130, start: 25, end: 51, perTile: 5, from: 25, to: 50 }, impact: { id: 131, height: 200 } });
/** Which of the two sappers' and the mage's throws belongs to whom is ours: the recording names only the NPCs' animation. */
const SQUAD = Object.freeze([
  { id: GARKOR, at: [2700, 9172], ...MELEE },
  { id: 1435, at: [2703, 9169], ...MELEE }, // Lumo
  { id: 1436, at: [2700, 9172], ...MELEE }, // Bunkdo
  { id: 1437, at: [2702, 9171], ...BOW }, // Carado
  { id: 1438, at: [2704, 9169], ...BOW }, // Lumdo
  { id: 1439, at: [2699, 9178], ...MELEE, animation: 1413 }, // Karam
  { id: 1440, at: [2701, 9172], ...VIAL }, // Bunkwicket
  { id: 1441, at: [2700, 9177], ...VIAL }, // Waymottin
  { id: ZOOKNOCK, at: [2702, 9172], ...FIRE },
]);
/** Ours: a gnome's pace and how often it lands; nearly every recorded hit was a 1. */
const SQUAD_ATTACK = Object.freeze({ speed: 5, hitChance: 0.4, damage: 1 });
const REVIVE = Object.freeze({ min: 0.12, max: 0.25 });

const SMOKE = Object.freeze({ graphic: 86, height: 50 });
const RUMBLE = Object.freeze({ shake: 10, start: { id: 1678, loops: 1 }, arena: { id: 1686, loops: 4 } });
const TELEPORT = Object.freeze({ animation: 714, graphic: 111, height: 92, sound: 200 });
/** Ticks from the sigil's "Yes.". */
const INTRO = Object.freeze({ cast: 6, land: 10, curtain: 16, squad: 32 });
const CAMERA = Object.freeze({
  from: { move: [2715, 9183, 300], look: [2715, 9186, 150] }, to: { move: [2715, 9177, 1000] },
  cut: { rate: 232, rate2: 232 }, pan: { rate: 2, rate2: 0 },
});
const MUSIC = Object.freeze({ battle: 311, silence: 147, victory: 134 }); // "Showdown", "Mm killdemon"

const DEMON_SPEED = 6;
const DEMON_REACH = 2;
const DEMON_RANGE = 10;
const CLAW = 64;
/**
 * `end`: every cast of rsprox.com 317dacf489ae4a2db13f59e894d3a491 (56, ticks 8782-9112), from seven tiles away.
 * `far`: every cast of c083e0bca0444119b7e065a14d8b64d3 (40, ticks 9260-9494), from eight tiles away. In both
 * the hit lands after six ticks. No public recording has another distance: those keep `end`, which is ours.
 */
const CAST = Object.freeze({ animation: 69, height: 92, start: 51, end: 186, far: Object.freeze({ tiles: 8, end: 206 }),
  from: 87, to: 31, impactHeight: 124, ticks: 6 });
const SPLASH = 85;
const WAVES = Object.freeze([
  { cast: 158, shot: 159, impact: 160, hit: 2374, miss: 2375 }, // wind
  { cast: 161, shot: 162, impact: 163, hit: 2362, miss: 2363 }, // water
  { cast: 164, shot: 165, impact: 166, hit: 2332, miss: 2333 }, // earth
  { cast: 155, shot: 156, impact: 157, hit: 2348, miss: 2350 }, // fire
]);

module.exports = function createBattle(api, common, { scenes, beaten, dead }) {
  const { Animation, CombatMethod, CombatType, CountdownTask, Graphic, HitDamage, HitMask, Location,
    PendingHit, Projectile, TaskManager } = api.core;
  const { Scenes } = scenes;
  /** player -> { squad: [{ npc, spec, wait }], demon, entered, moved }. */
  const battles = new Map();
  /** Demons and the player each waits for. */
  const ownerOf = new WeakMap();

  const tileOf = ([x, y, z = 1]) => new Location(x, y, z);
  const inRoom = (player) => {
    const at = player.getLocation();
    return at.getZ() === ROOM.plane && at.getX() >= ROOM.minX && at.getX() <= ROOM.maxX
      && at.getY() >= ROOM.minY && at.getY() <= ROOM.maxY;
  };
  const standing = (npc) => npc && npc.isRegistered?.() !== false && npc.getHitpoints() > 0;

  function spawn(player, id, at) {
    const tile = tileOf(at);
    const npc = api.spawnNpc({ id, x: tile.getX(), y: tile.getY(), z: tile.getZ(), wanderRadius: 0, owner: player, ownerOnly: true });
    if (npc) npc.__skipDefaultRespawn = true;
    return npc;
  }

  function puff(player, tile) {
    player.getPacketSender().sendGlobalGraphic(Graphic.delayed(SMOKE.graphic, 0, SMOKE.height), tile);
  }

  // ==========================================================================
  // Into the arena
  // ==========================================================================

  /** The sigil shakes: the teleport, the statue and the squad, then `resume` for Garkor's line. */
  function summon(player, resume) {
    clear(player);
    const sender = player.getPacketSender();
    const shake = () => CameraShake.send(sender, "atmospheric", 0, RUMBLE.shake, 0, 0);
    const rumble = ({ id, loops }) => sender.sendSoundEffect(id, loops, 0, 255);
    const battle = { squad: [], demon: null, home: null };
    battles.set(player, battle);
    const at = (ticks, step) => Scenes.later(player, ticks, () => { if (battles.get(player) === battle) step(); });
    player.getCombat().reset();
    player.setUntargetable(true);
    player.getMovementQueue().reset().setBlockMovement(true);
    shake();
    rumble(RUMBLE.start);
    at(INTRO.cast, () => {
      player.performAnimation(new Animation(TELEPORT.animation));
      player.performGraphic(Graphic.delayed(TELEPORT.graphic, 0, TELEPORT.height));
      common.sound(player, TELEPORT.sound);
      sender.sendCameraReset();
      Scenes.fade(player, true);
      sender.sendSong(MUSIC.battle);
    });
    at(INTRO.land, () => player.moveTo(tileOf(PLAYER_TILE)));
    at(INTRO.curtain, () => {
      // The teleport's last pose ends here, not on the landing (rsprox.com 317dacf489ae4a2db13f59e894d3a491, tick 8761).
      player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      battle.staged = true;
      Scenes.fade(player, false);
      rumble(RUMBLE.arena);
      shake();
      const { from, to, cut, pan } = CAMERA;
      sender.sendCameraMoveTo(...from.move, { ...cut, heightRelative: false });
      sender.sendCameraLookAt(...from.look, { ...cut, heightRelative: false });
      sender.sendCameraMoveTo(...to.move, { ...pan, heightRelative: false });
    });
    at(INTRO.squad, () => {
      sender.sendCameraReset();
      muster(player, battle);
      player.setUntargetable(false);
      player.getMovementQueue().setBlockMovement(false);
      resume();
      standBy(player, battle);
    });
  }

  function muster(player, battle) {
    for (const spec of SQUAD) {
      const npc = spawn(player, spec.id, [...spec.at, ROOM.plane]);
      if (!npc) continue;
      npc.setScriptedMovement(true);
      puff(player, npc.getLocation());
      battle.squad.push({ npc, spec, wait: Math.floor(Math.random() * SQUAD_ATTACK.speed) });
    }
    common.everyTick(() => tick(player, battle));
  }

  /** Ours: the demon also comes when Garkor's line is closed instead of continued. */
  function standBy(player, battle) {
    Scenes.later(player, 1, () => {
      if (battles.get(player) !== battle || battle.demon) return;
      if (Scenes.chatOpen(player)) standBy(player, battle);
      else unleash(player);
    });
  }

  function unleash(player) {
    const battle = battles.get(player);
    if (!battle || battle.demon) return;
    const demon = spawn(player, DEMON, DEMON_TILE);
    if (!demon) return;
    battle.demon = demon;
    // It stands its ground until the player moves, but casts at them from there (Wiki).
    battle.home = player.getLocation().clone();
    demon.getMovementQueue().setBlockMovement(true);
    ownerOf.set(demon, player);
    player.getPacketSender().sendEntityHint(demon);
    demon.getCombat().attack(player);
  }

  /** Back in the arena after a logout or from under the platform: the squad, and the demon if it still lives. */
  function resume(player) {
    if (!inRoom(player)) return;
    clear(player);
    const battle = { squad: [], demon: null, home: null, staged: true };
    battles.set(player, battle);
    muster(player, battle);
    if (dead(player)) dismissFighters(player, battle);
    else unleash(player);
  }

  // ==========================================================================
  // The squad
  // ==========================================================================

  function tick(player, battle) {
    if (battles.get(player) !== battle) return false;
    if (player.isRegistered?.() === false || player.getHitpoints() <= 0 || !inRoom(player)) {
      clear(player);
      return false;
    }
    const demon = battle.demon;
    if (!standing(demon)) return true;
    if (battle.home && !player.getLocation().equals(battle.home)) {
      battle.home = null;
      demon.getMovementQueue().setBlockMovement(false);
    }
    if (demon.getCombat().getTarget?.() !== player) demon.getCombat().attack(player);
    for (const gnome of battle.squad) if (standing(gnome.npc)) fight(gnome, demon);
    return true;
  }

  function gap(npc, demon) {
    const at = npc.getLocation(), south = demon.getLocation(), size = demon.getSize();
    const dx = Math.max(south.getX() - at.getX(), 0, at.getX() - (south.getX() + size - 1));
    const dy = Math.max(south.getY() - at.getY(), 0, at.getY() - (south.getY() + size - 1));
    return { reach: Math.max(dx, dy), dx, dy };
  }

  function fight(gnome, demon) {
    const { npc, spec } = gnome;
    if (gnome.wait > 0) gnome.wait--;
    const { reach } = gap(npc, demon);
    if (reach > spec.range) {
      const at = npc.getLocation(), centre = Projectile.centreOf(demon);
      npc.getMovementQueue().walkStep(Math.sign(centre.getX() - at.getX()), Math.sign(centre.getY() - at.getY()));
      return;
    }
    if (gnome.wait > 0) return;
    gnome.wait = SQUAD_ATTACK.speed;
    npc.setPositionToFace(Projectile.centreOf(demon));
    npc.performAnimation(new Animation(spec.animation));
    let ticks = 1;
    if (spec.launch) npc.performGraphic(Graphic.delayed(spec.launch.id, 0, spec.launch.height));
    if (spec.shot) {
      const { id, start, end, perTile, from, to, angle = 16, progress = 64 } = spec.shot;
      const lands = end + perTile * reach;
      Projectile.createProjectile(npc, demon, id, start, lands, from, to).withAngle(angle).withProgress(progress).sendProjectile();
      if (spec.impact) demon.performGraphic(Graphic.delayed(spec.impact.id, lands, spec.impact.height));
      ticks = Projectile.ticksToLand(lands);
    }
    const damage = Math.random() < SQUAD_ATTACK.hitChance ? SQUAD_ATTACK.damage : 0;
    TaskManager.submit(new CountdownTask(npc, ticks, () => wound(demon, damage)));
  }

  /** The squad's blows still on their way to the demon. */
  const squadBlows = new WeakSet();

  function revive(demon) {
    const share = REVIVE.min + Math.random() * (REVIVE.max - REVIVE.min);
    demon.heal(Math.round(demon.getDefinition().getHitpoints() * share));
  }

  /** The squad wears the demon down but can't kill it: the last blow only heals it. */
  function wound(demon, damage) {
    if (!standing(demon)) return;
    if (damage >= demon.getHitpoints()) {
      revive(demon);
      return;
    }
    const blow = new HitDamage(damage, damage > 0 ? HitMask.RED : HitMask.BLUE);
    squadBlows.add(blow);
    demon.getCombat().getHitQueue().addPendingDamage([blow]);
  }

  /**
   * Several gnomes can queue a blow on one tick, each having seen the same hitpoints: the check is made again as each
   * lands, so a blow that would finish the demon heals it instead.
   */
  function squadBlowLands({ target, hit }) {
    if (!squadBlows.has(hit)) return;
    squadBlows.delete(hit);
    if (!standing(target) || hit.getDamage() < target.getHitpoints()) return;
    hit.setDamage(0);
    revive(target);
  }

  // ==========================================================================
  // The demon
  // ==========================================================================

  function separation(npc, target) {
    return gap(target, npc).reach;
  }

  const castEnd = (npc, target) => separation(npc, target) === CAST.far.tiles ? CAST.far.end : CAST.end;

  class JungleDemonCombat extends CombatMethod {
    constructor(npc) {
      super();
      const target = npc?.getCombat?.().getTarget?.();
      const close = target && separation(npc, target) <= DEMON_REACH;
      this.style = close && Math.random() < 0.5 ? CombatType.MELEE : CombatType.MAGIC;
      this.wave = WAVES[Math.floor(Math.random() * WAVES.length)];
    }
    type() { return this.style; }
    attackSpeed() { return DEMON_SPEED; }
    attackDistance() { return this.style === CombatType.MELEE ? DEMON_REACH : DEMON_RANGE; }
    canAttack(npc, target) {
      return this.style !== CombatType.MELEE || separation(npc, target) <= DEMON_REACH;
    }
    playsOwnAttackSound() { return this.style === CombatType.MAGIC; }
    start(npc, target) {
      if (this.style === CombatType.MELEE) {
        npc.performAnimation(new Animation(CLAW));
        return;
      }
      npc.performAnimation(new Animation(CAST.animation));
      npc.performGraphic(Graphic.delayed(this.wave.cast, 0, CAST.height));
      Projectile.createProjectile(npc, target, this.wave.shot, CAST.start, castEnd(npc, target), CAST.from, CAST.to).sendProjectile();
    }
    hits(npc, target) {
      if (this.style === CombatType.MELEE) return [new PendingHit(npc, target, this, { delay: 1, ordinary: true })];
      const end = castEnd(npc, target);
      const hit = new PendingHit(npc, target, this, { delay: CAST.ticks, ordinary: true });
      target.performGraphic(Graphic.delayed(hit.isAccurate() ? this.wave.impact : SPLASH, end, CAST.impactHeight));
      if (target.isPlayer?.()) common.sound(target, hit.isAccurate() ? this.wave.hit : this.wave.miss, end);
      return [hit];
    }
  }
  api.registerNpcCombatMethodProvider(DEMON, JungleDemonCombat, { singleton: false });

  // ==========================================================================
  // Its end
  // ==========================================================================

  function dismissFighters(player, battle) {
    const stay = battle.squad.filter(({ npc }) => npc.getId() === GARKOR || npc.getId() === ZOOKNOCK);
    for (const gnome of battle.squad) {
      if (stay.includes(gnome) || !standing(gnome.npc)) continue;
      puff(player, gnome.npc.getLocation());
      api.removeNpc(gnome.npc);
    }
    battle.squad = stay;
    const garkor = stay.find(({ npc }) => npc.getId() === GARKOR)?.npc;
    if (garkor) player.getPacketSender().sendEntityHint(garkor);
  }

  /**
   * The demon is this player's alone, so its death counts whoever struck last, also when the player fell, left the
   * room or teleported while it was dying (Wiki, Jungle Demon: a kill as the demon kills you counts): the battle may
   * already be cleared, so the credit follows the demon, not the battle.
   */
  function died({ npc }) {
    const player = ownerOf.get(npc);
    if (!player) return;
    ownerOf.delete(npc);
    if (player.isRegistered?.() !== false) beaten(player);
    const battle = battles.get(player);
    if (!battle || battle.demon !== npc) return;
    battle.demon = null;
    const sender = player.getPacketSender();
    sender.sendEntityHintRemoval();
    sender.sendSong(MUSIC.silence).sendJingle(MUSIC.victory);
    dismissFighters(player, battle);
  }
  api.onNpcDeath(died);
  api.onCustomEvent("combat:damage-apply", squadBlowLands);

  function clear(player, { logout = false } = {}) {
    const battle = battles.get(player);
    if (!battle) return;
    battles.delete(player);
    for (const { npc } of battle.squad) if (npc.isRegistered?.() !== false) api.removeNpc(npc);
    // Killed as the player fell: the corpse finishes its own death.
    if (standing(battle.demon)) api.removeNpc(battle.demon);
    if (logout) return;
    player.setUntargetable(false);
    // A trip out of the room holds the player until its fade in, and lets go of them itself.
    if (!scenes.isPlaying(player)) player.getMovementQueue().setBlockMovement(false);
    player.getPacketSender().sendEntityHintRemoval();
    player.getPacketSender().sendCameraReset();
  }
  api.onPlayerLogout(({ player }) => clear(player, { logout: true }));

  return { landing: tileOf(PLAYER_TILE), summon, unleash, resume, clear, isFighting: (player) => battles.has(player), inRoom };
};

module.exports._test = { SQUAD, INTRO, PLAYER_TILE, DEMON_TILE, WAVES, DEMON };
