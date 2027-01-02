"use strict";

/**
 * A raid in progress: the party, its private copy of the tombs, the room the party is in,
 * team deaths, the HUD and points. Rooms are classes registered by the room units; the raid
 * builds one when the party enters it and tears it down when the party moves on.
 */

const { randomUUID } = require("node:crypto");
const Shared = require("./Shared.TombsOfAmascut");
const { comingIn } = require("../../world/Landing");
const Parties = require("./Parties.TombsOfAmascut");
const { difficultyOf, buffDefence } = require("../RaidDifficulty");
const CombatAchievements = require("./CombatAchievements.TombsOfAmascut");
const Retrieval = require("./Retrieval.TombsOfAmascut");

const { ROOMS, VARBIT, SCRIPT, INTERFACE } = Shared;

const ATTR_RAID = "toa:raid";

/** Room key -> Room subclass, filled in by the room units. */
const roomTypes = new Map();
const raids = new Set();
/** Username -> the raid they logged out of, for rejoining it. */
const absentees = new Map();
let AreaClass = null;

/**
 * How far a raid sends its NPCs: the world's 15 does not reach across a room (Zebak's body arrives
 * at 41 tiles and its tail at 50, a Scabaras scarab is sent walking at 31-35, and live's own rows
 * run out to 50-54). The value is the Inferno's and the Fight Caves' 64 - the precedent every arena
 * in this codebase follows - not a ToA measurement: live was measured at 22-50, so 64 is headroom
 * for the rooms wider than any single capture reached (the Wardens' room is 152 tiles across), and
 * still far under MAX_NPC_VIEW_DISTANCE (127). Every NPC it covers is inside the party's
 * PrivateArea, so nothing outside the party's copy of the tombs is ever in range.
 */
const ARENA_NPC_VIEW_DISTANCE = 64;

/**
 * Region 14162 (55 << 8 | 82) is the Path of Scabaras room; live's instance gives it the scene base
 * its region has minus 16 tiles, and the RuneLite solver's puzzle points depend on it.
 */
const SCABARAS_SCENE_REGION = 14162;
const SCABARAS_SCENE_BASE = { x: 55 * 64 - 16, y: 82 * 64 - 16 };

const STAGE = { IDLE: "idle", STARTED: "started", COMPLETED: "completed" };

/** Item ids that only exist inside the tombs and are taken away on leaving; units add theirs. */
const raidItems = new Set();

function registerRaidItems(...ids) {
  for (const id of ids.flat()) {
    if (Number.isInteger(id) && id > 0) raidItems.add(id);
  }
}

function isRaidItem(id) {
  return raidItems.has(id);
}

// Raid-scoped rules and per-tick work from the unit files. The raid's area runs them, so
// nobody outside a raid pays for them. canAttack/canTeleport handlers take the old hook event
// ({ attacker, target, allow } / { player, allow }) and the first to set `allow` decides.
const areaHandlers = { canAttack: [], canTeleport: [], process: [], leave: [] };

function onRaidArea(kind, handler) {
  areaHandlers[kind].push(handler);
}

function firstVerdict(handlers, event) {
  for (const handler of handlers) {
    handler(event);
    if (event.allow !== null) return event.allow;
  }
  return null;
}

function registerRoom(key, RoomClass) {
  roomTypes.set(key, RoomClass);
}

function raidOf(player) {
  const raid = player?.getAttribute?.(ATTR_RAID);
  return raid && raids.has(raid) ? raid : null;
}

function roomOf(player) {
  const raid = raidOf(player);
  return raid ? raid.roomFor(player) : null;
}

function areaClass() {
  if (AreaClass) return AreaClass;
  const { PrivateArea, Boundary } = Shared.core();
  const { TOMBS_REGION, TOMBS_PLANES } = Shared;
  AreaClass = class TombsOfAmascutArea extends PrivateArea {
    /** Whatever opened it (a chat option runs as no plugin): Deadman knows a raid by it. */
    pluginName = "TombsOfAmascut";

    constructor(raid) {
      super(TOMBS_PLANES.map((z) =>
        new Boundary(TOMBS_REGION.minX, TOMBS_REGION.maxX, TOMBS_REGION.minY, TOMBS_REGION.maxY, z)));
      this.raid = raid;
    }

    getName() {
      return "Tombs of Amascut";
    }

    allowSummonPet() {
      return false;
    }

    /**
     * The raid's music, which live plays room by room: the room the player is in decides, and a room
     * with no track of its own leaves null, so the area's own ambience (`toa_ambience` on the map's
     * music areas) plays as it does today. CoX, the Colosseum, the Grotesque Guardians and the Doom
     * of Mokhaiotl override it the same way; `PlayerSession` asks the area once a tick.
     *
     * Live: a boss's track takes over the tick after its challenge starts (Ba-Ba 314 -> 315, Kephri
     * 706 -> 707, Zebak 1309 -> 1311, Akkha 1830 -> 1832) and the Wardens are silent until theirs
     * (2343 rebuild, 2345 silence, 2358 start, 2361 track). What a room must implement is
     * `Room.getMusicTrack`.
     */
    getMusicTrack(player) {
      return this.raid.roomFor(player)?.getMusicTrack?.(player) ?? null;
    }

    /**
     * The Path of Scabaras room keeps a fixed scene, as live's instance gives it: scene base = the
     * region's base minus 16 tiles, so the room's tiles sit at scene 16-79 and the RuneLite Tombs of
     * Amascut plugin's hardcoded puzzle points - (36,44), (36,56), (53,44), (53,56) - land on the
     * lights-out and addition starts (live: rebuilt at tick 590 with the instance's own centre,
     * zone (1316,252), scene base (10480,1968)). Without it tsps centres the scene on the player,
     * so those points hold nothing and no solution is drawn.
     *
     * Deliberately this one room: no other room is named by a plugin constant, and live's offsets per
     * room are not one formula (Het 0,16; Zebak 24,16; Akkha 0,24; Scabaras 16,16 against the scene).
     * Everything else in the raid returns null and keeps the player-centred base exactly.
     */
    pinnedSceneBase(x, y) {
      const region = ((x >> 6) << 8) | (y >> 6);
      return region === SCABARAS_SCENE_REGION ? SCABARAS_SCENE_BASE : null;
    }

    postEnter(mobile) {
      super.postEnter(mobile);
      if (mobile.isPlayer?.()) {
        const player = mobile.getAsPlayer();
        // Live sends an arena's NPCs far past the world's 15 tiles: Zebak's body arrives at 41 and
        // its tail at 50, a Scabaras scarab is sent at 31-35, and the Wardens' room is 152 wide.
        // Fight Caves, the Inferno, the Colosseum and Yama widen it the same way.
        player.setNpcViewDistance?.(ARENA_NPC_VIEW_DISTANCE);
        this.raid.onAreaEnter(player);
      }
    }

    postLeave(mobile, logout) {
      if (mobile.isPlayer?.()) {
        const player = mobile.getAsPlayer();
        player.setNpcViewDistance?.(null);
        this.raid.onAreaLeave(player, logout);
        for (const handler of areaHandlers.leave) handler({ player, logout });
      }
      super.postLeave(mobile, logout);
    }

    process(mobile) {
      this.raid.processOnce();
      if (mobile.isPlayer?.()) {
        const player = mobile.getAsPlayer();
        this.raid.processPlayer(player);
        for (const handler of areaHandlers.process) handler({ player });
      }
    }

    canAttack(attacker, target, method) {
      return firstVerdict(areaHandlers.canAttack, { attacker, target, method, allow: null });
    }

    canTeleport(player, wildernessLevelLimit, destination) {
      return firstVerdict(areaHandlers.canTeleport, { player, wildernessLevelLimit, destination, allow: null });
    }
  };
  return AreaClass;
}

class Member {
  constructor() {
    this.roomKey = null;
    /** In the fade from the lobby: `roomKey` is the room they are on their way to. */
    this.arriving = false;
    this.deaths = 0;
    // Wiki: everyone starts on 5,000 reward points, taken off again for the loot.
    this.points = START_POINTS;
    /** Points earned in the current room, added to `points` when it's completed. */
    this.roomPoints = 0;
    this.damageDone = 0;
    this.damageTaken = 0;
    /**
     * The same two, counted from the current challenge's start: live's TOA_DAMAGE_*_CURRENT restart
     * at 0 on every challenge start and climb from there (Ba-Ba at 314: 0 -> 56 -> 58 -> 98 while the
     * total goes 815 -> 871 -> 873 -> 913).
     */
    this.roomDamageDone = 0;
    this.roomDamageTaken = 0;
    this.ghost = false;
    this.canClaimSupplies = false;
    this.supplies = [];
    this.hud = new Map();
    /** Room points at each completed room, for The Leech. */
    this.roomScores = [];
    /** Combat achievements only this player can no longer get, and those they earned this raid. */
    this.failedTasks = new Set();
    this.earnedTasks = new Set();
    /** What the raid summary's titles need (Raid.tally). */
    this.tallies = {};
  }
}

/** Shared room behaviour: stage, the challenge floor, barriers, teleport crystals, cleanup. */
class Room {
  constructor(raid, def) {
    this.raid = raid;
    this.def = def;
    this.stage = STAGE.IDLE;
    this.npcs = new Set();
    this.objects = new Map();
    this.taskKey = {};
    this.startCycle = 0;
    this.teamSize = raid.original.size;
    this.failed = false;
    this.destroyed = false;
    /** Who has died in this room: "without dying yourself". */
    this.diedHere = new Set();
  }

  get area() {
    return this.raid.area;
  }

  get settings() {
    return this.raid.settings;
  }

  get key() {
    return this.def.key;
  }

  isStarted() {
    return this.stage === STAGE.STARTED;
  }

  isCompleted() {
    return this.stage === STAGE.COMPLETED;
  }

  /** Called once after construction: spawn the room's NPCs and objects. */
  build() {}

  onStart() {}

  onComplete() {}

  onReset() {}

  /** Called every tick while anyone is in the raid. */
  tick() {}

  /** Called every tick per player in this room. */
  tickPlayer(_player) {}

  /** Called when a player steps from one tile onto `to` while in this room. */
  onStep(_player, _from, _to) {}

  /** Called as a player leaves the raid from this room (a crystal, a teleport, a logout): undo what the room holds on them. */
  onPlayerLeave(_player) {}

  /** A member who can do no more in this room for now: dead, or logged out without an escape crystal. */
  onPlayerOut(_player) {}

  /**
   * The music this room plays, asked through the raid area's `getMusicTrack` once a tick: a track id
   * from the cache, or null to leave the area's own ambience (`toa_ambience`) playing. A room with a
   * track of its own overrides this, and returns null until its challenge has started - live starts a
   * boss's track the tick after the start (`Shared.cycle() > this.startCycle`), so Ba-Ba's begins at
   * 315 for a start at 314 - and null again afterwards if live goes back to the ambience. The
   * Wardens' room returns `Music.SILENCE_TRACK` while it is idle instead, as live is silent there.
   */
  getMusicTrack() {
    return null;
  }

  /** Shows the boss health bar (the BossHud plugin) to everyone in the room. */
  openBossHud(npc) {
    this.closeBossHud();
    this.hudNpc = npc;
    this.hudPlayers = new Set();
    this.updateBossHud();
  }

