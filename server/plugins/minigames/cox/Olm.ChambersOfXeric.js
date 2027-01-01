"use strict";

/**
 * The Great Olm: past the mystical barrier the Olm rises from one side of its chamber, head
 * and two claws, with a power (acid, flame or crystal). Disabling both claws sends it under
 * and up on the other side with a new power; in its last phase the claws must fall together,
 * then the head makes a final stand. Its death opens the way to the ancient chest.
 *
 * Wiki (Great Olm):
 * - Basic attacks: magic orbs and ranged crystals, the same damage; prayer takes off ~75-80%.
 *   1 in 5 chance to switch style after each attack.
 * - Spheres (red / green / purple): half the target's hitpoints unless praying melee / ranged /
 *   magic; praying anything when it's launched turns prayers off and halves Prayer.
 * - Phase attacks, 1 in 3 instead of a standard attack (1 in 2 in the last phase), avoiding
 *   those already used this phase. Acid: Acid Spray (pools: 3-6 a tick, poison from 2) and Acid
 *   Drip. Flame: Deep Burn (5 every few ticks and -2 to all combat stats, six times, spreading to
 *   those beside and resetting the host's) and Fire Wall (8-10 leaping out; 50-65 if still between
 *   the walls after 5 seconds; water spells, ice spells, Humidify or vessels of water douse a
 *   segment). Crystal: Falling Crystals (11 crystals, 15-20, on one player's tile) and Crystal Bombs
 *   (a 4-tile radius, 15 at the edge and 15 more each tile closer, 60 on top; no bursting crystal
 *   spawns on a bomb).
 * - Powers: all are used before any comes again (Strategies).
 * - Claw specials, on the left claw: Crystal Burst (a crystal under everyone, then shunting
 *   whoever stays for heavy damage), Lightning (zaps, turns off overheads, binds) and Swap
 *   (pairs swap places, 5 a tile apart).
 * - The rotation: standard, empty, standard, Crystal Burst, standard, empty, standard,
 *   Lightning, standard, empty, standard, Swap; a skipped standard attack is caught up on the
 *   next step; specials are never caught up. It attacks the zone (south, middle, north) with
 *   most players, turning its head (and skipping a step) when its zone is empty.
 * - Before the last phase the head heals whatever is done to it. The left claw clenches when
 *   hit for at least 1/20 of its health at once. Phases: at least four, one more per 8 raiders.
 *   In the last claw phase the left claw sometimes heals from damage (the infinity sign) and
 *   both claws must fall close together or they come back.
 * - Mitigation (Wiki's DPS calculator): the head takes a third from Magic; the left (melee) claw
 *   a third from Magic and Ranged; the right (mage) claw a third from Ranged.
 * - Transition and final-stand falling crystals: 16-25 under, 10-16 beside.
 * - Life Siphon (last phase): two safe tiles; everyone else takes moderate damage and the Olm
 *   heals five times the total; a 10-attack cooldown (2023). Swap's lone tile is within 10 tiles,
 *   a tile apart costs 5, at most 50 (Strategies).
 * - A claw damaged in the last 4 ticks draws the head its way (Strategies; recording 3389 turns at
 *   a tie, as here).
 * rsprox captures (recordings 820, 843, 3282, 3285, 3389; offsets from the chamber's cache tiles):
 * - The chamber: Olm tiles below are the cache's, the walkable floor 3228-3237 x 5731-5748 (the
 *   barrier's gap reaching 5730). Head locs (3220, 5738) rotation 3 and (3238, 5738) rotation 1, the
 *   claws 5 north and south; NPCs at +2/+3/+2 (head, left, right) west and +1/+0/+1 east.
 * - It rises 7 ticks after the first raider passes the barrier: "The Great Olm rises with the
 *   power of <col=00ff00>acid</col>." (flame ff0000, crystal ff00ff; none in the last phase)
 *   with the rising locs and the parts' dormant NPCs (7551 head, 7552 left claw, 7550 right
 *   claw); their animations (7335, 7350, 7354) and sound 3405 a tick later; the risen head and
 *   claws 6 ticks in, transformed to their risen ids (+3) as the locs turn. Its first attack is
 *   the tick after the first time, 4 after every later time (10 ticks after the message). Each
 *   step of its rotation is 4 ticks.
 * - The head rests 2 ticks after turning or attacking. It leaves 32 client cycles in, from height
 *   340 ahead, 360 to its right and 355 to its left, 2 tiles aside, to 160 (0 on a tile), angle 5,
 *   progress 0, landing at 46 + 5 a tile (46 + 10 on a tile): magic 1339 (sound 3749), ranged 1340,
 *   spheres 1341 / 1343 / 1345 at 180 (sound 1784, gfx 1342 / 1344 / 1346 at height 64), acid 1354
 *   (sound 1784), the burn 1349 at angle 0 and 46 + 10 a tile (sound 585), the fire walls 1347 at 60 (sound 3750).
 * - Acid pools go after 14-15 ticks; a spray is 7-10 pools solo, 7-15 in a scaled-up raid (820).
 * - Deep burn: on landing and every 8 ticks: "Burn with me!", gfx 1351, sound 740, -2 to all five
 *   combat stats, the 5 damage a tick later; "You feel the deep burning inside dissipate." on the
 *   sixth. Fire walls: the two walls either side of the target, from the far side to the head:
 *   projectiles 1348 thrown at once (60-90), then nameless blocking locs 26209 and the leap a tick
 *   on, the Fire NPCs at 3 (2 and 4 in the older captures), all gone at 10. Dousing is the Fire NPC's own option (7558, op1
 *   "Douse", in the cache and all 8 captured douses): the player's spell plays from where they stand
 *   (ice rush, ice blitz, water strike and Humidify's 6294 + projectile 1669 are all seen), sound 1876
 *   60 cycles in beside the spell's impact sound (its cast sound at once, to the raider only; Water
 *   Surge has Water Wave's two), "You douse the flame." The loc goes a tick later, the NPC 2. No XP
 *   or inventory change in any.
 * - Falling crystals: every 2 ticks gfx 246 on the target and projectile 1352 from a tile beside,
 *   from height 1000; the first the tick after the cry, the mark every 2 ticks from the cry; 2 ticks on gfx 1353,
 *   sound 3821. Bombs: projectile 1357, sound 3120 on landing,
 *   10 ticks after the throw to gfx 40, sound 1021; as many as raiders, sometimes one more (1 or 2 solo, 4 or 5 with
 *   four raiders, against the Wiki's "up to three").
 * - Claw signs: sound 1551 from the claw, default again 2 ticks later. Crystal Burst: crystals
 *   30033, grown (30034) with the shunt and "The crystal beneath your feet grows..." 3-4 ticks
 *   later (17-34 seen), gone a tick after (gfx 1338, sound 3821). Lightning: 4 bolts solo and with
 *   three raiders, 6 with four, one more in the last phase, any mix of directions on columns 3228-3237, gfx 1356
 *   and sound 3887 per tile, wall to wall a tile a tick; a hit is 5-13 (seen), anim 3170, "You've been
 *   electrocuted to the spot!" and "You've been injured and can't use protection prayers!". Swap:
 *   the sign and messages, the gfx on the players every 2 ticks and on a lone tile from 2 ticks;
 *   at 8, gfx 1039 and sound 200 from both tiles, the hit a tick later; "As you had no pairing...
 *   you are taken to a random spot.". The infinity sign lasts 16 ticks (its step in a 16-step
 *   rotation, every 64 ticks).
 * - A claw falling: 7352 / 7370, its cave loc 2 ticks later, gone at 3. With the right claw
 *   down the left grips 3 or 4 ticks on, on the Olm's two-tick beat (7363, then the gripping set). The last claw
 *   down: the head falls (7348, sound 3405) 4 ticks later, its cave loc at 6, crystals from 10
 *   and it rises on the other side at 38. Those crystals come every 2 ticks: one on a raider, then
 *   one in each third of the chamber (two each with four raiders): projectile 1357 from height 1000,
 *   shadow gfx 1447, landing 3 ticks on with gfx 1358 and sound 1021 (and sound 3834 from the
 *   middle at each, not in the final stand).
 * - The clench: on the hit, 7360 then 7361 at 3, 7362 at 44, default at 47. In the last phase a
 *   fallen claw is replaced at 3 ticks by a nameless NPC (7556, surely 7557 for the left) with
 *   headbar 8 filling over 900 cycles; the final stand's message and crystals come 4 ticks after
 *   the second claw.
 * - Life Siphon: "...absorb energy...", projectile 1355 landing at 46 + 10 a tile, gfx 1363 there and
 *   again at 2 and 5 ticks; at 8 "Your health is sapped!" (gfx 147, anim 424) with sound 124 at the
 *   head. Its death: 7348, sound 3405; at 2 the cave, the exit crystal's 7506 and "As the Great Olm
 *   collapses..."; at 3 the raid completes; at 6 the chest and the exit's 2x2 locs 29733.
 * - Messages: "The Great Olm had no one to pair you with! The magical power will enact
 *   soon...", "Yourself and <name> have swapped places!", "The teleport attack has no
 *   effect!", "The falling crystal shatters into you.", "The Great Olm infects you with a
 *   burning overwhelming power.", "The Great Olm prepares to absorb energy from anyone
 *   unprotected...", "The Great Olm's left claw clenches to protect itself temporarily."; the
 *   burnt say "Burn with me!", "I will burn with you." and "It burns like an inferno!".
 * Not on the Wiki, and not settled by a capture: the bind's and the prayer block's length (block
 *   seen for up to 7 ticks); how a regrown claw looks (no capture lets one regrow; it rises as at
 *   the start, 33 ticks after it fell, the headbar's end); bolts and crystal volleys between solo and
 *   four raiders (derived from those two); Life Siphon 1 in 16 in the final stand; the sphere's 1 in
 *   20 (2-30 a raid, close to it); the message without anything to douse with.
 */

const Shared = require("./Shared.ChambersOfXeric");
const Raid = require("./RaidState.ChambersOfXeric");
const Monsters = require("./Monsters.ChambersOfXeric");

const Achievements = require("./CombatAchievements.ChambersOfXeric");
const CameraShake = require("../../interface/CameraShake.plugin");

const NPC = { HEAD: 7554, RIGHT_CLAW: 7553, LEFT_CLAW: 7555, RIGHT_CLAW_DOWN: 7556, LEFT_CLAW_DOWN: 7557, FIRE: 7558 };
/**
 * The forms the parts are spawned in (rsprox captures: NpcInfo brings 7551/7550/7552 with the
 * rising locs) and the risen ids they are transformed to 6 ticks later (+3).
 */
