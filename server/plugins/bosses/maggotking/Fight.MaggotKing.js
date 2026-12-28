"use strict";

const Common = require("./Common.MaggotKing");
const { Challenges } = require("./CombatAchievements.MaggotKing");
const { blockNow } = require("../../combat/effects/DinhsBulwark.EquipmentEffects");

const FLOOR = { minX: 2904, maxX: 2918, minY: 8033, maxY: 8036 };
/** The boss's 5x5 body stands on the bone wall north of the arena: melee row 8037, far row 8039, 8038 crossed in between. */
const ROWS = { melee: 8037, transit: 8038, far: 8039 };
const BOSS_ROOT = { minX: 2903, maxX: 2916 };
const LARVA_SPAWN_Y = 8043;
const LARVA_SPAWN_Y_NORTH = 8044;
const BILE_POISON = 33423;
const BILE_STICKY = 33424;
const CARRION = 33425; // maggot_king_blood: carrion flecks and eaten blood
const HEAD_OFFSET = 2; // the head's centre is the anchor + 2 on both axes
/** Hitsplat types: sticky bile, a heal, and the scripted one-shot on an airborne larva (live: 43 on 60+ kills). */
const SPLAT = { sticky: 4, heal: 6, airborne: 43 };
const GFX = {
  screech1: 3793, screech2: 3794, death: 3795,
  carrionWarning: 1447, fleckWarning: 3998, bileWarning: 3999,
  slamDust: 2953, carrionEat: 3799,
};
const SLOT = { screech1: 10, screech2: 15, death: 7 };
/** Map projectiles of the screech: the falling carrion rock and the fleck it throws (cache projectiles 3796, 3797). */
const PROJECTILE = { rock: 3796, fleck: 3797 };
const SFX = { rangedImpact: 11837, magicImpact: 11822, carrionImpact: 11840, splat: 11027 };
const SHADOW_HEIGHT = 12;
/** Thin dust and ground despawning graphics sit on the floor. */
const MAP_GFX_HEIGHT = 0;
/** Screech pulses at +3, +4 and +5, by pulse slot (fitted to the 11 scorched hits of the recorded kills; Wiki: 15-25 a tick). */
const PULSE_DAMAGE = [[12, 15], [15, 20], [1, 5]];
/**
 * Carrion damage, [min, max]: the live hits are never 0 and never reach the Wiki's maxima (up to 25 and up to 10).
 * Estimates from one run: 9 big impacts hit 10-18 (10, 14 x3, 15, 16, 17, 18 x2) and 32 flecks 3-6 (9 x 3, 10 x 4, 8 x 5,
 * 6 x 6); uniform over 0..25 would put all 9 at or under 18 only 0.5% of the time, uniform over 0..10 all 32 at or under 6 never.
 */
const CARRION_DAMAGE = [10, 18];
const FRAGMENT_DAMAGE = [3, 6];
const PULSE_SEQUENCE = 13948;
const PULSE_MESSAGE = "@mes_hl_red@The Maggot King's screech disrupts your concentration!";
const POISON_MESSAGE = "The poison erodes your immunity!";
const STICKY_MESSAGE = "The sticky acid hampers your ability to attack!";
/** Poisonous bile erodes two 30-tick immunity steps: 60 ticks = 36 seconds (9 of 10 recorded contacts). */
const BILE_IMMUNITY_SECONDS = 36;
const BILE_POISON_SEVERITY = 40;
const SLAM_POOL_TILES = 3;
const CARRION_FLECKS = 4;
const CA = {
  cordoned: ["Cordoned Off", "You moved beyond the back row of tiles before the Maggot King was dead."],
  digging: ["Digging in", "You moved more than 40 tiles during the fight."],
  fitting: ["Trying to fit in", "You began the fight with a weapon that can't be found in Vampyrium."],
};
const DIGGING_TILES = 40;
const HUD_DELAY_TICKS = 2;
const BOSS_MAX_HITPOINTS = 1500;
/** Ranged and magic: the boss holds its column until the player is this far off its centre (live: 1,644 of 1,655 ticks). */
const FAR_FOLLOW_DISTANCE = 5;
/** Weapons the Wiki lists for Trying to fit in: only weapons that can be found in Vampyrium. */
const VAMPYRIUM_WEAPONS = [
  "SUNSPEAR", "CRIMSON_KISTEN", "BLISTERWOOD_STAKE", "MITHRIL_SPEAR", "MITHRIL_2H_SWORD",
  "ADAMANT_SPEAR", "ADAMANT_BATTLEAXE", "ADAMANT_LONGSWORD", "ADAMANT_HALBERD", "ADAMANT_2H_SWORD",
  "RUNE_SPEAR", "RUNE_BATTLEAXE", "RUNE_LONGSWORD", "RUNE_HALBERD", "RUNE_2H_SWORD",
  "DRAGON_BATTLEAXE", "DRAGON_LONGSWORD", "DRAGON_HALBERD",
];
const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const blows = new WeakMap();
let styles;
let vampyriumWeaponIds = null;

function combatStyles() {
  if (styles) return styles;
  const { CombatMethod, CombatType } = Common.core();
  styles = {};
  for (const [key, type] of Object.entries({ ranged: CombatType.RANGED, magic: CombatType.MAGIC, melee: CombatType.MELEE })) {
    styles[key] = new (class extends CombatMethod {
      type() { return type; }
      hits() { return []; }
    })();
  }
  return styles;
}

function poisonousBileProtected(player) {
  const helm = { player, active: false };
  Common.api().emitCustomEvent("serpentine-helm:protection", helm);
  if (!helm.active) return false;
  const dose = { player, antiVenomPlus: false };
  Common.api().emitCustomEvent("potions:poison-protection", dose);
  return dose.antiVenomPlus === true;
}

