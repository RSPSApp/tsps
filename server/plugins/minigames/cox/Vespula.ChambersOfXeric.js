"use strict";

/**
 * Vespula's room: Vespula, four lux grubs she stings and an abyssal portal. The portal's
 * destruction ends the fight; vespine soldiers hatch from neglected grubs and heal her and it.
 *
 * Wiki (Vespula; Lux grub; Abyssal portal; Chambers of Xeric/Strategies, Vespula):
 * - Vespula isn't aggressive but answers attacks with ranged (poison from 20) while stinging
 *   grubs. A stung grub's meter drains; fed medivaemia blossoms it refills; at zero it bursts
 *   into a vespine soldier (melee, poison from 15) that heals Vespula and the portal.
 *   Grubs have 125 hitpoints; a blossom heals 30.
 * - The portal drains 3 prayer every 2 ticks from those in reach while under attack (3 damage
 *   with no prayer); soldiers' max hit 14 (20 in Challenge Mode), exploding 20 seconds after
 *   landing; Vespula's ranged max hit 14.
 * - Flying, Vespula (and flying soldiers) can only be hurt by Magic, Ranged or halberds.
 * - From 20% health she may land each time she's hit (certainly at 1 hitpoint) and stays down
 *   ~20 seconds, when the portal can safely be attacked; otherwise she flies again, healed.
 * - Attacking the portal while she flies enrages her: she flies before it stinging anyone in
 *   melee range for 5-20 typeless and stomping those under her for 2-8 a tick.
 * - Septic tendrils close the way in once the fight starts, hurting those passing them.
 * rsprox captures (recordings 820, 843, 3389, and a solo run replayed tick by tick):
 * - A grub is 7534 for 10 ticks after appearing, then 7535. Stinging one: 7454 (15 client cycles'
 *   delay); the tick after, sound 570 (range 8) and the grub infected (7536) with hitpoint bar
 *   17/30. It has 69 of its 125 hitpoints left when stung and loses 1 a tick with a group (recording 820),
 *   1 every 5 ticks alone (the solo run). The bar is 1 + floor(29 x hitpoints / 125) (70 of
 *   70 in 820). Near zero it plays 7466.
 * - Alone, she stings from 3 tiles west or east of her own tile (the map's, not the room's), on the grub's side: the next grub
 *   2 ticks after a sting, stung the tick after she arrives, and home 5 ticks after the last. All
 *   four were stung before the raider came in.
 * - Hitting the portal enrages her (7531) at once, she returns to where she started, and the
 *   tendrils close on the raid's next pulse; enraged she stings a raider in reach every 3 ticks
 *   (7454, sound 819, range 5 on their tile; the hit lands the next tick on that tile only, no
 *   poison seen) and otherwise turns to a random tile about her every tick; every 21 ticks of it
 *   she is flying for a tick and, still provoked, enraged again. Stomps start the tick after she
 *   turns.
 * - Under attack the portal fires projectile 1366 every 2 ticks (from its south-west tile + 1, 0
 *   to 60 cycles, angle 2, heights 140 to 120), one a shot however many raiders it reaches, at
 *   the same raider each time; landing 2 ticks later with sound 2885 (range 3), it drains all in
 *   reach: within 8 tiles of the portal's edge as the crow flies (9 straight out is out; 8 out
 *   and 1 or 3 aside drew nothing from the solo raider). The portal is 4 tiles square. It
 *   shoots only a raider who stays in reach: a raider who steps in for a tick at a time is never shot.
 * - A grub at zero turns to 7537 as a soldier hatches on its tile (7460, gfx 1365); it is 7534
 *   again 37 ticks later, whether or not the soldier lives. Soldiers heal every 5 ticks (gfx 1367
 *   at height 200, sound 808).
 * - The portal gone: the grubs go, Vespula and the soldiers die (7459, landed 7458; sound 2744,
 *   range 10, at a soldier), the roots empty and the pillars play 7500 on that tick; 2 ticks
 *   later they are gone. On the raid's next 4-tick pulse, 0 to 3 ticks after the portal goes (six captures), come "As
 *   the link to the Abyss disintegrates, the abyssal creatures perish." (820, 843, 3389), the
 *   boils burst (gfx 240; sound 1457, range 10, at the second), and her book (30025) appears (gfx 240, sound
 *   1457, range 5) with the Wiki's potions on its tile; the pillars close 4 ticks after the portal goes.
 * - Tiles confirmed by fitting the three recordings (variant 0 turned 3, variant 2 unturned):
 *   grubs, Vespula, portal, boils; the tendrils are a tile further in than first thought. No
 *   capture has variant 1, so its tiles are unchecked.
 * Not on the Wiki and not in any capture: soldiers healing 17; Vespula's ranged (anim 7455 / 7450
 *   landed, projectile 1364 at the target and a tile near it, poison 1 in 4); landing 7457, rising
 *   7452; soldiers landing at 20% (gfx 1368, 15-30 within 3); roots regrowing 8 ticks after picking.
 *   No capture has her landing, a soldier exploding or a grub being fed; her ~20 seconds down is
 *   the Wiki's, as 33 ticks. Left out: she shot the solo raider once as they walked in, before
 *   they had touched anything (7455).
 */

const Shared = require("./Shared.ChambersOfXeric");
const Raid = require("./RaidState.ChambersOfXeric");
const Books = require("./Books.ChambersOfXeric");
const Monsters = require("./Monsters.ChambersOfXeric");
const Achievements = require("./CombatAchievements.ChambersOfXeric");