const DORMANT = { HEAD: 7551, RIGHT_CLAW: 7550, LEFT_CLAW: 7552 };
const OBJECT = {
  HOLE_RISING: 29880, HOLE_RISEN: 29881, HOLE: 29882, LEFT_RISING: 29883, LEFT_RISEN: 29884, LEFT_GONE: 29885,
  RIGHT_RISING: 29886, RIGHT_RISEN: 29887, RIGHT_GONE: 29888, BARRIER: 29879, ACID: 30032, CLUSTER: 30033,
  CLUSTER_GROWN: 30034, BOMB: 29766, EXIT_CRYSTAL: 30018, EXIT_OPEN: 29733, CHEST_CRYSTAL: 30027, CHEST: 30028, FIRE: 26209,
};
const SIDE = { LEFT: 0, RIGHT: 1 };
const ZONE = { SOUTH: 0, MIDDLE: 1, NORTH: 2, ALL: 3 };
const POWER = { ACID: 0, FLAME: 1, CRYSTAL: 2 };
const POWER_NAMES = ["<col=00ff00>acid", "<col=ff0000>flame", "<col=ff00ff>crystal"];
/** Ticks: the barrier to rising, rising to risen and attacking, the last claw down to the next rise. */
const TIMING = {
  RISE_AFTER_BARRIER: 7, RISE_ANIM: 1, RISEN: 6, FIRST_ATTACK: 1, NEXT_ATTACK: 4, HEAD_REST: 2, HEAD_FALL: 3, HEAD_GONE: 2, CRYSTALS: 6, NEXT_RISE: 34,
  CLAW_CAVE: 2, CLAW_DOWN: 3, CLAW_BACK: 33, FINAL_STAND: 3, CLENCH: 44, TWITCH: 3, UNCLENCHED: 3, GRIP: 3,
};
/** [normal, final phase] animations. */
const ANIM = {
  HEAD_RISE: [7335, 7383], HEAD_FALL: [7348, 7348], HEAD_MIDDLE: [7336, 7374], HEAD_LEFT: [7338, 7375], HEAD_RIGHT: [7337, 7376],
  MIDDLE_TO_LEFT: [7341, 7377], LEFT_TO_MIDDLE: [7342, 7378], MIDDLE_TO_RIGHT: [7339, 7381], RIGHT_TO_MIDDLE: [7340, 7382],
  LEFT_TO_RIGHT: [7343, 7379], RIGHT_TO_LEFT: [7344, 7380], ATTACK_MIDDLE: [7345, 7371], ATTACK_LEFT: [7347, 7372], ATTACK_RIGHT: [7346, 7373],
  RIGHT_CLAW_RISE: 7350, RIGHT_CLAW_DEFAULT: 7351, RIGHT_CLAW_FALL: 7352, RIGHT_CLAW_INVISIBLE: 7349,
  LEFT_CLAW_RISE: 7354, LEFT_CLAW_DEFAULT: [7355, 7365], LEFT_CLAW_FALL: 7370, LEFT_CLAW_INVISIBLE: 7353,
  LEFT_CLAW_CRYSTAL: [7356, 7366], LEFT_CLAW_LIGHTNING: [7358, 7368], LEFT_CLAW_SWIRL: [7359, 7369], LEFT_CLAW_INFINITY: 7357,
  LEFT_CLAW_CLENCH: 7360, LEFT_CLAW_TWITCHING: 7361, LEFT_CLAW_UNCLENCH: 7362, LEFT_CLAW_GRIP: 7363, LEFT_CLAW_GRIP_CLENCHED: 7364,
};
const SEQUENCE = ["auto", "skip", "auto", "burst", "auto", "skip", "auto", "lightning", "auto", "skip", "auto", "swap"];
const LAST_SEQUENCE = [...SEQUENCE, "auto", "skip", "auto", "protect"];
const SPECIALS = new Set(["burst", "lightning", "swap", "protect"]);
const CLAW_SPECIALS = ["burst", "lightning", "swap"];
const LAST_CLAW_SPECIALS = [...CLAW_SPECIALS, "protect"];
const noClawDamage = () => ({ left: 0, right: 0, melee: 0 });
/** rsprox captures: spheres land 180 client cycles in; bombs go off 10 ticks after the throw. */
const SPHERE_END = 180;
const BOMB_FUSE = 10;
/** Its projectiles; the spheres are melee's, ranged's and magic's. CRYSTAL is a bomb's and a falling crystal's with its shadow. */
const SHOT = { MAGIC: 1339, RANGED: 1340, SPHERES: [1345, 1343, 1341], BURN: 1349, WALL: 1347, FALLING: 1352, CRYSTAL: 1357 };
const GFX = { SHADOW: 1447, BOLT: 1356, SIPHON: 1363, BURNING: 1351, PAIRS: [1359, 1360, 1361] };
/** Ticks from the throw of the walls of fire to when they stand, to when their fires can be doused and to their end, from a shadow to its crystal, and from the sign to the siphon and to the swap. */
const WALL_TICKS = { STAND: 1, FIRES: 3, END: 10 };
const SHADOW_TICKS = 3;
const SIPHON_TICKS = 8;
const SWAP_TICKS = 8;
const BASE_MAX = 27;
/** rsprox captures: the head's height for shots ahead, to its right and to its left. */
const HEAD_HEIGHT = { AHEAD: 85, RIGHT: 90, LEFT: 88.75 };
const FIRE_WALL_ANGLES = [50, 44, 38, 33, 27, 22, 16, 11, 5];
const ACID_POOL_TICKS = 14;
/** Wiki (2023): attacks before Life Siphon can come again. */
const SIPHON_COOLDOWN = 10;
const WATERING_CANS = [5333, 5334, 5335, 5336, 5337, 5338, 5339, 5340];
const EMPTY_WATERING_CAN = 5331;
const WATER_GOURD = 20801;
const EMPTY_GOURD = 20800;
/** Wiki: the spells that douse, by their names in CombatSpells; autocast first when it is one. */
const DOUSING_SPELLS = ["Water Surge", "Water Wave", "Water Blast", "Water Bolt", "Water Strike", "Ice Barrage", "Ice Blitz", "Ice Burst", "Ice Rush"];
/** Humidify's level and runes (astral, 3 water, fire; its cache spell obj), which LunarSpells keeps to itself. */
const HUMIDIFY = { LEVEL: 68, RUNES: [[9075, 1], [555, 3], [554, 1]], ANIMATION: 6294, PROJECTILE: 1669, SOUND: 3614 };
const DOUSE_REACH = 10;
/** The Fire's Douse is its op1 (cache). */
const DOUSE_OP = 1;
/** The tick each player was last told they have nothing to douse a flame with. */
const refusedAt = new WeakMap();

/** Cache tiles. */
const T = {
  LEFT_CORNER: [3227, 5730], RIGHT_CORNER: [3237, 5748], SEPARATING_Y: 5740, SOUTH_MIDDLE_Y: 5734, NORTH_MIDDLE_Y: 5746,
  LEFT_HEAD_FACE: [3227, 5740], RIGHT_HEAD_FACE: [3238, 5740], FIRE_WEST_X: 3228, FIRE_EAST_X: 3237, FIRE_SOUTH_Y: 5731, FIRE_NORTH_Y: 5748,
  LIGHTNING_LOW: [3228, 5730], LIGHTNING_HIGH: [3228, 5748], LIGHTNING_COLUMNS: 10, CENTRE: [3233, 5739], EXIT_CRYSTAL: [3232, 5749], CHEST: [3233, 5751], BARRIER_Y: 5729,
  SIDES: [
    { head: [3220, 5738, 3], leftClaw: [3220, 5743, 3], rightClaw: [3220, 5733, 3], npcShift: { head: 2, left: 3, right: 2 }, soundShift: 5 },
    { head: [3238, 5738, 1], leftClaw: [3238, 5733, 1], rightClaw: [3238, 5743, 1], npcShift: { head: 1, left: 0, right: 1 }, soundShift: 0 },
  ],
};

/**
 * Whether Dream Mentor's spells (Humidify among them) are open to the player: the quest, a relic's unlock, or the
 * world's quests:equipment-requirements switch off (as LunarSpells.refuseBeforeDreamMentor).
 */
function dreamMentorOpen(player, PluginManager) {
  if (PluginManager.getPluginConfig("quests:equipment-requirements", true) === false) return true;
  const query = { player, key: "dream_mentor", complete: false };
  PluginManager.emitCustomEvent("quest:is-complete", query);
  if (query.complete === true) return true;
  const unlock = { player, name: "humidify", unlocked: false };
  PluginManager.emitCustomEvent("magic:spell-unlocked", unlock);
  return unlock.unlocked === true;
}

class OlmRoom extends Raid.Room {
  constructor(raid, record) {
    super(raid, record);
    this.side = Shared.random(0, 1);
    this.phase = 1;
    this.power = -1;
    this.pools = new Map();
    this.objects = {};
    this.risen = false;
    this.rising = false;
    this.direction = ZONE.MIDDLE;
    this.counter = 0;
    this.skippedBasic = false;
    this.ranging = false;
    this.usedThisPhase = new Set();
    this.busy = new Set();
    this.cycleScriptAt = 0;
    this.attackWait = 0;
    this.powers = [];
    this.bombTiles = new Set();
    this.clawDamage = noClawDamage();
    this.clawSteps = 0;
    this.gripDue = Infinity;
    this.siphonWait = 0;
    // Combat Achievements: Perfect Olm, and A Not So Special Lizard's specials in the last claw phase.
    this.perfect = true;
    this.noLastPhaseSpecials = true;
  }

  t(x, y) {
    return this.map.olmTile(x, y, 0);
  }

  load() {
    this.totalPhases = 3 + Math.floor(this.raid.scale / 8);
    this.low = this.t(...T.LEFT_CORNER);
    this.high = this.t(...T.RIGHT_CORNER);
    this.offsetY = this.low.getY() - T.LEFT_CORNER[1];
    this.offsetX = this.low.getX() - T.LEFT_CORNER[0];
  }

  y(cacheY) {
    return cacheY + this.offsetY;
  }

  x(cacheX) {
    return cacheX + this.offsetX;
  }

  inChamber(location) {
    const x = location.getX();
    const y = location.getY();
    return x >= this.low.getX() && x <= this.high.getX() && y >= this.low.getY() && y <= this.high.getY();
  }

  inZone(location, zone) {
    if (!this.inChamber(location)) return false;
    const y = location.getY();
    if (zone === ZONE.SOUTH) return y <= this.y(T.SEPARATING_Y);
    if (zone === ZONE.NORTH) return y >= this.y(T.SEPARATING_Y);
    if (zone === ZONE.MIDDLE) return y > this.y(T.SOUTH_MIDDLE_Y) && y < this.y(T.NORTH_MIDDLE_Y);
    return true;
  }

  raiders() {
    return [...this.raid.players].filter((player) => player.getHitpoints() > 0 && this.inChamber(player.getLocation()));
  }

  /** Everyone near enough to see the chamber's animations. */
  viewers() {
    return [...this.raid.players].filter((player) => this.map.inOlmChamber(player.getLocation()));
  }

  everyone(zone) {
    return this.raiders().filter((player) => this.inZone(player.getLocation(), zone));
  }

  randomTile(zone) {
    const { Location, RegionManager } = Shared.core();
    for (let tries = 0; tries < 50; tries++) {
      const tile = new Location(Shared.random(this.low.getX(), this.high.getX()), Shared.random(this.low.getY(), this.high.getY()), 0);
      if (!RegionManager.blocked(tile, this.map) && this.inZone(tile, zone)) return tile;
    }
    return null;
  }

  // ---------------------------------------------------------------- objects and animations

  animate(object, anim) {
    if (!object) return;
    const { Animation } = Shared.core();
    // The head's pairs are [normal, last phase]; the left claw's [normal, gripping without the right].
    const second = object === this.objects.leftClaw ? this.rightGone === true : this.isLastPhase();
    const id = Array.isArray(anim) ? anim[second ? 1 : 0] : anim;
    for (const player of this.viewers()) player.getPacketSender().sendObjectAnimation(object, new Animation(id));
  }

  /**
   * Only what stood on the same tile makes way: the side it has left keeps its closed cave and
   * rubble (rsprox 3389 t4894: no loc_del), which also keep that side of the arena shut.
   */
  placeObject(key, id, [x, y, face]) {
    const { GameObject, ObjectManager } = Shared.core();
    this.placed ??= new Map();
    const at = `${x},${y}`;
    const previous = this.placed.get(at);
    const object = new GameObject(id, this.t(x, y), 10, face, this.map);
    if (previous) ObjectManager.deregister(previous, true);
    ObjectManager.register(object, true);
    this.placed.set(at, object);
    this.objects[key] = object;
    return object;
  }

  isLastPhase() {
    return this.phase >= this.totalPhases;
  }

  finalStand() {
    return this.isLastPhase() && !this.leftClaw && !this.rightClaw;
  }

  // ---------------------------------------------------------------- the barrier and rising

  passBarrier(player, barrier, confirm) {
    const inside = player.getLocation().getY() > barrier.getLocation().getY();
    if (inside && !this.raid.completed) {
      Shared.statement(player, "A strange magic prevents you from passing through.<br><br>There's no way back now.");
      return;
    }
    const pass = () => {
      if (Raid.raidOf(player) !== this.raid) return;
      if (!this.raid.completed) Shared.spam(player, "As you pass through the barrier, a sense of dread washes over you.");
      const { Location } = Shared.core();
      const at = player.getLocation();
      Shared.balanceWalk(player, new Location(at.getX(), at.getY() + (inside ? -2 : 2), at.getZ()), -1, null);
      if (!this.risen && !this.raid.completed) {
        this.risen = true;
        Shared.later(this.raid, TIMING.RISE_AFTER_BARRIER, () => this.rise());
      }
    };
    if (!confirm || this.raid.completed) {
      pass();
      return;
    }
    Shared.statement(player, "You sense that strange magic will prevent you from coming back through. Make sure you are prepared for what is ahead.");
    Shared.later(player, 1, () => Shared.options(player, "Go through?", "Yes", pass, "No", () => {}));
  }

