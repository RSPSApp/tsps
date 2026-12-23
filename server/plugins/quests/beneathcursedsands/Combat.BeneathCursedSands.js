/**
 * Beneath Cursed Sands' fights, as the user's capture "BeneathCursedSands" (rev 243) and the Wiki give them:
 *
 * - bcs_scarab_mage (11508): Contact!'s Scarab Mage cast (seq 5443, spot 984, projectile 986, impact 985, sounds 178
 *   and 1460), the tomb's two at t1947-t2092.
 * - The Head Menaphite Guard (11529): stab, seq 428, sound 2562, every four ticks (t585-t929). The Wiki: an overhead
 *   prayer gets "Your false gods will not protect you!" overhead and a hit of a third of the player's Hitpoints.
 * - The Champion of Scabaras (11483): its cast every four ticks (seq 9428, spot 984, sounds 178 and 1460 at 60-75
 *   cycles), the slash (seq 9427) beside the player; specials in its place, alternately the Burst and a summons
 *   (t5092-t5757):
 *     Burst: seq 1056, spot 2073, sound 5592; shadow_barrage_impact_fast (2072) out in diamonds of radius 2, 3 and 4
 *     around it over the next three ticks (sound 5591 each). The Wiki: 40+ damage within four tiles.
 *     Swarm ("The children of Scabaras are eternal!"): seq 5444, spot 983, sound 5596; two ticks later the message,
 *     bcs_champion_scarab_swarm (11484, seq 1949, map anim 356, sound 1478) by the player; it crawls after them
 *     leaving bcs_magic_fire_champion (44028) on its tiles and goes 12 ticks later. Its scarabs bite (sound 1481).
 *     Rift ("We are born in the shadows!"): seq 5444; two ticks later the message and bcs_champion_rift (11485, seq
 *     9429, sound 5594); not destroyed within 27 ticks: "The shadows engulf you!", sound 5597 (t5186). The Wiki: 20
 *     Hitpoints, 35+ damage wherever the player stands.
 *   Its death: seq 836, sound 618 (t5755).
 * - The Menaphite Akh (11492) in the camp copy (t8746-t9105): slash (seq 390) every four ticks; the shadow (11462) rises
 *   on it (seq 8970, sounds 5595 and 5587, t8756) and attacks (seq 7617, sound 2707). Every seventh action the
 *   lightning: spot 2079 and, three ticks on, bcs_akh_lightning (2080) in a cone out to five tiles the way it faces
 *   (the Wiki: up to 80, dodged by moving off it). The darkness (t8852): "Darkness begins to surround you!", Akh and
 *   shadow telejump onto each other's tiles (spot 2078), the Akh charging (11493), bcs_akh_combat (752) over the screen
 *   with bcs_akh_set_fade (6039) 225 then 30 less a tick; the player's hit on it: "The darkness dissipates.", 255
 *   (t8857).
 *
 * Ours (no capture or Wiki value): which special is due (every fourth attack for the champion, the darkness after
 * every twelfth Akh action with the shadow up); damage the Wiki gives as "40+", "35+", "up to 80" or "large amounts"
 * (40-50, 35-45, 0-80, 50); the swarm fire's 5 a tick; the shadow back 30 ticks after it dies; the swarm's tile, two
 * tiles or fewer from the player (live's eight are all over the room, t5123-t5675, with no rule we can read).
 */
const { createContactBoss } = require("../contact/Boss.Contact")._test;