const NPC = { VESPULA: 7530, ENRAGED: 7531, LANDED: 7532, PORTAL: 7533, GRUB: 7534, STUNG: 7535, STUNG_LOW: 7536, BURST: 7537, SOLDIER: 7538, SOLDIER_LANDED: 7539 };
const OBJECT = { TENDRIL: 30024, ROOT: 30068, PICKED_ROOT: 30069, BOIL: 30070, BURST_BOIL: 30071, PILLARS: 30072, GONE_PILLARS: 30073 };
const BLOSSOM = 20892;
const HALBERD = /halberd/i;
const LANDED_TICKS = 33;
const GRUB = { HITPOINTS: 125, STUNG_HITPOINTS: 69, BLOSSOM_HEAL: 30, HEADBAR: 0, BAR_WIDTH: 30, BURSTING_AT: 2, BURSTING_ANIM: 7466, SETTLE_TICKS: 10 };
const GRUB_REGROW_TICKS = 37;
const ENRAGED_TICKS = 20;
/**
 * How long a swing keeps the portal under attack. An estimate: in three solo captures ones up to 5 ticks old enraged
 * her again (17 of 17) and ones of 9 and 13 did not, a hit landed 6 ticks before making no difference.
 */
const UNDER_ATTACK_TICKS = 8;
const SOLDIER_HEAL = { EVERY: 5, AMOUNT: 17, GFX: 1367, SOUND: 808 };
const SOLDIER_FUSE_TICKS = 33;
const SOLDIER_MAX = { NORMAL: 14, CHALLENGE: 20 };
const VESPULA_RANGED_BASE = 14;
const PORTAL = { SIZE: 4, REACH: 8, DRAIN: 3, SHOT_TICKS: 2, SEEN_TICKS: 2 };
/** Her ranged's severity (the poison varp) in the one poisoning recorded: hits of 20, 19, 19, 19, 19 and 18, 30 ticks apart. */
const VESPULA_POISON = 96;
/** A stung grub alone loses 1 hitpoint every 5 ticks, the first 2 ticks after they appear; with a group, 1 a tick. */
const DRAIN = { ALONE: 5, FIRST: 2 };
/** She stings from 3 tiles west or east of her own tile, on the grub's side, the next one 2 ticks after the last, and goes home 5 after. */
const STING = { POST: 3, NEXT: 2, HOME: 5 };
const SOUND = { STING: 570, ENRAGED_STING: 819, BOIL: 1457, PORTAL_SHOT: 2885, SOLDIER_DIES: 2744 };
/** Wiki: two Xeric's aids (+), a revitalisation (+), a prayer enhance (+) and an overload (+). */
const POTIONS = [20984, 20984, 20960, 20972, 20996];

/** Cache tiles by version (centres). */
const GRUB_TILES = [
  [{ x: 3287, y: 5289 }, { x: 3285, y: 5294 }, { x: 3277, y: 5286 }, { x: 3278, y: 5294 }],
  [{ x: 3312, y: 5289 }, { x: 3304, y: 5291 }, { x: 3312, y: 5297 }, { x: 3304, y: 5297 }],
  [{ x: 3344, y: 5294 }, { x: 3337, y: 5286 }, { x: 3337, y: 5294 }, { x: 3334, y: 5290 }],
];
const SOLDIER_TILES = [
  [{ x: 3284, y: 5289 }, { x: 3285, y: 5291 }, { x: 3277, y: 5289 }, { x: 3278, y: 5291 }],
  [{ x: 3309, y: 5289 }, { x: 3307, y: 5291 }, { x: 3309, y: 5297 }, { x: 3307, y: 5297 }],
  [{ x: 3344, y: 5291 }, { x: 3337, y: 5289 }, { x: 3337, y: 5291 }, { x: 3337, y: 5290 }],
];
const BOIL_TILES = [[{ x: 3267, y: 5295 }, { x: 3267, y: 5296 }], [{ x: 3311, y: 5308 }, { x: 3312, y: 5308 }], [{ x: 3356, y: 5296 }, { x: 3356, y: 5295 }]];
/** One plugs the way in of the west (820, 843) and north versions (a solo run), whose gap is a tile wide further in; the east one's takes two. */
const TENDRIL_TILES = [[{ x: 3280, y: 5281, face: 1 }], [{ x: 3311, y: 5282, face: 0 }], [{ x: 3343, y: 5281, face: 0 }, { x: 3344, y: 5281, face: 1 }]];
const PORTAL_TILES = [{ x: 3281, y: 5300 }, { x: 3318, y: 5291 }, { x: 3339, y: 5300 }];
const VESPULA_TILES = [{ x: 3281, y: 5290 }, { x: 3308, y: 5292 }, { x: 3341, y: 5290 }];
/** Where the potions land when the portal falls (variant 1 unchecked). */
const POTION_TILES = [{ x: 3281, y: 5293 }, { x: 3311, y: 5292 }, { x: 3341, y: 5293 }];

class VespulaRoom extends Raid.Room {
  constructor(raid, record) {
    super(raid, record);
    this.grubs = [];
    this.tendrils = [];
    this.loaded = false;
  }