  rise() {
    if (this.raid.destroyed) return;
    this.risen = true;
    this.rising = true;
    this.roseAt ??= this.raid.ticks;
    this.rightGone = false;
    const side = T.SIDES[this.side];
    this.power = this.drawPower();
    if (!this.isLastPhase()) {
      for (const player of this.raiders()) player.sendMessage(`The Great Olm rises with the power of ${POWER_NAMES[this.power]}</col>.`);
    }
    this.placeObject("head", OBJECT.HOLE_RISING, side.head);
    this.placeObject("leftClaw", OBJECT.LEFT_RISING, side.leftClaw);
    this.placeObject("rightClaw", OBJECT.RIGHT_RISING, side.rightClaw);
    // rsprox captures: the dormant parts come with the rising locs, and are turned into their
    // risen forms (id + 3) when the locs turn, 6 ticks later.
    const { Location } = Shared.core();
    const at = (object, shift) => new Location(object.getLocation().getX() + shift, object.getLocation().getY(), 0);
    this.head = this.spawnPart(DORMANT.HEAD, at(this.objects.head, side.npcShift.head));
    this.leftClaw = this.spawnPart(DORMANT.LEFT_CLAW, at(this.objects.leftClaw, side.npcShift.left));
    this.rightClaw = this.spawnPart(DORMANT.RIGHT_CLAW, at(this.objects.rightClaw, side.npcShift.right));
    if (this.head) this.head.__coxPointsMultiplier = 0;
    Shared.later(this.raid, TIMING.RISE_ANIM, () => {
      if (this.raid.destroyed) return;
      const { Location } = Shared.core();
      const at = this.objects.head.getLocation();
      Shared.areaSound(this.viewers(), 3405, new Location(at.getX() + side.soundShift, at.getY() + 2, 0), { delay: 15, range: 15 });
      this.animate(this.objects.head, ANIM.HEAD_RISE);
      this.animate(this.objects.leftClaw, ANIM.LEFT_CLAW_RISE);
      this.animate(this.objects.rightClaw, ANIM.RIGHT_CLAW_RISE);
    });
    Shared.later(this.raid, TIMING.RISEN, () => this.risenUp());
  }

  /** Wiki (Strategies): every power goes before any comes again; recording 820 fits it. */
  drawPower() {
    if (this.powers.length === 0) this.powers = [POWER.ACID, POWER.FLAME, POWER.CRYSTAL];
    const fresh = this.powers.filter((power) => power !== this.power);
    const power = Shared.randomOf(fresh.length ? fresh : this.powers);
    this.powers = this.powers.filter((other) => other !== power);
    return power;
  }

  risenUp() {
    if (this.raid.destroyed) return;
    const side = T.SIDES[this.side];
    const { Location } = Shared.core();
    const head = this.placeObject("head", OBJECT.HOLE_RISEN, side.head);
    const leftObject = this.placeObject("leftClaw", OBJECT.LEFT_RISEN, side.leftClaw);
    const rightObject = this.placeObject("rightClaw", OBJECT.RIGHT_RISEN, side.rightClaw);
    const at = (object, shift) => new Location(object.getLocation().getX() + shift, object.getLocation().getY(), 0);
    this.head = this.risenPart(this.head, NPC.HEAD, at(head, side.npcShift.head));
    this.leftClaw = this.risenPart(this.leftClaw, NPC.LEFT_CLAW, at(leftObject, side.npcShift.left));
    this.rightClaw = this.risenPart(this.rightClaw, NPC.RIGHT_CLAW, at(rightObject, side.npcShift.right));
    if (this.head) this.head.__coxPointsMultiplier = 0;
    this.rising = false;
    this.usedThisPhase.clear();
    this.counter = 0;
    this.clawDamage = noClawDamage();
    this.clawSteps = 0;
    this.gripDue = Infinity;
    this.attackWait = this.roseBefore ? TIMING.NEXT_ATTACK : TIMING.FIRST_ATTACK;
    this.roseBefore = true;
    // The risen locs idle by themselves: no animation is sent with them (rsprox captures).
    this.direction = ZONE.MIDDLE;
  }

  /** A dormant part becomes its risen form; a part that is gone is spawned risen (no capture's case). */
  risenPart(npc, id, location) {
    if (npc?.isRegistered?.()) {
      npc.setNpcTransformationId(id);
      return npc;
    }
    return this.spawnPart(id, location);
  }

  spawnPart(id, location) {
    const npc = this.spawnNpc(id, location);
    if (!npc) return null;
    npc.getMovementQueue().setBlockMovement?.(true);
    npc.__coxOlm = true;
    // Its parts sit in the 5x8 locs of the chamber's wall.
    npc.setFlag(Shared.core().CombatRange.BUILT_INTO_SCENERY_FLAG);
    return npc;
  }

  // ---------------------------------------------------------------- every tick

  tick() {
    this.tickPools();
    this.tickClusters();
    // Its parts exist dormant through the rise; it can't attack until they are up.
    if (this.rising || !this.head?.isRegistered() || this.dead) return;
    // Wiki: before the final stand the head heals whatever is done to it.
    if (!this.finalStand() && this.head.getHitpoints() < this.head.getMaxHitpoints() && this.raid.ticks % 5 === 0) {
      this.head.setHitpoints(this.head.getMaxHitpoints());
    }
    this.tickClaws();
    if (this.transitioning) return;
    const wait = --this.attackWait;
    // rsprox captures: the left claw takes its grip on the Olm's own two-tick beat.
    const gripped = (wait <= 0 || wait === 2) && this.raid.ticks >= this.gripDue;
    if (gripped) {
      this.gripDue = Infinity;
      this.gripLeftClaw();
    }
    if (wait > 0) return;
    this.attackWait = 4;
    if (this.raiders().length === 0) return;
    this.attack(gripped);
  }

  tickClaws() {
    const left = this.leftClaw;
    if (!left?.isRegistered()) return;
    if (left.__coxClench > 0 && --left.__coxClench === 0) {
      left.__coxClenched = false;
      left.setTakesNoDamage(false);
      this.animate(this.objects.leftClaw, this.isLastPhase() ? ANIM.LEFT_CLAW_DEFAULT : ANIM.LEFT_CLAW_UNCLENCH);
      if (!this.isLastPhase()) Shared.later(this.raid, TIMING.UNCLENCHED, () => this.animate(this.objects.leftClaw, ANIM.LEFT_CLAW_DEFAULT));
    }
  }

  // ---------------------------------------------------------------- the head's attack rotation

  /**
   * The view seeing the most players; one seen by two views counts in both. On a tie a side whose hand was hit since
   * the last step between autos wins, even over the middle. Both sides hit: a team draws it to the hand hit harder, alone
   * it crosses over (from the middle, to the mage hand's side).
   */
  zoneWithMostPlayers() {
    const views = [ZONE.SOUTH, ZONE.MIDDLE, ZONE.NORTH].map((zone) => ({ zone, count: this.everyone(zone).length }));
    const most = Math.max(...views.map((view) => view.count));
    if (most === 0) return this.direction;
    const tied = views.filter((view) => view.count === most).map((view) => view.zone);
    if (tied.length === 1) return tied[0];
    const west = this.side === SIDE.LEFT;
    const mage = west ? ZONE.SOUTH : ZONE.NORTH;
    const melee = west ? ZONE.NORTH : ZONE.SOUTH;
    const { left, right } = this.clawDamage;
    const damage = { [mage]: right, [melee]: left };
    const hit = tied.filter((zone) => damage[zone] > 0);
    if (hit.length === 1) return hit[0];
    if (hit.length === 2) {
      if (this.raiders().length > 1 && left !== right) return right > left ? mage : melee;
      if (this.direction === ZONE.MIDDLE) return mage;
      return this.direction === ZONE.SOUTH ? ZONE.NORTH : ZONE.SOUTH;
    }
    return tied.includes(ZONE.MIDDLE) ? ZONE.MIDDLE : tied[Shared.random(0, tied.length - 1)];
  }

  /**
   * The left claw's own count, on the steps that are not autos: every other one casts its next special. A step its grip
   * lands on doesn't count, which moves the specials to the other steps from then on.
   */
  clawSpecial() {
    if (++this.clawSteps % 2 !== 0) return null;
    const specials = this.isLastPhase() ? LAST_CLAW_SPECIALS : CLAW_SPECIALS;
    return specials[(this.clawSteps / 2 - 1) % specials.length];
  }

  attack(gripped = false) {
    const sequence = this.isLastPhase() ? LAST_SEQUENCE : SEQUENCE;
    const step = sequence[this.counter];
    this.counter = (this.counter + 1) % sequence.length;
    if (step === "auto") return this.headStep(step);
    // The hands' hits are tallied between the steps that are not autos, and read on them.
    if (this.leftClaw?.isRegistered() && !this.leftClaw.__coxClenched) this.checkClench(this.leftClaw, this.clawDamage.melee);
    this.headStep(step, gripped ? null : this.clawSpecial());
    this.clawDamage = noClawDamage();
  }

  headStep(step, claw = null) {
    // rsprox captures: a special's step lets the next phase attack come, also when the head turns away instead.
    if (SPECIALS.has(step)) this.usedCycleScript = false;
    const zoneEmpty = this.everyone(this.direction).length === 0;
    if (zoneEmpty || (step !== "auto" && !this.skippedBasic)) {
      if (step === "auto") this.skippedBasic = true;
      const wanted = this.zoneWithMostPlayers();
      if (wanted !== this.direction) {
        if ((claw || SPECIALS.has(step)) && !zoneEmpty) {
          const caughtUp = this.skippedBasic;
          this.skippedBasic = false;
          this.special(claw ?? "skip", caughtUp);
        }
        this.turnHead(wanted);
        return;
      }
      if (step === "skip" && (!claw || zoneEmpty)) return;
    }
    const caughtUp = this.skippedBasic;
    this.skippedBasic = false;
    if (step === "auto") this.autoAttack();
    else this.special(claw ?? "skip", caughtUp);
  }

  turnHead(zone) {
    const left = this.side === SIDE.LEFT;
    const from = this.direction;
    let anim;
    if (zone === ZONE.SOUTH) anim = from === ZONE.NORTH ? (left ? ANIM.LEFT_TO_RIGHT : ANIM.RIGHT_TO_LEFT) : (left ? ANIM.MIDDLE_TO_RIGHT : ANIM.MIDDLE_TO_LEFT);
    else if (zone === ZONE.MIDDLE) anim = from === ZONE.SOUTH ? (left ? ANIM.RIGHT_TO_MIDDLE : ANIM.LEFT_TO_MIDDLE) : (left ? ANIM.LEFT_TO_MIDDLE : ANIM.RIGHT_TO_MIDDLE);
    else anim = from === ZONE.SOUTH ? (left ? ANIM.RIGHT_TO_LEFT : ANIM.LEFT_TO_RIGHT) : (left ? ANIM.MIDDLE_TO_LEFT : ANIM.MIDDLE_TO_RIGHT);
    this.animate(this.objects.head, anim);
    this.direction = zone;
    Shared.later(this.raid, TIMING.HEAD_REST, () => this.animate(this.objects.head, this.restingAnim()));
  }

  restingAnim() {
    const left = this.side === SIDE.LEFT;
    if (this.direction === ZONE.MIDDLE) return ANIM.HEAD_MIDDLE;
    if (this.direction === ZONE.SOUTH) return left ? ANIM.HEAD_RIGHT : ANIM.HEAD_LEFT;
    return left ? ANIM.HEAD_LEFT : ANIM.HEAD_RIGHT;
  }

  headAttackAnim() {
    const left = this.side === SIDE.LEFT;
    const anim = this.direction === ZONE.MIDDLE ? ANIM.ATTACK_MIDDLE
      : this.direction === ZONE.SOUTH ? (left ? ANIM.ATTACK_RIGHT : ANIM.ATTACK_LEFT)
        : (left ? ANIM.ATTACK_LEFT : ANIM.ATTACK_RIGHT);
    this.animate(this.objects.head, anim);
    Shared.later(this.raid, TIMING.HEAD_REST, () => this.animate(this.objects.head, this.restingAnim()));
  }

  /** Where its attacks leave its mouth. */
  face() {
    const { Location } = Shared.core();
    const [x, y] = this.side === SIDE.LEFT ? T.LEFT_HEAD_FACE : T.RIGHT_HEAD_FACE;
    const shift = this.direction === ZONE.SOUTH ? -2 : this.direction === ZONE.NORTH ? 2 : 0;
    return new Location(this.x(x), this.y(y) + shift, 0);
  }

  /** The height its shots leave from: the head's own right is south on the west side. */
  headHeight() {
    if (this.direction === ZONE.MIDDLE) return HEAD_HEIGHT.AHEAD;
    return (this.direction === ZONE.SOUTH) === (this.side === SIDE.LEFT) ? HEAD_HEIGHT.RIGHT : HEAD_HEIGHT.LEFT;
  }