function vampyriumWeapons() {
  if (vampyriumWeaponIds) return vampyriumWeaponIds;
  const ids = Common.core().ItemIdentifiers;
  vampyriumWeaponIds = new Set(VAMPYRIUM_WEAPONS.map(key => ids[key]).filter(Number.isInteger));
  return vampyriumWeaponIds;
}

/** One owner, one clock, and one collection of removable encounter actors/objects. */
class Fight {
  constructor(session, npc) {
    this.session = session;
    this.npc = npc;
    this.player = session.player;
    this.phase = "ranged";
    this.previousStyle = "ranged";
    this.previousPhase = null;
    this.attacksLeft = rand(4, 8);
    this.screeched = false;
    this.nextAttack = 6; // live: first cast 6 ticks after the add (18 of 18 adds)
    this.windup = false; // between a melee-bound screech and its first slam the boss walks to the player's column
    this.tick = 0;
    this.row = ROWS.far;
    this.events = [];
    this.floor = new Map();
    /** The tick each floor loc was last placed: a larva eats a carrion from the next tick, not the one it lands on. */
    this.floorTick = new Map();
    this.larvae = new Set();
    this.west = true;
    this.batched = false;
    this.larvaRow = rand(0, 1) ? LARVA_SPAWN_Y : LARVA_SPAWN_Y_NORTH;
    this.impactCycle = -1;
    this.clickCycle = -1;
    this.punishSpent = -1;
    this.launch = null;
    this.stopped = false;
    this.screechPulseHit = false;
    // The Combat Achievements this fight has ruled out.
    this.ca = new Challenges(session);
  }

  start() {
    const { Task, TaskManager } = Common.core();
    this.npc.setScriptedMovement(true);
    this.npc.setFlag("combat:no-retaliate"); // controller owns its queue; ordinary retaliation would reset it
    this.npc.setMultiCombat(true);
    // Live: the boss faces south (angle 0) from its add to its death, whatever it walks towards and wherever the
    // player stands (26 facing blocks in 7 kills, all angle 0, none towards the player); held for the whole fight.
    this.npc.setFaceAngle(0);
    // Nothing may make it look at the player: combat sets an interaction on every hit, which the client
    // draws as a turn towards wherever the player stands; live sends no entity facing on the boss at all.
    this.npc.setMobileInteraction = function () { return this; };
    this.checkWeaponTask();
    // Live: the boss bar opens two ticks after the first boss of a visit and with each later one; it stays on the
    // boss (a larva never takes it over) and follows the boss's hitpoints.
    this.hudHp = -1;
    if (this.session.firstBoss === false) this.showHud();
    else this.at(HUD_DELAY_TICKS, () => this.showHud());
    const fight = this;
    this.task = new (class extends Task {
      constructor() { super(1, fight, false); }
      execute() { fight.process(); }
    })();
    TaskManager.submit(this.task);
  }

  at(delay, action) { this.events.push({ tick: this.tick + delay, action }); }
  cycle() { return Common.core().World.getProcessCycle(); }
  source(location) { return this.session.worldTile(location); }
  valid() {
    return !this.stopped && !this.session.ended && !this.session.area.isDestroyed() && this.session.boss === this.npc
      && this.npc.getHitpoints() > 0 && this.player.getHitpoints() > 0
      && this.player.getPrivateArea() === this.session.area;
  }
  inFloorWorld(x, y) {
    return x >= FLOOR.minX && x <= FLOOR.maxX && y >= FLOOR.minY && y <= FLOOR.maxY;
  }
  inFloor(location) {
    const [x, y] = this.source(location);
    return location.getZ() === 0 && this.inFloorWorld(x, y);
  }
  key(location) { return `${location.getX()},${location.getY()}`; }
  protecting(prayer) { return Common.core().PrayerHandler.isActivated(this.player, prayer); }
  protectionActive() {
    const p = Common.core().PrayerHandler;
    return [p.PROTECT_FROM_MELEE, p.PROTECT_FROM_MAGIC, p.PROTECT_FROM_MISSILES].some(prayer => this.protecting(prayer));
  }
  animate(id) { this.npc.performAnimation(new (Common.core().Animation)(id)); }
  /**
   * A spotanimation on the boss in its own slot (live uses 10, 15 and 7 rather than slot 0), in the NPC's shared
   * update block beside its sequence. The viewer-specific packet goes out after the NPC info and so reaches the
   * client a tick after the animation (live: same tick, 68 of 68 screeches).
   */
  bossGraphic(id, slot) {
    this.npc.performGraphicInSlot(slot, new (Common.core().Graphic)(id));
  }
  /** A map_anim on a world tile. */
  mapAnim(id, height, x, y) {
    const { Graphic } = Common.core();
    this.player.getPacketSender().sendGraphic(Graphic.atHeight(id, height), this.session.tile([x, y, 0]));
  }
  /** A positioned sound at a world tile, as sound_area sends it. */
  areaSound(id, x, y, delay, range) {
    const at = this.session.tile([x, y, 0]);
    this.player.getPacketSender().sendAreaSound(id, at.getX(), at.getY(), 0, 1, delay, range);
  }
  /** A map projectile (no lock-on): an arc from one tile to another. */
  mapProjectile(id, fromX, fromY, toX, toY, { delay, speed, startHeight, endHeight, angle, progress }) {
    const { Projectile } = Common.core();
    const shot = new Projectile(this.session.tile([fromX, fromY, 0]), this.session.tile([toX, toY, 0]), null,
      id, delay, speed, startHeight, endHeight, this.session.area);
    shot.withAngle(angle).withProgress(progress).sendProjectile();
  }

