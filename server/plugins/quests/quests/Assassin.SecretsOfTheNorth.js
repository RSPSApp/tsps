/**
 * The assassin at the prison's barrier (capture 1694 ticks 7150-7290; hitpoints and hits: Wiki).
 * He attacks every four ticks with his bow-sword, in melee or at range against whichever the
 * player is not praying, throws a smoke bomb or a poison vial in place of some attacks, and takes
 * damage only while standing in his own smoke. Khazard fights beside the player. Beaten, he
 * vanishes in a puff.
 */
const { STAGE } = require("./Stages.SecretsOfTheNorth");

const ASSASSIN = 12062;
const KHAZARD_COMBAT = 12059;
const KHAZARD_SWORD = 12058;
const KHAZARD_GUARD = 12055;
const HAZEEL_TALK = 12051;
const FIGHT_MUSIC = 744; // In the Shadows
const THEME = 743;

const ESCAPE = 46600;
const SMOKE = 46622;
const ESCAPE_TILE = [2927, 10341, 0];
const START = [2927, 10352, 0];
const KHAZARD_TILE = [2928, 10347, 0];

const HITPOINTS = 400;
const ATTACK_TICKS = 4;
const MAX_HIT = 39;
/** Captured: bombs 7-5 attacks apart, vials about every ninth. */
const SMOKE_EVERY = 6;
const VIAL_EVERY = 9;
const SMOKE_TICKS = 60;
/** The arena a bomb lands in. */
const ROOM = { minX: 2925, maxX: 2931, minY: 10343, maxY: 10352 };
const VIAL_MAX = 30;
/** CombatFactory's severity for poison that first hits for 6. */
const VIAL_POISON = 26;
const KHAZARD_MAX = 16;
const DODGE_MESSAGE = "<col=6800bf>The assassin easily dodges your attack. You'll need to obscure his vision somehow.";

const ANIM = Object.freeze({
  melee: 406, ranged: 426, vial: 385, smoke: 7617, escape: 9854, gone: 9960, khazard: 9897,
});
const SPOT = Object.freeze({ arrow: 21, vial: 2297, puff: 86 });
const SOUND = Object.freeze({ melee: 2503, ranged: 2693, throw: 2708, smoke: 2412, vial: 2589, escape: 6646, puff: 1930 });
const PROJECTILE = Object.freeze({
  arrow: { id: 12, startHeight: 43, endHeight: 36, start: 41, end: 60, angle: 12, progress: 32 },
  smoke: { id: 2295, startHeight: 29, endHeight: 2, start: 40, end: 90, angle: 10, progress: 18 },
  vial: { id: 2296, startHeight: 40, endHeight: 2, start: 0, end: 90, angle: 15, progress: 32 },
});

const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