  /**
   * What the boss HUD shows this player: an NPC, its health and its maximum. A room that colours
   * the bar adds `colours: [back, sliding, remaining]` (15-bit RGB) here - `BossHud` takes them on
   * both `boss-hud:show` and `boss-hud:update` and redraws only when they change - and calls
   * `updateBossHud()` on the tick the colours change (Kephri's teal shield, 132/623/853, going back
   * to 25600/576/800 with the enrage form).
   */
  hudValues(player) {
    const npc = this.hudNpc;
    return { player, npcId: npc.getId(), current: Math.max(0, npc.getHitpoints()), maximum: npc.getMaxHitpoints() };
  }

  closeBossHud() {
    if (!this.hudNpc) return;
    this.hudNpc = null;
    for (const player of this.hudPlayers) Shared.api().emitCustomEvent("boss-hud:hide", { player });
    this.hudPlayers.clear();
  }

  /** Keeps the health bar in step with the boss (BossHud sends only what changed), shown to anyone who came in since. */
  updateBossHud() {
    if (!this.hudNpc) return;
    for (const player of this.roomPlayers()) {
      const shown = this.hudPlayers.has(player);
      if (!shown) this.hudPlayers.add(player);
      Shared.api().emitCustomEvent(shown ? "boss-hud:update" : "boss-hud:show", this.hudValues(player));
    }
  }

  /** Points per damage on an NPC in this room. */
  pointsPerDamage(npc) {
    return npc.__toaPoints ?? 1;
  }

  /** Players in the party who are standing in this room's challenge area and alive. */
  challengePlayers(filter = () => true) {
    return this.raid.players.filter((player) =>
      this.raid.roomFor(player) === this && player.getHitpoints() > 0 && !this.raid.member(player).ghost
      && this.inChallenge(player) && filter(player));
  }

  /** Every party member currently in this room. */
  roomPlayers() {
    return this.raid.players.filter((player) => this.raid.roomFor(player) === this);
  }

  /** Those in this room who haven't died in it, for tasks "without dying yourself". */
  deathlessPlayers() {
    return this.roomPlayers().filter((player) => !this.diedHere.has(player));
  }

  inChallenge(entity) {
    const bounds = this.def.bounds;
    if (!bounds) return false;
    const location = entity.getLocation();
    if (!Shared.inBox(location, bounds)) return false;
    return !(this.def.excluded ?? []).some((box) => Shared.inBox(location, { ...box, z: bounds.z }));
  }

  later(ticks, action) {
    return Shared.later(this.taskKey, ticks, () => {
      if (!this.destroyed) action();
    });
  }

  repeat(ticks, action) {
    return Shared.repeat(this.taskKey, ticks, () => !this.destroyed && action() !== false);
  }

  cancelTasks() {
    Shared.core().TaskManager.cancelTasks(this.taskKey);
    this.taskKey = {};
  }

  /**
   * Spawns an NPC into the raid, scaled for raid level, party size and (for path bosses) the
   * path level. `points` is the points-per-damage multiplier. `inert` is for things players
   * strike that never fight back (eggs, jugs, siphons, seals, obelisks): they don't retaliate,
   * so they don't turn to face whoever hits them.
   */
  spawn(id, tile, options = {}) {
    const raid = this.raid;
    const npc = Shared.api().spawnNpc({
      id,
      x: tile.x,
      y: tile.y,
      z: tile.z ?? this.def.spawn.z ?? 0,
      face: options.face,
      wanderRadius: 0,
    });
    if (!npc) return null;
    npc.__skipDefaultRespawn = true;
    // Nothing in the raid heals by itself: an NPC's out-of-combat regeneration (10% a tick after
    // 20 seconds without attacking) healed Ba-Ba through her boulder phase, played over the MCP.
    npc.setFlag("combat:no-regen");
    // Nor gives up on its target for being far from its spawn tile: Akkha, moved about by his own
    // specials, dropped his and stood idle for good (Normal and Expert, played over the MCP).
    npc.setFlag("combat:no-retreat");
    npc.__toaRoom = this;
    npc.__toaPoints = options.points ?? 1;
    if (options.inert) npc.setFlag("combat:no-retaliate");
    raid.area.add(npc);
    this.npcs.add(npc);
    if (options.scale !== false) raid.scale(npc, options.pathLevel ?? this.pathLevel());
    if (options.scaleDefence === false) npc.setDefenceRollFactor(1);
    return npc;
  }

  despawn(npc) {
    if (!npc) return;
    this.npcs.delete(npc);
    this.raid.area.detach(npc);
    Shared.api().removeNpc(npc);
  }

  pathLevel() {
    const path = Shared.PATH_BY_KEY[this.def.path];
    return path ? this.raid.pathLevels[path.index] : 0;
  }

  damageFactor() {
    return this.raid.damageFactor(this.pathLevel());
  }

  /**
   * The same with the path level's part on top of the cap instead of under it: the fire and the other elements in Akkha's
   * room, Ba-Ba's boulders and her rock in a party. On live Kephri's fireball and Zebak's volley stay under the one cap
   * (docs/tombs-of-amascut.md, "The cap on damage").
   */
  damageFactorPastCap() {
    return this.raid.damageFactor(0) + (pathFactor(this.pathLevel()) - 1);
  }

  /** The 1e-9 is for products that are whole but come out a hair below: 20 at raid level 305, path level 2, is 47, not 46.999... */
  maxHit(base) {
    return Math.floor(base * this.damageFactor() + 1e-9);
  }

  /** What a protection prayer lets through (0-1) of an attack in its style: `through` of it, and 10% more under Quiet Prayers. */
  throughPrayer(through = 0) {
    return Math.min(1, through + (this.settings.isActive("QUIET_PRAYERS") ? 0.1 : 0));
  }

  /**
   * A boss attack in one style: accuracy rolls as normal and damage is capped at `maxHit`
   * (scaled for raid and path level). The matching protection prayer lets through
   * `prayerMultiplier` of it (none by default), plus 10% under Quiet Prayers;
   * `prayable: false` ignores prayer altogether.
   */
  styledHit(npc, target, method, style, baseMaxHit, delay, { prayable = true, scale = true, prayerMultiplier = 0 } = {}) {
    const { PendingHit, CombatFactory } = Shared.core();
    const hit = new PendingHit(npc, target, method, delay);
    CombatFactory.applyStyleDamage(hit, scale ? this.maxHit(baseMaxHit) : baseMaxHit, { bypassProtectionPrayer: true });
    if (prayable && target.isPlayer?.() && Shared.isProtected(target, style)) {
      hit.multiplyRolls(this.throughPrayer(prayerMultiplier));
    }
    return hit;
  }

  /** Queues a styled hit on any player, for attacks that hit more than the NPC's target. */
  strike(npc, player, method, style, baseMaxHit, delay, options) {
    const hit = this.styledHit(npc, player, method ?? styleMethod(style), style, baseMaxHit, delay, options);
    player.getCombat().getHitQueue().addPendingHit(hit, Shared.cycle() + Math.max(0, delay));
    return hit;
  }

  /** Unblockable damage on a player, scaled for raid and path level (rockfalls, bombs). */
  hurt(player, baseDamage, { scale = true } = {}) {
    Shared.damage(player, scale ? this.maxHit(baseDamage) : baseDamage);
  }

  objectKey(location, type) {
    return `${location.getX()},${location.getY()},${location.getZ()},${type}`;
  }

  /** The object currently at a tile for this party: our replacement, or the map's own. */
  objectAt(tile, type) {
    const { MapObjects } = Shared.core();
    const location = Shared.loc(tile, tile.z ?? this.def.spawn.z);
    return this.objects.get(this.objectKey(location, type))?.current
      ?? MapObjects.getType(location, type, null);
  }

  /**
   * Places (or with id -1 clears) an object of a shape at a tile, for this party only. A tile with
   * a map object keeps that object's clipping until it is cleared: the registered locs are the
   * party's own, and the map's loc outside the area still clips every tile it covers, so replacing
   * a solid loc with a non-blocking one has to take the map's copy away too (`ObjectManager.
   * register` only replaces the area's own). Apmeken's exit barrier was invisible and still
   * blocked all three tiles for that reason (the tiles can be walked once this clears them).
   */
  setObject(id, tile, type = 10, face = 0) {
    const { GameObject, ObjectManager, MapObjects } = Shared.core();
    const location = Shared.loc(tile, tile.z ?? this.def.spawn.z);
    const key = this.objectKey(location, type);
    let entry = this.objects.get(key);
    if (!entry) {
      const base = MapObjects.getType(location, type, null);
      entry = { base: base ? { id: base.getId(), face: base.getFace() } : null, current: null };
      this.objects.set(key, entry);
    }
    if (entry.current) {
      ObjectManager.deregister(entry.current, id === -1 && !entry.base);
      this.area.detach(entry.current);
      entry.current = null;
    }
    const object = id === -1 ? null : new GameObject(id, location, type, face, this.area);
    if (entry.base) {
      // The map's own loc goes away under the replacement, and comes back with id -1.
      const hidden = new GameObject(entry.base.id, location, type, entry.base.face, this.area);
      ObjectManager.deregister(hidden, true);
      this.area.detach(hidden);
    }
    if (!object) return null;
    ObjectManager.register(object, true);
    entry.current = object;
    return object;
  }

  /** Swaps a map object for another id of the same shape, keeping its rotation. */
  replaceObject(tile, type, idChange) {
    const current = this.objectAt(tile, type);
    if (!current) return null;
    const id = typeof idChange === "function" ? idChange(current.getId()) : current.getId() + idChange;
    return this.setObject(id, tile, type, current.getFace());
  }

  resetObjects() {
    for (const [key, entry] of this.objects) {
      const [x, y, z, type] = key.split(",").map(Number);
      if (entry.base) this.setObject(entry.base.id, { x, y, z }, type, entry.base.face);
      else this.setObject(-1, { x, y, z }, type);
    }
  }

  /**
   * `keepExits` leaves its opened barriers as they are and Osmumten where he stands, for those still
   * inside: putting the map's barriers back shut the second player of a party in Crondis's room, and
   * without Osmumten a beaten boss's room has no way to the Nexus (both played over the MCP).
   */
  destroy({ keepExits = false } = {}) {
    if (this.destroyed) return;
    this.closeBossHud();
    this.cancelTasks();
    for (const npc of [...this.npcs]) {
      if (!keepExits || npc !== this.osmumten) this.despawn(npc);
    }
    if (!keepExits) this.resetObjects();
    this.objects.clear();
    this.destroyed = true;
  }

  // ---------------------------------------------------------------- stage

  start() {
    this.stage = STAGE.STARTED;
    this.startCycle = Shared.cycle();
    this.teamSize = this.raid.original.size;
    this.raid.startChallengeState();
    this.onStart();
  }