  /** The fight is set up when the first raider walks in (not on the Wiki). */
  enter(player) {
    super.enter?.(player);
    if (this.loaded || this.raid.stage === Raid.STAGE.WAITING) return;
    this.loaded = true;
    const variant = this.record.variant;
    this.loadedAt = this.raid.ticks;
    for (let i = 0; i < 4; i++) {
      const at = GRUB_TILES[variant][i];
      const grub = this.spawnNpc(NPC.GRUB, this.tile(at.x - 1, at.y - 1, 3), { scale: false });
      if (!grub) continue;
      grub.setMaxHitpoints(GRUB.HITPOINTS);
      grub.setHitpoints(GRUB.HITPOINTS);
      // Wiki (Lux grub; Mod Ash): a grub's stats come back 1 per 10,000 ticks, i.e. never.
      grub.setStatRestoreTicks(10000);
      grub.__coxSettlesAt = this.raid.ticks + GRUB.SETTLE_TICKS;
      // West or east on the map itself, however the room is turned (solo runs in two turns).
      const post = this.tile(VESPULA_TILES[variant].x - 2, VESPULA_TILES[variant].y - 2, 5);
      const centre = this.tile(VESPULA_TILES[variant].x, VESPULA_TILES[variant].y);
      grub.__coxPost = post.transform(this.tile(at.x, at.y).getX() < centre.getX() ? -STING.POST : STING.POST, 0);
      const soldierAt = SOLDIER_TILES[variant][i];
      grub.__coxSoldierTile = this.tile(soldierAt.x - 1, soldierAt.y - 1, 3);
      grub.getMovementQueue().setBlockMovement?.(true);
      // A stung grub heals only by being fed: the recorded bars show no regeneration.
      grub.setFlag("combat:no-regen");
      this.grubs.push(grub);
    }
    const { GameObject, ObjectManager } = Shared.core();
    // rsprox captures: the second boil is a diagonal wall piece, however the room is turned.
    this.boils = BOIL_TILES[variant].map((spot, index) => {
      const boil = new GameObject(OBJECT.BOIL, this.tile(spot.x, spot.y), index === 0 ? 10 : 11, index === 0 ? 0 : 1, this.map);
      ObjectManager.register(boil, true);
      return boil;
    });
    this.roots = this.templateObjects(OBJECT.PICKED_ROOT).map((root) => Shared.replaceObject(this.map, root, OBJECT.ROOT));
    this.pillars = this.templateObjects(OBJECT.PILLARS)[0] ?? null;
    const portal = PORTAL_TILES[variant];
    this.portal = this.spawnNpc(NPC.PORTAL, this.tile(portal.x, portal.y, PORTAL.SIZE));
    this.portal?.getMovementQueue().setBlockMovement?.(true);
    const spot = VESPULA_TILES[variant];
    this.vespula = this.spawnNpc(NPC.VESPULA, this.tile(spot.x - 2, spot.y - 2, 5));
    this.home = this.vespula?.getLocation().clone();
    this.nextSting = this.raid.ticks + STING.NEXT;
    this.stingDelay = 0;
  }

  alive(npc) {
    return npc?.isRegistered() && npc.getHitpoints() > 0;
  }

  tick() {
    if (!this.loaded || this.completed || !this.alive(this.vespula)) return;
    this.tickGrubs();
    this.tickPortal();
    this.tickVespula();
    for (const grub of this.grubs) {
      const soldier = grub.__coxSoldier;
      if (soldier?.isRegistered() && soldier.getId() === NPC.SOLDIER_LANDED) this.tickLandedSoldier(soldier);
    }
  }

  /** Stung grubs drain; at zero one bursts into a soldier. */
  tickGrubs() {
    const since = this.raid.ticks - this.loadedAt - DRAIN.FIRST;
    const drains = this.raid.scale > 1 || (since >= 0 && since % DRAIN.ALONE === 0);
    for (const grub of this.grubs) {
      if (grub.__coxBurstUntil != null) {
        if (this.raid.ticks >= grub.__coxBurstUntil) {
          grub.__coxBurstUntil = null;
          grub.setNpcTransformationId(-1);
          grub.setHitpoints(GRUB.HITPOINTS);
          grub.__coxSettlesAt = this.raid.ticks + GRUB.SETTLE_TICKS;
        }
        continue;
      }
      if (!grub.__coxStung) {
        if (grub.__coxSettlesAt != null && this.raid.ticks >= grub.__coxSettlesAt) {
          grub.__coxSettlesAt = null;
          grub.setNpcTransformationId(NPC.STUNG);
        }
        continue;
      }
      if (!drains) continue;
      const hitpoints = Math.max(0, grub.getHitpoints() - 1);
      grub.setHitpoints(hitpoints);
      this.showMeter(grub);
      if (hitpoints === GRUB.BURSTING_AT) Shared.animate(grub, GRUB.BURSTING_ANIM);
      if (hitpoints <= 0) this.burst(grub);
    }
  }

  /** The grub's meter is its hitpoint bar, sent every tick it drains. */
  showMeter(grub) {
    const hitpoints = grub.getHitpoints();
    grub.showHeadbar(GRUB.HEADBAR, { fill: hitpoints > 0 ? 1 + Math.floor(((GRUB.BAR_WIDTH - 1) * hitpoints) / GRUB.HITPOINTS) : 0 });
  }

  sting(grub) {
    grub.__coxStung = true;
    grub.__coxSettlesAt = null;
    grub.setNpcTransformationId(NPC.STUNG_LOW);
    grub.setHitpoints(GRUB.STUNG_HITPOINTS);
    this.showMeter(grub);
  }