  /**
   * A shot from the head (rsprox captures): leaving 32 client cycles in to 160 (0 on a tile), angle
   * 5, progress 0; `end` defaults to 46 + 5 a tile, 46 + 10 on a tile. Returns the ticks until it
   * lands.
   */
  headShot(to, id, end = null, angle = 5) {
    const { Projectile } = Shared.core();
    const from = this.face();
    const tile = to.getLocation ? to.getLocation() : to;
    const finish = end ?? 46 + (to.getLocation ? 5 : 10) * from.getDistance(tile);
    new Projectile(from, tile, to.getLocation ? to : null, id, 32, finish, this.headHeight(), to.getLocation ? 40 : 0, this.map)
      .withAngle(angle)
      .withProgress(0)
      .sendProjectile();
    // rsprox captures: what it does lands `finish` / 30 ticks on, rounded down (a 51 the tick after: 29 of 32 splats).
    return Shared.landingTicks(finish);
  }

  /** A head sound: from the head's face, range 13-15, 10-12 client cycles in. */
  headSound(id, { delay = 12, range = 15 } = {}) {
    Shared.areaSound(this.viewers(), id, this.face(), { delay, range });
  }

  leftClawUnavailable() {
    return !this.leftClaw?.isRegistered() || this.leftClaw.__coxClenched || this.leftClaw.__coxDown;
  }

  autoAttack() {
    const roll = Math.random();
    if (this.lastAttack !== "sphere" && Shared.random(0, 19) === 0) return this.run("sphere", () => this.sphere());
    if (--this.siphonWait <= 0 && this.finalStand() && Shared.random(0, 15) === 0) return this.run("siphon", () => this.lifeSiphon());
    const chance = this.isLastPhase() ? 1 / 2 : 1 / 3;
    if (!this.usedCycleScript && this.raid.ticks >= this.cycleScriptAt && roll < chance) {
      this.usedCycleScript = true;
      this.cycleScriptAt = this.raid.ticks + 17;
      return this.phaseAttack();
    }
    return this.run("standard", () => this.standard());
  }

  run(name, action) {
    action();
    this.lastAttack = name;
  }

  special(step, caughtUp) {
    this.usedCycleScript = false;
    if (caughtUp) this.autoAttack();
    if (this.leftClawUnavailable()) return;
    // A Not So Special Lizard: the infinity sign needs the right claw up (protectLeftClaw).
    if (this.isLastPhase() && (step !== "protect" || this.rightClaw?.isRegistered())) this.noLastPhaseSpecials = false;
    if (step === "burst") this.crystalBurst();
    else if (step === "lightning") this.lightning();
    else if (step === "swap") this.swap();
    else if (step === "protect") this.protectLeftClaw();
  }

  /** Wiki: a phase attack not used yet this phase, if there is one. */
  phaseAttack() {
    const power = this.isLastPhase() ? Shared.random(0, 2) : this.power;
    const pairs = [["acidDrip", "acidSpray"], ["deepBurn", "fireWall"], ["fallingCrystals", "crystalBombs"]][power];
    const fresh = pairs.filter((name) => !this.usedThisPhase.has(name) && !this.busy.has(name));
    const name = fresh.length ? Shared.randomOf(fresh) : Shared.randomOf(pairs.filter((other) => !this.busy.has(other))) ?? pairs[1];
    this.usedThisPhase.add(name);
    this.run(name, () => this[name]());
  }

  // ---------------------------------------------------------------- standard attacks

  maxHit() {
    const base = this.finalStand() ? BASE_MAX + 2 : this.isLastPhase() ? BASE_MAX + 1 : BASE_MAX;
    return Monsters.maxHitFor(this.head, base, Monsters.LEVELS.MAGIC);
  }

  standard() {
    // Wiki (Mod Ash): 1 in 5 to switch style.
    if (Shared.random(0, 4) === 0) this.ranging = !this.ranging;
    const targets = this.everyone(this.direction);
    if (targets.length === 0) return;
    this.headAttackAnim();
    const ranged = this.ranging;
    this.headSound(ranged ? 1784 : 3749, { range: ranged ? 15 : 13 });
    for (const player of targets) {
      const delay = this.headShot(player, ranged ? SHOT.RANGED : SHOT.MAGIC);
      Shared.strike(this.head, player, ranged ? "ranged" : "magic", this.maxHit(), delay, { prayerMultiplier: 0.2 });
    }
  }

  sphere() {
    const targets = Shared.shuffle(this.everyone(this.direction)).slice(0, 3);
    if (targets.length === 0) return;
    this.headAttackAnim();
    const types = Shared.shuffle([0, 1, 2]);
    this.headSound(1784, { delay: 10 });
    const { PrayerHandler, Skill } = Shared.core();
    targets.forEach((player, index) => {
      const type = types[index];
      const styles = ["melee", "ranged", "magic"];
      const praying = styles.some((style) => Shared.isProtected(player, style));
      if (praying) {
        // rsprox captures: only the protection prayer goes off (9 of 9); offensive prayers stay.
        for (const prayer of PrayerHandler.PROTECTION_PRAYERS) PrayerHandler.deactivatePrayer(player, prayer);
        const skills = player.getSkillManager();
        skills.setCurrentLevel(Skill.PRAYER, Math.floor(skills.getCurrentLevel(Skill.PRAYER) / 2), true);
      }
      const text = ["<col=ff3045>The Great Olm fires a sphere of aggression your way.</col>",
        "<col=229628>The Great Olm fires a sphere of accuracy and dexterity your way.</col>",
        "<col=3366ff>The Great Olm fires a sphere of magical power your way.</col>"][type];
      player.sendMessage(text + (praying ? " Your prayers have been sapped." : ""));
      const lands = this.headShot(player, SHOT.SPHERES[type], SPHERE_END);
      Shared.later(this.raid, lands, () => {
        if (player.getHitpoints() <= 0) return;
        player.performGraphic(Shared.gfx([1346, 1344, 1342][type], { height: 64 }));
        if (Shared.isProtected(player, styles[type])) return;
        this.perfect = false;
        Shared.bossHit(player, Math.min(99, Math.floor(player.getHitpoints() / 2)));
      });
    });
  }

  lifeSiphon() {
    const first = this.randomTile(this.direction);
    if (!first) return;
    let second = null;
    for (let tries = 0; tries < 20 && (!second || second.equals(first)); tries++) second = this.randomTile(this.direction);
    if (!second || second.equals(first)) return;
    this.headAttackAnim();
    this.siphonWait = SIPHON_COOLDOWN;
    this.headSound(1784);
    for (const player of this.raiders()) player.sendMessage("The Great Olm prepares to absorb energy from anyone unprotected...");
    for (const tile of [first, second]) {
      const end = 46 + 10 * this.face().getDistance(tile);
      this.headShot(tile, 1355, end);
      Shared.graphicAt(this.viewers(), GFX.SIPHON, tile, { delay: end });
    }
    for (const delay of [2, 5]) {
      Shared.later(this.raid, delay, () => {
        Shared.graphicAt(this.viewers(), GFX.SIPHON, first);
        Shared.graphicAt(this.viewers(), GFX.SIPHON, second);
      });
    }
    Shared.later(this.raid, SIPHON_TICKS, () => {
      if (!this.head?.isRegistered()) return;
      let total = 0;
      for (const player of this.raiders()) {
        if (player.getLocation().equals(first) || player.getLocation().equals(second)) continue;
        total += Shared.bossHit(player, Shared.random(15, 25));
        this.perfect = false;
        player.sendMessage("Your health is sapped!");
        player.performGraphic(Shared.gfx(147, { height: 124 }));
        Shared.animate(player, 424);
      }
      Shared.areaSound(this.viewers(), 124, this.head.getLocation());
      if (total > 0) Shared.healSplat(this.head, total * 5);
    });
  }

  // ---------------------------------------------------------------- acid

  addPool(tile) {
    const key = `${tile.getX()},${tile.getY()}`;
    if (this.pools.has(key)) return;
    const { GameObject, ObjectManager } = Shared.core();
    const object = new GameObject(OBJECT.ACID, tile.clone(), 10, 0, this.map);
    ObjectManager.register(object, true);
    this.pools.set(key, { object, ticks: ACID_POOL_TICKS, tile: tile.clone() });
  }

  tickPools() {
    const { CombatFactory, ObjectManager } = Shared.core();
    for (const [key, pool] of this.pools) {
      if (--pool.ticks <= 0) {
        ObjectManager.deregister(pool.object, true);
        this.pools.delete(key);
      }
    }
    for (const player of this.raid.players) {
      const state = this.raid.stateOf(player);
      if (!(state.acidUntil > this.raid.ticks)) continue;
      const at = player.getLocation();
      // Solo captures: a runner's pool is on the tile run over too, on the same tick.
      for (const tile of [this.ranOver(player, state.acidAt, at), at]) if (tile && this.inChamber(tile)) this.addPool(tile);
      state.acidAt = at.clone();
    }
    if (this.pools.size === 0) return;
    for (const player of this.raiders()) {
      const key = `${player.getLocation().getX()},${player.getLocation().getY()}`;
      const pool = this.pools.get(key);
      if (!pool || pool.ticks >= ACID_POOL_TICKS) continue;
      // Perfect Olm: never hurt by the same pool on consecutive ticks.
      const state = this.raid.stateOf(player);
      if (state.poolKey === key && state.poolTick === this.raid.ticks - 1) this.perfect = false;
      state.poolKey = key;
      state.poolTick = this.raid.ticks;
      Shared.damage(player, Shared.random(3, 6));
      // Severity, which poisonEntity takes: hit x 5 (the first hit is 2).
      CombatFactory.poisonEntity(player, 10);
    }
  }