  /** NR/OSRS: completing a room revives the dead, resets the camera and reports the times. */
  complete() {
    if (this.isCompleted()) return;
    this.stage = STAGE.COMPLETED;
    const raid = this.raid;
    const duration = Shared.cycle() - this.startCycle;
    raid.results.push({ key: this.key, ticks: duration });
    const total = raid.results.reduce((sum, result) => sum + result.ticks, 0);
    const name = this.challengeName();
    const isEnd = this.key === "WARDENS_P3";
    if (isEnd) raid.setCompletion();
    raid.completeRoomPoints(this);
    if (isEnd) raid.sendContributions();
    for (const player of this.roomPlayers()) {
      raid.revive(player);
      // Every boss kill, the Wardens' too, and no puzzle: before the kill's points and messages.
      if (this.def.boss && player.isFinishingDeath?.() !== true) restoreAfterBoss(player);
      if (this.def.puzzle) Shared.jingle(player, Shared.JINGLE.PUZZLE_DONE);
      if (!this.inChallenge(player) && this.def.challenge) player.moveTo(Shared.loc(this.def.challenge));
      if (!isEnd) {
        player.sendMessage(`Challenge complete: ${name}. Duration: <col=ef1020>${Shared.formatTicks(duration)}</col>. Total: <col=ef1020>${Shared.formatTicks(total)}</col>`);
      } else {
        raid.sendCompletionMessages(player, name, duration, total);
      }
    }
    this.cancelTasks();
    this.closeBossHud();
    this.onComplete();
    if (isEnd) {
      Shared.api().emitCustomEvent("toa:raid-won", { raid });
      for (const player of raid.players) player.getPacketSender().sendVarbit(VARBIT.HUD_HIDE_PLAYERS, 1);
    }
    if (this.def.osmumten) this.spawnOsmumten();
    // The path's rumbling comes before the drop, as live sends it (rev 243 capture, tick 573:
    // "Challenge complete", the two rumblings, then the banana, then "Untradeable drop").
    if (this.def.boss && this.def.path) raid.completePath(this.def.path);
    this.dropBossLoot();
  }

  /** A player back in this room after logging out: whatever the room shows them, again. */
  onPlayerRejoin(player) {
    this.onPlayerArrive?.(player);
  }

  reset() {
    this.stage = STAGE.IDLE;
    this.cancelTasks();
    this.closeBossHud();
    this.onReset();
  }

  challengeName() {
    if (this.def.puzzle) return `Path of ${Shared.PATH_BY_KEY[this.def.path].name}`;
    return this.def.boss ?? this.def.name;
  }

  /** The boss NPC whose damage decides who gets its trophy; boss rooms override this. */
  lootSource() {
    return null;
  }

  /**
   * Wiki: each boss drops its capture book for everyone who doesn't have one (in their bank,
   * inventory or as read), and the path bosses a trophy for whoever dealt them the most damage.
   * They land on the boss's own body (or BOSS_DROPS' tile), visible only to their owner, and stay
   * far longer than an ordinary drop: live's are added with despawn=18000 where a monster's is 200-300.
   */
  dropBossLoot() {
    const drops = BOSS_DROPS[this.key];
    if (!drops) return;
    const { ItemOnGroundManager, Item } = Shared.core();
    const tile = this.dropTile(drops.tile);
    if (!tile) return;
    const players = this.roomPlayers();
    // Live's drop never turns public (obj_add_specific's neverturnpublic): it stays the recipient's.
    const drop = (player, id) => {
      ItemOnGroundManager.registerLocation(player, new Item(id, 1), tile, this.raid.area,
        { goesGlobal: false, despawnDelay: BOSS_DROP_DESPAWN_TICKS });
      announceDrop(player, id, drops.tracker);
    };
    for (const player of players) {
      if (!ownsBook(player, drops.book, drops.bookVarbit)) drop(player, drops.book);
    }
    const damage = this.lootSource()?.__toaDamageBy;
    if (!drops.trophy || !damage) return;
    let hero = null;
    for (const [player, dealt] of damage) {
      if (players.includes(player) && (!hero || dealt > damage.get(hero))) hero = player;
    }
    if (hero) drop(hero, drops.trophy);
  }

  /** The room's own drop tile, or the first walkable tile beside Osmumten. */
  dropTile(fixed) {
    if (fixed) return Shared.loc(fixed);
    const centre = this.def.osmumten;
    if (!centre) return null;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const tile = Shared.loc({ x: centre.x + dx, y: centre.y + dy, z: centre.z });
      if (Shared.floorFree(this.area, tile)) return tile;
    }
    return Shared.loc(centre);
  }

  spawnOsmumten() {
    const { NpcIdentifiers } = Shared.core();
    for (const player of this.roomPlayers()) Shared.jingle(player, Shared.JINGLE.OSMUMTEN);
    this.osmumten = this.spawn(NpcIdentifiers.OSMUMTEN, this.def.osmumten, { scale: false, face: this.def.osmumten.face });
    this.osmumten?.performAnimation(new (Shared.core().Animation)(OSMUMTEN_SPAWN_ANIMATION));
    this.osmumten?.getMovementQueue().setBlockMovement(true);
  }

  // ---------------------------------------------------------------- barriers

  /** The barrier into a room's challenge floor: begins the challenge and lets players through. */
  passBarrier(player, object, quick) {
    if (this.raid.member(player).ghost) {
      Shared.statement(player, "A mysterious force prevents you from doing that.");
      return;
    }
    if (this.isCompleted()) {
      walkThrough(player, object);
      return;
    }
    const inside = this.inChallenge(player);
    if (inside && this.isStarted()) {
      Shared.statement(player, "You can't leave until the challenge is over.");
      return;
    }
    if (inside) {
      walkThrough(player, object);
      return;
    }
    const enter = () => {
      if (!this.raid.stillIn(player, this)) return;
      if (this.stage === STAGE.IDLE) {
        this.start();
        for (const member of this.raid.players) member.sendMessage(`Challenge started: ${this.challengeName()}.`);
      }
      walkThrough(player, object);
    };
    if (this.isStarted()) {
      enter();
    } else if (this.raid.hasStragglers()) {
      this.raid.abandonPrompt(player, "Begin the challenge", enter);
    } else if (!quick) {
      Shared.confirm(player, "Begin the challenge?", enter);
    } else {
      enter();
    }
  }

  /** The boss rooms' teleport crystal: straight onto the arena floor, starting the fight. */
  useTeleportCrystal(player, quick) {
    if (this.raid.member(player).ghost) {
      Shared.statement(player, "A mysterious force prevents you from doing that.");
      return;
    }
    const enter = () => {
      if (!this.raid.stillIn(player, this)) return;
      if (!this.def.wardens && this.stage === STAGE.IDLE) {
        this.start();
        for (const member of this.raid.players) member.sendMessage(`Challenge started: ${this.challengeName()}.`);
      }
      Shared.sound(player, Shared.SOUND.TELEPORT);
      player.performGraphic(new (Shared.core().Graphic)(Shared.GRAPHIC.TELEPORT));
      player.moveTo(Shared.loc(this.def.challenge));
      player.setRunEnergy(100);
      player.getPacketSender().sendRunEnergy?.();
    };
    if (!this.def.wardens && this.stage === STAGE.IDLE) {
      if (this.raid.hasStragglers()) this.raid.abandonPrompt(player, "Begin the challenge", enter);
      else if (!quick) Shared.confirm(player, "Begin the challenge?", enter);
      else enter();
    } else {
      enter();
    }
  }
}

const OSMUMTEN_SPAWN_ANIMATION = 9795;

/**
 * Crosses a barrier two tiles to the far side, as a walk.
 *
 * Live sends the crossing as movement, not as placement: one block spanning both tiles, the player
 * at (3795,5281) and (3797,5281) on the tick after the click, with no player sequence - the walk
 * the position update implies is the whole animation (6 of 6 barrier crossings in one raid: the
 * Apmeken barrier, the Scabaras entrance, the Crondis end and the Het end, twice). It is a *walk*
 * for a two-tile delta (`[walk]` in the capture, where a queued pair goes out as `[run]`), and it
 * carries `facing type=reset` rather than an angle pointed back at the barrier.
 *
 * So the two steps are taken here, the way the agility runner takes a `walk` step, rather than
 * queued: the temporary move speed is only valid for the tile and directions the player has when
 * it is set (`Player.getTemporaryMovementType`), which a step still on the queue has not reached,
 * and taking them by hand is also what walks over the barrier's clipping tile.
 */
function walkThrough(player, object) {
  const location = player.getLocation();
  const objectX = object.getLocation ? object.getLocation().getX() : object.x;
  const dx = objectX < location.getX() ? -2 : 2;
  const movement = player.getMovementQueue();
  movement.reset();
  player.setLocation(Shared.loc({ x: location.getX() + dx, y: location.getY(), z: location.getZ() }));
  player.setWalkingDirection(Shared.core().Direction.fromDeltas(Math.sign(dx), 0));
  movement.handleRegionChange?.();
  player.setTemporaryMovementType?.(1);
  // The click faced the barrier: an angle from the far tile would read as walking backwards.
  player.setPositionToFace(null);
}

class Raid {
  constructor(lobby, leader) {
    this.lobby = lobby;
    this.settings = lobby.settings.copy();
    this.leader = leader;
    this.players = [];
    this.original = new Set();
    this.members = new Map();
    this.area = new (areaClass())(this);
    this.rooms = new Map();
    this.roomKey = null;
    this.pathLevels = [0, 0, 0, 0];
    this.pathsCompleted = [];
    this.pathKey = null;
    /**
     * The tick the first path was chosen, 0 until then: the raid's timer and its only base. The
     * client's clock (6580), the frozen total, the "total completion time" line, the personal bests
     * and the speed tasks all count from here (live: "The timer has started!" and 3211 at 84, the
     * clock 4 at 88, and the frozen 3214 = 3298 - 84 printed as 32:08).
     */
    this.startCycle = 0;
    this.totalTicks = -1;
    this.results = [];
    this.teamDeaths = 0;
    this.totalDeaths = 0;
    this.permittedTeamDeaths = this.settings.permittedTeamDeaths();
    this.timeLimitMinutes = this.settings.timeLimitMinutes();
    this.failedTime = false;
    /** Combat achievements the whole party can no longer get this raid. */
    this.failedTasks = new Set();
    this.completedRaidLevel = -1;
    this.lastCycle = -1;
    this.over = false;
    /** Username -> { member, room, encounter }: logged out, and may yet come back. */
    this.absent = new Map();
    /** Loot points of those who left: still counted when the unique is rolled (Wiki, Mod Ash). */
    this.departedPoints = 0;
    /** Who left: the raid summary still shows them (Wiki, 28 September 2022). */
    this.departed = [];
    lobby.raid = this;
    for (const player of lobby.players) this.add(player);
    this.original = new Set(this.players.map((player) => player.getUsername()));
    for (const player of this.players) recordStat(player, "attempts", this.settings.mode);
    raids.add(this);
  }

  /** Everyone still in the raid, in the party's order at the start; those logged out for now as the Player they left as, whose member is kept. */
  roll() {
    const order = [...this.original];
    const place = (player) => order.indexOf(player.getUsername());
    return [...this.players, ...[...this.absent.values()].map(({ player }) => player)].sort((a, b) => place(a) - place(b));
  }

  get raidLevel() {
    return this.completedRaidLevel >= 0 ? this.completedRaidLevel : this.settings.raidLevel;
  }

  member(player) {
    let member = this.members.get(player);
    if (!member) {
      member = new Member();
      this.members.set(player, member);
    }
    return member;
  }

  isLeader(player) {
    return this.leader === player;
  }

  // ---------------------------------------------------------------- combat achievements

  /**
   * A task's chance is gone: "You have failed <task>: <reason>", once. Without a player it's the
   * whole party's and the reason names who did it; with one it's theirs alone and says "You".
   */
  failTask(task, reason, player = null) {
    CombatAchievements.failed(this, task, reason, player);
  }