  /** The grub bursts as a soldier hatches on its tile; it is a healthy grub again 37 ticks later. */
  burst(grub) {
    grub.__coxStung = false;
    grub.removeHeadbar(GRUB.HEADBAR);
    grub.__coxBurstUntil = this.raid.ticks + GRUB_REGROW_TICKS;
    grub.setNpcTransformationId(NPC.BURST);
    Shared.animate(grub, -1);
    const soldier = this.spawnNpc(NPC.SOLDIER, grub.getLocation().clone());
    if (!soldier) return;
    grub.__coxSoldier = soldier;
    Shared.animate(soldier, 7460);
    soldier.performGraphic(Shared.gfx(1365));
    soldier.__coxHealAt = this.raid.ticks + SOLDIER_HEAL.EVERY;
    Shared.walkStraight(soldier, grub.__coxSoldierTile);
    soldier.__coxDelay = this.raid.ticks + 5;
  }

  liveSoldiers() {
    return this.grubs.map((grub) => grub.__coxSoldier).filter((soldier) => this.alive(soldier));
  }

  tickPortal() {
    const portal = this.portal;
    if (!this.alive(portal)) return;
    for (const soldier of this.liveSoldiers()) {
      if (this.raid.ticks < soldier.__coxHealAt) continue;
      soldier.__coxHealAt = this.raid.ticks + SOLDIER_HEAL.EVERY;
      soldier.performGraphic(Shared.gfx(SOLDIER_HEAL.GFX, { height: 200 }));
      Shared.areaSound(this.raiders(), SOLDIER_HEAL.SOUND, soldier.getLocation(), { range: 6 });
      portal.heal(SOLDIER_HEAL.AMOUNT);
      this.vespula.heal(SOLDIER_HEAL.AMOUNT);
    }
    // Only at a raider it has seen in reach two ticks running: none of 57 single-tick visits in three solo captures drew a shot.
    const before = this.portalSees ?? new Map();
    this.portalSees = new Map(this.raiders().filter((player) => this.inPortalShot(player)).map((player) => [player, (before.get(player) ?? 0) + 1]));
    if (!this.portalUnderAttack() || this.raid.ticks < (this.nextPortalShot ?? 0)) return;
    const reached = [...this.portalSees].filter(([, ticks]) => ticks >= PORTAL.SEEN_TICKS).map(([player]) => player);
    if (reached.length === 0) return;
    this.nextPortalShot = this.raid.ticks + PORTAL.SHOT_TICKS;
    if (!reached.includes(this.portalTarget)) this.portalTarget = reached[0];
    const tile = this.portalTarget.getLocation().clone();
    const { Location, Projectile, Skill } = Shared.core();
    const from = portal.getLocation();
    new Projectile(new Location(from.getX() + 1, from.getY() + 1, from.getZ()), tile, null, 1366, 0, 60, 35, 30, this.map).withAngle(2).withProgress(128).sendProjectile();
    Shared.later(this.raid, PORTAL.SHOT_TICKS, () => {
      if (this.completed) return;
      Shared.areaSound(this.raiders(), SOUND.PORTAL_SHOT, tile, { range: 3 });
      for (const player of this.raiders().filter((raider) => this.inPortalShot(raider))) {
        const skills = player.getSkillManager();
        const prayer = skills.getCurrentLevel(Skill.PRAYER);
        if (prayer > 0) skills.setCurrentLevel(Skill.PRAYER, Math.max(0, prayer - PORTAL.DRAIN), true);
        else Shared.bossHit(player, PORTAL.DRAIN);
      }
    });
  }

  /** Its shot reaches 8 tiles from its edge as the crow flies: a column or two aside at 8 below is out. */
  inPortalShot(player) {
    const at = this.portal.getLocation();
    const x = player.getLocation().getX();
    const y = player.getLocation().getY();
    const dx = Math.max(at.getX() - x, 0, x - (at.getX() + PORTAL.SIZE - 1));
    const dy = Math.max(at.getY() - y, 0, y - (at.getY() + PORTAL.SIZE - 1));
    return dx * dx + dy * dy <= PORTAL.REACH * PORTAL.REACH;
  }

  /** Within reach of the portal's edge, in a straight count of tiles. */
  inPortalReach(player, reach = PORTAL.REACH) {
    const at = this.portal.getLocation();
    const x = player.getLocation().getX();
    const y = player.getLocation().getY();
    const dx = Math.max(at.getX() - x, 0, x - (at.getX() + PORTAL.SIZE - 1));
    const dy = Math.max(at.getY() - y, 0, y - (at.getY() + PORTAL.SIZE - 1));
    return Math.max(dx, dy) <= reach;
  }

  /** Attacked within the last while: it fires and she is provoked, by the swing and not its landing. */
  portalUnderAttack() {
    return this.portalAttackedAt != null && this.raid.ticks - this.portalAttackedAt < UNDER_ATTACK_TICKS;
  }

  /** The room takes note of an attack on its next pulse: the portal shoots from then on, and not before (6 of 6 captures). */
  portalAttacked() {
    if (!this.portalUnderAttack()) this.nextPortalShot = this.raid.ticks + this.ticksToNextPulse();
    this.shutIn();
    this.portalAttackedAt = this.raid.ticks;
  }