  /** The tile run over between last tick's tile and this one's, or null. */
  ranOver(player, from, to) {
    const near = (tile, other) => tile.getZ() === other.getZ() && Math.max(Math.abs(tile.getX() - other.getX()), Math.abs(tile.getY() - other.getY())) === 1;
    const [dx, dy] = [to.getX() - (from ?? to).getX(), to.getY() - (from ?? to).getY()];
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== 2) return null;
    const { Location } = Shared.core();
    const { followX, followY } = player.getMovementQueue();
    const stepped = new Location(followX, followY, to.getZ());
    return near(stepped, from) && near(stepped, to) ? stepped : to.transform(-Math.sign(dx), -Math.sign(dy));
  }

  acidDrip() {
    const target = Shared.randomOf(this.everyone(this.direction));
    if (!target) return;
    this.busy.add("acidDrip");
    this.headAttackAnim();
    this.headSound(1784);
    // rsprox captures: the drip flies flat (angle 0, 20 of 20), the spray's pools arc.
    const delay = this.headShot(target, 1354, null, 0);
    target.sendMessage("<col=ff0000>The Great Olm has smothered you in acid. It starts to drip off slowly.");
    Shared.later(this.raid, delay, () => {
      const state = this.raid.stateOf(target);
      state.acidUntil = this.raid.ticks + 21;
      state.acidAt = target.getLocation().clone();
      this.addPool(target.getLocation());
    });
    Shared.later(this.raid, delay + 21, () => this.busy.delete("acidDrip"));
  }

  acidSpray() {
    this.headAttackAnim();
    this.headSound(1784);
    for (let count = Shared.random(7, this.raid.scale >= 8 ? 15 : 10), tries = 100; count > 0 && tries > 0; tries--) {
      const tile = this.randomTile(this.direction);
      if (!tile || this.pools.has(`${tile.getX()},${tile.getY()}`)) continue;
      count--;
      const delay = this.headShot(tile, 1354);
      Shared.later(this.raid, delay, () => {
        this.addPool(tile);
        Shared.areaSound(this.viewers(), 3308, tile, { range: 3 });
      });
    }
  }

  // ---------------------------------------------------------------- flame

  /**
   * Wiki: 5 damage and -2 to all combat stats, six times, on landing and every 8 ticks (rsprox
   * captures). Whoever stands beside takes a fresh burn and resets the host's (Strategies).
   */
  deepBurn() {
    const target = Shared.randomOf(this.everyone(this.direction));
    if (!target) return;
    this.busy.add("deepBurn");
    this.headAttackAnim();
    this.headSound(585, { delay: 0, range: 13 });
    const burning = new Map([[target, 6]]);
    // rsprox captures: the burn flies as a shot at a tile does, 46 + 10 a tile (86, 96 and 106 at 4 to 6).
    const delay = this.headShot(target, SHOT.BURN, 46 + 10 * this.face().getDistance(target.getLocation()), 0);
    const { Skill } = Shared.core();
    const skills = [Skill.ATTACK, Skill.DEFENCE, Skill.STRENGTH, Skill.RANGED, Skill.MAGIC];
    const burn = (player, text) => {
      player.forceChat(text);
      player.performGraphic(Shared.gfx(GFX.BURNING, { height: 110 }));
      Shared.sound(player, 740);
      const manager = player.getSkillManager();
      for (const skill of skills) manager.setCurrentLevel(skill, Math.max(1, manager.getCurrentLevel(skill) - 2), true);
      Shared.later(this.raid, 1, () => Shared.bossHit(player, 5));
    };
    const pulse = () => {
      if (this.raid.destroyed || this.dead) {
        for (const player of burning.keys()) player.sendMessage("You feel the deep burning inside dissipate.");
        this.busy.delete("deepBurn");
        return false;
      }
      const chamber = this.raiders();
      const next = new Map();
      for (const [player, left] of burning) {
        if (!chamber.includes(player)) continue;
        burn(player, "Burn with me!");
        let spread = false;
        for (const other of chamber) {
          if (burning.has(other) || next.has(other) || other.getLocation().getDistance(player.getLocation()) > 1) continue;
          next.set(other, 6);
          burn(other, "I will burn with you.");
          spread = true;
        }
        if (spread) next.set(player, 6);
        else if (left > 1) next.set(player, left - 1);
        else player.sendMessage("You feel the deep burning inside dissipate.");
      }
      burning.clear();
      for (const [player, left] of next) burning.set(player, left);
      if (burning.size === 0) {
        this.busy.delete("deepBurn");
        return false;
      }
      return true;
    };
    Shared.later(this.raid, delay, () => {
      target.sendMessage("The Great Olm infects you with a burning overwhelming power.");
      if (pulse()) Shared.repeat(this.raid, 8, pulse);
    });
  }

  /**
   * Wiki: two walls of fire either side of the target; 50-65 for those still between them. rsprox
   * captures: the walls run from the far side to the head; blocking locs and the leap a tick on,
   * the Fire NPCs players douse at 3, everything gone at 10.
   */
  fireWall() {
    const target = Shared.randomOf(this.everyone(this.direction));
    if (!target) return;
    this.headAttackAnim();
    const y = target.getLocation().getY();
    if (!(y > this.y(T.FIRE_SOUTH_Y) + 1 && y < this.y(T.FIRE_NORTH_Y) - 1)) return;
    this.busy.add("fireWall");
    const { GameObject, Location, ObjectManager, Projectile } = Shared.core();
    const left = this.side === SIDE.LEFT;
    const fromX = this.x(left ? T.FIRE_EAST_X : T.FIRE_WEST_X);
    const step = left ? -1 : 1;
    const north = new Location(fromX, y + 1, 0);
    const south = new Location(fromX, y - 1, 0);
    const walls = [[north, 1], [south, -1]];
    for (const [wall] of walls) {
      this.headShot(wall, SHOT.WALL, 60);
      FIRE_WALL_ANGLES.forEach((angle, index) => {
        const tile = new Location(wall.getX() + step * (index + 1), wall.getY(), 0);
        new Projectile(wall, tile, null, 1348, 60, 90, 0, 0, this.map).withAngle(angle).withProgress(0).sendProjectile();
      });
    }
    this.headSound(3750, { range: 13 });
    const locs = new Map();
    const fires = [];
    Shared.later(this.raid, WALL_TICKS.STAND, () => {
      if (this.dead || this.raid.destroyed) return;
      for (const [wall, dy] of walls) {
        for (let i = 0; i < T.LIGHTNING_COLUMNS; i++) {
          const tile = new Location(wall.getX() + step * i, wall.getY(), 0);
          if (!this.inChamber(tile)) continue;
          for (const player of this.raiders()) {
            if (!player.getLocation().equals(tile)) continue;
            this.perfect = false;
            Shared.bossHit(player, Shared.random(8, 10));
            player.sendMessage("You leap away from the flame, getting slightly scorched in the process.");
            Shared.animate(player, 1114);
            player.moveTo(new Location(tile.getX(), tile.getY() + dy, 0));
          }
          const loc = new GameObject(OBJECT.FIRE, tile, 10, 0, this.map);
          ObjectManager.register(loc, true);
          locs.set(`${tile.getX()},${tile.getY()}`, loc);
        }
      }
    });
    Shared.later(this.raid, WALL_TICKS.FIRES, () => {
      if (this.dead || this.raid.destroyed) return;
      for (const [key, loc] of locs) {
        const fire = this.spawnNpc(NPC.FIRE, loc.getLocation(), { scale: false });
        if (!fire) continue;
        fire.__coxFireWall = true;
        fire.__coxFireLoc = () => {
          locs.delete(key);
          ObjectManager.deregister(loc, true);
        };
        fires.push(fire);
      }
    });
    Shared.later(this.raid, WALL_TICKS.END, () => {
      for (const fire of fires) {
        fire.__coxFireOut = true;
        this.removeNpc(fire);
      }
      for (const loc of locs.values()) ObjectManager.deregister(loc, true);
      locs.clear();
      for (const player of this.raiders()) {
        if (player.getLocation().getY() !== y) continue;
        this.perfect = false;
        Shared.bossHit(player, Shared.random(50, 65));
        player.sendMessage("You are scorched by the imbued flames.");
      }
      this.busy.delete("fireWall");
    });
  }

  /** The water or ice spell a player would douse with (their autocast first), or null. Sends nothing. */
  dousingSpell(player) {
    const { CombatSpells, PluginManager } = Shared.core();
    const spells = DOUSING_SPELLS.map((name) => CombatSpells.getCombatSpellByName(name)).filter(Boolean);
    const autocast = player.getCombat().getAutocastSpell?.();
    if (spells.includes(autocast)) spells.unshift(autocast);
    return spells.find((spell) => {
      if (spell.getSpellbook() !== player.getSpellbook() || Shared.level(player, "MAGIC") < spell.levelRequired()) return false;
      const needed = spell.itemsToConsume(player, spell.itemsRequired(player) ?? []);
      const short = spell.constructor.inventoryShortfall(player, needed);
      return short.length === 0 || PluginManager.checkSpellRuneSource(player, short);
    }) ?? null;
  }

  canHumidify(player) {
    const { Item, MagicSpellbook, PluginManager } = Shared.core();
    if (player.getSpellbook() !== MagicSpellbook.LUNAR || Shared.level(player, "MAGIC") < HUMIDIFY.LEVEL) return false;
    // Humidify is a Dream Mentor spell (Wiki), here as everywhere: unless a league relic unlocks every spell.
    if (!dreamMentorOpen(player, PluginManager)) return false;
    const short = HUMIDIFY.RUNES.filter(([id, amount]) => !Shared.has(player, id, amount))
      .map(([id, amount]) => new Item(id, amount - player.getInventory().getAmount(id)));
    return short.length === 0 || PluginManager.checkSpellRuneSource(player, short);
  }

  /** A vessel of water is left a dose emptier (Wiki). */
  useVessel(player, id) {
    const { Item } = Shared.core();
    const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === id);
    if (slot < 0) return;
    const emptied = id === WATER_GOURD ? EMPTY_GOURD : id === WATERING_CANS[0] ? EMPTY_WATERING_CAN : id - 1;
    player.getInventory().setItem(slot, new Item(emptied, 1)).refreshItems();
  }

  /**
   * The Fire's Douse option: what the player can cast plays out on the flame, at no cost (rsprox
   * captures: no XP or inventory change), or failing that a vessel of water (Wiki) is used.
   */
  douse(player, fire, vessel = null) {
    const { Animation, CombatSpells, MagicCombatMethod, Projectile } = Shared.core();
    const tile = fire.getLocation();
    const spell = vessel ? null : this.dousingSpell(player);
    const humidify = !vessel && !spell && this.canHumidify(player);
    const item = vessel ?? (spell || humidify ? null : [WATER_GOURD, ...WATERING_CANS].find((id) => Shared.has(player, id)));
    if (!spell && !humidify && !item) {
      // rsprox 227/910501 tick 4552 and 227/910547, 910565, 910599, 236/911325: this game message,
      // once a tick however many clicks (three there, on two flames at 4634).
      const tick = Shared.cycle();
      if (refusedAt.get(player) === tick) return;
      refusedAt.set(player, tick);
      player.sendMessage("The magical fire doesn't seem likely to be affected by anything you're carrying.");
      return;
    }
    player.setPositionToFace(tile);
    Shared.areaSound(this.viewers(), 1876, tile, { delay: 60 });
    if (spell) {
      spell.startCast(player, fire);
      // rsprox 3389 tick 5024, 3282 tick 7286, 3285 tick 16864: the cast to its caster, the impact at the flame.
      // Water Surge is heard here as Water Wave (213, 214), under its own graphics; its 4030 and 4029 are for combat
      // (rsprox 239/930012 tick 3131, a normal world).
      const sounds = spell === CombatSpells.WATER_SURGE ? CombatSpells.WATER_WAVE : spell;
      const castSound = MagicCombatMethod.castSoundFor(sounds);
      if (castSound) Shared.sound(player, castSound.getId());
      const impactSound = MagicCombatMethod.impactSoundFor(sounds);
      if (impactSound) Shared.areaSound(this.viewers(), impactSound.getId(), tile, { delay: 60 });
      const impact = spell.endGraphic?.()?.getId?.();
      if (impact) Shared.graphicAt(this.viewers(), impact, tile, { delay: 60 });
    } else if (humidify) {
      player.performAnimation(new Animation(HUMIDIFY.ANIMATION));
      new Projectile(player.getLocation(), tile, null, HUMIDIFY.PROJECTILE, 0, 60, 2.5, 0, this.map).withAngle(0).withProgress(32).sendProjectile();
      Shared.sound(player, HUMIDIFY.SOUND); // 820 ticks 6345, 6426, 8794 and 9093
    } else {
      this.useVessel(player, item);
    }
    this.extinguish(player, fire);
  }

  /** rsprox captures: the message at once, the fire's loc a tick later, the NPC a tick after that. */
  extinguish(player, fire) {
    if (fire.__coxFireOut) return;
    fire.__coxFireOut = true;
    Shared.spam(player, "You douse the flame.");
    Shared.later(this.raid, 1, () => fire.__coxFireLoc?.());
    Shared.later(this.raid, 2, () => this.removeNpc(fire));
  }

  // ---------------------------------------------------------------- crystal

  fallingCrystals() {
    const target = Shared.randomOf(this.everyone(this.direction));
    if (!target) return;
    this.busy.add("fallingCrystals");
    this.headSound(324);
    for (const player of this.raiders()) player.sendMessage("The Great Olm sounds a cry...");
    target.sendMessage("<col=ff0000>The Great Olm has chosen you as its target - watch out!</col>");
    target.performGraphic(Shared.gfx(246));
    this.headAttackAnim();
    let left = 11;
    const drop = () => {
      if (this.raid.destroyed || this.dead || left-- <= 0 || target.getHitpoints() <= 0 || !this.inChamber(target.getLocation())) {
        this.busy.delete("fallingCrystals");
        return false;
      }
      const tile = target.getLocation().clone();
      const { Location, Projectile } = Shared.core();
      // rsprox captures: one every 2 ticks from high above a tile beside, shattering 2 ticks later (gfx 1353).
      const from = new Location(tile.getX() + Shared.randomOf([-1, 0, 1]), tile.getY() + Shared.randomOf([-1, 1]), 0);
      Shared.later(this.raid, 1, () => target.performGraphic(Shared.gfx(246)));
      new Projectile(from, tile, null, SHOT.FALLING, 0, 60, 250, 0, this.map).withAngle(10).withProgress(64).sendProjectile();
      Shared.later(this.raid, 2, () => {
        Shared.graphicAt(this.viewers(), 1353, tile, { height: 10 });
        Shared.areaSound(this.viewers(), 3821, tile, { range: 3 });
        for (const player of this.raiders()) {
          if (!player.getLocation().equals(tile)) continue;
          Shared.bossHit(player, Shared.random(15, 20));
          player.sendMessage("The falling crystal shatters into you.");
        }
      });
      return true;
    };
    // rsprox captures: the first leaves the tick after the cry, the mark (246) comes on the cry and every 2 ticks after.
    Shared.later(this.raid, 1, () => drop() && Shared.repeat(this.raid, 2, drop));
  }

  /**
   * rsprox captures: one a raider, sometimes one more (the Wiki says at most three, recording 820
   * throws 4-5). Wiki: 15 at 4 tiles, 15 more each tile closer; Strategies: 60 on top.
   */
  crystalBombs() {
    this.busy.add("crystalBombs");
    this.headAttackAnim();
    const count = Math.max(1, this.raiders().length) + Shared.random(0, 1);
    const bombs = [];
    for (let made = 0, tries = 0; made < count && tries < 50; tries++) {
      const tile = this.randomTile(ZONE.ALL);
      if (!tile || bombs.some((bomb) => bomb.getDistance(tile) <= 2)) continue;
      bombs.push(tile);
      made++;
    }
    this.headSound(1784);
    const { GameObject, ObjectManager } = Shared.core();
    const objects = [];
    // rsprox captures: each bomb sits where it lands; all explode 10 ticks after the throw (11 in 3282 and 10 of the 18 of 820).
    for (const tile of bombs) {
      const end = 46 + 10 * this.face().getDistance(tile);
      this.headShot(tile, SHOT.CRYSTAL, end);
      Shared.areaSound(this.viewers(), 3120, tile, { loops: 5, delay: end });
      Shared.later(this.raid, Shared.landingTicks(end), () => {
        const object = new GameObject(OBJECT.BOMB, tile, 10, 0, this.map);
        ObjectManager.register(object, true);
        objects.push(object);
        this.bombTiles.add(`${tile.getX()},${tile.getY()}`);
      });
    }
    Shared.later(this.raid, BOMB_FUSE, () => {
      for (const object of objects) {
        const at = object.getLocation();
        Shared.graphicAt(this.viewers(), 40, at, { height: 40 });
        Shared.areaSound(this.viewers(), 1021, at, { range: 10 });
        ObjectManager.deregister(object, true);
        this.bombTiles.delete(`${at.getX()},${at.getY()}`);
      }
      for (const tile of bombs) {
        for (const player of this.raiders()) {
          const distance = player.getLocation().getDistance(tile);
          // rsprox 820: 30 at 2 tiles and 15 at 3 (less the league world's 15%), nothing at 4. Wiki: 60 on it.
          if (distance > 3) continue;
          this.perfect = false;
          Shared.bossHit(player, 15 * (4 - distance));
        }
      }
      this.busy.delete("crystalBombs");
    });
  }

  // ---------------------------------------------------------------- claw specials

  leftSign(anim) {
    const { Location } = Shared.core();
    const at = this.objects.leftClaw.getLocation();
    Shared.areaSound(this.viewers(), 1551, new Location(at.getX() + T.SIDES[this.side].soundShift, at.getY() + 1, 0), { range: 15 });
    this.animate(this.objects.leftClaw, anim);
    if (anim === ANIM.LEFT_CLAW_INFINITY) return;
    const claw = this.leftClaw;
    Shared.later(this.raid, 2, () => {
      // A claw that has been killed since is falling: the idle would cut that off.
      if (this.leftClaw !== claw || claw?.__coxDown || claw?.getHitpoints() <= 0) return;
      this.animate(this.objects.leftClaw, ANIM.LEFT_CLAW_DEFAULT);
    });
  }

  /** rsprox captures: the crystals grow and shunt 3-4 ticks later and go a tick after. Wiki: none on a bomb. */
  crystalBurst() {
    this.leftSign(ANIM.LEFT_CLAW_CRYSTAL);
    this.clusters ??= new Map();
    const { GameObject, ObjectManager } = Shared.core();
    for (const player of this.raiders()) {
      const tile = player.getLocation().clone();
      const key = `${tile.getX()},${tile.getY()}`;
      if (this.clusters.has(key) || this.bombTiles.has(key)) continue;
      const object = new GameObject(OBJECT.CLUSTER, tile, 10, 0, this.map);
      ObjectManager.register(object, true);
      // Grown and hitting 3 or 4 ticks later.
      this.clusters.set(key, { object, ticks: Shared.random(4, 5), tile });
    }
  }

  tickClusters() {
    if (!this.clusters?.size) return;
    const { Location, RegionManager, ObjectManager } = Shared.core();
    for (const [key, cluster] of this.clusters) {
      const tick = --cluster.ticks;
      if (tick === 1) {
        cluster.object = Shared.replaceObject(this.map, cluster.object, OBJECT.CLUSTER_GROWN);
        for (const player of this.raiders()) {
          if (!player.getLocation().equals(cluster.tile)) continue;
          const around = [];
          for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
              const tile = new Location(cluster.tile.getX() + dx, cluster.tile.getY() + dy, 0);
              if ((dx || dy) && !RegionManager.blocked(tile, this.map)) around.push(tile);
            }
          }
          this.perfect = false;
          Shared.bossHit(player, Shared.random(17, 34));
          player.sendMessage("The crystal beneath your feet grows rapidly and shunts you to the side.");
          Shared.animate(player, 1114);
          if (around.length) player.moveTo(Shared.randomOf(around));
        }
      } else if (tick <= 0) {
        Shared.graphicAt(this.viewers(), 1338, cluster.tile);
        Shared.areaSound(this.viewers(), 3821, cluster.tile, { range: 2 });
        ObjectManager.deregister(cluster.object, true);
        this.clusters.delete(key);
      }
    }
  }

  /**
   * rsprox captures: bolts run north or south, wall to wall, a tile a tick (two on the first); 4 solo, 4 with three
   * raiders (all 12 specials of the two CM runs), 6 with four; one more in the last phase.
   */
  lightning() {
    this.leftSign(ANIM.LEFT_CLAW_LIGHTNING);
    const { CombatFactory, Location, PrayerHandler, RegionManager } = Shared.core();
    const count = 4 + 2 * Math.floor(this.raiders().length / 4) + (this.isLastPhase() ? 1 : 0);
    const columns = Shared.shuffle([...Array(T.LIGHTNING_COLUMNS).keys()]).slice(0, count);
    const bolts = columns.map((column) => {
      const north = Shared.random(0, 1) === 0;
      const [x, y] = north ? T.LIGHTNING_LOW : T.LIGHTNING_HIGH;
      const tile = new Location(this.x(x) + column, this.y(y), 0);
      // Each starts on its column's end of the floor: further south through the barrier's gap, a tile short at one corner.
      return { tile: RegionManager.blocked(tile, this.map) ? new Location(tile.getX(), tile.getY() + (north ? 1 : -1), 0) : tile, north };
    });
    const strike = () => {
      if (this.raid.destroyed || bolts.length === 0) return false;
      for (const bolt of [...bolts]) {
        if (RegionManager.blocked(bolt.tile, this.map) || !this.map.inOlmChamber(bolt.tile)) {
          bolts.splice(bolts.indexOf(bolt), 1);
          continue;
        }
        Shared.graphicAt(this.viewers(), GFX.BOLT, bolt.tile);
        Shared.areaSound(this.viewers(), 3887, bolt.tile, { range: 3 });
        for (const player of this.raiders()) {
          if (!player.getLocation().equals(bolt.tile)) continue;
          Shared.bossHit(player, Shared.random(5, 13));
          player.sendMessage("<col=ff0000>You've been electrocuted to the spot!</col>");
          player.sendMessage("<col=ff3045>You've been injured and can't use protection prayers!</col>");
          for (const prayer of [PrayerHandler.PROTECT_FROM_MAGIC, PrayerHandler.PROTECT_FROM_MELEE, PrayerHandler.PROTECT_FROM_MISSILES]) {
            if (PrayerHandler.isActivated(player, prayer)) PrayerHandler.deactivatePrayer(player, prayer);
          }
          player.getCombat().getPrayerBlockTimer().start(5);
          Shared.animate(player, 3170);
          CombatFactory.freeze(player, 5, null);
        }
        bolt.tile = new Location(bolt.tile.getX(), bolt.tile.getY() + (bolt.north ? 1 : -1), 0);
      }
      return true;
    };
    // rsprox captures: a bolt takes its first two tiles at once (11 of 12 casts in the latest; an older one mostly one).
    if (strike() && strike()) Shared.repeat(this.raid, 1, strike);
  }

  /**
   * Pairs (up to six players, Strategies) swap places 8 ticks later; alone, the player goes to a
   * tile within 10 (Wiki, 2023). 5 a tile apart, at most 50 (Strategies), landing a tick after.
   */
  swap() {
    const everyone = Shared.shuffle(this.raiders());
    if (everyone.length === 0) return;
    const colours = GFX.PAIRS;
    const pairs = [];
    let count = Math.min(colours.length, Math.max(1, Math.floor(everyone.length / 2)));
    while (count-- > 0 && everyone.length) {
      const primary = everyone.shift();
      const secondary = everyone.shift() ?? null;
      let tile = null;
      if (!secondary) {
        for (let tries = 0; tries < 50 && !tile; tries++) {
          const candidate = this.randomTile(ZONE.ALL);
          if (candidate && candidate.getDistance(primary.getLocation()) <= 10) tile = candidate;
        }
        if (!tile) continue;
        primary.sendMessage("The Great Olm had no one to pair you with! The magical power will enact soon...");
      } else {
        primary.sendMessage(`You have been paired with <col=ff0000>${Shared.displayName(secondary)}</col>! The magical power will enact soon...`);
        secondary.sendMessage(`You have been paired with <col=ff0000>${Shared.displayName(primary)}</col>! The magical power will enact soon...`);
      }
      pairs.push({ primary, secondary, tile, colour: colours[pairs.length] });
    }
    if (pairs.length === 0) return;
    this.leftSign(ANIM.LEFT_CLAW_SWIRL);
    for (const delay of [0, 2, 4, 6, 8]) {
      Shared.later(this.raid, delay, () => {
        for (const pair of pairs) {
          pair.primary.performGraphic(Shared.gfx(pair.colour));
          if (pair.secondary) pair.secondary.performGraphic(Shared.gfx(pair.colour));
          else if (delay > 0) Shared.graphicAt(this.viewers(), pair.colour, pair.tile);
        }
      });
    }
    Shared.later(this.raid, SWAP_TICKS, () => {
      for (const pair of pairs) {
        const { primary, secondary } = pair;
        if (primary.getHitpoints() <= 0 || !this.inChamber(primary.getLocation())) continue;
        if (secondary && (secondary.getHitpoints() <= 0 || !this.inChamber(secondary.getLocation()))) continue;
        const destination = secondary ? secondary.getLocation().clone() : pair.tile;
        const distance = primary.getLocation().getDistance(destination);
        if (distance === 0) {
          primary.sendMessage("The teleport attack has no effect!");
          secondary?.sendMessage("The teleport attack has no effect!");
          continue;
        }
        const damage = Math.min(50, 5 * distance);
        const from = primary.getLocation().clone();
        this.perfect = false;
        Shared.areaSound(this.viewers(), 200, from, { range: 3 });
        primary.moveTo(destination);
        Shared.later(this.raid, 1, () => Shared.bossHit(primary, damage));
        if (secondary) {
          Shared.areaSound(this.viewers(), 200, destination, { range: 3 });
          secondary.moveTo(from);
          primary.performGraphic(Shared.gfx(1039));
          secondary.performGraphic(Shared.gfx(1039));
          Shared.later(this.raid, 1, () => Shared.bossHit(secondary, damage));
          primary.sendMessage(`Yourself and ${Shared.displayName(secondary)} have swapped places!`);
          secondary.sendMessage(`Yourself and ${Shared.displayName(primary)} have swapped places!`);
        } else {
          primary.sendMessage("As you had no pairing... you are taken to a random spot.");
        }
      }
    });
  }

  /** The last phase's infinity sign: the left claw heals from damage for 16 ticks. */
  protectLeftClaw() {
    const left = this.leftClaw;
    if (!left?.isRegistered() || left.__coxClench > 0 || !this.rightClaw?.isRegistered()) return;
    left.__coxClenched = true;
    left.__coxClench = 16;
    left.__coxSigned = true;
    this.leftSign(ANIM.LEFT_CLAW_INFINITY);
  }

  // ---------------------------------------------------------------- damage and the claws

  /** A fallen claw, and the left one clenched or under its infinity sign. */
  immune(npc) {
    return npc.__coxOlm === true && (npc.__coxDown === true || (npc === this.leftClaw && npc.__coxClenched === true));
  }

  /**
   * The head until the final stand, though attacks hurt it: six Vengeances against it land as 0s (234/00820 t7751, t7759,
   * t7815 and t7966, 239/930011 t3305, 239/930012 t2597). A claw as for hits.
   */
  blocksRebounds(npc) {
    return npc === this.head ? !this.finalStand() : this.immune(npc);
  }

  modifyHit(npc, hit) {
    if (!npc.__coxOlm) return;
    if (npc.__coxDown) {
      for (const part of hit.getHits()) part.setDamage(0);
      hit.updateTotalDamage();
      return;
    }
    const attacker = hit.getAttacker?.()?.isPlayer?.() ? hit.getAttacker().getAsPlayer() : null;
    // A third against some styles: already taken off the rolled hitsplats (Room.resistance).
    const factor = hit.rolledResistance ? 1 : this.resistance(npc, hit);
    if (npc === this.leftClaw && hit.getBlockedDamage() !== undefined) {
      // The infinity sign: the damage heals it.
      // rsprox 3282: a heal hitsplat on the claw for each hit under the sign.
      if (this.isLastPhase()) Shared.healSplat(npc, hit.getBlockedDamage());
      else attacker?.sendMessage("The Great Olm is currently protecting its left claw! You cannot see a way to attack it successfully.");
      return;
    }
    if (factor !== 1) {
      hit.multiplyRolls(factor);
    }
    const damage = hit.getTotalDamage();
    if (damage <= 0) return;
    if (npc === this.rightClaw) this.clawDamage.right += damage;
    if (npc !== this.leftClaw) return;
    this.clawDamage.left += damage;
    if (hit.getCombatType?.() === Shared.core().CombatType.MELEE && !npc.__coxClenched) this.clawDamage.melee += damage;
  }

  /** A third from magic on the head, magic and ranged on the left claw, ranged on the right. */
  resistance(npc, hit) {
    if (!npc.__coxOlm || npc.__coxDown || (npc === this.leftClaw && npc.__coxClenched)) return 1;
    const { CombatType } = Shared.core();
    const type = hit.getCombatType?.();
    if (npc === this.head) return type === CombatType.MAGIC ? 1 / 3 : 1;
    if (npc === this.leftClaw) return type === CombatType.MAGIC || type === CombatType.RANGED ? 1 / 3 : 1;
    if (npc === this.rightClaw) return type === CombatType.RANGED ? 1 / 3 : 1;
    return 1;
  }

  /**
   * Wiki (Mod Ash): 1/20 of its base health makes it clench. The recordings fit the melee damage summed between two
   * steps that are not autos, not one hit.
   */
  checkClench(claw, damage) {
    if (this.isLastPhase() || !this.rightClaw?.isRegistered()) return;
    const threshold = Math.floor(claw.getMaxHitpoints() / 20);
    if (damage < threshold) return;
    claw.__coxClenched = true;
    claw.__coxClench = TIMING.CLENCH;
    claw.setTakesNoDamage(true);
    for (const player of this.raiders()) player.sendMessage("The Great Olm's left claw clenches to protect itself temporarily.");
    this.animate(this.objects.leftClaw, ANIM.LEFT_CLAW_CLENCH);
    Shared.later(this.raid, TIMING.TWITCH, () => {
      if (claw.__coxClenched) this.animate(this.objects.leftClaw, ANIM.LEFT_CLAW_TWITCHING);
    });
  }

  beforeNpcDeath(npc) {
    if (!npc.__coxOlm) return false;
    if (npc === this.head) {
      if (!this.finalStand()) {
        npc.setHitpoints(1);
        return true;
      }
      return false;
    }
    // In the last phase a fallen claw comes back unless the other falls first.
    if (this.isLastPhase() && !npc.__coxDown) {
      const other = npc === this.leftClaw ? this.rightClaw : this.leftClaw;
      if (other?.isRegistered() && !other.__coxDown) {
        this.fallClaw(npc);
        return true;
      }
    }
    return false;
  }

  clawParts(left) {
    const side = T.SIDES[this.side];
    return left
      ? { key: "leftClaw", tile: side.leftClaw, shift: side.npcShift.left, npc: NPC.LEFT_CLAW, dormant: DORMANT.LEFT_CLAW, down: NPC.LEFT_CLAW_DOWN, rising: OBJECT.LEFT_RISING, risen: OBJECT.LEFT_RISEN, gone: OBJECT.LEFT_GONE, rise: ANIM.LEFT_CLAW_RISE, idle: ANIM.LEFT_CLAW_DEFAULT, fall: ANIM.LEFT_CLAW_FALL }
      : { key: "rightClaw", tile: side.rightClaw, shift: side.npcShift.right, npc: NPC.RIGHT_CLAW, dormant: DORMANT.RIGHT_CLAW, down: NPC.RIGHT_CLAW_DOWN, rising: OBJECT.RIGHT_RISING, risen: OBJECT.RIGHT_RISEN, gone: OBJECT.RIGHT_GONE, rise: ANIM.RIGHT_CLAW_RISE, idle: ANIM.RIGHT_CLAW_DEFAULT, fall: ANIM.RIGHT_CLAW_FALL };
  }

  /**
   * rsprox captures (last phase, the other claw up): the fall and its cave as ever, and at 3 ticks
   * the claw's NPC makes way for a nameless one whose headbar fills for 30 ticks, the time left.
   */
  fallClaw(npc) {
    const left = npc === this.leftClaw;
    const parts = this.clawParts(left);
    npc.__coxDown = true;
    npc.setHitpoints(1);
    npc.getCombat().reset();
    this.fallen = { npc, left, marker: null };
    this.animate(this.objects[parts.key], parts.fall);
    Shared.later(this.raid, TIMING.CLAW_CAVE, () => this.placeObject(parts.key, parts.gone, parts.tile));
    if (!left) {
      this.rightGone = true;
      this.gripDue = this.raid.ticks + TIMING.GRIP;
    }
    Shared.later(this.raid, TIMING.CLAW_DOWN, () => {
      if (this.fallen?.npc !== npc) return;
      const location = npc.getLocation().clone();
      this.removeNpc(npc);
      this.fallen.marker = this.spawnNpc(parts.down, location, { scale: false });
      this.fallen.marker?.showHeadbar(8, { fill: 0, endFill: 120, duration: 900 });
    });
    Shared.later(this.raid, TIMING.CLAW_BACK, () => this.regrowClaw(npc));
  }

  /** Not in any capture: it comes back at full health, rising as it did at the start of the phase. */
  regrowClaw(npc) {
    if (this.fallen?.npc !== npc || this.dead || this.raid.destroyed) return;
    const { left, marker } = this.fallen;
    this.fallen = null;
    this.perfect = false;
    if (marker) this.removeNpc(marker);
    this.removeNpc(npc);
    const parts = this.clawParts(left);
    const object = this.placeObject(parts.key, parts.rising, parts.tile);
    if (!left) this.rightGone = false;
    const { Location } = Shared.core();
    const claw = this.spawnPart(parts.dormant, new Location(object.getLocation().getX() + parts.shift, object.getLocation().getY(), 0));
    if (claw) claw.__coxPointsMultiplier = 0;
    if (left) this.leftClaw = claw;
    else this.rightClaw = claw;
    Shared.later(this.raid, TIMING.RISE_ANIM, () => this.animate(this.objects[parts.key], parts.rise));
    Shared.later(this.raid, TIMING.RISEN, () => {
      if (this.dead || this.raid.destroyed) return;
      if (claw?.isRegistered?.()) claw.setNpcTransformationId(parts.npc);
      this.placeObject(parts.key, parts.risen, parts.tile);
      this.animate(this.objects[parts.key], parts.idle);
    });
  }

  /** rsprox captures: the left claw takes a grip (7363, 7364 when it was clenched) and idles gripping. */
  gripLeftClaw() {
    if (!this.leftClaw?.isRegistered()) return;
    const claw = this.leftClaw;
    // The infinity sign is not a clench: the claw grips open under it (rsprox 820).
    const clenched = (claw.__coxClench > 0 && !claw.__coxSigned) || claw.__coxUnclenching;
    claw.__coxUnclenching = false;
    this.animate(this.objects.leftClaw, clenched ? ANIM.LEFT_CLAW_GRIP_CLENCHED : ANIM.LEFT_CLAW_GRIP);
    Shared.later(this.raid, 2, () => this.leftClaw?.isRegistered() && this.animate(this.objects.leftClaw, ANIM.LEFT_CLAW_DEFAULT));
  }

  onNpcDeath(npc) {
    return this.partFell(npc);
  }

  /**
   * rsprox captures: what follows a claw or the head counts from the tick its fall starts, the one after the hit, not
   * from the body going: the cave at 2, the NPC gone at 3, the head falling at 3 or 4 (`onBeat`).
   */
  partFell(npc) {
    if (npc === this.head) {
      if (!this.dead) Shared.later(this.raid, TIMING.CLAW_DOWN, () => this.removeNpc(npc));
      return this.defeated();
    }
    if (npc !== this.leftClaw && npc !== this.rightClaw) return undefined;
    Shared.later(this.raid, TIMING.CLAW_DOWN, () => this.removeNpc(npc));
    const left = npc === this.leftClaw;
    const parts = this.clawParts(left);
    this.animate(this.objects[parts.key], parts.fall);
    Shared.later(this.raid, TIMING.CLAW_CAVE, () => this.placeObject(parts.key, parts.gone, parts.tile));
    if (left) this.leftClaw = null;
    else {
      this.rightClaw = null;
      this.rightGone = true;
      if (this.leftClaw?.__coxClench > 2) {
        this.leftClaw.__coxClench = 2;
        this.leftClaw.__coxUnclenching = true;
      }
      this.gripDue = this.raid.ticks + TIMING.GRIP;
    }
    const other = left ? this.rightClaw : this.leftClaw;
    if (other?.isRegistered() && !other.__coxDown) return undefined;
    if (this.fallen) {
      // Both down together in the last phase: the final stand.
      if (this.fallen.marker) this.removeNpc(this.fallen.marker);
      this.removeNpc(this.fallen.npc);
      this.fallen = null;
      if (left) this.rightClaw = null;
      else this.leftClaw = null;
    }
    if (this.isLastPhase()) return this.beginFinalStand();
    return this.switchSides();
  }

  /**
   * The head falls, and the final stand begins, on a two-tick beat kept for the whole fight: an odd number of ticks after
   * the Olm first rose (9 captures: 18 of 18 and 8 of 8). So a wait from now runs its length or a tick more.
   */
  onBeat(ticks) {
    return (this.raid.ticks + ticks - this.roseAt) % 2 === 0 ? ticks + 1 : ticks;
  }

  /** rsprox captures: the message and the crystals 3 or 4 ticks after the second claw falls. */
  beginFinalStand() {
    if (this.head) this.head.__coxPointsMultiplier = 1;
    Shared.later(this.raid, this.onBeat(TIMING.FINAL_STAND), () => {
      if (this.dead || this.raid.destroyed) return;
      for (const player of this.raiders()) player.sendMessage("The Great Olm is giving its all. This is its final stand.");
      this.fallingCrystals$ = this.transitionCrystals(Infinity, true);
    });
  }

  /** Where the sound of the head falling and rising comes from (the cache tile before it rises). */
  headSoundTile() {
    const { Location } = Shared.core();
    const at = this.objects.head?.getLocation() ?? this.t(...T.SIDES[this.side].head);
    return new Location(at.getX() + T.SIDES[this.side].soundShift, at.getY() + 2, 0);
  }

  /** The last claw down: the head falls 3 or 4 ticks later, goes 2 after that, crystals from 6, and it rises across the chamber at 34. */
  switchSides() {
    // Each of two claws felled together finds the other gone; the fight still moves on by one phase.
    if (this.transitioning) return;
    this.transitioning = true;
    const falls = this.onBeat(TIMING.HEAD_FALL);
    Shared.later(this.raid, falls, () => {
      this.animate(this.objects.head, ANIM.HEAD_FALL);
      Shared.areaSound(this.viewers(), 3405, this.headSoundTile(), { range: 15 });
    });
    Shared.later(this.raid, falls + TIMING.HEAD_GONE, () => {
      const head = this.head;
      this.head = null;
      if (head) this.removeNpc(head);
      const side = T.SIDES[this.side];
      this.placeObject("head", OBJECT.HOLE, side.head);
      this.side = this.side === SIDE.LEFT ? SIDE.RIGHT : SIDE.LEFT;
    });
    Shared.later(this.raid, falls + TIMING.CRYSTALS, () => this.transitionCrystals(TIMING.NEXT_RISE - TIMING.CRYSTALS, false));
    Shared.later(this.raid, falls + TIMING.NEXT_RISE, () => {
      if (this.raid.destroyed) return;
      this.phase++;
      this.transitioning = false;
      this.rise();
    });
  }

  /**
   * Wiki: crystals fall around the chamber, 16-25 under, 10-16 beside, one always at a raider.
   * rsprox captures: every 2 ticks, one at a raider then one in each third of the chamber (two each
   * with four raiders; recording 820), landing 3 ticks later.
   */
  transitionCrystals(duration, finalStand) {
    const each = this.raiders().length >= 4 ? 2 : 1;
    const state = { stopped: false };
    const { Location, Projectile, RegionManager } = Shared.core();
    const centre = new Location(this.x(T.CENTRE[0]), this.y(T.CENTRE[1]), 0);
    const fall = (tile) => {
      const from = new Location(tile.getX() + Shared.randomOf([-1, 0, 1]), tile.getY() + Shared.randomOf([-1, 1]), 0);
      new Projectile(from, tile, null, SHOT.CRYSTAL, 0, 120, 250, 0, this.map).withAngle(10).withProgress(64).sendProjectile();
      Shared.graphicAt(this.viewers(), GFX.SHADOW, tile);
      Shared.later(this.raid, SHADOW_TICKS, () => {
        if (this.raid.destroyed || this.dead) return;
        Shared.graphicAt(this.viewers(), 1358, tile, { height: 20 });
        Shared.areaSound(this.viewers(), 1021, tile, { range: 4 });
        for (const player of this.raiders()) {
          const distance = player.getLocation().getDistance(tile);
          if (distance === 0) Shared.bossHit(player, Shared.random(16, 25));
          else if (distance === 1) Shared.bossHit(player, Shared.random(10, 16));
        }
      });
    };
    const inThird = (third) => {
      const floor = this.y(T.FIRE_SOUTH_Y);
      for (let tries = 0; tries < 20; tries++) {
        const tile = new Location(Shared.random(this.x(T.FIRE_WEST_X), this.x(T.FIRE_EAST_X)), floor + third * 6 + Shared.random(0, 5), 0);
        if (!RegionManager.blocked(tile, this.map)) return tile;
      }
      return null;
    };
    let ticks = 0;
    // rsprox captures: between phases the volley aimed at a raider comes first, in the final stand the thirds.
    let atRaider = !finalStand;
    const volley = () => {
      if (this.raid.destroyed || state.stopped || this.dead || ticks > duration) {
        this.stillCamera();
        return false;
      }
      ticks += 2;
      this.shakeCamera(ticks > duration);
      if (!finalStand) Shared.areaSound(this.viewers(), 3834, centre, { range: 15 });
      if (atRaider) {
        const raider = Shared.randomOf(this.raiders());
        if (raider) fall(raider.getLocation().clone());
      } else {
        for (let third = 0; third < 3; third++) {
          for (let i = 0; i < each; i++) {
            const tile = inThird(third);
            if (tile) fall(tile);
          }
        }
      }
      atRaider = !atRaider;
      return true;
    };
    if (volley()) Shared.repeat(this.raid, 2, volley);
    return state;
  }

  /**
   * Each volley of falling crystals shakes the chamber (random 2-5 on each of the first three
   * slots); the last one before the Olm rises again stills it.
   */
  shakeCamera(last) {
    this.shaken ??= new Set();
    const viewers = this.viewers();
    // Ours: a raider who has left the chamber (died, escaped) is stilled with the next volley.
    for (const player of this.shaken) {
      if (!viewers.includes(player)) this.stillPlayer(player);
    }
    for (const player of viewers) {
      for (const slot of [0, 1, 2]) CameraShake.send(player.getPacketSender(), "olm", slot, Shared.random(2, 5), 0, 0);
      this.shaken.add(player);
    }
    if (last) this.stillCamera();
  }

  /** Stills the camera of everyone the falling crystals shook. */
  stillCamera() {
    for (const player of [...(this.shaken ?? [])]) this.stillPlayer(player);
  }

  stillPlayer(player) {
    this.shaken.delete(player);
    if (player.isRegistered()) player.getPacketSender().sendCameraReset?.();
  }

  /**
   * `::coxclear` in the chamber: it dies as the other rooms' encounters do, so a scripted run can
   * reach the chest (the room has no exit crystal for the base cleanup to open).
   */
  devFinish() {
    this.defeated();
  }

  /** rsprox captures: it falls at once; at 2 the exit's crystal shatters, at 3 the raid completes, at 6 the chest and the open exit. */
  defeated() {
    if (this.dead) return;
    this.dead = true;
    if (this.fallingCrystals$) this.fallingCrystals$.stopped = true;
    this.animate(this.objects.head, ANIM.HEAD_FALL);
    this.stillCamera();
    Shared.areaSound(this.viewers(), 3405, this.headSoundTile(), { range: 15 });
    this.completeAchievements();
    const { Animation, GameObject, Location, ObjectManager } = Shared.core();
    const exit = this.map.getTemplateObjects(this.t(...T.EXIT_CRYSTAL)).find((object) => object.getId() === OBJECT.EXIT_CRYSTAL);
    Shared.later(this.raid, 2, () => {
      this.placeObject("head", OBJECT.HOLE, T.SIDES[this.side].head);
      for (const player of this.raid.players) {
        player.sendMessage("As the Great Olm collapses, the crystal blocking your exit has been shattered.");
        if (exit) player.getPacketSender().sendObjectAnimation(exit, new Animation(7506));
      }
      if (!exit) return;
      const at = exit.getLocation();
      Shared.areaSound(this.viewers(), 1021, at);
      Shared.areaSound(this.viewers(), 3821, at, { delay: 5 });
      Shared.graphicAt(this.viewers(), 1337, new Location(at.getX() + 1, at.getY() + 2, 0), { delay: 5 });
    });
    Shared.later(this.raid, 3, () => {
      this.raid.complete?.();
    });
    Shared.later(this.raid, 6, () => {
      const chest = this.map.getTemplateObjects(this.t(...T.CHEST)).find((object) => object.getId() === OBJECT.CHEST_CRYSTAL);
      if (chest) Shared.replaceObject(this.map, chest, OBJECT.CHEST);
      if (!exit) return;
      const at = exit.getLocation();
      ObjectManager.deregister(exit, true);
      for (let dx = 0; dx < 2; dx++) {
        for (let dy = 0; dy < 2; dy++) ObjectManager.register(new GameObject(OBJECT.EXIT_OPEN, new Location(at.getX() + dx, at.getY() + dy, at.getZ()), 10, 0, this.map), true);
      }
    });
  }

  /** The Combat Achievements its death decides; a solo or trio raid is by its raiders, not its scale. */
  completeAchievements() {
    const { players, teamSize: scale } = this.raid;
    if (this.perfect && scale === 1) Achievements.complete([...players], "Perfect Olm (Solo)");
    if (this.perfect && scale === 3) Achievements.complete([...players], "Perfect Olm (Trio)");
    if (this.noLastPhaseSpecials && scale === 1) Achievements.complete([...players], "A Not So Special Lizard");
  }
}