module.exports = function createAssassin(ctx) {
  const { api, scenes } = ctx;
  const {
    CombatFactory, CombatMethod, CombatType, HitDamage, HitMask, Location, PendingHit, PrayerHandler,
    Skill, Task, TaskManager, World,
  } = ctx.core;
  const fights = new WeakMap(); // player -> fight

  /** He walks into reach for the fight; its loop makes his attacks. */
  class AssassinCombat extends CombatMethod {
    type() {
      return CombatType.MELEE;
    }

    attackSpeed() {
      return 1;
    }

    attackDistance() {
      return 1;
    }

    hits() {
      return [];
    }
  }

  const styleMethod = (type) => new (class extends CombatMethod {
    type() {
      return type;
    }

    hits() {
      return [];
    }
  })();
  const MELEE = styleMethod(CombatType.MELEE);
  const RANGED = styleMethod(CombatType.RANGED);

  const smokeKey = (location) => `${location.getX()},${location.getY()}`;
  const smoked = (fight) => fight.smokes.has(smokeKey(ctx.source(fight.player, fight.npc.getLocation())));
  const prays = (player, prayer) => PrayerHandler.isActivated(player, PrayerHandler[prayer]);

  // ------------------------------------------------------------------ start

  /** From the arrival cutscene: the actors turn to fight (capture ticks 7150-7152). */
  function begin(player) {
    const scene = scenes.get(player);
    if (!scene) return;
    ctx.cinematic(player, false);
    player.getPacketSender().sendCameraReset();
    for (const part of ["assassin", "khazard", "hazeel"]) {
      if (scene.parts[part]) scenes.removeActor(scene, scene.parts[part]);
      scene.parts[part] = null;
    }
    ctx.removeLoc(scene, scene.parts.exit);
    scene.parts.exit = ctx.sceneLoc(scene, 46596, [2901, 10338, 0], 10, 3);
    start(player, [2928, 10347, 0]);
  }

  /** Back for another try. */
  function resume(player) {
    start(player, KHAZARD_TILE);
  }

  function start(player, khazardTile) {
    const scene = scenes.get(player);
    if (!scene || fights.has(player)) return;
    const npc = scenes.actor(scene, ASSASSIN, START, [2927, 10347]);
    const khazard = scenes.actor(scene, KHAZARD_COMBAT, khazardTile, [2928, 10358]);
    if (!npc) return;
    npc.setMaxHitpoints(HITPOINTS);
    npc.setHitpoints(HITPOINTS);
    scene.parts.assassin = npc;
    scene.parts.khazard = khazard;
    const escapeLoc = ctx.sceneLoc(scene, ESCAPE, ESCAPE_TILE, 0, 1);
    const fight = { player, scene, npc, khazard, escapeLoc, tick: 0, attacks: 0, smokes: new Map(), over: false, dodged: -Infinity };
    fights.set(player, fight);
    npc.__sotnFight = fight;
    ctx.advance(player, STAGE.ASSASSIN);
    ctx.music(player, FIGHT_MUSIC);
    showHud(fight, "boss-hud:show");
    TaskManager.submit(new (class extends Task {
      constructor() {
        super(1, null, false);
      }

      execute() {
        if (fight.over || fights.get(player) !== fight || scenes.get(player) !== scene) {
          this.stop();
          return;
        }
        process(fight);
      }
    })());
  }

  function showHud(fight, event = "boss-hud:update") {
    api.emitCustomEvent(event, {
      player: fight.player, npcId: ASSASSIN, current: Math.max(0, fight.npc.getHitpoints()), maximum: HITPOINTS, force: true,
    });
  }

  // ------------------------------------------------------------------ each tick

  function process(fight) {
    const { player, npc, khazard } = fight;
    fight.tick++;
    if (!npc.isRegistered() || player.getHitpoints() <= 0) return;
    // The combat engine would count him out of combat and regenerate him: his attacks aren't its own.
    npc.getCombat().getLastAttack().reset();
    for (const [key, smoke] of fight.smokes) {
      if (fight.tick >= smoke.until) {
        fight.smokes.delete(key);
        player.getPacketSender().sendObjectRemoval(smoke.object);
      }
    }
    showHud(fight);
    if (fight.tick < 3) return;
    if (npc.getCombat().getTarget() !== player) npc.getCombat().attack(player);
    if (fight.tick % ATTACK_TICKS === 0) attack(fight);
    else if (fight.tick % ATTACK_TICKS === 2 && khazard?.isRegistered()) assist(fight);
  }

  /** Khazard swings every four ticks; only a smoked assassin is hit. */
  function assist(fight) {
    const { npc, khazard } = fight;
    khazard.setPositionToFace(npc.getLocation());
    ctx.anim(khazard, ANIM.khazard);
    if (!smoked(fight)) return;
    const damage = randomInt(0, KHAZARD_MAX);
    npc.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, damage ? HitMask.RED : HitMask.BLUE)]);
  }

  function attack(fight) {
    const { player, npc } = fight;
    const count = ++fight.attacks;
    npc.setPositionToFace(player.getLocation());
    if (count % SMOKE_EVERY === 3) return throwSmoke(fight);
    if (count % VIAL_EVERY === 6) return throwVial(fight);
    const adjacent = Math.abs(player.getLocation().getX() - npc.getLocation().getX())
      + Math.abs(player.getLocation().getY() - npc.getLocation().getY()) === 1;
    if (adjacent && !prays(player, "PROTECT_FROM_MELEE")) strike(fight, MELEE, ANIM.melee, SOUND.melee, 0);
    else if (!prays(player, "PROTECT_FROM_MISSILES")) shoot(fight);
    else if (adjacent) strike(fight, MELEE, ANIM.melee, SOUND.melee, 0);
    else shoot(fight);
  }

  function strike(fight, method, animation, sound, delay) {
    const { player, npc } = fight;
    ctx.anim(npc, animation);
    ctx.sound(player, sound);
    const hit = new PendingHit(npc, player, method, { delay, rollAccuracy: true });
    CombatFactory.applyStyleDamage(hit, MAX_HIT);
    player.getCombat().getHitQueue().addPendingHit(hit, World.getProcessCycle() + delay);
  }

  function shoot(fight) {
    const { player, npc } = fight;
    ctx.spot(npc, SPOT.arrow, 102);
    ctx.projectile(player, npc, player, PROJECTILE.arrow);
    strike(fight, RANGED, ANIM.ranged, SOUND.ranged, 1);
  }

  /** A tile of the room near him for a bomb. */
  function smokeTile(fight) {
    const at = ctx.source(fight.player, fight.npc.getLocation());
    for (let attempt = 0; attempt < 20; attempt++) {
      const x = Math.min(ROOM.maxX, Math.max(ROOM.minX, at.getX() + randomInt(-4, 4)));
      const y = Math.min(ROOM.maxY, Math.max(ROOM.minY, at.getY() + randomInt(-4, 4)));
      if (Math.max(Math.abs(x - at.getX()), Math.abs(y - at.getY())) >= 2) return [x, y, 0];
    }
    return [ROOM.minX, ROOM.minY, 0];
  }

  function throwSmoke(fight) {
    const { player, npc, scene } = fight;
    const tile = smokeTile(fight);
    const at = scenes.tileFor(player, tile);
    npc.setPositionToFace(at);
    ctx.anim(npc, ANIM.smoke);
    ctx.sound(player, SOUND.throw);
    ctx.projectile(player, npc, at, PROJECTILE.smoke);
    ctx.later(player, 3, () => {
      if (fight.over || fights.get(player) !== fight) return;
      const object = new ctx.core.GameObject(SMOKE, at.clone(), 10, randomInt(0, 1), scene.area);
      player.getPacketSender().sendObject(object);
      ctx.sound(player, SOUND.smoke);
      fight.smokes.set(`${tile[0]},${tile[1]}`, { object, until: fight.tick + SMOKE_TICKS });
    });
  }

  /** A green vial at the player's tile: stepping off it before it lands avoids it. */
  function throwVial(fight) {
    const { player, npc } = fight;
    const at = player.getLocation().clone();
    ctx.anim(npc, ANIM.vial);
    ctx.spot(npc, SPOT.vial, 96);
    ctx.sound(player, SOUND.throw);
    ctx.later(player, 1, () => ctx.projectile(player, npc, at, PROJECTILE.vial));
    ctx.later(player, 4, () => {
      if (fight.over) return;
      ctx.sound(player, SOUND.vial);
      if (!player.getLocation().equals(at)) return;
      const damage = randomInt(1, VIAL_MAX);
      player.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED).markAttack()]);
      CombatFactory.poisonEntity(player, VIAL_POISON);
    });
  }

  // ------------------------------------------------------------------ his hits taken, and the end

  /** Outside his smoke he dodges everything. */
  function dodge({ npc, hit }) {
    const fight = npc?.__sotnFight;
    if (!fight || fight.over || smoked(fight)) return;
    for (const part of hit.getHits()) part.setDamage(0);
    hit.updateTotalDamage();
    if (World.getProcessCycle() - fight.dodged < ATTACK_TICKS) return;
    fight.dodged = World.getProcessCycle();
    fight.player.sendMessage(DODGE_MESSAGE);
  }

  /** The killing blow: he drops a puff and is gone (capture ticks 7268-7272). */
  function defeated(event) {
    const fight = event.npc?.__sotnFight;
    if (!fight) return;
    event.preventDeath = true;
    event.npc.setHitpoints(1);
    if (fight.over) return;
    fight.over = true;
    const { player, npc } = fight;
    npc.setUntargetable(true);
    npc.getCombat().reset();
    npc.getMovementQueue().reset().setBlockMovement(true);
    player.getCombat().reset();
    fight.khazard?.getCombat?.().reset?.();
    ctx.anim(npc, ANIM.escape);
    ctx.sound(player, SOUND.escape);
    ctx.later(player, 1, () => {
      const at = ctx.source(player, npc.getLocation());
      ctx.mapSpot(player, [at.getX(), at.getY(), 0], SPOT.puff, 0, 10);
      ctx.sound(player, SOUND.puff, 10);
    });
    ctx.later(player, 2, () => ctx.anim(npc, ANIM.gone));
    ctx.later(player, 3, () => finish(fight));
  }

  function clear(fight) {
    fights.delete(fight.player);
    fight.over = true;
    for (const smoke of fight.smokes.values()) fight.player.getPacketSender().sendObjectRemoval(smoke.object);
    fight.smokes.clear();
    api.emitCustomEvent("boss-hud:hide", { player: fight.player });
  }

  function finish(fight) {
    const { player, scene, npc, khazard } = fight;
    const khazardAt = khazard?.getLocation?.() ? ctx.source(player, khazard.getLocation()) : null;
    clear(fight);
    scenes.removeActor(scene, npc);
    if (khazard) scenes.removeActor(scene, khazard);
    ctx.removeLoc(scene, fight.escapeLoc);
    ctx.setStage(player, STAGE.ASSASSIN_DEAD);
    ctx.music(player, THEME);
    const at = khazardAt ? [khazardAt.getX(), khazardAt.getY(), 0] : [2928, 10346, 0];
    scene.parts.khazard = scenes.actor(scene, KHAZARD_GUARD, at, [at[0], at[1] - 1]);
    scene.parts.hazeel = scenes.actor(scene, HAZEEL_TALK, [2902, 10334, 0], [2902, 10344]);
    scene.parts.metalGate = ctx.sceneLoc(scene, 46658, ESCAPE_TILE, 0, 1);
    ctx.play(player, KHAZARD_GUARD, "in-the-north-defeating-the-assassin");
  }

  /** The way out of the arena ends the fight; the cave starts it again. */
  function escape(player) {
    const fight = fights.get(player);
    if (fight) clear(fight);
    scenes.end(player, false);
    player.moveTo(new Location(2845, 10333, 0));
  }

  function leftScene(player) {
    const fight = fights.get(player);
    if (fight) clear(fight);
  }

  return {
    ESCAPE,
    begin,
    resume,
    escape,
    leftScene,
    inFight: (player) => fights.has(player),
    attach() {
      api.registerNpcCombatMethodProvider(ASSASSIN, AssassinCombat);
      api.onNpcHitModify(dodge);
      api.onNpcBeforeDeath(defeated);
    },
  };
};