  /** Awards a task to `players` if it's still live for them; the unit applies its mode. */
  completeTask(task, players = this.players) {
    CombatAchievements.completed(this, task, players);
  }

  taskLive(task, player = null) {
    return CombatAchievements.live(this, task, player);
  }

  /** Counts something a raid summary title needs. */
  tally(player, key, amount = 1) {
    const { tallies } = this.member(player);
    tallies[key] = (tallies[key] ?? 0) + amount;
  }

  roomFor(player) {
    const key = this.member(player).roomKey;
    return key ? this.rooms.get(key) ?? null : null;
  }

  get room() {
    return this.roomKey ? this.rooms.get(this.roomKey) ?? null : null;
  }

  add(player) {
    if (this.players.includes(player)) return;
    player.setAttribute(ATTR_RAID, this);
    this.players.push(player);
    this.member(player);
    this.refreshHudNames();
  }

  // ---------------------------------------------------------------- scaling

  /** Wiki: +0.4% hitpoints per raid level, +90% per extra player up to three, +60% after. */
  get difficulty() {
    return difficultyOf(this, Shared.api(), this.players, { raid: "toa", raidLevel: this.settings.raidLevel });
  }

  hitpointFactor(pathLevel) {
    const size = Math.max(1, this.original.size);
    const party = 1 + 0.9 * (Math.min(size, 3) - 1) + 0.6 * Math.max(0, size - 3);
    return (1 + 0.004 * this.settings.raidLevel) * party * pathFactor(pathLevel) * this.difficulty.hitpoints;
  }

  damageFactor(pathLevel) {
    return Math.min(2.5, 1 + 0.004 * this.settings.raidLevel + (pathFactor(pathLevel) - 1));
  }

  /**
   * The combat level live shows over a scaled NPC, a fit (not a known formula) to 450 `level_change` samples at raid
   * levels 150-750: the type's level x (1 + 0.15 x the hitpoints' rise + 0.0014 per raid level + 0.5 x the path's rise +
   * 1% per invocation). Within 1 of 60% of the samples and 0.5% of 84%. A puzzle room's NPCs take no path level.
   */
  showCombatLevel(npc, pathLevel) {
    const definition = npc.getCurrentDefinition?.();
    const level = definition?.getCombatLevel?.();
    const base = definition?.getHitpoints?.();
    if (!level || !base) return;
    const path = npc.__toaRoom?.def?.puzzle ? 0 : pathLevel;
    const factor = 1 + 0.15 * (roundHitpoints(base * this.hitpointFactor(path)) / base - 1)
      + 0.0014 * this.settings.raidLevel + 0.5 * (pathFactor(path) - 1) + 0.01 * (this.settings.activeCount ?? 0);
    npc.setTypeCustomisation?.({ combatLevel: Math.floor(level * factor) });
  }

  scale(npc, pathLevel) {
    const base = npc.getDefinition()?.getHitpoints?.() ?? npc.getHitpoints();
    const hitpoints = roundHitpoints(base * this.hitpointFactor(pathLevel));
    this.showCombatLevel(npc, pathLevel);
    npc.setMaxHitpoints(hitpoints);
    npc.setHitpoints(hitpoints);
    // Wiki: accuracy and the defence roll also rise 2% per 5 raid levels (base x (1 + level / 250)).
    npc.setRollFactor(1 + this.settings.raidLevel / 250);
    buffDefence(npc, this.difficulty, Shared.core().Skill);
  }

  // ---------------------------------------------------------------- rooms

  /**
   * Moves a player into a room, building it first if the party isn't there yet. The leader
   * decides where the party goes; others may only follow (NR TOAManager.enter). `arrived` runs once they are there.
   */
  enterRoom(player, key, { leaderOnly = true, destination = null, arrived = null } = {}) {
    if (this.over || !this.players.includes(player)) return false;
    // Clicked again on the way in: the first click takes them there.
    if (this.members.get(player)?.arriving) return false;
    const def = ROOMS[key];
    const current = this.rooms.get(key);
    if (this.roomKey !== key || !current || current.destroyed) {
      if (leaderOnly && !this.isLeader(player)) {
        Shared.statement(player, `Your leader, ${Shared.displayName(this.leader)}, must go first.`);
        player.sendMessage(`Your leader, ${Shared.displayName(this.leader)}, must go first.`);
        return false;
      }
      this.buildRoom(key);
    }
    const member = this.member(player);
    const coming = comingIn(player);
    if (member.roomKey === null) {
      member.arriving = true;
      player.sendMessage(`You enter the Tombs of Amascut (${this.settings.mode} Mode)...`);
      // Rev 243 prints whole seconds (15/15 values over two captures).
      if (this.timeLimitMinutes !== -1) {
        Shared.later(player, FADE_ARRIVAL_TICKS, () => {
          if (this.wentIn(player)) player.sendMessage(`Overall time to beat: <col=ef1020>${this.timeLimitMinutes}:00</col>. The timer starts upon choosing your first path.`);
        });
      }
    }
    if (key !== "MAIN_HALL") this.startTimer();
    member.roomKey = key;
    const target = destination ?? Shared.spread(def.spawn, def.spread);
    Shared.fadeMove(player, () => {
      if (member.arriving) {
        member.arriving = false;
        if (!this.players.includes(player)) return false;
        if (!coming()) {
          this.neverCameIn(player);
          return false;
        }
      }
      if (player.getArea?.() !== this.area) this.area.enter(player);
      player.moveTo(target);
      this.rooms.get(key)?.onPlayerArrive?.(player);
      arrived?.();
    }, (close) => this.hudAfter(player, close));
    this.refreshHudStates();
    return true;
  }

  /**
   * Dead or taken elsewhere in the fade from the lobby: still outside, as a member who hasn't gone in yet. If the party began a
   * challenge meanwhile, it has moved on without them (`abandonPrompt`).
   */
  neverCameIn(player) {
    this.member(player).roomKey = null;
    if (this.room?.isStarted()) this.letGo(player);
    this.refreshHudStates();
    Shared.api().emitCustomEvent("toa:stayed-out", { player });
  }

  buildRoom(key) {
    const previous = this.room;
    const RoomClass = roomTypes.get(key) ?? Room;
    const room = new RoomClass(this, ROOMS[key]);
    this.rooms.get(key)?.destroy();
    this.rooms.set(key, room);
    this.roomKey = key;
    if (previous && previous !== room) {
      previous.destroy({ keepExits: this.players.some((player) => this.member(player).roomKey === previous.key) });
      // Rebuilding the same room keeps its new entry.
      if (previous.key !== key) this.rooms.delete(previous.key);
    }
    room.build();
    return room;
  }

  /** Entry from a puzzle room to its boss (and Wardens P1 to P3). */
  advance(player, quick) {
    const room = this.roomFor(player);
    if (!room?.def.next) return;
    const proceed = () => {
      // Answered late: the party may have gone on without waiting for it, or let the player go.
      if (!this.stillIn(player, room)) {
        if (this.wentIn(player) && !this.roomFor(player)) this.enterRoom(player, this.roomKey, { leaderOnly: false });
        return;
      }
      const before = this.roomKey;
      if (!this.enterRoom(player, room.def.next, { leaderOnly: false })) return;
      if (this.roomKey !== before) {
        const next = this.roomKey === "REWARD" ? "Osmumten's Burial Chamber" : "the next challenge";
        this.broadcast(`${Shared.displayName(player)} has proceeded to ${next}. Join ${Shared.pronoun(player)}...`, player);
      }
    };
    if (quick) proceed();
    else Shared.confirm(player, "Are you ready to proceed?", proceed);
  }

  /** Osmumten's way back. The first through it rebuilds the Nexus; the rest follow, into the room the party has reached by then. */
  returnToNexus(player) {
    const before = this.roomKey;
    if (before !== "MAIN_HALL" && !this.roomFor(player)) {
      this.enterRoom(player, before, { leaderOnly: false });
      return;
    }
    const path = this.pathsCompleted[this.pathsCompleted.length - 1];
    const back = path ? Shared.PATH_BY_KEY[path] : null;
    const destination = back ? Shared.loc({ x: back.back.x + Shared.random(0, back.spread), y: back.back.y }, 0) : null;
    this.enterRoom(player, "MAIN_HALL", { leaderOnly: false, destination });
    if (this.roomKey !== before) {
      this.broadcast(`${Shared.displayName(player)} has returned to the Nexus. Join ${Shared.pronoun(player)}...`, player);
    }
  }

  completePath(pathKey) {
    if (this.pathsCompleted.includes(pathKey)) return;
    this.pathsCompleted.push(pathKey);
    this.pathKey = null;
    this.walkThePath();
  }

  /**
   * Wiki: the first path done raises two of the others, the next two one each. 227/01852 tick 11029:
   * the rumbling comes as the boss dies, with its completion message. Live's line closes a colour
   * live opened earlier, so it ends in `</col>` (rev 243 capture, tick 573 and every boss of that
   * raid): "You hear a mysterious rumbling coming from the Path of Crondis.</col>". The order of a
   * pair is live's own shuffle - the public captures raise "Het then Apmeken" and "Apmeken then
   * Het" - so it stays random here.
   */
  walkThePath() {
    if (!this.settings.isActive("WALK_THE_PATH")) return;
    const raises = WALK_THE_PATH_RAISES[this.pathsCompleted.length - 1] ?? 0;
    const open = Shared.shuffle(Shared.PATHS.filter((path) => !this.pathsCompleted.includes(path.key)));
    for (const path of open.slice(0, raises)) {
      this.pathLevels[Shared.PATH_BY_KEY[path.key].index]++;
      this.broadcast(`You hear a mysterious rumbling coming from the Path of ${path.name}.</col>`);
    }
    // Live plays it once with the raises (synth 1678, 3 of 3 raising boss kills).
    if (raises > 0 && open.length > 0) {
      for (const player of this.players) player.getPacketSender().sendSound?.(RUMBLING_SOUND.id, RUMBLING_SOUND.loops, RUMBLING_SOUND.delay);
    }
    this.sendPathLevels();
  }

  /** Whether a question put to a member in `room` can still be acted on: they and the party are both there yet. */
  stillIn(player, room) {
    return !this.over && this.room === room && !room.destroyed && this.members.get(player)?.roomKey === room.key;
  }

  /** Whether a member has gone in. One who hasn't, or is still in the fade, is on the raid's list, but may be anywhere. */
  wentIn(player) {
    const member = this.members.get(player);
    return member != null && member.roomKey !== null && !member.arriving;
  }

  hasStragglers() {
    if (!this.room) return false;
    return this.players.some((player) => this.member(player).roomKey !== this.roomKey);
  }

  /** "Some of your party don't seem to have arrived yet." */
  abandonPrompt(player, action, proceed) {
    const room = this.room;
    player.sendMessage("Some of your party don't seem to have arrived yet. If you proceed, they will be abandoned.");
    Shared.options(player, `${action}?`,
      "No, wait for any stragglers.", () => {},
      "Yes, abandon any stragglers.", () => {
        if (!this.stillIn(player, room)) return;
        for (const straggler of [...this.players]) {
          if (this.member(straggler).roomKey === this.roomKey) continue;
          straggler.sendMessage("Your party moved on without you.");
          if (this.wentIn(straggler)) this.leave(straggler, { teleport: true });
          else this.letGo(straggler);
        }
        proceed();
      });
  }

  // ---------------------------------------------------------------- tick