  process() {
    if (!this.valid()) { this.stop(); return; }
    this.tick++;
    // Scripted movement suppresses generic attacks. Keep native regeneration from healing an active fight.
    this.npc.getCombat().getLastAttack().reset();
    this.trackChallenges();
    const due = this.events.filter(event => event.tick <= this.tick);
    this.events = this.events.filter(event => event.tick > this.tick);
    for (const event of due) if (this.valid()) event.action();
    if (!this.valid()) return;
    const covered = this.coversPlayer();
    this.track();
    this.syncHud();
    if (this.tick >= this.nextAttack && this.phase !== "screech") {
      if (this.attacksLeft <= 0) this.screech();
      else if (this.phase === "melee") {
        // The slam waits for the player to be under its three middle columns; outside them the boss steps
        // towards the player instead (live, 102 slams: all cast with the player under them; 14 of 14 mid-phase
        // steps came on a due slam tick, each one delaying the slam by a tick).
        if (covered) this.slam();
        else if (!this.windup) this.stepTowardsPlayer();
      }
      else this.spit();
    }
    if (!this.valid()) return;
    this.processLarvae();
  }

  /**
   * Where the boss walks, one tile a tick (live, 18 fights). Always towards its row. Along the row:
   * in the ranged and magic phases it holds its column unless the player is `FAR_FOLLOW_DISTANCE` or more
   * tiles off its centre; between a screech that leads into melee and the first slam it walks until its
   * centre is on the player's column ("align its centre tile with your current tile", Wiki); after that
   * first slam it stands still, and only a slam that is due moves it (`stepTowardsPlayer`).
   */
  track() {
    const [bx, by] = this.source(this.npc.getLocation());
    const [px] = this.source(this.player.getLocation());
    const targetX = clamp(px - HEAD_OFFSET, BOSS_ROOT.minX, BOSS_ROOT.maxX);
    let dx = 0;
    if (this.windup) dx = Math.sign(targetX - bx);
    else if (this.phase !== "melee" && Math.abs(px - (bx + HEAD_OFFSET)) >= FAR_FOLLOW_DISTANCE) dx = Math.sign(targetX - bx);
    const dy = Math.sign(this.row - by);
    if (dx === 0 && dy === 0) return;
    // The boss crosses its bone wall: a one-tile in-view move the client walks, ignoring collision.
    this.npc.teleportInView(this.npc.getLocation().transform(dx, dy, 0));
  }

  /** The player is under the boss's three middle columns, or the boss cannot get any closer. */
  coversPlayer() {
    const [bx] = this.source(this.npc.getLocation());
    const [px] = this.source(this.player.getLocation());
    if (px >= bx + 1 && px <= bx + HEAD_OFFSET + 1) return true;
    return clamp(px - HEAD_OFFSET, BOSS_ROOT.minX, BOSS_ROOT.maxX) === bx;
  }

  /** One tile along the row towards the player: a slam that is due waits for it. */
  stepTowardsPlayer() {
    const [bx] = this.source(this.npc.getLocation());
    const [px] = this.source(this.player.getLocation());
    const dx = Math.sign(clamp(px - HEAD_OFFSET, BOSS_ROOT.minX, BOSS_ROOT.maxX) - bx);
    if (dx !== 0) this.npc.teleportInView(this.npc.getLocation().transform(dx, 0, 0));
  }

  showHud() {
    const current = Math.max(0, this.npc.getHitpoints());
    this.hudHp = current;
    Common.api().emitCustomEvent("boss-hud:show", {
      player: this.player, npcId: Common.core().NpcIdentifiers.MAGGOT_KING, current, maximum: BOSS_MAX_HITPOINTS,
    });
  }

  /** The bar follows the boss's hitpoints once it is open; one update per change. */
  syncHud() {
    if (this.hudHp < 0) return;
    const current = Math.max(0, this.npc.getHitpoints());
    if (current === this.hudHp) return;
    this.hudHp = current;
    Common.api().emitCustomEvent("boss-hud:update", { player: this.player, current });
  }

  /** Whether the weapon in hand, if any, can be found in Vampyrium. */
  wieldsVampyriumWeapon() {
    const equipment = this.player.getEquipment?.();
    const weapon = equipment?.getItems?.()?.[Common.core().Equipment.WEAPON_SLOT];
    const id = weapon?.getId?.() ?? -1;
    return id <= 0 || vampyriumWeapons().has(id);
  }

  /** "Trying to fit in" fails as the fight begins with a weapon outside Vampyrium. */
  checkWeaponTask() {
    if (this.wieldsVampyriumWeapon()) return;
    this.ca.fitting = true;
    this.failChallenge(CA.fitting);
  }

  /** His poison took hold: damage from it from now on is his. */
  poison() {
    if (Common.core().CombatFactory.poisonEntity(this.player, BILE_POISON_SEVERITY)) this.session.poisoned = true;
  }

  failChallenge([task, reason]) {
    Common.api().emitCustomEvent("combat-achievements:failed", { player: this.player, task, reason });
  }

  trackChallenges() {
    const at = this.session.worldTile(this.player.getLocation());
    const [x, y] = at;
    if (!this.ca.cordoned && y > FLOOR.minY) {
      this.ca.cordoned = true;
      this.failChallenge(CA.cordoned);
    }
    if (!this.ca.digging) {
      if (this.ca.lastTile) {
        const dx = Math.abs(x - this.ca.lastTile[0]);
        const dy = Math.abs(y - this.ca.lastTile[1]);
        this.ca.moved += Math.max(dx, dy);
        if (this.ca.moved > DIGGING_TILES) {
          this.ca.digging = true;
          this.failChallenge(CA.digging);
        }
      }
      this.ca.lastTile = [x, y];
    }
  }

  /** Rolls at impact, after this tick's prayer input. PendingHit retains native equipment reactions. */
  blow(kind, style = "melee", location = null, range = null, larva = null, extra = null) {
    const { PendingHit, CombatFactory } = Common.core();
    const hit = new PendingHit(this.npc, this.player, combatStyles()[style], {
      delay: 0, rollAccuracy: false, experience: false, damage: 0, bypassProtectionPrayer: true,
    });
    hit.deferIncomingDamageUntilImpact();
    blows.set(hit, { fight: this, kind, style, location, range, larva, ...(extra ?? {}) });
    CombatFactory.addPendingHit(hit);
  }