  tickVespula() {
    const vespula = this.vespula;
    const form = vespula.getNpcTransformationId() > 0 ? vespula.getNpcTransformationId() : vespula.getId();
    if (form === NPC.LANDED) {
      if (this.raid.ticks >= this.landedUntil) {
        vespula.setHitpoints(vespula.getMaxHitpoints());
        Shared.animate(vespula, 7452);
        vespula.setNpcTransformationId(-1);
      }
      return;
    }
    // Enraged she stays until her blink, and only then does it count whether the portal is still under attack.
    if (form === NPC.ENRAGED || this.portalUnderAttack()) return this.enraged(form);
    this.enraging = false;
    this.tickStinging();
  }

  /** From her post on the grub's side, a grub at a time (rsprox: one solo fight, all four from those posts). */
  tickStinging() {
    const vespula = this.vespula;
    const healthy = (grub) => !grub.__coxStung && grub.__coxBurstUntil == null;
    if (this.stinging && !healthy(this.stinging)) this.stinging = null;
    if (!this.stinging) {
      if (this.raid.ticks < this.nextSting || this.liveSoldiers().length > 0) return;
      this.stinging = Shared.randomOf(this.grubs.filter(healthy)) ?? null;
      if (!this.stinging) {
        if (this.raid.ticks >= this.stungAt + STING.HOME) this.walkTo(this.home);
        return;
      }
    }
    // A hit on the way gives her a target, and combat would hold her short of the post.
    vespula.getCombat().reset();
    const grub = this.stinging;
    if (!vespula.getLocation().equals(grub.__coxPost)) return this.walkTo(grub.__coxPost);
    this.stinging = null;
    this.stungAt = this.raid.ticks;
    this.nextSting = this.raid.ticks + STING.NEXT;
    const at = grub.getLocation();
    const { Animation, Location } = Shared.core();
    const centre = new Location(at.getX() + 1, at.getY() + 1, at.getZ());
    vespula.performAnimation(new Animation(7454, 15));
    vespula.setPositionToFace(centre);
    Shared.later(this.raid, 1, () => {
      if (this.completed) return;
      Shared.areaSound(this.raiders(), SOUND.STING, centre, { delay: 15, range: 8 });
      this.sting(grub);
    });
  }

  walkTo(location) {
    if (this.vespula.getLocation().equals(location) || this.vespula.getMovementQueue().isMovings()) return;
    Shared.walkStraight(this.vespula, location);
  }

  /** Wiki: before the portal, stinging those in reach (5-20) and stomping those under her (2-8). */
  enraged(form) {
    const vespula = this.vespula;
    const at = vespula.getLocation();
    if (form !== NPC.ENRAGED) {
      vespula.getCombat().reset();
      if (!this.enraging) {
        this.enraging = true;
        vespula.getMovementQueue().reset();
      }
      vespula.setNpcTransformationId(NPC.ENRAGED);
      this.enragedAt = this.raid.ticks;
    } else {
      // Not on the tick she turns: the first stomp is the tick after.
      for (const player of this.raiders()) {
        const x = player.getLocation().getX() - at.getX();
        const y = player.getLocation().getY() - at.getY();
        if (x >= 0 && x < 5 && y >= 0 && y < 5) Shared.bossHit(player, Shared.random(2, 8));
      }
    }
    if (!vespula.getLocation().equals(this.home)) return this.walkTo(this.home);
    // Every 21 ticks enraged she is flying for a tick; still provoked, she is enraged again.
    if (this.raid.ticks - this.enragedAt >= ENRAGED_TICKS) {
      vespula.setNpcTransformationId(-1);
      return;
    }
    if (form !== NPC.ENRAGED) return;
    // Meanwhile she looks about, a new tile every tick: 4 west or south of her corner to 5 east or north.
    const { Location } = Shared.core();
    const glance = new Location(at.getX() + Shared.random(-4, 5), at.getY() + Shared.random(-4, 5), at.getZ());
    const reach = this.raiders().filter((player) => {
      const x = player.getLocation().getX() - at.getX();
      const y = player.getLocation().getY() - at.getY();
      return (x >= -1 && x <= 5 && y >= -1 && y <= 5) && !(x >= 0 && x < 5 && y >= 0 && y < 5);
    });
    if (--this.stingDelay > 0 || reach.length === 0) return vespula.setPositionToFace(glance);
    this.stingDelay = 3;
    const tile = Shared.randomOf(reach).getLocation().clone();
    vespula.setPositionToFace(tile);
    Shared.animate(vespula, 7454);
    Shared.areaSound(this.raiders(), SOUND.ENRAGED_STING, tile, { range: 5 });
    Shared.later(this.raid, 1, () => {
      if (this.completed) return;
      for (const player of this.raiders()) {
        if (player.getLocation().equals(tile)) Shared.bossHit(player, Shared.random(5, 20));
      }
    });
  }

  tickLandedSoldier(soldier) {
    soldier.__coxLandedTicks = (soldier.__coxLandedTicks ?? 0) + 1;
    if (!soldier.__coxChasing || !this.raid.players.has(soldier.__coxChasing)) soldier.__coxChasing = Shared.randomOf(this.raiders());
    if (soldier.__coxChasing && !soldier.getMovementQueue().isMovings()) Shared.core().PathFinder.calculateEntityRoute(soldier, soldier.__coxChasing);
    if (soldier.__coxLandedTicks < SOLDIER_FUSE_TICKS) return;
    const at = soldier.getLocation().clone();
    Shared.graphicAt(this.raiders(), 1368, at);
    for (const player of this.raiders()) {
      Shared.sound(player, 1021);
      if (player.getLocation().getDistance(at) <= 3) Shared.bossHit(player, Shared.random(15, 30));
    }
    this.removeNpc(soldier);
  }