  processOnce() {
    const now = Shared.cycle();
    if (now === this.lastCycle || this.over) return;
    this.lastCycle = now;
    CombatAchievements.checkGear(this);
    for (const room of this.rooms.values()) {
      if (room.destroyed) continue;
      room.tick();
      room.updateBossHud();
    }
    this.tickClock();
    if (now % 2 === 0) this.refreshHudStates();
  }

  /**
   * TOA_SPEEDRUN_TIME_UPDATE (6580), which live sends on every tick of a raid (rev 243 capture):
   * [0, true] until the first path is chosen, counting from that tick (4 at 88 for a start at 84),
   * and then the run's total with the flag set on every tick from the win until the party leaves
   * ([3214, true] 55 times from 3298 to 3357, four ticks before the exit). One base throughout, so
   * the frozen value is the number the last counting tick reached: live's 3214 = 3298 - 84, the
   * same value its "total completion time" prints. tsps used to send it only with the HUD, at room
   * changes, so the client's clock was corrected in jumps rather than kept.
   */
  tickClock() {
    for (const player of this.players) this.sendTimer(player);
  }

  /**
   * What the clock shows: held at 0 (flag set) until the first path is chosen, as live sends
   * [0, true] between the entry and the timer's start (ticks 70-80 of the rev 243 capture), then
   * counting from that tick, then the run's total, frozen.
   */
  clockValue() {
    if (this.totalTicks !== -1) return [this.totalTicks, 1];
    if (this.startCycle === 0) return [0, 1];
    return [Shared.cycle() - this.startCycle, 0];
  }

  /**
   * Starts the raid's timer as the first path is chosen, once: TOA_KICKED_FROM_RAID goes to 1 for
   * everyone on the same tick as "The timer has started!" (rev 243 captures: tick 84 in one raid and
   * 144 in the other, 20 and 29 ticks after the entry message). `announce` is off for the dev
   * commands that skip the paths.
   */
  startTimer({ announce = true } = {}) {
    if (this.startCycle !== 0) return;
    this.startCycle = Shared.cycle();
    for (const player of this.players) player.getPacketSender().sendVarbit(VARBIT.KICKED_FROM_RAID, 1);
    if (announce && this.timeLimitMinutes !== -1) {
      this.broadcast(`Overall time to beat: <col=ef1020>${this.timeLimitMinutes}:00</col>. The timer has started!`);
    }
  }

  /**
   * What live sends on a challenge start's tick (rev 243 capture, tick 601, and at every room start
   * of that raid): the room's two damage counters read zero, the client is busy for a tick, and the
   * boss bar over the last NPC is emptied. Without it the HUD keeps the previous room's numbers and
   * nothing marks the challenge as begun.
   */
  startChallengeState() {
    for (const player of this.players) {
      const member = this.member(player);
      member.roomDamageDone = 0;
      member.roomDamageTaken = 0;
      const sender = player.getPacketSender();
      sender.sendVarbit(VARBIT.DAMAGE_DONE_CURRENT, 0);
      sender.sendVarbit(VARBIT.DAMAGE_TAKEN_CURRENT, 0);
      sender.sendVarbit(VARBIT.BUSY, 1);
      Shared.api().emitCustomEvent("boss-hud:reset", { player });
      Shared.later(player, 1, () => player.getPacketSender().sendVarbit(VARBIT.BUSY, 0));
    }
  }