  landBlow(hit, spec) {
    if (!this.valid()) { hit.withoutHitsplat(); hit.silentImpact = true; return; }
    const prayer = Common.core().PrayerHandler;
    let damage = 0;
    // A blow that misses (the player is not under it) shows nothing, not a 0: live sends a splat only on contact.
    let touched = true;
    if (spec.kind === "spit") {
      const protectedFrom = spec.style === "ranged" ? prayer.PROTECT_FROM_MISSILES : prayer.PROTECT_FROM_MAGIC;
      damage = this.protecting(protectedFrom) ? 0 : rand(0, 46);
      const at = this.player.getLocation().clone();
      this.bile(at, spec.style === "ranged" ? BILE_POISON : BILE_STICKY);
    } else if (spec.kind === "screech") {
      if (this.protectionActive()) {
        const [min, max] = PULSE_DAMAGE[spec.slot] ?? PULSE_DAMAGE[0];
        damage = rand(min, max);
      }
      if (damage > 0) this.pulseFeedback(damage);
      touched = damage > 0;
    } else if (spec.kind === "slam") {
      const [x, y] = this.source(this.player.getLocation());
      touched = x >= spec.minX && x <= spec.maxX && y >= FLOOR.minY && y <= FLOOR.maxY;
      if (touched) damage = rand(0, this.protecting(prayer.PROTECT_FROM_MELEE) ? 35 : 55);
    } else if (spec.kind === "larva") {
      touched = !!spec.larva && this.larvae.has(spec.larva) && spec.larva.npc.getHitpoints() > 0
        && this.player.getLocation().equals(spec.larva.npc.getLocation());
      if (touched) damage = rand(spec.contact, spec.contact + 2);
    } else {
      touched = !spec.location || this.player.getLocation().equals(spec.location);
      if (touched) damage = rand(spec.range[0], spec.range[1]);
    }
    if (!touched) { hit.withoutHitsplat(); hit.silentImpact = true; }
    else hit.setTotalDamage(damage);
    if (damage > 0) this.ca.imperfect = true;
    if (spec.larva) {
      for (const part of hit.getHits()) part.onApplied(actual => {
        if (this.valid() && this.larvae.has(spec.larva)) this.heal(actual);
      });
    }
  }

  /** A screech pulse that lands: the impact animation, the first-pulse line and the prayer points drained. */
  pulseFeedback(damage) {
    const { Animation, Skill } = Common.core();
    this.player.performAnimation(new Animation(PULSE_SEQUENCE));
    const skills = this.player.getSkillManager();
    const points = skills.getCurrentLevel(Skill.PRAYER);
    const drain = Math.floor(damage / 2);
    if (drain > 0) skills.setCurrentLevel(Skill.PRAYER, Math.max(0, points - drain), true);
    if (!this.screechPulseHit) {
      this.screechPulseHit = true;
      this.player.sendMessage(PULSE_MESSAGE);
    }
  }

  spit() {
    const style = this.phase;
    this.animate(Common.data.combat.animations[style]);
    const target = this.player.getLocation().clone();
    const [tx, ty] = this.source(target);
    const [bx, by] = this.source(this.npc.getLocation());
    // Live sends a map projectile from the boss's centre (anchor + 2), not the anchor.
    this.mapProjectile(Common.data.combat.projectiles[style], bx + HEAD_OFFSET, by + HEAD_OFFSET, tx, ty, {
      delay: 45, speed: 60, startHeight: 65, endHeight: 25, angle: 5, progress: 370,
    });
    // The impact sound goes out on the cast tick, landing with the projectile (60 cycles).
    this.areaSound(style === "ranged" ? SFX.rangedImpact : SFX.magicImpact, tx, ty, 60, 1);
    // The ranged spit poisons on the cast tick, before (and regardless of) the hit.
    if (style === "ranged") this.poison();
    this.at(2, () => this.blow("spit", style));
    this.attacksLeft--;
    this.nextAttack = this.tick + (this.screeched ? 5 : 6);
  }