Raid.registerRoom("OLM", OlmRoom);

function olmRoomOf(player) {
  const room = Raid.raidOf(player)?.olmRoom;
  return room && room.map?.inOlmChamber(player.getLocation()) ? room : null;
}

function useBarrier(event) {
  const room = olmRoomOf(event.player);
  if (!room) return false;
  room.passBarrier(event.player, event.object, event.option === "Pass");
  return true;
}

/**
 * The Olm's room when this NPC is a burning flame, null when it is no flame. False when there is
 * nothing to do: the player is out of the chamber, or the flame is out and its NPC still there
 * (rsprox 227/910534 ticks 5777-5778: eight clicks, one message and no step).
 */
function fireRoomOf(npc, player) {
  const room = npc?.__coxRoom;
  if (!(room instanceof OlmRoom) || !npc.__coxFireWall) return null;
  if (npc.__coxFireOut) return false;
  if (room.inChamber(player.getLocation())) return room;
  player.sendMessage("You can't reach that.");
  return false;
}

/**
 * The Fire's own op1, Douse (cache; how all 8 captured douses are done). Hooked by option, as its
 * cache name has a colour; other NPCs' Douse falls through.
 */
function douseFire(event) {
  const room = fireRoomOf(event.npc, event.player);
  if (room === null) return false;
  if (room) room.douse(event.player, event.npc);
  return true;
}