  /**
   * Leaving the tombs ends the client's raid state, as live writes it on both exits (rev 243
   * captures, the completion at 3361 and the abandon at 569): TOA_KICKED_FROM_RAID back to 0, the
   * two damage totals to 0, and the controller to -1 - exactly live's four. The room counters
   * (14374/14375) are left alone: live does not zero them here, and the next challenge start does.
   * Live writes the lobby's controller id on a completion instead of -1; it is not in the cache
   * the plugin can read, so both exits get -1.
   */
  clearClientRaidState(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT.KICKED_FROM_RAID, 0);
    sender.sendVarbit(VARBIT.DAMAGE_DONE, 0);
    sender.sendVarbit(VARBIT.DAMAGE_TAKEN, 0);
    sender.sendConfig(Shared.VARP.MYCONTROLLER, -1);
  }

  processPlayer(player) {
    const room = this.roomFor(player);
    if (!room || room.destroyed) return;
    const member = this.member(player);
    const location = player.getLocation();
    const last = member.lastTile;
    if (!last || !last.equals(location)) {
      for (const step of stepsBetween(last, location)) room.onStep(player, last, step);
      member.lastTile = location.clone();
    }
    room.tickPlayer(player);
  }

  // ---------------------------------------------------------------- area

  onAreaEnter(player) {
    if (!this.players.includes(player)) return;
    this.sendHud(player);
  }

  onAreaLeave(player, logout) {
    if (!this.players.includes(player)) return;
    if (logout) {
      this.onLogout(player);
      return;
    }
    // Teleported or walked out of the tombs: that's the end of their raid.
    this.leave(player, { teleport: false });
  }

  /**
   * Wiki (Death mechanics): back on the same world while a teammate is still in the raid, a player
   * rejoins, and a logout during an encounter counts as a death. Otherwise they're out when they
   * return: ejected safely, or with a death invocation on and an encounter under way, wiped (the
   * items go to the chest, losing what it held). An escape crystal in the inventory is used up and
   * turns all of that into an eject (Wiki, 26 March 2025). Hence the saved note: the raid may not
   * outlive them, or the server.
   *
   * A member who has died in the encounter is still in it: a ghost waits for the party to complete
   * or fail the challenge, wherever in the room it stands. Its logout is counted as the death it
   * already is, not a second one, and an escape crystal does nothing for it.
   */
  onLogout(player) {
    const room = this.roomFor(player);
    const member = this.member(player);
    const encounter = !!room?.isStarted() && (member.ghost || room.inChallenge(player));
    const crystal = !member.ghost && player.getInventory().contains(Shared.escapeCrystalId());
    if (crystal) player.getInventory().delete(Shared.escapeCrystalId(), 1);
    // `death`: this logout is itself a death, if it turns out to be no eject. A ghost's isn't, nor is a kick or an update (`removed`).
    const removed = player.wasRemovedByServer?.() === true;
    const death = encounter && !crystal && !member.ghost && !removed;
    player.setAttribute(ATTR_LOGOUT, { encounter: encounter && !crystal, attempts: this.permittedTeamDeaths !== -1, crystal, death, removed, id: randomUUID() });
    const username = player.getUsername();
    if (encounter && !crystal && !member.ghost) this.countDeath(player, member, room);
    if (crystal) room?.onPlayerLeave(player);
    else room?.onPlayerOut(player);
    this.players = this.players.filter((other) => other !== player);
    if (crystal) {
      this.departedPoints += this.lootPoints(player);
      this.departed.push({ name: Shared.displayName(player), member });
      this.original.delete(username);
      this.members.delete(player);
      player.setAttribute(ATTR_RAID, null);
      this.lobby.leave(player, false);
    } else {
      this.absent.set(username, { member, player, room: room?.key ?? null });
      absentees.set(username, this);
    }
    if (this.leader === player && this.players.length > 0) this.promoteLeader();
    player.setLocation(Shared.loc(Shared.LOBBY_RETURN));
    this.refreshHudNames();
    this.refreshHudStates();
    if (this.players.length === 0) {
      this.dispose();
      return;
    }
    if (this.room?.isStarted()) this.checkTeamWipe(this.room);
  }

  /** Back on the same world with the party still here: into the party's room. */
  rejoin(player) {
    const username = player.getUsername();
    const entry = this.absent.get(username);
    if (!entry || this.players.length === 0) return false;
    this.absent.delete(username);
    absentees.delete(username);
    const noted = player.getAttribute(ATTR_LOGOUT);
    let died = noted?.death === true;
    player.setAttribute(ATTR_LOGOUT, null);
    const { member } = entry;
    this.members.delete(entry.player);
    this.members.set(player, member);
    this.players.push(player);
    player.setAttribute(ATTR_RAID, this);
    Parties.rejoinParty(this.lobby, player, entry.player);
    this.chestSlots?.has(entry.player) && this.chestSlots.set(player, this.chestSlots.get(entry.player));
    if (this.sarcophagusOwner === entry.player) this.sarcophagusOwner = player;
    Shared.api().emitCustomEvent("toa:rejoined", { raid: this, player, previous: entry.player });
    if (this.lootRecipients?.has(username)) player.getPacketSender().sendVarbit(VARBIT.SHOULD_HAVE_LOOT, 1);
    const room = this.room;
    member.roomKey = this.roomKey;
    member.lastTile = null;
    if (room) {
      const fighting = room.isStarted();
      // Wiki: "log back in during a new one" counts as well.
      if (fighting && entry.room !== room.key) {
        this.countDeath(player, member, room);
        died ||= noted != null && noted.removed !== true;
      }
      if (player.getArea?.() !== this.area) this.area.enter(player);
      player.moveTo(room.def.spawn && !room.isCompleted() ? Shared.spread(room.def.spawn, room.def.spread) : Shared.loc(room.def.challenge ?? room.def.spawn));
      if (fighting) this.makeGhost(player);
      // The dead stand up once their party completes or fails the challenge, also if that was while they were away.
      else this.revive(player);
      room.onPlayerRejoin(player);
    }
    this.refreshHudNames();
    this.refreshHudStates();
    player.sendMessage("You rejoin your party in the Tombs of Amascut.");
    if (died) diedAway(player, noted);
    return true;
  }

  /**
   * What a member back from a logout sees of the raid. A login's game window is sent after `rejoin`, and again as they
   * press Play on the welcome screen: it closes the HUD and has every side tab, also those a ghost doesn't have.
   */
  showAfterLogin(player) {
    this.sendHud(player);
    if (this.member(player).ghost) this.closeGhostTabs(player);
  }

  /** A member who logged out won't come back: like anyone who left, they have no loot, but their points count. */
  forget(username) {
    absentees.delete(username);
    const entry = this.absent.get(username);
    if (!entry) return;
    this.absent.delete(username);
    this.departedPoints += this.lootPoints(entry.player);
    this.departed.push({ name: Shared.displayName(entry.player), member: entry.member });
    this.original.delete(username);
    this.members.delete(entry.player);
    this.lobby.leave(entry.player, false);
  }

  /** A logout's death: counted and paid for like any other, with no body to move. */
  countDeath(player, member, room) {
    member.deaths++;
    this.totalDeaths++;
    room?.diedHere.add(player);
    recordStat(player, "deaths", Shared.modeName(this.raidLevel));
    member.points = Math.max(0, member.points - Math.max(DEATH_MIN_POINTS, Math.floor(member.points * DEATH_POINTS_FRACTION)));
    const name = `<col=ff0000>${Shared.displayName(player)}</col>`;
    this.broadcast(`${name} has died. Total deaths: <col=ff0000>${this.totalDeaths}</col>.`, player);
  }

  promoteLeader() {
    this.leader = this.players[0];
    this.leader.sendMessage("You have been promoted to the raid party leader.");
  }

  /**
   * Takes a player out of the raid; with `teleport` they are faded back to the lobby.
   *
   * `completed` is a run finished rather than thrown away, and it decides what happens to the party
   * (rev 243 captures: ticks 3358-3374 after a completion against 566-572 at an abandon): live keeps
   * the party after a completion - the overlay reopens with its names and the board still lists it -
   * and clears it after an abandon, where TOA_CLIENT_PARTYSTATUS goes back to 0. Every other way out
   * is an abandon's: a teleport away, a logout that can't rejoin, a failed run.
   */
  leave(player, { teleport = true, logout = false, arrived = null, completed = false } = {}) {
    if (!this.players.includes(player)) return;
    // A death still under way when the raid lets the member go is the raid's: it keeps their items
    // and leaves the chest alone (Raid.keepItemsOnDeath).
    if (player.isFinishingDeath?.() === true) tombsDeaths.add(player);
    this.roomFor(player)?.onPlayerLeave(player);
    this.departedPoints += this.lootPoints(player);
    this.departed.push({ name: Shared.displayName(player), member: this.member(player) });
    this.players = this.players.filter((member) => member !== player);
    if (!logout) this.original.delete(player.getUsername());
    this.revive(player);
    this.members.delete(player);
    player.setAttribute(ATTR_RAID, null);
    this.closeHud(player);
    removeRaidItems(player);
    this.clearClientRaidState(player);
    if (completed) {
      // The party outlives a completed run, still listed (dispose leaves a party with members on
      // the board): only the raid goes, once its last raider is out. Until then the entrance
      // refuses anyone who has left it (Lobby.enterTombs, via finished()).
      player.getPacketSender().sendVarbit(VARBIT.PARTY_STATUS, 1);
      if (this.players.length === 0) {
        this.lobby.raid = null;
        this.lobby.broadcastMembers();
      }
    } else {
      // Out of the party: TOA_CLIENT_PARTYSTATUS goes to 0 and the overlay empties, as live's
      // abandon shows it (rev 243 capture, tick 572: partystatus 1 -> 0, eight dashes).
      this.lobby.leave(player, true);
    }
    if (this.leader === player && this.players.length > 0) this.promoteLeader();
    if (teleport) {
      Shared.fadeMove(player, () => {
        // A death begun during the fade is the raid's too, wherever the move puts it.
        if (player.isFinishingDeath?.() === true) tombsDeaths.add(player);
        if (player.getArea?.() === this.area) this.area.leave(player, false);
        if (completed && player.isFinishingDeath?.() !== true) restoreStats(player); // a death restores them itself
        player.moveTo(Shared.loc({ x: Shared.LOBBY_RETURN.x + Shared.random(0, 2), y: Shared.LOBBY_RETURN.y + Shared.random(0, 1) }));
        arrived?.();
      });
    }
    this.refreshHudNames();
    this.refreshHudStates();
    if (this.players.length === 0) {
      this.dispose();
      return;
    }
    this.room?.isStarted() && this.checkTeamWipe(this.room);
  }

  /**
   * A member who never went in leaves the raid and its party right where they are, as in the Theatre
   * of Blood: there is nothing of the raid's on them, and no place in it for them to come back to.
   */
  letGo(player) {
    if (!this.players.includes(player)) return;
    this.players = this.players.filter((member) => member !== player);
    this.original.delete(player.getUsername());
    this.members.delete(player);
    player.setAttribute(ATTR_RAID, null);
    this.lobby.leave(player, true);
    if (this.leader === player && this.players.length > 0) this.promoteLeader();
    this.refreshHudNames();
    this.refreshHudStates();
    if (this.players.length === 0) this.dispose();
  }

  dispose() {
    if (this.over) return;
    this.over = true;
    // A party that kept its members through a completion stays on the board, as live's does
    // (rev 243 capture, tick 3374: the row is still listed); any other end - an emptied party, or
    // one whose remaining members only logged out of the raid - takes it off.
    const keepListed = this.finished()
      && this.lobby.players.some((member) => !this.absent.has(member.getUsername()));
    for (const room of this.rooms.values()) room.destroy();
    this.rooms.clear();
    if (!this.area.isDestroyed()) this.area.destroy();
    raids.delete(this);
    for (const username of this.absent.keys()) absentees.delete(username);
    this.absent.clear();
    if (!keepListed) this.lobby.unlist();
    if (this.lobby.raid === this) this.lobby.raid = null;
  }

  /** The run is over (won, its total frozen), whether or not everyone has left the vault yet. */
  finished() {
    return this.totalTicks !== -1;
  }

  broadcast(message, except = null) {
    for (const player of this.players) {
      if (player !== except) player.sendMessage(message);
    }
  }

  give(player, itemId, amount) {
    const { ItemDefinition, ItemOnGroundManager, Item } = Shared.core();
    const inventory = player.getInventory();
    const stackable = ItemDefinition.forId(itemId)?.isStackable?.();
    if ((stackable && inventory.contains(itemId)) || inventory.getFreeSlots() >= (stackable ? 1 : amount)) {
      if (stackable) inventory.adds(itemId, amount);
      else for (let i = 0; i < amount; i++) inventory.adds(itemId, 1);
      return;
    }
    for (let i = 0; i < amount; i++) {
      if (inventory.getFreeSlots() > 0) inventory.adds(itemId, 1);
      else ItemOnGroundManager.registerLocation(player, new Item(itemId, 1), player.getLocation().clone(), this.area);
    }
  }

  // ---------------------------------------------------------------- deaths

  /** After the death animation: OSRS keeps the dead out of the fight until it ends. */
  onPlayerDied(player) {
    const member = this.member(player);
    const room = this.roomFor(player);
    this.totalDeaths++;
    member.deaths++;
    room?.diedHere.add(player);
    recordStat(player, "deaths", Shared.modeName(this.raidLevel));
    member.points = Math.max(0, member.points - Math.max(DEATH_MIN_POINTS, Math.floor(member.points * DEATH_POINTS_FRACTION)));
    player.sendMessage(`You have died. Total deaths: <col=ff0000>${this.totalDeaths}</col>.`);
    // Live sends this only while somebody else can still finish (2/2 party captures, 0/2 solo).
    // The set is this room's fight, not the raid's: a teammate idling in the Nexus cannot finish it.
    if (room?.isStarted() && room.challengePlayers()
      .some((other) => other !== player && other.getHitpoints() > 0)) {
      player.sendMessage(this.permittedTeamDeaths === -1 || this.permittedTeamDeaths > this.teamDeaths + 1
        ? "You will respawn when your party completes or fails the challenge."
        : "You will respawn when your party completes the challenge.");
    }
    this.broadcast(`<col=ff0000>${Shared.displayName(player)}</col> has died. Total deaths: <col=ff0000>${this.totalDeaths}</col>.`, player);
    if (!room) {
      this.wakeWithParty(player);
      return;
    }
    if (room.key === "MAIN_HALL" || room.stage !== STAGE.COMPLETED) {
      player.moveTo(Shared.spread(room.def.spawn, room.def.spread));
      if (room.key !== "MAIN_HALL" && room.isStarted()) this.makeGhost(player);
    } else {
      player.moveTo(Shared.loc(room.def.challenge));
    }
    Shared.later(player, WIPE_CHECK_TICKS, () => room.isStarted() && this.checkTeamWipe(room));
  }

  /** Died in a room the party has left: up again at the start of the one it has reached, and in it from then on. */
  wakeWithParty(player) {
    const { room } = this;
    const { spawn, spread } = room?.def ?? ROOMS.MAIN_HALL;
    player.moveTo(Shared.spread(spawn, spread));
    if (!room) return;
    const member = this.member(player);
    member.roomKey = room.key;
    member.lastTile = null;
    room.onPlayerArrive?.(player);
    this.sendHud(player);
  }

  makeGhost(player) {
    const { NpcIdentifiers } = Shared.core();
    this.member(player).ghost = true;
    player.setNpcTransformationId(NpcIdentifiers.GHOST_51);
    player.setUntargetable(true);
    player.getCombat().reset();
    this.roomFor(player)?.onPlayerOut(player);
    this.closeGhostTabs(player);
    this.refreshHudStates();
  }

  /** A ghost has no inventory or worn equipment tabs until it's revived (OpenRune). */
  closeGhostTabs(player) {
    for (const { uid } of GHOST_TABS) player.getPacketSender().closeSubInterface(uid);
  }

  revive(player) {
    const member = this.members.get(player);
    const wasGhost = member?.ghost === true;
    if (member) member.ghost = false;
    if (player.getNpcTransformationId() !== -1) player.setNpcTransformationId(-1);
    player.setUntargetable(false);
    if (!wasGhost) return;
    const sender = player.getPacketSender();
    for (const { uid, group } of GHOST_TABS) sender.sendSubInterface(uid, group, 1);
    player.getInventory().refreshItems();
    player.getEquipment().refreshItems();
  }

  /**
   * Everyone in the fight is down: spend an attempt (the room resets) or fail the raid. 227/00554
   * ticks 11743-11752: the message and jingle 2 ticks after the death, with the fade out; the honey
   * locusts while the screen is black; the fade in 5 ticks after it began. 227/01762 ticks 18798-18807
   * for the raid's failure: 3 ticks after the death, then the chest's message on arriving.
   */
  checkTeamWipe(room) {
    if (!room.isStarted()) return;
    // A member whose death is still under way counts until it ends: the death finishes as the raid's,
    // and its own check follows (onPlayerDied).
    const standing = this.players.some((player) => this.roomFor(player) === room && !this.member(player).ghost
      && (player.getHitpoints() > 0 || player.isFinishingDeath?.() === true));
    if (standing) return;
    this.teamDeaths++;
    const retry = this.permittedTeamDeaths === -1 || this.teamDeaths < this.permittedTeamDeaths;
    room.stage = STAGE.IDLE;
    room.closeBossHud();
    room.cancelTasks();
    if (!retry) {
      room.failed = true;
      Shared.later(this, 1, () => this.fail());
      return;
    }
    const diet = this.settings.isActive("ON_A_DIET");
    for (const player of room.roomPlayers()) {
      player.sendMessage(`Your party failed to complete the challenge. ${this.permittedTeamDeaths === -1
        ? "You may try again..."
        : `You have <col=ef1020>${this.permittedTeamDeaths - this.teamDeaths}</col> attempts remaining...`}`);
      Shared.jingle(player, Shared.JINGLE.FAILURE);
      Shared.fadeMove(player, () => {
        this.revive(player);
        player.resetAttributes();
        player.moveTo(Shared.spread(room.def.spawn, room.def.spread));
        if (!diet) this.give(player, Shared.core().ItemIdentifiers.HONEY_LOCUST, WIPE_HONEY_LOCUSTS);
      }, (close) => this.hudAfter(player, close), Shared.FADE_WIPE_TICKS);
    }
    room.reset();
  }

  fail() {
    if (this.over) return;
    // A death under way finishes first, as the raid's death: its items are then stored with the rest.
    if (this.players.some((player) => player.isFinishingDeath?.() === true) && (this.failWaits = (this.failWaits ?? 0) + 1) <= FAIL_DEATH_WAIT_TICKS) {
      Shared.later(this, 1, () => this.fail());
      return;
    }
    // Everyone's first: the first trade to close gives a raider's offer back too, into the room this makes.
    for (const player of this.players) takeBack(player);
    // Then what each has in an open window joins their own items, so no offer falls as its trade closes.
    for (const player of this.players) Shared.api().emitCustomEvent("window-items:hold", { player });
    for (const player of [...this.players]) {
      this.revive(player);
      player.sendMessage("You failed to survive the Tombs of Amascut.");
      Shared.jingle(player, Shared.JINGLE.FAILURE);
      removeRaidItems(player, { everyone: true });
      player.resetAttributes();
      const stored = Retrieval.storeLost(player);
      this.leave(player, {
        teleport: true,
        arrived: () => {
          if (stored > 0) player.sendMessage(Retrieval.RETRIEVED_LINE);
          Shared.api().emitCustomEvent("window-items:return", { player });
        },
      });
    }
    this.dispose();
  }

  // ---------------------------------------------------------------- completion & points

  setCompletion() {
    this.totalTicks = this.clockValue()[0];
    const level = this.settings.raidLevel;
    this.completedRaidLevel = level;
    if (this.timeLimitMinutes !== -1 && this.totalTicks * 0.6 > this.timeLimitMinutes * 60) {
      this.completedRaidLevel = level - this.settings.timePenalty();
      this.failedTime = true;
    }
  }

  sendCompletionMessages(player, name, duration, total) {
    const mode = Shared.modeName(this.raidLevel);
    const stored = statsOf(player);
    const size = Math.max(1, Math.min(MAX_TEAM_SIZE, this.original.size));
    const key = `${String(mode).toLowerCase()}:${size}`;
    const best = (kind, ticks) => (stored[kind][key] && stored[kind][key] <= ticks
      ? `. Personal best: ${Shared.formatTicks(stored[kind][key])}`
      : " (new personal best)");
    const time = (ticks) => `<col=ef1020>${Shared.formatTicks(ticks)}</col>`;
    // 227/01852 tick 12909: the room and the challenge time share one message.
    player.sendMessage(`Challenge complete: ${name}. Duration: ${time(duration)}<br>Tombs of Amascut: ${mode} Mode challenge completion time: ${time(total)}${best("challenge", total)}`);
    player.sendMessage(`Tombs of Amascut: ${mode} Mode total completion time: ${time(this.totalTicks)}${best("overall", this.totalTicks)}`);
    const count = incrementKillCount(player, mode);
    recordBestTimes(player, mode, this.original.size, total, this.totalTicks);
    const modeWords = mode === "Normal" ? "" : `: ${mode} Mode`;
    player.sendMessage(`Your completed Tombs of Amascut${modeWords} count is: <col=ff0000>${count}</col>.`);
    if (this.timeLimitMinutes !== -1) {
      // The client's own highlight tokens, as live sends them (rev 243 capture, tick 3298).
      player.sendMessage(this.failedTime
        ? `${Shared.highlight("red", `Your party failed to beat the overall target time of ${this.timeLimitMinutes}:00.`)}</col>`
        : `${Shared.highlight("gre", `Your party beat the overall target time of ${this.timeLimitMinutes}:00!`)}</col>`);
    }
    CombatAchievements.raidCompleted(this, player, mode, player.getAttribute(ATTR_KILL_COUNTS));
  }

  /**
   * Wiki: room points go to every player's total when the room is completed (capped at 64,000),
   * and whoever scored the most in a puzzle or boss room gets an MVP bonus of 300 x team size.
   * The puzzles' completion points come from another server only: neither the Wiki nor a capture
   * gives them (docs/tombs-of-amascut.md). The last room's go to members logged out for now as well: their loot is
   * rolled with everyone's.
   */
  completeRoomPoints(room) {
    const def = room.def;
    const team = this.finished() ? this.roll() : this.players;
    const completion = def.puzzle ? (PUZZLE_POINTS[def.path] ?? 0) : 0;
    let mvp = null;
    if (def.puzzle || def.boss) {
      for (const player of team) {
        if (this.member(player).roomPoints > (mvp ? this.member(mvp).roomPoints : 0)) mvp = player;
      }
    }
    for (const player of team) {
      const member = this.member(player);
      if (def.puzzle || def.boss) member.roomScores.push(member.roomPoints);
      if (player === mvp) this.tally(player, "mvpRooms");
      let earned = member.roomPoints + completion;
      if (player === mvp) earned += MVP_POINTS_PER_PLAYER * team.length;
      member.points = Math.min(TOTAL_POINTS_CAP, member.points + earned);
      member.roomPoints = 0;
    }
  }

  /** Room points for the room the player is in (Wiki: capped at 20,000), counted once it's completed. */
  addPoints(player, amount) {
    const member = this.members.get(player);
    if (!member) return;
    member.roomPoints = Math.min(ROOM_POINTS_CAP, member.roomPoints + Math.floor(amount));
  }

  /** The points the loot is rolled with: the total less the 5,000 everyone starts with. */
  lootPoints(player) {
    return Math.max(0, this.member(player).points - START_POINTS);
  }

  /** At the end, each player's loot points go to TOA_PERSONAL_CONTRIBUTION (no recording shows it set). */
  sendContributions() {
    for (const player of this.players) player.getPacketSender().sendConfig(VARP_PERSONAL_CONTRIBUTION, this.lootPoints(player));
  }

  totalPoints() {
    let total = 0;
    for (const player of this.players) total += this.lootPoints(player);
    return total;
  }

  // ---------------------------------------------------------------- HUD

  /** Every recording opens the HUD (481) on the atmosphere overlay, where the fade has just been. */
  sendHud(player) {
    const sender = player.getPacketSender();
    sender.sendSubInterface(Shared.OVERLAY_ATMOSPHERE_UID, INTERFACE.RAID_HUD, 1);
    sender.sendVarbit(VARBIT.HUD_RAID_LEVEL, this.settings.raidLevel);
    sender.sendVarbit(VARBIT.HUD_HIDE_PLAYERS, this.totalTicks !== -1 ? 1 : 0);
    // A player who joins or logs back in after the timer started gets the flag startTimer sent.
    if (this.startCycle !== 0) sender.sendVarbit(VARBIT.KICKED_FROM_RAID, 1);
    this.member(player).hud.clear();
    this.sendHudNames(player);
    this.sendTimer(player);
    this.sendPathLevelsTo(player);
    this.refreshHudStates();
  }

  /** As a fade ends: the HUD for who is in the raid, and an open screen for who has left it meanwhile. */
  hudAfter(player, closeFade) {
    if (this.wentIn(player)) this.sendHud(player);
    else closeFade();
  }

  closeHud(player) {
    player.getPacketSender().closeSubInterface(Shared.OVERLAY_ATMOSPHERE_UID);
    player.getPacketSender().sendVarbit(VARBIT.HUD_HIDE_PLAYERS, 0);
  }

  sendHudNames(player) {
    const names = Array.from({ length: Shared.MAX_PARTY_SIZE }, (_, i) =>
      this.players[i] ? Shared.displayName(this.players[i]) : "");
    player.getPacketSender().sendClientScript(SCRIPT.HUD_PLAYER_NAMES, ...names);
  }

  refreshHudNames() {
    for (const player of this.players) this.sendHudNames(player);
  }

  sendTimer(player) {
    player.getPacketSender().sendClientScript(SCRIPT.HUD_TIMER, ...this.clockValue());
  }

  sendPathLevels() {
    for (const player of this.players) this.sendPathLevelsTo(player);
  }

  /** TOA_CLIENT_<PATH>_LEVEL: each path has its own varbit (Shared.PATHS' levelVarbit). */
  sendPathLevelsTo(player) {
    Shared.PATHS.forEach((path, index) => player.getPacketSender().sendVarbit(path.levelVarbit, this.pathLevels[index]));
  }

  setHudPath(player, value) {
    player.getPacketSender().sendVarbit(VARBIT.HUD_PATH, value);
  }

  /** Each party slot's health orb: 1-27 health (rev 231/00389: floor(27 x hp / max)), 30 dead, 31 elsewhere, 0 empty. */
  refreshHudStates() {
    for (const viewer of this.players) {
      const member = this.member(viewer);
      const send = (varbit, value) => {
        if (member.hud.get(varbit) === value) return;
        member.hud.set(varbit, value);
        viewer.getPacketSender().sendVarbit(varbit, value);
      };
      for (let i = 0; i < Shared.MAX_PARTY_SIZE; i++) {
        const other = this.players[i];
        if (!other || this.totalTicks !== -1) {
          send(VARBIT.HUD_PLAYER_BASE + i, 0);
          continue;
        }
        if (other === viewer) send(VARBIT.HUD_PLAYER_ME, i + 1);
        const otherMember = this.member(other);
        if (this.roomKey && otherMember.roomKey !== this.roomKey) {
          send(VARBIT.HUD_PLAYER_BASE + i, 31);
        } else if (otherMember.ghost) {
          send(VARBIT.HUD_PLAYER_BASE + i, 30);
        } else {
          const max = Math.max(1, other.getSkillManager().getMaxLevel(Shared.core().Skill.HITPOINTS));
          send(VARBIT.HUD_PLAYER_BASE + i, Math.max(1, Math.min(27, Math.floor((other.getHitpoints() / max) * 27))));
        }
      }
    }
  }
}