  /** The eight neighbours of a world tile that are on the arena floor. */
  neighbours(x, y, diagonal = true) {
    const steps = diagonal
      ? [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]
      : [[-1, 0], [1, 0], [0, -1], [0, 1]];
    return steps.map(([dx, dy]) => [x + dx, y + dy]).filter(([nx, ny]) => this.inFloorWorld(nx, ny));
  }
  shuffled(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = rand(0, i); [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
  /** `count` distinct arena tiles, uniformly picked. */
  pickFloorTiles(count) {
    const all = [];
    for (let y = FLOOR.minY; y <= FLOOR.maxY; y++) for (let x = FLOOR.minX; x <= FLOOR.maxX; x++) all.push([x, y]);
    return this.shuffled(all).slice(0, count);
  }

  /**
   * The spit's three bile tiles: the impact tile and two random 8-neighbours inside the arena.
   * At the impact tick three warning shadows appear on them and a projectile flies from the
   * impact tile to each; the pools are placed 3 ticks later (T+5) with a random rotation each.
   */
  bile(impactLocation, id) {
    if (!this.inFloor(impactLocation)) return;
    const [cx, cy] = this.source(impactLocation);
    const tiles = [[cx, cy], ...this.shuffled(this.neighbours(cx, cy)).slice(0, 2)];
    const projectile = id === BILE_POISON ? Common.data.combat.projectiles.ranged : Common.data.combat.projectiles.magic;
    for (const [x, y] of tiles) {
      this.mapAnim(GFX.bileWarning, SHADOW_HEIGHT, x, y);
      this.mapProjectile(projectile, cx, cy, x, y, {
        delay: 0, speed: 90, startHeight: 25, endHeight: 0, angle: 50, progress: 0,
      });
    }
    this.at(3, () => {
      for (const [x, y] of tiles) {
        const at = this.session.tile([x, y, 0]);
        this.placePool(at, id);
        this.areaSound(SFX.splat, x, y, rand(3, 5), 2);
      }
    });
  }

  /**
   * Places a bile pool. A pool that lands on a player already standing on its tile hits at once
   * and leaves no loc; a player arriving on the placement tick is struck on the next tick by
   * processFloor.
   */
  placePool(location, id) {
    if (!this.inFloor(location)) return;
    if (location.equals(this.player.getLocation())) {
      this.ca.imperfect = true; // struck by it as it falls, whatever protects from the bile
      this.contact(id, true);
      return;
    }
    this.placeFloor(location, id, rand(0, 3));
  }

  /** One floor object, replacing any bile already there with a single loc_add_change (no loc_del). */
  placeFloor(location, id, rotation = 0) {
    if (!this.inFloor(location)) return;
    const { GameObject, ObjectManager } = Common.core();
    const key = this.key(location);
    const existing = this.floor.get(key);
    const object = new GameObject(id, location.clone(), 10, rotation, this.session.area);
    if (existing) ObjectManager.replaceInPlace(existing, object);
    else ObjectManager.register(object, true);
    this.floor.set(key, object);
    this.floorTick.set(key, this.tick);
  }
  removeFloor(location) {
    const key = this.key(location);
    const object = this.floor.get(key);
    if (object) Common.core().ObjectManager.deregister(object, true);
    this.floor.delete(key);
    this.floorTick.delete(key);
    return object;
  }

  /** Floor contact follows the owner's ordinary movement; no global player processing hook. */
  processFloor() {
    if (!this.valid()) return;
    const at = this.player.getLocation();
    const object = this.floor.get(this.key(at));
    if (!object || object.getId() === CARRION) return;
    this.removeFloor(at);
    this.contact(object.getId());
  }

  /**
   * Bile contact: poisonous bile hits with the poison splat, sticky with splat 4 and a stat drain of what it deals.
   * `falling`: bile that hits them as it falls, a hit of the King's, and not a pool they step in.
   */
  contact(id, falling = false) {
    const { HitDamage, HitMask, Skill } = Common.core();
    if (id !== BILE_POISON && id !== BILE_STICKY) return;
    if (id === BILE_POISON && poisonousBileProtected(this.player)) return;
    this.ca.imperfect = true;
    // Only the pool's placement path names the id directly; a pool placed under the player has no loc to remove.
    const amount = rand(2, 4);
    if (id === BILE_STICKY) {
      const hit = blockNow(this.player, new HitDamage(amount, HitMask.RED).markAttack().setSplatTypes(SPLAT.sticky, SPLAT.sticky));
      this.player.getCombat().getHitQueue().addPendingDamage([hit]);
      const skill = [Skill.ATTACK, Skill.STRENGTH, Skill.DEFENCE][rand(0, 2)];
      const skills = this.player.getSkillManager();
      skills.setCurrentLevel(skill, Math.max(0, skills.getCurrentLevel(skill) - hit.getDamage()), true);
      this.player.getCombat().delayAttack(1);
      this.player.sendMessage(STICKY_MESSAGE);
      return;
    }
    const hit = new HitDamage(amount, HitMask.GREEN);
    if (falling) hit.markMonsterHit();
    this.player.getCombat().getHitQueue().addPendingDamage([hit]);
    const clock = this.player.getCombat().getPoisonClock();
    if (!clock.finished()) {
      this.player.sendMessage(POISON_MESSAGE);
      clock.reduceProtection(BILE_IMMUNITY_SECONDS);
    } else {
      this.poison();
    }
  }

  /**
   * The screech: defence halved to 100 and graphic 3793 (slot 10). Three ticks later the second
   * graphic (3794, slot 15), the ten carrion warnings and the larvae; the phase changes too. The
   * pulses land at +3, +4 and +5 under a protection prayer; carrion impacts at +7 and its flecks
   * at +9.
   */
  screech() {
    this.previousPhase = this.phase;
    if (this.phase !== "melee") this.previousStyle = this.phase;
    this.phase = "screech";
    this.windup = this.goesMelee();
    this.screeched = true;
    this.screechPulseHit = false;
    this.npc.setDefenceLevel(100);
    this.animate(Common.data.combat.animations.screech);
    this.bossGraphic(GFX.screech1, SLOT.screech1);
    for (let slot = 0; slot < 3; slot++) this.at(3 + slot, () => {
      // In the final melee-only phase, the screech has nothing to punish.
      if (this.npc.getHitpoints() > 305 && this.protectionActive()) this.blow("screech", "melee", null, null, null, { slot });
    });
    const piles = this.pickFloorTiles(Common.data.combat.carrionPiles);
    this.at(3, () => this.screechAftermath(piles));
    this.at(7, () => this.carrionImpact(piles));
  }

  /** Melee is next: always at 305 hit points or fewer, otherwise at 980 or fewer after a non-melee phase. */
  goesMelee() {
    const hp = this.npc.getHitpoints();
    return hp <= 305 || (hp <= 980 && this.previousPhase !== "melee");
  }

  /** Screech +3: second graphic, phase switch, carrion warnings and launch, larvae. */
  screechAftermath(piles) {
    this.bossGraphic(GFX.screech2, SLOT.screech2);
    this.npc.setDefenceLevel(200);
    const melee = this.goesMelee();
    this.windup = melee;
    this.phase = melee ? "melee" : (this.previousStyle === "ranged" ? "magic" : "ranged");
    this.row = melee ? ROWS.melee : ROWS.far;
    this.attacksLeft = melee ? rand(4, 7) : rand(4, 8);
    // Live (67 screeches): resumes at screech + 11 when a melee phase is on either side of the screech
    // (41 of 43; the others +12 or a long gap), and at +13 between ranged and magic (20 of 24).
    const meleeInvolved = melee || this.previousPhase === "melee";
    this.nextAttack = this.tick + (meleeInvolved ? 8 : 10);
    for (const [tx, ty] of piles) {
      this.mapAnim(GFX.carrionWarning, SHADOW_HEIGHT, tx, ty);
      // Live (680 piles): each rock falls down its own column, from x - 1, x or x + 1 (inside the arena) of its
      // target, on a row 8039-8045 that does not depend on the target's row. Not from anywhere along the width.
      const columns = [-1, 0, 1].filter(d => tx + d >= FLOOR.minX && tx + d <= FLOOR.maxX);
      const fromX = tx + columns[rand(0, columns.length - 1)];
      const fromY = rand(8039, 8045);
      this.mapProjectile(PROJECTILE.rock, fromX, fromY, tx, ty, {
        delay: 0, speed: 120, startHeight: 0, endHeight: 0, angle: 35, progress: 0,
      });
    }
    if (this.npc.getHitpoints() <= 1250) this.spawnLarvae();
  }

  /** Screech +7: the big carrion lands (sound, 10-18, no loc) and sends its flecks. */
  carrionImpact(piles) {
    const flecks = [];
    const taken = new Set();
    for (const [tx, ty] of piles) {
      this.areaSound(SFX.carrionImpact, tx, ty, 0, 2);
      if (this.inFloorWorld(tx, ty)) this.blow("carrion", "melee", this.session.tile([tx, ty, 0]), CARRION_DAMAGE);
      let count = 0;
      for (const [fx, fy] of this.shuffled(this.neighbours(tx, ty))) {
        if (count >= CARRION_FLECKS) break;
        const key = `${fx},${fy}`;
        if (taken.has(key)) continue;
        taken.add(key);
        count++;
        flecks.push([tx, ty, fx, fy]);
        this.mapAnim(GFX.fleckWarning, SHADOW_HEIGHT, fx, fy);
        this.mapProjectile(PROJECTILE.fleck, tx, ty, fx, fy, {
          delay: 0, speed: 60, startHeight: 0, endHeight: 0, angle: 35, progress: 0,
        });
      }
    }
    if (!flecks.length) return;
    this.at(2, () => {
      for (const [, , fx, fy] of flecks) {
        const at = this.session.tile([fx, fy, 0]);
        this.placeFloor(at, CARRION, 0);
        this.areaSound(SFX.splat, fx, fy, rand(3, 5), 2);
        this.blow("fragment", "melee", at, FRAGMENT_DAMAGE);
      }
    });
  }

  /** The horizontal melee slam: 12 warning shadows and three projectiles from the head, impact 2 ticks later. */
  slam() {
    this.windup = false;
    this.animate(Common.data.combat.animations.melee);
    // The punish window is the impact tick, two ticks after the cast (the head is down), not the cast tick.
    const impact = this.cycle() + 2;
    this.impactCycle = impact;
    this.at(3, () => this.ca.slamOver(this.punishSpent === impact));
    const [bx, by] = this.source(this.npc.getLocation());
    const minX = bx + 1;
    const maxX = bx + 3;
    for (let x = minX; x <= maxX; x++) {
      for (let y = FLOOR.minY; y <= FLOOR.maxY; y++) this.mapAnim(GFX.fleckWarning, SHADOW_HEIGHT, x, y);
    }
    const poison = rand(0, 1) === 1;
    const id = poison ? BILE_POISON : BILE_STICKY;
    const projectile = poison ? Common.data.combat.projectiles.ranged : Common.data.combat.projectiles.magic;
    // Live (130 slams): one pool is always on the front tile of the middle column (130 of 130); the other two are
    // random among the other five, never on the tile the player stands on (0 of 202 where it stood on one at the end
    // of the previous tick, against about 40% by chance): the stepback tile of the punish is never pooled.
    const [px, py] = this.source(this.player.getLocation());
    const front = [bx + HEAD_OFFSET, FLOOR.maxY];
    const candidates = [];
    for (let x = minX; x <= maxX; x++) for (let y = FLOOR.maxY - 1; y <= FLOOR.maxY; y++) {
      if (x === front[0] && y === front[1]) continue;
      if (x === px && y === py) continue;
      if (this.inFloorWorld(x, y)) candidates.push([x, y]);
    }
    const targets = [front, ...this.shuffled(candidates).slice(0, SLAM_POOL_TILES - 1)];
    for (const [tx, ty] of targets) {
      this.mapProjectile(projectile, bx + HEAD_OFFSET, by + HEAD_OFFSET, tx, ty, {
        delay: 0, speed: 60, startHeight: 12.5, endHeight: 0, angle: 10, progress: 0,
      });
    }
    this.at(2, () => {
      if (!this.valid()) return;
      for (let x = minX; x <= maxX; x++) {
        for (let y = FLOOR.minY; y <= FLOOR.maxY; y++) this.mapAnim(GFX.slamDust, MAP_GFX_HEIGHT, x, y);
      }
      for (const [tx, ty] of targets) {
        this.placePool(this.session.tile([tx, ty, 0]), id);
        this.areaSound(SFX.splat, tx, ty, rand(3, 5), 2);
      }
      this.blow("slam", "melee", null, null, null, { minX, maxX });
    });
    this.attacksLeft--;
    this.nextAttack = this.tick + 4;
  }

  /**
   * The tiles a launch uses: west anchor 2907, east anchor 2917, each with an optional partner one tile
   * off. Live batches: 2 = both anchors, 3 = both anchors and one partner (either side), 4 = both pairs.
   */
  larvaSpawnTiles(count, batch) {
    const y = this.larvaRow;
    if (!count) return [];
    if (!batch || count === 1) {
      const tile = [this.west ? 2907 : 2917, y];
      this.west = !this.west;
      return [tile];
    }
    const partner = anchor => [anchor + (rand(0, 1) ? 1 : -1), y];
    const tiles = [[2907, y], [2917, y]];
    if (count === 3) tiles.push(rand(0, 1) ? partner(2907) : partner(2917));
    if (count >= 4) tiles.push(partner(2907), partner(2917));
    // Batches keep the alternating side when odd and flip it when even (recorded: 3 keeps, 4 flips).
    if (count % 2 === 0) this.west = !this.west;
    return tiles;
  }

  spawnLarvae() {
    // One batch of about four per fight, at the first launch at 299 or fewer; singles before and after (live, 9 fights).
    const batch = !this.batched && this.npc.getHitpoints() <= 299;
    if (batch) this.batched = true;
    const count = batch ? Math.max(0, 4 - this.larvae.size) : 1;
    const tiles = this.larvaSpawnTiles(count, batch);
    for (const [wx, wy] of tiles) {
      const at = this.session.tile([wx, wy, 0]);
      const npc = Common.api().spawnNpc({ id: Common.core().NpcIdentifiers.UR_MAGGOT_LARVAE,
        x: at.getX(), y: at.getY(), z: 0, owner: this.player, ownerOnly: true, wanderRadius: 0 });
      if (!npc) continue;
      npc.__skipDefaultRespawn = true;
      npc.setScriptedMovement(true);
      npc.setFlag("combat:no-retaliate");
      npc.performAnimation(new (Common.core().Animation)(Common.data.combat.animations.larvaFlight));
      npc.setMultiCombat(true);
      this.session.area.add(npc);
      const larva = {
        npc, fight: this, flying: true, contact: 0, crawl: 0, born: this.tick,
        landingRow: rand(FLOOR.minY, FLOOR.maxY),
        direction: wx <= 2910 ? 1 : -1,
      };
      npc.__maggotLarva = larva;
      this.larvae.add(larva);
    }
  }
  heal(amount) {
    if (!(amount > 0)) return;
    this.ca.imperfect = true;
    const hp = this.npc.getHitpoints();
    this.npc.setHitpoints(Math.min(BOSS_MAX_HITPOINTS, hp + amount));
    this.npc.showHitsplat?.(amount, { mine: SPLAT.heal, others: SPLAT.heal });
  }
  removeLarva(larva) {
    this.larvae.delete(larva);
    larva.npc.__maggotLarva = null;
    this.session.area.detach(larva.npc);
    Common.api().removeNpc(larva.npc);
  }

  /**
   * Larvae: south from the spawn at one tile a tick to their landing row, then a horizontal
   * crawl of about two ticks a tile, reversing at the arena edges. On the player's tile they stop
   * and feed (rand(k, k+2) on the k-th tick of contact, healing the boss); on blood they eat it.
   */
  processLarvae() {
    for (const larva of [...this.larvae]) {
      const npc = larva.npc;
      if (!npc.isRegistered() || npc.getHitpoints() <= 0) {
        this.larvae.delete(larva);
        npc.__maggotLarva = null;
        continue;
      }
      // A larva appears on its spawn row and takes its first step the tick after (live: 44 of 44 adds on row 8043/8044).
      if (larva.born === this.tick) continue;
      const location = npc.getLocation();
      const [x, y] = this.source(location);
      if (larva.flying) {
        // The larvae fly over the bone wall: a one-tile in-view move the client walks, ignoring collision.
        if (y > larva.landingRow) { npc.teleportInView(location.transform(0, -1, 0)); continue; }
        larva.flying = false;
        continue;
      }
      if (location.equals(this.player.getLocation())) {
        larva.contact++;
        this.blow("larva", "melee", null, null, larva, { contact: larva.contact });
        continue;
      }
      larva.contact = 0;
      larva.crawl = (larva.crawl + 1) % 2;
      if (larva.crawl === 0) {
        let direction = larva.direction;
        if (x + direction < FLOOR.minX || x + direction > FLOOR.maxX) {
          direction = -direction;
          larva.direction = direction;
        }
        npc.getMovementQueue().walkStep(direction, 0);
      }
      const food = this.floor.get(this.key(location));
      // Live (110 meals): a carrion lives at least one tick before it is eaten (never the tick it lands).
      if (food?.getId() === CARRION && this.floorTick.get(this.key(location)) !== this.tick) {
        this.mapAnim(GFX.carrionEat, MAP_GFX_HEIGHT, x, y);
        this.removeFloor(location);
        this.heal(1);
      }
    }
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.ca.close();
    Common.api().emitCustomEvent("combat:clear-burn", { target: this.npc });
    this.task?.stop();
    this.events = [];
    this.launch = null;
    for (const object of [...this.floor.values()]) this.removeFloor(object.getLocation());
    for (const larva of [...this.larvae]) this.removeLarva(larva);
  }
}

function fightOf(attacker, target) {
  const fight = target?.__maggotKingSession?.fight;
  return fight?.valid() && attacker === fight.player ? fight : null;
}
function standardAirborne(attacker, target) {
  const larva = target?.__maggotLarva;
  return larva?.fight.valid() && larva.fight.player === attacker && larva.flying
    && attacker.getCombat().getRangedWeapon() != null
    && (Common.core().WeaponProfiles.ranged(attacker)?.rangedDefenceType ?? "standard") === "standard" ? larva : null;
}
/**
 * A click on the boss NPC on the slam's impact tick (cast + 2, when the head extends) is the punish.
 * Live (130 slams, one bludgeon run): the 2-tick-apart attacks are always at the cast tick and at cast + 2; the ones at cast + 2
 * hit 79 of 82 times (mean 35) against 38 of 73 at the cast tick (mean 24), and a click at cast + 2 attacked at once through the
 * weapon's cooldown 72 of 75 times. No free attack is ever seen at cast + 1 or + 3. (A click at cast + 1 attacked 5 of 9 times: not modelled.)
 */
function click({ player, npc }) {
  const fight = fightOf(player, npc);
  if (fight) fight.clickCycle = fight.cycle();
}
function punishEligible(fight, method) {
  return method?.type() === Common.core().CombatType.MELEE && fight.phase === "melee"
    && fight.clickCycle === fight.cycle() && fight.impactCycle === fight.cycle() && fight.punishSpent !== fight.cycle();
}
function timing(event) {
  const fight = fightOf(event.attacker, event.target);
  if (fight && punishEligible(fight, event.method)) { event.ignoreDelay = true; event.keepDelay = true; }
  if (event.method?.type() === Common.core().CombatType.RANGED && standardAirborne(event.attacker, event.target)) event.ignoreDelay = true;
}
function started({ attacker, target, method }) {
  const larvaFight = target?.__maggotLarva?.fight;
  if (larvaFight?.player === attacker && !larvaFight.wieldsVampyriumWeapon()) larvaFight.ca.fitting = true;
  const fight = fightOf(attacker, target);
  if (!fight) return;
  if (!fight.wieldsVampyriumWeapon()) fight.ca.fitting = true;
  fight.launch = { punish: punishEligible(fight, method), defenceUsed: false, damageUsed: false };
  if (fight.launch.punish) fight.punishSpent = fight.cycle();
}
function finished({ attacker, target }) { const fight = fightOf(attacker, target); if (fight) fight.launch = null; }
function defence(event) {
  const fight = fightOf(event.attacker, event.target);
  // Compose stance and live burns without overwriting permanent bonus drains (Eye of Ayak).
  if (fight && event.combatType === Common.core().CombatType.MAGIC) {
    const bonus = fight.npc.getDefenceBonus(3);
    const burns = { target: fight.npc, stacks: 0 };
    Common.api().emitCustomEvent("combat:burn-remaining", burns);
    // Unmeasured mixed-source/minimum edge policy: all native stacks, effective bonus floor0.
    const effective = Math.max(0, bonus + (fight.phase === "melee" ? 250 : 0) - 20 * burns.stacks);
    if (effective !== bonus) event.defenceRoll = event.defenceRoll / (bonus + 64) * (effective + 64);
  }
  if (!fight?.launch?.punish || fight.launch.defenceUsed) return;
  fight.launch.defenceUsed = true;
  if (event.combatType === Common.core().CombatType.MELEE && event.attacker.getFightType().getBonusType() === 2) event.defenceRoll *= 0.15;
}
function fireBurn({ attacker, target, hit }) {
  if (!fightOf(attacker, target) || !hit.isAccurate()
      || hit.getCombatMethod().type() !== Common.core().CombatType.MAGIC) return;
  const { CombatSpells } = Common.core();
  const spell = hit.getSpell(); // The launched spell survives a cast/gear change before impact.
  if (![CombatSpells.FIRE_STRIKE, CombatSpells.FIRE_BOLT, CombatSpells.FIRE_BLAST,
    CombatSpells.FIRE_WAVE, CombatSpells.FIRE_SURGE].includes(spell)) return;
  Common.api().emitCustomEvent("combat:burn", { attacker, target, damage: 5 });
}
function damage(event) {
  const fight = fightOf(event.attacker, event.target);
  if (!fight?.launch?.punish || fight.launch.damageUsed) return;
  fight.launch.damageUsed = true;
  event.damage.setDamage(Math.floor(event.damage.getDamage() * 1.5));
}
function reach(event) {
  const fight = fightOf(event.attacker, event.target);
  if (fight?.phase === "melee" && fight.inFloor(event.attacker.getLocation()) && event.combatType === Common.core().CombatType.MELEE) {
    const [px] = fight.source(event.attacker.getLocation());
    const [bx] = fight.source(fight.npc.getLocation());
    if (px >= bx - 1 && px <= bx + 5) event.distance = Math.max(event.distance, 5);
  }
}
function ammoLanding(event) {
  const fight = fightOf(event.attacker, event.target);
  if (!fight) return;
  event.location = fight.session.floorTile(fight.source(fight.player.getLocation()));
}
function land({ hit }) {
  const spec = blows.get(hit);
  if (!spec) return;
  blows.delete(hit);
  spec.fight.landBlow(hit, spec);
}
function resolveMethod(attacker) {
  const target = attacker?.getCombat?.().getTarget?.();
  if (!standardAirborne(attacker, target)) return null;
  const { RangedCombatMethod, PendingHit } = Common.core();
  return new (class extends RangedCombatMethod {
    hits(player, npc) {
      const hit = new PendingHit(player, npc, this, { delay: 0, damage: npc.getHitpoints(), rollAccuracy: false });
      for (const part of hit.getHits()) part.setSplatTypes(SPLAT.airborne, SPLAT.airborne);
      return [hit];
    }
  })();
}
function attach(api) {
  api.onNpcAttackOption(click);
  api.onAttackTiming(timing);
  api.onCombatAttackDistance(reach);
  api.onPlayerHitModify(land);
  api.onCombatHitDamage(damage);
  api.onCombatHitResolved(fireBurn);
  api.onCustomEvent("combat:attack-started", started);
  api.onCustomEvent("combat:attack-finished", finished);
  api.onCustomEvent("combat:defence-roll", defence);
  api.onCustomEvent("ranged:ammo-drop-location", ammoLanding);
  api.registerCombatMethodResolver({ resolve: resolveMethod });
}

module.exports = {
  Fight, attach, FLOOR, ROWS, BILE_POISON, BILE_STICKY, CARRION, fightOf, standardAirborne,
  VAMPYRIUM_WEAPONS, PULSE_DAMAGE, CARRION_DAMAGE, FRAGMENT_DAMAGE,
};