/** Wiki: vessels of water douse too, here by using them on the flame as well as by its option. */
function vesselOnFire(event) {
  if (event.itemId !== WATER_GOURD && !WATERING_CANS.includes(event.itemId)) return;
  const room = fireRoomOf(event.target, event.player);
  if (room === null) return;
  event.handled = true;
  if (room) room.douse(event.player, event.target, event.itemId);
}

/** Wiki: water and ice spells douse, so one aimed straight at the flame does too, as a normal cast. */
function spellOnFire(event) {
  const room = fireRoomOf(event.npc, event.player);
  if (room === null) return;
  event.handled = true;
  if (!room) return;
  const { CombatSpells } = Shared.core();
  if (!DOUSING_SPELLS.some((name) => CombatSpells.getCombatSpellByName(name) === event.spell)) {
    event.player.sendMessage("Only water, ice spells or humidify can douse this flame!");
    return;
  }
  if (!event.consumeRunes()) return;
  Shared.areaSound(room.viewers(), 1876, event.npc.getLocation(), { delay: 60 });
  room.extinguish(event.player, event.npc);
}

/** Wiki (2019): the flames can be reached from a distance. */
function reachFire(event) {
  if (event.npc?.__coxFireWall && event.clickType === DOUSE_OP) event.range = DOUSE_REACH;
}