const styleMethods = new Map();

/**
 * A bare combat method of one style, for scripted attacks that build their own hits: it only
 * tells the hit its style (protection prayers, hitsplats, XP-free damage).
 */
function styleMethod(style) {
  let method = styleMethods.get(style);
  if (!method) {
    const { CombatMethod, CombatType } = Shared.core();
    const type = { melee: CombatType.MELEE, ranged: CombatType.RANGED, magic: CombatType.MAGIC }[style];
    method = new (class extends CombatMethod {
      type() {
        return type;
      }

      hits() {
        return [];
      }
    })();
    styleMethods.set(style, method);
  }
  return method;
}

/** The Wiki DPS calculator's rounding: to 10 above 300, to 5 above 100, none below. */
function roundHitpoints(hitpoints) {
  if (hitpoints > 300) return Math.round(hitpoints / 10) * 10;
  if (hitpoints > 100) return Math.round(hitpoints / 5) * 5;
  return Math.max(1, Math.round(hitpoints));
}

function pathFactor(level) {
  return level > 0 ? 1 + 0.08 + 0.05 * (level - 1) : 1;
}

/** Every tile walked between two positions (a run moves two a tick). */
function stepsBetween(from, to) {
  if (!from || from.getZ() !== to.getZ() || from.getDistance(to) > 2) return [to];
  const steps = [];
  let x = from.getX();
  let y = from.getY();
  while (x !== to.getX() || y !== to.getY()) {
    x += Math.sign(to.getX() - x);
    y += Math.sign(to.getY() - y);
    steps.push(Shared.loc({ x, y, z: to.getZ() }));
  }
  return steps;
}

const ATTR_KILL_COUNTS = "toa:completions";

// The gameframe's inventory (149) and worn equipment (387) tabs.
const GHOST_TABS = [{ uid: (161 << 16) | 79, group: 149 }, { uid: (161 << 16) | 80, group: 387 }];