const SPEC = Object.freeze({
  CHAMPION: { CAST: 9428, SLASH: 9427, BURST: 1056, SUMMON: 5444, DEATH: 836 },
  CHAMPION_GFX: { CAST: 984, BURST: 2073, SUMMON: 983, BURST_TILE: 2072, SWARM_TILE: 356 },
  CHAMPION_SOUND: { CAST: 178, IMPACT: 1460, BURST: 5592, BURST_TILE: 5591, SUMMON: 5596, SWARM: 1478, BITE: 1481, RIFT: 5594, ENGULF: 5597 },
  RIFT_SEQ: { APPEAR: 9429, GONE: 9431 }, SWARM_SEQ: 1949,
  AKH: { SLASH: 390, SHADOW_RISE: 8970, SHADOW_ATTACK: 7617, LIGHTNING: 8977, DEATH: 836 },
  AKH_GFX: { LIGHTNING_CAST: 2079, LIGHTNING: 2080, TELEPORT: 2078, SHADOW_MAGIC_IMPACT: 2076 },
  AKH_SOUND: { SHADOW: 5595, SHADOW_2: 5587, SHADOW_ATTACK: 2707, TELEPORT: 198, SHADOW_CAST: 155, SHADOW_MAGIC_HIT: 163 },
  SHADOW_CAST: 9144,
});
const MESSAGES = Object.freeze({
  SWARM: "@mes_hl_red@A swarm of scarabs appears!</col>",
  RIFT: "@mes_hl_red@A strange rift appears!</col>",
  ENGULF: "@mes_hl_red@The shadows engulf you!</col>",
  DARKNESS: "@mes_hl_red@Darkness begins to surround you!</col>",
  DISSIPATES: "@mes_hl_gre@The darkness dissipates.</col>",
  FALSE_GODS: "Your false gods will not protect you!",
  SWARM_SAY: "The children of Scabaras are eternal!",
  RIFT_SAY: "We are born in the shadows!",
});
const OVERLAY = { UID: (161 << 16) | 1, INTERFACE: 752, SCRIPT: 6039, START: 225, STEP: 30, CLEAR: 255 };
/** The lightning's rows out from the Akh, each `width` tiles either side (t8868: 1, 1, 3, 3, 5, 5, 5, 1 tiles). */
const CONE_WIDTH = [0, 0, 1, 1, 2, 2, 2, 0];
/** Akh actions (slash, summon, lightning, darkness), as live counts them (t8748-t9101). */
const AKH_ACTIONS = Object.freeze({
  LIGHTNING: 7, // the Wiki: "Every 7 rounds of actions (including attack, summoning or translocation)"
  FIRST_SUMMON: 3, // the shadow rises on her third action (t8756)
  SUMMON_AFTER_DEATH: 5, // and on the fifth after it dies (t8793-t8812)
  DARKNESS: 10, // the darkness on the tenth action after the shadow rose or the last darkness (t8812-t8852, t8907-t9091)
});
const DARKNESS_RECOVERY = 4;
const SHADOW_FIRST_ATTACK = 6; // its first throw six ticks after it rises (t8756-t8762)
const RIFT_TICKS = 27;
const RIFT_TILES = Object.freeze([[3416, 9250], [3416, 9246], [3409, 9246]]);
const SWARM_TICKS = 12;
const FIRE_TICKS = 20;

/**
 * Tiles of the Akh's lightning: out from `[x, y]` along `[dx, dy]` (one axis), widening as CONE_WIDTH; `distance` is
 * the tile's Manhattan distance from her, three client cycles a tile for its map anim (t8868: delays 3-27).
 */
function coneTiles([x, y], [dx, dy]) {
  const tiles = [];
  CONE_WIDTH.forEach((width, index) => {
    const along = index + 1;
    for (let side = -width; side <= width; side++) {
      tiles.push({ x: x + dx * along + (dx === 0 ? side : 0), y: y + dy * along + (dy === 0 ? side : 0), distance: along + Math.abs(side) });
    }
  });
  return tiles;
}
/** The tiles at Manhattan distance exactly `radius` from `[x, y]`. */
function ring([x, y], radius) {
  const tiles = [];
  for (let dx = -radius; dx <= radius; dx++) {
    const rest = radius - Math.abs(dx);
    tiles.push([x + dx, y + rest]);
    if (rest !== 0) tiles.push([x + dx, y - rest]);
  }
  return tiles;
}
const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