  /** Vespula's ranged: at the target and a tile near it, poison 1 in 4. */
  attack(npc, player) {
    if (npc === this.vespula) {
      const landed = npc.getNpcTransformationId() === NPC.LANDED;
      Shared.animate(npc, landed ? 7450 : 7455);
      const max = Monsters.maxHitFor(npc, VESPULA_RANGED_BASE, Monsters.LEVELS.RANGED);
      const delay = Shared.projectile(this.map, npc, player, 1364, { delay: landed ? 30 : 60, duration: 24, startHeight: 20, endHeight: 15 });
      Shared.strike(npc, player, "ranged", max, delay, { prayerMultiplier: 0.5 });
      const { Location, CombatFactory } = Shared.core();
      const near = new Location(player.getLocation().getX() + Shared.random(-2, 2), player.getLocation().getY() + Shared.random(-2, 2), player.getLocation().getZ());
      const nearDelay = Shared.projectile(this.map, npc, near, 1364, { delay: landed ? 30 : 60, duration: 24, startHeight: 20, endHeight: 0 });
      Shared.later(this.raid, nearDelay, () => {
        for (const raider of this.raiders()) {
          if (raider.getLocation().getDistance(near) > 1) continue;
          Shared.strike(npc, raider, "ranged", max, 0, { prayerMultiplier: 0.5 });
          // Wiki (Vespula): her ranged poisons "starting at 20 damage"; the severity is a solo capture's.
          if (Shared.random(0, 3) === 0) CombatFactory.poisonEntity(raider, VESPULA_POISON);
        }
      });
      return;
    }
    if (npc.getId() === NPC.SOLDIER || npc.getId() === NPC.SOLDIER_LANDED) {
      if (npc.__coxDelay > this.raid.ticks) return;
      Shared.animate(npc, 7454);
      Shared.sound(player, 819);
      Shared.strike(npc, player, "melee", this.raid.challenge ? SOLDIER_MAX.CHALLENGE : SOLDIER_MAX.NORMAL, 0, { prayerMultiplier: 0.5 });
      // Severity, hit x 5: the vespine soldier poisons "starting at 15 damage" (Wiki: Vespula). No recording.
      if (Shared.random(0, 2) === 0) Shared.core().CombatFactory.poisonEntity(player, 15 * 5);
    }
  }

  /** Landed, Vespula and the soldiers can't be hurt by Ranged or Magic. */
  immune(npc, hit) {
    const form = npc.getNpcTransformationId() > 0 ? npc.getNpcTransformationId() : npc.getId();
    if (form !== NPC.LANDED && form !== NPC.SOLDIER_LANDED) return false;
    const { CombatType } = Shared.core();
    const type = hit.getCombatType?.();
    return type === CombatType.RANGED || type === CombatType.MAGIC;
  }

  modifyHit(npc, hit) {
    const form = npc.getNpcTransformationId() > 0 ? npc.getNpcTransformationId() : npc.getId();
    if (npc === this.portal) {
      this.shutIn();
      return;
    }
    if (npc === this.vespula && form !== NPC.LANDED) {
      const after = npc.getHitpoints() - hit.getTotalDamage();
      // Wiki: from 20% she may land when hit; she always lands rather than die.
      if (after <= npc.getMaxHitpoints() * 0.2 && (after <= 1 || Shared.random(0, 2) === 0)) {
        if (after < 1) {
          for (const part of hit.getHits()) part.setDamage(0);
          hit.updateTotalDamage();
          npc.setHitpoints(Math.max(1, npc.getHitpoints()));
        }
        this.land();
      }
    }
    const soldier = this.liveSoldiers().includes(npc) ? npc : null;
    if (soldier && form === NPC.SOLDIER && npc.getHitpoints() - hit.getTotalDamage() <= npc.getMaxHitpoints() * 0.2) {
      Shared.animate(npc, 7457);
      npc.setNpcTransformationId(NPC.SOLDIER_LANDED);
      Monsters.restat(npc, NPC.SOLDIER_LANDED, this.raid.scaling);
      // Wiki (Vespine soldier; Mod Ash): walking, its stats come back 1 per 10,000 ticks, not the flying 16.
      npc.setStatRestoreTicks(10000);
    }
  }

  land() {
    const vespula = this.vespula;
    this.forcedToLand = true;
    Shared.animate(vespula, 7457);
    vespula.setNpcTransformationId(NPC.LANDED);
    vespula.getCombat().reset();
    this.landedUntil = this.raid.ticks + LANDED_TICKS;
  }

  /** Vespula never dies of her wounds, the portal's fall ends her; a drained grub bursts instead. */
  beforeNpcDeath(npc) {
    if (this.grubs.includes(npc)) return true;
    if (npc !== this.vespula || this.completed) return false;
    npc.setHitpoints(1);
    if (npc.getNpcTransformationId() !== NPC.LANDED) this.land();
    return true;
  }