// Wiki: each boss's capture book (and its "read" varbit, TOA_BOOK_*) and the path bosses'
// trophies for the top damager: Eldritch ashes, Scarab dung, Big banana and Zebak's Fang.
const BOSS_DROPS = {
  // `tracker` is the loot tracker's NPC for the kill: live's own dead form of each boss
  // (loottracker_add_drop_npc at the completion). The Wardens' is not in any capture.
  HET_BOSS: { book: 27302, bookVarbit: 14452, trophy: 27223, tracker: 11795 }, // Het's capture, TOA_AKKHA_ASHES, akkha_enrage
  SCABARAS_BOSS: { book: 27306, bookVarbit: 14449, trophy: 27214, tracker: 11722 }, // Scabaras' capture, TOA_KEPHRI_POO, toa_kephri_boss_dead
  APMEKEN_BOSS: { book: 27304, bookVarbit: 14450, trophy: 27221, tracker: 11779, tile: { x: 3812, y: 5407, z: 0 } }, // Apmeken's capture, TOA_BABA_BANANA, toa_baba_coffin; the tile is Ba-Ba's body centre (rev 243 capture, tick 573)
  CRONDIS_BOSS: { book: 27308, bookVarbit: 14451, trophy: 27219, tracker: 11733, tile: { x: 3927, y: 5408, z: 0 } }, // OpenRune's tile, toa_zebak_dead
  WARDENS_P3: { book: 27310, bookVarbit: 14453, tile: { x: 3936, y: 5158, z: 1 } }, // The wardens; the floor's edge
};

/**
 * The drop's chat line and its loot tracker entry, as live sends them with the object: the
 * untradeable notice through the generic loot notification ("<col=ef1020>Untradeable drop: Scarab
 * dung</col>") and loottracker_add_drop_npc, which is the only thing the client's loot tracker
 * counts an NPC's loot from.
 */
function announceDrop(player, itemId, trackerNpc) {
  Shared.api().emitCustomEvent("drops:received", { player, source: "Tombs of Amascut", drops: [{ itemId, amount: 1 }] });
  if (trackerNpc) Shared.api().emitCustomEvent("loot-tracker:add-npc", { player, npcId: trackerNpc, items: [[itemId, 1]] });
}

/**
 * A boss's capture book and its trophy are dropped by the room (Room.dropBossLoot, with the Wiki's
 * "only for those without it" and "only for the top damager"); the NPC's own table carries both as
 * always-drops, so a kill dropped each twice - once at the corpse and once beside Osmumten, four
 * objects where live sends two. Remove the table's copy for raid bosses.
 *
 * Why not the data side: the generated table's rows are unconditional drops carrying the condition
 * in a note ("Only received if players has not read the item", "…dealt the most damage"), and
 * neither condition is something a row can express - one is a player's varbit, the other the kill's
 * damage tally. The room is the only place that can decide them, so the room keeps the drop and
 * this takes the table's duplicate away. Nothing is special-cased per item: the set is the room's
 * own book and trophy.
 */
function suppressBossTableDrops(event) {
  const room = event?.npc?.__toaRoom;
  const drops = room ? BOSS_DROPS[room.key] : null;
  if (!drops || !Array.isArray(event.drops)) return;
  const own = new Set([drops.book, drops.trophy].filter((id) => Number.isInteger(id)));
  for (let index = event.drops.length - 1; index >= 0; index--) {
    if (own.has(event.drops[index]?.itemId)) event.drops.splice(index, 1);
  }
}

/** Already has the book: read (its varbit), or kept in the inventory or bank. */
function ownsBook(player, book, varbit) {
  if (player.getPacketSender().getVarbit?.(varbit) === 1) return true;
  return Shared.core().Bank.owns(player, book);
}

const START_POINTS = 5000;
const TOTAL_POINTS_CAP = 64000;
const ROOM_POINTS_CAP = 20000;
const MVP_POINTS_PER_PLAYER = 300;
const DEATH_POINTS_FRACTION = 0.2;
const DEATH_MIN_POINTS = 1000;
const WALK_THE_PATH_RAISES = [2, 1, 1];
/**
 * How long a boss's book and trophy lie on the floor. Live adds them with despawn=18000 at every
 * ToA boss (rev 243 capture, ticks 573, 1167, 1711, 2278), where a monster's drop carries 200-300.
 * tsps's field is the same one, in ticks, so the number is copied as it stands.
 */
const BOSS_DROP_DESPAWN_TICKS = 18000;
const WIPE_CHECK_TICKS = 2;
/** Deaths that are the tombs', until they finish: begun in the tombs, or under way as the raid let the member go. */
const tombsDeaths = new WeakSet();
/** The most ticks a failed raid waits for a member's death to finish: one takes 8, so only a stuck one runs out. */
const FAIL_DEATH_WAIT_TICKS = 10;
/** 227/00554 tick 11748; one recording, the only wipe with locusts on a raid that retries. */
const WIPE_HONEY_LOCUSTS = 2;
const FADE_ARRIVAL_TICKS = 4;
const RUMBLING_SOUND = { id: 1678, loops: 20, delay: 90 };
/** What's noted when a player logs out, in case the raid is gone when they return. */
const ATTR_LOGOUT = "toa:logout";
const PUZZLE_POINTS = { SCABARAS: 300, APMEKEN: 450, CRONDIS: 400 };
const VARP_PERSONAL_CONTRIBUTION = 3606;

function incrementKillCount(player, mode) {
  const counts = { entry: 0, normal: 0, expert: 0, ...(player.getAttribute(ATTR_KILL_COUNTS) ?? {}) };
  const key = mode.toLowerCase();
  counts[key] = (counts[key] ?? 0) + 1;
  player.setAttribute(ATTR_KILL_COUNTS, counts);
  return counts[key];
}

/**
 * The lobby scoreboard's personal stats (OpenRune #271's ToaStats): attempts and deaths per
 * mode, and the best challenge and overall times per mode and team size (1-8).
 */
const ATTR_STATS = "toa:stats";
const MAX_TEAM_SIZE = 8;

function statsOf(player) {
  const saved = player.getAttribute(ATTR_STATS);
  return {
    attempts: { ...(saved?.attempts ?? {}) },
    deaths: { ...(saved?.deaths ?? {}) },
    challenge: { ...(saved?.challenge ?? {}) },
    overall: { ...(saved?.overall ?? {}) },
  };
}

function recordStat(player, kind, mode) {
  const stats = statsOf(player);
  const key = String(mode).toLowerCase();
  stats[kind][key] = (stats[kind][key] ?? 0) + 1;
  player.setAttribute(ATTR_STATS, stats);
}

function recordBestTimes(player, mode, teamSize, challengeTicks, overallTicks) {
  const stats = statsOf(player);
  const key = `${String(mode).toLowerCase()}:${Math.max(1, Math.min(MAX_TEAM_SIZE, teamSize))}`;
  for (const [kind, ticks] of [["challenge", challengeTicks], ["overall", overallTicks]]) {
    if (ticks > 0 && (!stats[kind][key] || ticks < stats[kind][key])) stats[kind][key] = ticks;
  }
  player.setAttribute(ATTR_STATS, stats);
}

function killCounts(player) {
  return { entry: 0, normal: 0, expert: 0, ...(player.getAttribute(ATTR_KILL_COUNTS) ?? {}) };
}

/**
 * The tombs' own items stay behind, those in Guide prices or on offer in a trade too. Both close, and the player's own
 * come back; what they have no room for lands in the lobby, not in the tombs.
 */
function removeRaidItems(player, { everyone = false } = {}) {
  takeBack(player);
  Shared.api().emitCustomEvent("price-checker:close", { player, overflowAt: Shared.loc(Shared.LOBBY_RETURN), everyone });
}

function takeBack(player) {
  Shared.api().emitCustomEvent("price-checker:remove-temporary-items", { player, discard: isRaidItem, keepOpen: true });
  const inventory = player.getInventory();
  for (const item of inventory.getValidItems()) {
    if (raidItems.has(item.getId())) inventory.delete(item.getId(), item.getAmount());
  }
}

/**
 * Leaving after a completed raid puts every level back at its base, boosted or lowered, on the tick in the lobby: 35 of 35
 * exits in 14 rsprox.net recordings (223/00014 4567-4570, main game: Attack 106 to 82, Defence 98 to 75; 234/03280
 * 6865-6868: Hitpoints 97 to 81, Prayer 98 to 99). The one recorded abandon (227/00581 3915) had every level at its base,
 * so the other ways out are left as they were.
 */
function restoreStats(player) {
  const skills = player.getSkillManager();
  for (const skill of Shared.core().Skill.values()) {
    const base = skills.getRestingLevel(skill);
    if (skills.getCurrentLevel(skill) !== base) skills.setCurrentLevels(skill, base);
  }
}

/**
 * What live gives back on a boss's completion tick (12 boss and 3 Wardens kills over the three
 * private recordings): special attack and run energy to full, poison and venom cured, and every
 * level that is below its base back to it (hitpoints, prayer, a drained magic or ranged). Boosts
 * stay: 125s from smelling salts and a prayer of 105 went through unchanged.
 */
function restoreAfterBoss(player) {
  const { Skill, CombatSpecial } = Shared.core();
  player.setSpecialPercentage(100);
  CombatSpecial.updateBar(player);
  const skills = player.getSkillManager();
  for (const skill of Skill.values()) {
    const base = skills.getRestingLevel(skill);
    if (skills.getCurrentLevel(skill) < base) skills.setCurrentLevels(skill, base);
  }
  player.setPoisonDamage(0);
  player.setVenomed(false);
  player.setRunEnergy(100);
  player.getPacketSender().sendRunEnergy();
}

/**
 * A logout that turned out to be a death (Wiki, Death mechanics: on a rejoin "counted as a death", or a wipe): one in the
 * tombs is always dangerous for Hardcore players. An eject is a safe death and says nothing here. `noted`: the logout's
 * ATTR_LOGOUT, whose `id` settles it once.
 */
function diedAway(player, noted) {
  Shared.api().emitCustomEvent("player:died-away", { player, dangerous: true, groupDangerous: true, id: noted.id });
}

/** Starts a raid for the leader's lobby party and puts them in the Nexus. */
function begin(leader) {
  const lobby = Parties.currentParty(leader);
  if (!lobby) return null;
  if (lobby.raid) return lobby.raid;
  if (!lobby.isLeader(leader)) {
    Shared.statement(leader, `Your leader, ${lobby.leaderName}, must enter first.`);
    return null;
  }
  // "group-pvm:can-start" / "group-pvm:started": content may refuse or follow who raids together.
  const check = { players: [...lobby.players], activity: "the Tombs of Amascut", allowed: true, reason: null };
  Shared.api().emitCustomEvent("group-pvm:can-start", check);
  if (check.allowed === false) {
    if (check.reason) leader.sendMessage(check.reason);
    return null;
  }
  const raid = new Raid(lobby, leader);
  Shared.api().emitCustomEvent("group-pvm:started", { players: [...lobby.players], activity: "the Tombs of Amascut" });
  for (const member of raid.players) {
    if (member === leader) continue;
    member.sendMessage(`${Shared.displayName(leader)} has entered the Tombs of Amascut. Step inside to join ${Shared.pronoun(leader)}...`);
    member.getPacketSender().sendVarbit(VARBIT.PARTY_STATUS, 2);
  }
  return raid;
}

module.exports = {
  restoreAfterBoss,
  ATTR_KILL_COUNTS,
  STAGE,
  ATTR_RAID,
  Room,
  Raid,
  registerRoom,
  onRaidArea,
  suppressBossTableDrops,
  raidOf,
  roomOf,
  begin,
  raids,
  absentees,
  ATTR_LOGOUT,
  tombsDeaths,
  diedAway,
  killCounts,
  statsOf,
  ATTR_STATS,
  MAX_TEAM_SIZE,
  removeRaidItems,
  registerRaidItems,
  isRaidItem,
  styleMethod,
  walkThrough,
  START_POINTS,
  TOTAL_POINTS_CAP,
};