function register(api, common) {
  const {
    Animation, CombatMethod, CombatType, Graphic, PendingHit, Projectile, PrayerHandler, HitDamage, HitMask, Location,
    TaskManager, CountdownTask,
  } = api.core;
  const { NPC, LOC } = common;
  const { ScarabMageCombat } = createContactBoss(api);

  const later = (key, ticks, fn) => TaskManager.submit(new CountdownTask(key, ticks, fn));
  const damage = (player, amount) => {
    if (amount > 0 && player?.isRegistered?.() !== false) player.getCombat().getHitQueue().addPendingDamage([new HitDamage(amount, HitMask.RED).markAttack()]);
  };
  const say = (npc, text) => npc?.forceChat?.(text);
  const areaSound = (player, id, location, delay = 0) =>
    player.getPacketSender().sendAreaSound(id, location.getX(), location.getY(), location.getZ(), 1, delay, 10);
  const mapAnim = (player, id, x, y, z, delay = 0) => player.getPacketSender().sendGraphic(new Graphic(id, delay), new Location(x, y, z));
  const near = (a, b, range) => a.getZ() === b.getZ() && Math.abs(a.getX() - b.getX()) <= range && Math.abs(a.getY() - b.getY()) <= range;
  const adjacent = (npc, target) => {
    const a = npc.getLocation(), b = target.getLocation();
    const size = Math.max(1, npc.getSize?.() ?? 1);
    const dx = Math.max(0, a.getX() - b.getX(), b.getX() - (a.getX() + size - 1));
    const dy = Math.max(0, a.getY() - b.getY(), b.getY() - (a.getY() + size - 1));
    return dx + dy === 1;
  };
  const overheadOn = (player) => PrayerHandler.OVERHEAD_PRAYERS.some((prayer) => PrayerHandler.isActivated(player, prayer));

  // ---- the head guard ---------------------------------------------------------------------------
  class HeadGuardCombat extends CombatMethod {
    type() { return CombatType.MELEE; }
    attackDistance() { return 1; }
    playsOwnAttackSound() { return true; }
    start(npc, target) {
      npc.performAnimation(new Animation(428));
      if (!target.isPlayer?.()) return;
      target.getPacketSender().sendSoundEffect(2562, 1, 0, 255);
      if (overheadOn(target)) {
        say(npc, MESSAGES.FALSE_GODS);
        damage(target, Math.floor(target.getSkillManager().getMaxLevel(api.core.Skill.HITPOINTS) / 3));
      }
    }
    hits(npc, target) { return [new PendingHit(npc, target, this, 1)]; }
    finished() {}
  }

  // ---- the champion -----------------------------------------------------------------------------
  const fires = new Map(); // player -> Set of "x,y,z" with the swarm's fire
  const championFight = new WeakSet(); // players fighting the champion: the swarm stops without one
  // Kept per NPC: the provider builds a new method for each attack (singleton: false), so an instance's fields reset.
  const championStates = new WeakMap();
  const championState = (npc) => {
    let state = championStates.get(npc);
    if (!state) championStates.set(npc, state = { style: CombatType.MAGIC, count: 0, specials: 0, special: null });
    return state;
  };
  class ChampionCombat extends CombatMethod {
    constructor() {
      super();
      this.npc = null;
    }
    type() { return this.npc ? championState(this.npc).style : CombatType.MAGIC; }
    attackDistance() { return 10; }
    playsOwnAttackSound() { return true; }
    start(npc, target) {
      this.npc = npc;
      const state = championState(npc);
      state.count++;
      state.special = null;
      if (target.isPlayer?.() && state.count % 4 === 0) {
        // Burst, swarm, burst, rift, as recorded (rev 243: burst t5113, swarm t5121, rift t5157, then the summons
        // alternate swarm and rift through t5723). The recording wins over the Wiki's "Shadow Burst -> Shadow Rift ->
        // Shadow Burst -> Shadow Flames".
        const kind = state.specials % 2 === 0 ? "burst" : (state.specials % 4 === 1 ? "swarm" : "rift");
        state.specials++;
        state.special = kind;
        if (kind === "burst") return burst(npc, target);
        return summon(npc, target, kind);
      }
      state.style = adjacent(npc, target) ? CombatType.MELEE : CombatType.MAGIC;
      if (state.style === CombatType.MELEE) {
        npc.performAnimation(new Animation(SPEC.CHAMPION.SLASH));
        return;
      }
      npc.performAnimation(new Animation(SPEC.CHAMPION.CAST));
      npc.performGraphic(Graphic.atHeight(SPEC.CHAMPION_GFX.CAST, 96));
      Projectile.createProjectile(npc, target, 986, 50, 60, 15, 8).withAngle(251).withProgress(0).sendProjectile();
      target.performGraphic?.(Graphic.delayed(985, 60, 0));
      if (target.isPlayer?.()) {
        areaSound(target, SPEC.CHAMPION_SOUND.CAST, npc.getLocation());
        areaSound(target, SPEC.CHAMPION_SOUND.IMPACT, target.getLocation(), 60);
      }
    }
    hits(npc, target) {
      const state = championState(npc);
      if (state.special) return [];
      return [new PendingHit(npc, target, this, state.style === CombatType.MELEE ? 1 : Projectile.ticksToLand(60))];
    }
    finished() {}
  }
  function burst(npc, player) {
    npc.performAnimation(new Animation(SPEC.CHAMPION.BURST));
    npc.performGraphic(new Graphic(SPEC.CHAMPION_GFX.BURST));
    areaSound(player, SPEC.CHAMPION_SOUND.BURST, npc.getLocation());
    const centre = npc.getLocation();
    for (const radius of [2, 3, 4]) {
      later(npc, radius, () => {
        for (const [x, y] of ring([centre.getX(), centre.getY()], radius)) mapAnim(player, SPEC.CHAMPION_GFX.BURST_TILE, x, y, centre.getZ());
        areaSound(player, SPEC.CHAMPION_SOUND.BURST_TILE, centre);
        if (radius === 4) {
          const at = player.getLocation();
          const distance = Math.abs(at.getX() - centre.getX()) + Math.abs(at.getY() - centre.getY());
          if (at.getZ() === centre.getZ() && distance <= 4) damage(player, rand(40, 50));
        }
      });
    }
  }
  function summon(npc, player, kind) {
    say(npc, kind === "swarm" ? MESSAGES.SWARM_SAY : MESSAGES.RIFT_SAY);
    npc.performAnimation(new Animation(SPEC.CHAMPION.SUMMON));
    npc.performGraphic(Graphic.atHeight(SPEC.CHAMPION_GFX.SUMMON, 96));
    areaSound(player, SPEC.CHAMPION_SOUND.SUMMON, npc.getLocation());
    later(npc, 2, () => {
      if (!npc.isRegistered?.() || npc.getHitpoints?.() <= 0) return;
      const at = player.getLocation();
      let spot = { x: at.getX() + rand(-2, 2), y: at.getY() + rand(-2, 2), z: at.getZ() };
      // The rift opens on one of three tiles of the room, wherever the player stands (t5159-t5723: 3416,9250,
      // 3416,9246 and 3409,9246); the copy's own tiles when the fight is in one.
      const area = player.getPrivateArea?.();
      if (kind === "rift" && typeof area?.sourceTile === "function") {
        const [x, y] = RIFT_TILES[rand(0, RIFT_TILES.length - 1)];
        const tile = area.sourceTile(x, y, at.getZ());
        spot = { x: tile.getX(), y: tile.getY(), z: tile.getZ() };
      }
      const minion = api.spawnNpc({ id: kind === "swarm" ? NPC.CHAMPION_SWARM : NPC.CHAMPION_RIFT, ...spot, owner: player, ownerOnly: true });
      if (!minion) return;
      minion.__skipDefaultRespawn = true;
      npc.getArea?.()?.add?.(minion);
      if (kind === "swarm") {
        player.sendMessage(MESSAGES.SWARM);
        minion.performAnimation(new Animation(SPEC.SWARM_SEQ));
        mapAnim(player, SPEC.CHAMPION_GFX.SWARM_TILE, spot.x, spot.y, spot.z);
        player.getPacketSender().sendSoundEffect(SPEC.CHAMPION_SOUND.SWARM, 1, 10, 255);
        swarm(minion, player);
      } else {
        player.sendMessage(MESSAGES.RIFT);
        // The rift stays on the tile it opened on while it's hit (t5159-t5188, t5235-t5248).
        minion.getMovementQueue?.()?.reset?.()?.setBlockMovement?.(true);
        minion.setHitpoints?.(20);
        minion.performAnimation(new Animation(SPEC.RIFT_SEQ.APPEAR));
        areaSound(player, SPEC.CHAMPION_SOUND.RIFT, minion.getLocation());
        later(minion, RIFT_TICKS, () => {
          if (!minion.isRegistered?.() || minion.getHitpoints?.() <= 0) return;
          player.sendMessage(MESSAGES.ENGULF);
          player.getPacketSender().sendSoundEffect(SPEC.CHAMPION_SOUND.ENGULF, 1, 0, 255);
          // The Wiki: "35+ damage regardless of distance" (the quest page), "up to 50" (Shadow Rift).
          if (near(player.getLocation(), minion.getLocation(), 30)) damage(player, rand(35, 50));
          // It closes a tick after it engulfs and goes the tick after that (t5186-t5188).
          later(minion, 1, () => {
            if (!minion.isRegistered?.()) return;
            minion.performAnimation(new Animation(SPEC.RIFT_SEQ.GONE));
            later(minion, 1, () => api.removeNpc(minion));
          });
        });
      }
    });
  }
  function swarm(minion, player) {
    let left = SWARM_TICKS;
    const step = () => later(minion, 1, () => {
      if (!minion.isRegistered?.()) return;
      if (--left <= 0 || minion.getHitpoints?.() <= 0 || !championFight.has(player)) return api.removeNpc(minion);
      const here = minion.getLocation();
      const key = `${here.getX()},${here.getY()},${here.getZ()}`;
      let set = fires.get(player);
      if (!set) fires.set(player, set = new Set());
      if (!set.has(key)) {
        set.add(key);
        const fire = new api.core.GameObject(LOC.CHAMPION_FIRE, here, 10, rand(0, 3), minion.getArea?.() ?? null);
        api.core.ObjectManager.register(fire, true);
        later(fire, FIRE_TICKS, () => { api.core.ObjectManager.deregister(fire, true); set.delete(key); });
      }
      if (adjacent(minion, player)) areaSound(player, SPEC.CHAMPION_SOUND.BITE, here);
      minion.getMovementQueue?.().addCheckpoint?.(player.getLocation());
      step();
    });
    minion.getCombat?.().attack(player);
    step();
  }
  const fightOver = ({ player }) => { championFight.delete(player); fires.delete(player); };
  api.onCustomEvent("bcs:champion-started", ({ player }) => championFight.add(player));
  api.onCustomEvent("bcs:champion-ended", fightOver);
  // A logout, death or teleport ends the tomb without the champion's end.
  api.onCustomEvent("bcs:tomb-left", fightOver);
  /** The swarm's fire under the player (ours: 5 a tick), run from the tomb copy's own per-tick process. */
  api.onCustomEvent("bcs:tomb-tick", ({ player }) => {
    const set = fires.get(player);
    if (!set?.size) return;
    const at = player.getLocation();
    if (set.has(`${at.getX()},${at.getY()},${at.getZ()}`)) damage(player, 5);
  });
  swarmFires.get = (player) => fires.get(player);

  // ---- the Akh ----------------------------------------------------------------------------------
  const akhFights = new Map(); // player -> { akh, shadow, actions, summonAt, darkFrom, special, darkness }
  class AkhCombat extends CombatMethod {
    type() { return CombatType.MELEE; }
    attackDistance() { return 1; }
    start(npc, target) {
      const fight = akhFights.get(target);
      if (!fight) return npc.performAnimation(new Animation(SPEC.AKH.SLASH));
      const action = ++fight.actions;
      fight.special = null;
      if (action % AKH_ACTIONS.LIGHTNING === 0) {
        fight.special = "lightning";
        return lightning(fight, npc, target);
      }
      if (!fight.shadow && fight.summonAt != null && action >= fight.summonAt) {
        fight.special = "summon";
        fight.summonAt = null;
        return riseShadow(fight, target);
      }
      if (fight.shadow && !fight.darkness && action - fight.darkFrom >= AKH_ACTIONS.DARKNESS) {
        fight.special = "darkness";
        fight.darkFrom = action;
        return darkness(fight, npc, target);
      }
      npc.performAnimation(new Animation(SPEC.AKH.SLASH));
    }
    canAttack(npc, target) {
      const fight = akhFights.get(target);
      return !fight?.darkness && !fight?.recovering;
    }
    hits(npc, target) {
      const fight = akhFights.get(target);
      if (fight?.special || fight?.darkness) return [];
      return [new PendingHit(npc, target, this, 1)];
    }
    finished() {}
  }
  /**
   * The shadow: ranged while the Akh is above half her hitpoints, magic once she is below (the Wiki, Menaphite Akh).
   * Live's throw is seq 7617 with sound 2707 (t8762); its cast seq 9144, sounds 155 and 163, and spot 2076 on the
   * player 91 cycles on (t8966).
   */
  const akhBelowHalf = (fight) => {
    const akh = fight?.akh;
    const max = akh?.getMaxHitpoints?.() ?? 0;
    return max > 0 && akh.getHitpoints() * 2 < max;
  };
  class AkhShadowCombat extends CombatMethod {
    constructor() {
      super();
      this.npc = null;
    }
    magic() { return akhBelowHalf(akhFights.get(this.npc?.getOwner?.())); }
    type() { return this.magic() ? CombatType.MAGIC : CombatType.RANGED; }
    attackDistance() { return 7; }
    playsOwnAttackSound() { return true; }
    start(npc, target) {
      this.npc = npc;
      if (!target?.isPlayer?.()) return;
      const sender = target.getPacketSender();
      if (this.magic()) {
        npc.performAnimation(new Animation(SPEC.SHADOW_CAST));
        sender.sendSoundEffect(SPEC.AKH_SOUND.SHADOW_CAST, 1, 10, 255);
        sender.sendSoundEffect(SPEC.AKH_SOUND.SHADOW_MAGIC_HIT, 1, 91, 255);
        target.performGraphic(Graphic.delayed(SPEC.AKH_GFX.SHADOW_MAGIC_IMPACT, 91, 124));
      } else {
        npc.performAnimation(new Animation(SPEC.AKH.SHADOW_ATTACK));
        sender.sendSoundEffect(SPEC.AKH_SOUND.SHADOW_ATTACK, 1, 0, 255);
      }
    }
    hits(npc, target) {
      this.npc = npc;
      return [new PendingHit(npc, target, this, this.magic() ? 3 : 1)];
    }
    finished() {}
  }
  function lightning(fight, npc, player) {
    const from = npc.getLocation(), to = player.getLocation();
    const dx = to.getX() - from.getX(), dy = to.getY() - from.getY();
    const dir = Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1];
    // Her twitch (t8772): seq 8977 and spot 2079; the bolts land three ticks later.
    npc.performAnimation(new Animation(SPEC.AKH.LIGHTNING));
    npc.performGraphic(new Graphic(SPEC.AKH_GFX.LIGHTNING_CAST));
    npc.setPositionToFace(new Location(from.getX() + dir[0], from.getY() + dir[1], from.getZ()));
    const tiles = coneTiles([from.getX(), from.getY()], dir);
    later(npc, 3, () => {
      if (akhFights.get(player) !== fight) return;
      for (const tile of tiles) mapAnim(player, SPEC.AKH_GFX.LIGHTNING, tile.x, tile.y, from.getZ(), tile.distance * 3);
      const at = player.getLocation();
      if (tiles.some((tile) => tile.x === at.getX() && tile.y === at.getY())) damage(player, rand(0, 80));
    });
  }
  /** Her summoning, an action of hers: she and the shadow rising on her tile both play seq 8970 (t8756, t8812). */
  function riseShadow(fight, player) {
    fight.akh.performAnimation(new Animation(SPEC.AKH.SHADOW_RISE));
    const at = fight.akh.getLocation();
    const shadow = api.spawnNpc({ id: NPC.AKH_SHADOW, x: at.getX(), y: at.getY(), z: at.getZ(), owner: player, ownerOnly: true });
    if (!shadow) return;
    shadow.__skipDefaultRespawn = true;
    fight.akh.getArea?.()?.add?.(shadow);
    fight.shadow = shadow;
    fight.darkFrom = fight.actions;
    shadow.performAnimation(new Animation(SPEC.AKH.SHADOW_RISE));
    // Not chained: sendSoundEffect returns nothing when the session drops the packet.
    player.getPacketSender().sendSoundEffect(SPEC.AKH_SOUND.SHADOW, 1, 0, 255);
    player.getPacketSender().sendSoundEffect(SPEC.AKH_SOUND.SHADOW_2, 1, 0, 255);
    later(shadow, SHADOW_FIRST_ATTACK, () => {
      if (shadow.isRegistered?.() && akhFights.get(player) === fight) shadow.getCombat?.().attack(player);
    });
  }
  function setFade(player, value) {
    player.getPacketSender().sendClientScript(OVERLAY.SCRIPT, value);
  }
  function darkness(fight, npc, player) {
    const shadow = fight.shadow;
    player.sendMessage(MESSAGES.DARKNESS);
    const a = npc.getLocation(), b = shadow.getLocation();
    npc.telejump?.(b) ?? npc.moveTo(b);
    shadow.telejump?.(a) ?? shadow.moveTo(a);
    npc.performGraphic(new Graphic(SPEC.AKH_GFX.TELEPORT));
    shadow.performGraphic(new Graphic(SPEC.AKH_GFX.TELEPORT));
    player.getPacketSender().sendSoundEffect(SPEC.AKH_SOUND.TELEPORT, 1, 0, 255);
    player.getPacketSender().sendSoundEffect(SPEC.AKH_SOUND.SHADOW_2, 1, 0, 255);
    npc.setNpcTransformationId(NPC.AKH_CHARGING);
    fight.darkness = { value: OVERLAY.START };
    // The swap drops their targets; live's shadow keeps throwing through the darkness (t8852-t8962).
    later(shadow, 1, () => { if (shadow.isRegistered?.() && akhFights.get(player) === fight) shadow.getCombat?.().attack(player); });
    later(npc, 1, () => {
      if (!fight.darkness) return;
      fight.darkness.mount = player.getPacketSender().mountSubInterface(OVERLAY.UID, OVERLAY.INTERFACE, 1, {
        postScripts: [{ scriptId: OVERLAY.SCRIPT, args: [OVERLAY.START] }],
      });
      const fall = () => later(npc, 1, () => {
        const dark = fight.darkness;
        if (!dark || akhFights.get(player) !== fight) return;
        dark.value -= OVERLAY.STEP;
        if (dark.value > 0) { setFade(player, dark.value); return fall(); }
        // Not stopped: the darkness lands (the Wiki's "large amounts of damage").
        endDarkness(fight, player, false);
        damage(player, 50);
      });
      fall();
    });
  }
  function endDarkness(fight, player, interrupted) {
    const dark = fight.darkness;
    if (!dark) return;
    fight.darkness = null;
    if (interrupted) player.sendMessage(MESSAGES.DISSIPATES);
    setFade(player, OVERLAY.CLEAR);
    if (dark.mount) player.getPacketSender().closeSubInterfaceMount(dark.mount);
    fight.akh.setNpcTransformationId(-1);
    // Her next action four ticks after the darkness ends (t8857-t8861, t8910-t8914, t8998-t9002, t9043-t9047).
    fight.recovering = true;
    later(fight.akh, DARKNESS_RECOVERY, () => {
      fight.recovering = false;
      if (akhFights.get(player) === fight && fight.akh.isRegistered?.() && fight.akh.getHitpoints?.() > 0) {
        fight.akh.getCombat?.().attack(player);
      }
    });
  }
  /** The player's hit on the charging Akh ends the darkness (t8857). */
  api.onCombatHitResolved(({ attacker, target }) => {
    if (!attacker?.isPlayer?.()) return;
    const fight = akhFights.get(attacker);
    if (fight?.darkness && target === fight.akh) endDarkness(fight, attacker, true);
  });

  api.onCustomEvent("bcs:akh-started", ({ player, akh }) => {
    const fight = { akh, shadow: null, actions: 0, summonAt: AKH_ACTIONS.FIRST_SUMMON, darkFrom: 0, special: null, darkness: null };
    akhFights.set(player, fight);
    // Live's Akh fight shows the wide health bar 17 (width 60 in the cache), t8746 onward.
    akh.setHealthBar?.({ id: 17, width: 60 });
    // The Wiki (Menaphite Akh, Strategy): she "moves at running speed (two tiles per tick)".
    akh.setMovementSteps?.(2);
    // Her first slash three ticks after the fight starts (t8745-t8748); this runs a tick in.
    akh.setMobileInteraction(player);
    later(akh, 2, () => { if (akhFights.get(player) === fight && akh.isRegistered?.()) akh.getCombat?.().attack(player); });
  });
  /** The shadow falls with her (seq 836) and goes two ticks later (t9105-t9107). */
  function shadowFalls(shadow) {
    if (!shadow?.isRegistered?.()) return;
    shadow.getCombat?.().reset?.();
    shadow.performAnimation(new Animation(SPEC.AKH.DEATH));
    later(shadow, 2, () => { if (shadow.isRegistered?.()) api.removeNpc(shadow); });
  }
  api.onCustomEvent("bcs:akh-ended", ({ player }) => {
    const fight = akhFights.get(player);
    if (!fight) return;
    akhFights.delete(player);
    endDarkness(fight, player, false);
    if (fight.akh.getHitpoints?.() <= 0) shadowFalls(fight.shadow);
    else if (fight.shadow?.isRegistered?.()) api.removeNpc(fight.shadow);
  });
  api.onNpcDeath((event) => {
    const npc = event.npc;
    for (const [player, fight] of akhFights) {
      if (fight.shadow === npc) {
        fight.shadow = null;
        fight.summonAt = fight.actions + AKH_ACTIONS.SUMMON_AFTER_DEATH;
        return;
      }
      if (fight.akh === npc) {
        shadowFalls(fight.shadow);
        endDarkness(fight, player, false);
        akhFights.delete(player);
        return;
      }
    }
  });

  api.registerNpcCombatMethodProvider([NPC.SCARAB_MAGE], ScarabMageCombat, { singleton: false });
  api.registerNpcCombatMethodProvider([NPC.HEADGUARD], HeadGuardCombat, { singleton: false });
  api.registerNpcCombatMethodProvider([NPC.CHAMPION], ChampionCombat, { singleton: false });
  api.registerNpcCombatMethodProvider([NPC.AKH, NPC.AKH_CHARGING], AkhCombat, { singleton: false });
  api.registerNpcCombatMethodProvider([NPC.AKH_SHADOW], AkhShadowCombat, { singleton: false });

  return { akhFights, endDarkness, coneTiles, ring };
}

/** Read-only view of a player's swarm fire tiles, for the tests. */
const swarmFires = { get: () => undefined };
module.exports = { register, coneTiles, ring, MESSAGES, OVERLAY, CONE_WIDTH, AKH_ACTIONS, swarmFires };