  /** Collision-safe crossing. The live recordings show the tendril tiles but no crossing click. */
  tendrilLanding(here, object) {
    const { RegionManager } = Shared.core();
    const at = object.getLocation();
    if (here.getZ() !== at.getZ()) return null;
    // The way in runs up the cache's y axis, and turns with the room.
    const [spot] = TENDRIL_TILES[this.record.variant];
    const [foot, next] = [this.tile(spot.x, spot.y), this.tile(spot.x, spot.y + 1)];
    const inward = [next.getX() - foot.getX(), next.getY() - foot.getY()];
    const depth = (here.getX() - at.getX()) * inward[0] + (here.getY() - at.getY()) * inward[1];
    const way = depth < 0 ? 1 : -1;
    const lanes = [object, ...this.tendrils.filter((tendril) => tendril !== object)].map((tendril) => tendril.getLocation());
    const landings = lanes.map((lane) => lane.transform(inward[0] * way, inward[1] * way));
    // In the north version the way in turns west at the tendril.
    if (way > 0) landings.push(this.tile(spot.x - 1, spot.y));
    return landings.find((landing) => !RegionManager.blocked(landing, this.map)) ?? null;
  }

  ticksToNextPulse() {
    return this.ticksToPulse() || 4;
  }

  /** The way in closes on the first pulse after the portal is first attacked, landed or not (6 of 6 captures). */
  shutIn() {
    if (this.shuttingIn) return;
    this.shuttingIn = true;
    Shared.later(this.raid, this.ticksToNextPulse(), () => this.closeTendrils());
  }

  closeTendrils() {
    if (this.tendrils.length || this.completed) return;
    const { GameObject, ObjectManager } = Shared.core();
    this.tendrils = TENDRIL_TILES[this.record.variant].map((spot) => {
      const tendril = new GameObject(OBJECT.TENDRIL, this.tile(spot.x, spot.y), 10, spot.face, this.map);
      ObjectManager.register(tendril, true);
      return tendril;
    });
  }

  onNpcDeath(npc, killer) {
    if (npc !== this.portal) return;
    this.completed = true;
    if (!this.forcedToLand) Achievements.complete(this.raiders(), "Redemption Enthusiast");
    const { Animation, GameObject, Item, ItemOnGroundManager, ObjectManager } = Shared.core();
    const viewers = this.raiders();
    if (this.pillars) {
      for (const player of viewers) player.getPacketSender().sendObjectAnimation(this.pillars, new Animation(7500));
      const pillars = this.pillars;
      Shared.later(this.raid, 4, () => Shared.replaceObject(this.map, pillars, OBJECT.GONE_PILLARS));
    }
    const dying = [];
    if (this.alive(this.vespula)) {
      Shared.animate(this.vespula, this.vespula.getNpcTransformationId() === NPC.LANDED ? 7458 : 7459);
      Shared.areaSound(viewers, SOUND.SOLDIER_DIES, this.vespula.getLocation(), { range: 10 });
      dying.push(this.vespula);
    }
    for (const grub of this.grubs) {
      const soldier = grub.__coxSoldier;
      if (this.alive(soldier)) {
        Shared.animate(soldier, 7459);
        Shared.areaSound(viewers, SOUND.SOLDIER_DIES, soldier.getLocation(), { range: 10 });
        dying.push(soldier);
      }
      this.removeNpc(grub);
    }
    for (const root of this.roots ?? []) Shared.replaceObject(this.map, root, OBJECT.PICKED_ROOT);
    Shared.later(this.raid, 2, () => dying.forEach((creature) => this.removeNpc(creature)));
    // Captures (6 of 6): these on the raid's next pulse, 0 to 3 ticks on.
    Shared.later(this.raid, this.ticksToPulse(), () => {
      for (const player of this.raid.players) {
        Shared.raidMessage(player, "As the link to the Abyss disintegrates, the abyssal creatures perish.");
      }
      const now = this.raiders();
      for (const boil of this.boils ?? []) {
        const burst = Shared.replaceObject(this.map, boil, OBJECT.BURST_BOIL);
        Shared.graphicAt(now, 240, burst.getLocation(), { height: 5 });
        if (boil === this.boils[this.boils.length - 1]) Shared.areaSound(now, SOUND.BOIL, burst.getLocation(), { range: 10 });
      }
      const spot = POTION_TILES[this.record.variant];
      const at = this.tile(spot.x, spot.y);
      Books.leaveBook(this, Books.BOOKS.VESPULA, at, 0);
      Shared.graphicAt(now, 240, at, { height: 5 });
      Shared.areaSound(now, SOUND.BOIL, at, { range: 5 });
      const owner = killer ?? now[0];
      if (owner) for (const id of POTIONS) ItemOnGroundManager.registerLocation(owner, new Item(id, 1), at, undefined, { public: true });
      for (const tendril of this.tendrils) ObjectManager.deregister(tendril, true);
      this.tendrils = [];
    });
  }

  /** ::coxclear: the portal falls as it would (the boils burst, the pillars and tendrils go), then the rest goes. */
  devFinish() {
    if (!this.completed && this.portal) this.onNpcDeath(this.portal, null);
    Shared.later(this.raid, 5, () => this.cleanup());
  }

  feed(player, grub) {
    if (!grub.__coxStung) {
      player.sendMessage("It doesn't look like it needs feeding.");
      return;
    }
    if (!Shared.has(player, BLOSSOM)) {
      Shared.statement(player, "You need some medivaemia roots to feed the grubs.");
      return;
    }
    player.getInventory().delete(BLOSSOM, 1);
    grub.setHitpoints(Math.min(GRUB.HITPOINTS, grub.getHitpoints() + GRUB.BLOSSOM_HEAL));
    this.showMeter(grub);
    if (grub.getHitpoints() >= GRUB.HITPOINTS) {
      grub.__coxStung = false;
      grub.setNpcTransformationId(NPC.STUNG);
      grub.removeHeadbar(GRUB.HEADBAR);
    }
    Shared.animate(player, 827);
    Shared.sound(player, 2393);
  }