/** Its head and right claw are out of melee reach; nothing is reached from outside the chamber. */
function outOfReach(event) {
  const target = event.target;
  const room = target?.__coxRoom;
  if (!(room instanceof OlmRoom) || !event.attacker?.isPlayer?.()) return;
  const player = event.attacker.getAsPlayer();
  const { CombatType } = Shared.core();
  const melee = event.method?.type?.() === CombatType.MELEE;
  if (!room.inChamber(player.getLocation()) || (melee && (target === room.head || target === room.rightClaw))) {
    event.allow = false;
    player.sendMessage("I can't reach that!");
  }
}

/** The Great Olm's lightning: a protection prayer tried while its block holds is told this. */
const PRAYER_BLOCKED_MESSAGE = "You've been injured and can't use that prayer!";

/**
 * Lightning's prayer block (Engine callback name: prayer disabled): only inside the Olm's
 * chamber, and only while the block its lightning set is running. Other content's blocks keep
 * the engine's message.
 */
function prayerDisabled(event) {
  const { player, prayer } = event;
  const room = Raid.raidOf(player)?.olmRoom;
  if (!room || !room.inChamber(player.getLocation())) return;
  const { PrayerData } = Shared.core();
  if (![PrayerData.PROTECT_FROM_MAGIC, PrayerData.PROTECT_FROM_MISSILES, PrayerData.PROTECT_FROM_MELEE].includes(prayer)) return;
  if (player.getCombat?.().getPrayerBlockTimer?.().finished?.() !== false) return;
  event.disabled = true;
  event.message = PRAYER_BLOCKED_MESSAGE;
}

function olmCombat(api) {
  const { CombatMethod, CombatType } = api.core;
  return class OlmPartCombat extends CombatMethod {
    type() {
      return CombatType.MAGIC;
    }

    canAttack() {
      return false;
    }

    hits() {
      return [];
    }
  };
}

module.exports = function registerCoxOlm(api) {
  Shared.bind(api);
  Shared.onObjectIds(api, [OBJECT.BARRIER], useBarrier);
  api.onAnyNpcInteraction({ Douse: douseFire });
  api.onNpcRoute(reachFire);
  api.onNpcDeathAnimation((event) => {
    const room = event.npc.__coxRoom;
    if (room instanceof OlmRoom && event.npc.__coxOlm) room.partFell(event.npc);
  });
  api.onItemOnNpc(vesselOnFire);
  api.onSpellOnNpc(spellOnFire);
  Raid.onRaidArea("canAttack", outOfReach);
  api.onPrayerDisabled(prayerDisabled);
  api.registerNpcCombatMethodProvider([NPC.HEAD, NPC.LEFT_CLAW, NPC.RIGHT_CLAW, NPC.FIRE], olmCombat(api));
};

Object.assign(module.exports, { OlmRoom, SEQUENCE, LAST_SEQUENCE, DORMANT, PRAYER_BLOCKED_MESSAGE, prayerDisabled, NPC, OBJECT, SIDE_TILES: T, SHOT, GFX, WALL_TICKS, SHADOW_TICKS, SIPHON_TICKS, SWAP_TICKS, SPHERE_END, BOMB_FUSE });