  pickRoot(player, root) {
    if (this.completed || root.getId() !== OBJECT.ROOT) return;
    if (player.getInventory().getFreeSlots() <= 0) {
      Shared.statement(player, "You don't have space to hold it.");
      return;
    }
    Shared.animate(player, 832);
    Shared.sound(player, 2581);
    Shared.give(player, BLOSSOM);
    const index = this.roots.indexOf(root);
    const picked = Shared.replaceObject(this.map, root, OBJECT.PICKED_ROOT);
    if (index >= 0) this.roots[index] = picked;
    Shared.later(this.raid, 8, () => {
      if (this.completed || index < 0 || this.roots[index] !== picked) return;
      this.roots[index] = Shared.replaceObject(this.map, picked, OBJECT.ROOT);
    });
  }
}

Raid.registerRoom("VESPULA", VespulaRoom);

function roomOf(player) {
  const room = Raid.raidOf(player)?.roomAt(player.getLocation());
  return room instanceof VespulaRoom ? room : null;
}

function vespulaCombat(api) {
  const { CombatMethod, CombatType } = api.core;
  return class VespulaCombat extends CombatMethod {
    type() {
      return CombatType.RANGED;
    }

    attackDistance(npc) {
      return npc.getId() === NPC.VESPULA ? 10 : 1;
    }

    attackSpeed(npc) {
      return npc.getId() === NPC.VESPULA ? 3 : 4;
    }

    canAttack(npc) {
      const room = npc.__coxRoom;
      return room instanceof VespulaRoom && !room.completed && npc.getNpcTransformationId() !== NPC.ENRAGED;
    }

    start(npc, target) {
      const room = npc.__coxRoom;
      if (room instanceof VespulaRoom && target?.isPlayer?.()) room.attack(npc, target.getAsPlayer());
    }

    hits() {
      return [];
    }
  };
}

/**
 * Wiki: flying, she and her soldiers can't be meleed except with a halberd, nor hit with the eldritch nightmare staff's
 * special without an autocast spell (`reachesFlyers`).
 */
function flyingTooHigh(event) {
  const target = event.target;
  const room = target?.__coxRoom;
  if (!(room instanceof VespulaRoom) || !event.attacker?.isPlayer?.()) return;
  if (target === room.portal) {
    if (room.inPortalReach(event.attacker.getAsPlayer(), event.method?.attackDistance?.(event.attacker) ?? 1)) room.portalAttacked();
    return;
  }
  const form = target.getNpcTransformationId() > 0 ? target.getNpcTransformationId() : target.getId();
  if (![NPC.VESPULA, NPC.ENRAGED, NPC.SOLDIER].includes(form)) return;
  const { CombatType, Equipment } = Shared.core();
  const player = event.attacker.getAsPlayer();
  if (event.method?.type?.() !== CombatType.MELEE && event.method?.reachesFlyers?.(player) !== false) return;
  const weapon = player.getEquipment().getItems()[Equipment.WEAPON_SLOT]?.getId?.();
  const name = weapon >= 0 ? Shared.core().ItemDefinition.forId(weapon)?.getName?.() ?? "" : "";
  if (HALBERD.test(name)) return;
  event.allow = false;
  player.sendMessage("The creature is flying too high for you to attack using melee.");
}

function feedGrub(event) {
  const room = event.npc?.__coxRoom;
  if (!(room instanceof VespulaRoom)) return false;
  room.feed(event.player, event.npc);
  return true;
}

function blossomOnGrub(event) {
  const grub = event.target;
  const room = grub?.__coxRoom;
  if (event.handled || !(room instanceof VespulaRoom) || !room.grubs.includes(grub)) return;
  if (event.itemId !== BLOSSOM) {
    event.player.sendMessage("The creature doesn't seem to want that.");
  } else {
    room.feed(event.player, grub);
  }
  event.handled = true;
}

function pickRoot(event) {
  const room = roomOf(event.player);
  if (!room) return false;
  room.pickRoot(event.player, event.object);
  return true;
}

function passTendrils({ player, object }) {
  const room = roomOf(player);
  if (!room || !room.tendrils.includes(object)) return false;
  if (player.__coxBalancing) return true;
  const landing = room.tendrilLanding(player.getLocation(), object);
  if (!landing) return true;
  Shared.damage(player, Shared.random(5, 10));
  Shared.balanceWalk(player, landing, -1, null);
  return true;
}

module.exports = function registerCoxVespula(api) {
  Shared.bind(api);
  api.registerNpcCombatMethodProvider([NPC.VESPULA, NPC.ENRAGED, NPC.LANDED, NPC.SOLDIER, NPC.SOLDIER_LANDED, NPC.PORTAL], vespulaCombat(api));
  Raid.onRaidArea("canAttack", flyingTooHigh);
  api.onNpcInteraction("Lux grub", { Feed: feedGrub });
  api.onItemOnNpc(blossomOnGrub);
  Shared.onObjectIds(api, [OBJECT.ROOT], pickRoot);
  Shared.onObjectIds(api, [OBJECT.TENDRIL], passTendrils);
};

Object.assign(module.exports, { VespulaRoom, NPC, OBJECT, PORTAL, PORTAL_TILES });
