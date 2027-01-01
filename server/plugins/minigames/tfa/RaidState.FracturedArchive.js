"use strict";

/**
 * A raid in progress: the party, its private copy of the Archive, the room it has reached, the
 * HUD (tfa_hud, 974), deaths and spectating, wipes, abandoning and coming back after a logout.
 *
 * Captured (docs/fractured-archive.md):
 * - Entering: "You enter the Archive...", a fade, hpbar_hud_show_extra_bar 0, the move three
 *   ticks later, the fade back two after that and the HUD two after that: 974 on
 *   overlay_atmosphere, the names (10042), the timer (10036) and each slot's state.
 * - A death in a challenge: "You have died. Total deaths: N." (the others see the name), "You
 *   will respawn when your party completes or fails the challenge." while anyone still fights,
 *   then "Spectating the room..." at the room's corner, tfa_client_spectate_mode 1 and the side
 *   tabs back without the inventory and combat tabs. Items are kept.
 * - A wipe, two ticks after the last death: the boss bar cleared, "You failed to survive the
 *   Fractured Archive.", a fade and jingle 90; three ticks later everyone is in the lobby in
 *   front of the door, and their items went as a death would take them (a gravestone there).
 * - Abandoning by the exit: a warning, "Abandon the raid?", "You abandon the raid and leave the
 *   Fractured Archive.", a fade and the move three ticks later.
 * Estimates: who goes in first (the leader, as in the Theatre of Blood), teleports being blocked,
 * a logout in a challenge counting as a death, and what happens when a room is won.
 */

const Shared = require("./Shared.FracturedArchive");
const { staying, taken } = require("../../world/Landing");
const Parties = require("./Parties.FracturedArchive");

const { UNSAFE_DEATH_EVENT } = require("../../world/gravestones/Extras.Gravestones");

const { SCRIPT, SLOT, TILE, MUSIC } = Shared;

const ATTR_RAID = "fractured-archive:raid";
/** Saved: the raid a player logged out of, and whether they were in a challenge. */
const ATTR_LOGOUT = "fractured-archive:logout";
/** Saved: total deaths, for "Total deaths: N." (it counts across raids on live). */
const ATTR_DEATHS = "fractured-archive:deaths";

/** Captured timings, in ticks. */
const ENTER_MOVE_DELAY = 3;
const ENTER_FADE_IN_DELAY = 5;
const ENTER_HUD_DELAY = 7;
const WIPE_DELAY = 2;
const WIPE_MOVE_DELAY = 3;
const LEAVE_MOVE_DELAY = 3;
/** The most a wipe waits for a death that never ends (ours). */
const DEATH_WAIT_TICKS = 10;

/** Between rooms (captured): the move four ticks after the fade, the HUD two ticks later. */
const ROOM_MOVE_DELAY = 4;
const ROOM_HUD_DELAY = 2;
/** The Alliance Navigator steps in three ticks after a boss falls (captured). */
const NAVIGATOR_DELAY = 3;

const STAGE = { IDLE: "idle", STARTED: "started", COMPLETED: "completed" };

/** Ticks as live prints them: m:ss.ss, a tick being 0.6 seconds (.00/.20/.40/.60/.80). */
function formatTime(ticks) {
  const centis = Math.max(0, ticks) * 60;
  const minutes = Math.floor(centis / 6000);
  const seconds = ((centis % 6000) / 100).toFixed(2).padStart(5, "0");
  return `${minutes}:${seconds}`;
}

const raids = new Map();
const roomTypes = new Map();
let nextRaidId = 1;
let AreaClass = null;

function registerRoom(key, RoomClass) {
  roomTypes.set(key, RoomClass);
}

function raidOf(player) {
  const raid = player?.getAttribute?.(ATTR_RAID);
  return raid && raids.get(raid.id) === raid ? raid : null;
}

/**
 * The room a player is in. `raid.room` is the one the party has reached, which the first member to
 * travel on changes: whatever takes someone out of a room asks for this one.
 */
function roomOf(player) {
  const raid = raidOf(player);
  return raid?.rooms.get(raid.member(player).roomKey) ?? null;
}

function areaClass() {
  if (AreaClass) return AreaClass;
  const { PrivateArea, Boundary } = Shared.core();
  const { ARCHIVE_BOXES, ARCHIVE_PLANES } = Shared;
  AreaClass = class FracturedArchiveArea extends PrivateArea {
    /** Whatever opened it (a chat option runs as no plugin): Deadman knows a raid by it. */
    pluginName = "FracturedArchive";

    constructor(raid) {
      super(ARCHIVE_BOXES.flatMap((box) => ARCHIVE_PLANES.map((z) => new Boundary(box.minX, box.maxX, box.minY, box.maxY, z))));
      this.raid = raid;
    }

    getName() {
      return "The Fractured Archive";
    }

    isMulti() {
      return true;
    }

    allowSummonPet() {
      return false;
    }

    /** Not the engine's: that ends an instance with its last player, but this one lasts as long as the raid. */
    postLeave(mobile, logout) {
      if (mobile.isPlayer?.()) this.raid.onAreaLeave(mobile.getAsPlayer(), logout);
      this.remove(mobile);
    }

    process() {
      this.raid.processOnce();
    }

    /** A walk click mid roll or hop: the room may chain another (Ezekiel's rolls, Ocellus' stones). */
    handleForcedWalk(player, destination) {
      return this.raid.room?.forcedWalk?.(player, destination) === true;
    }

    canTeleport(player) {
      Shared.mesbox(player, "You can't teleport out of the Archive.");
      return false;
    }

    /** Spectators and a room's scripted NPCs take no part in the fighting; then the room decides. */
    canAttack(attacker, target, method) {
      if (attacker?.__tfaScripted) return false;
      if (attacker?.isPlayer?.() && this.raid.member(attacker)?.dead) return false;
      if (target?.isPlayer?.() && this.raid.member(target)?.dead) return false;
      return this.raid.room?.canAttack?.(attacker, target, method) ?? null;
    }
  };
  return AreaClass;
}

class Member {
  constructor() {
    /** The room the player is in, or null while still on their way in. */
    this.roomKey = null;
    /** In the challenge since it started (the dead watch until it ends). */
    this.fighting = false;
    this.dead = false;
    /** The party slot spectated (0-7), or -1 for the room. */
    this.spectating = -1;
    this.hud = new Map();
    this.hudOpen = false;
    /** The raid's attempt counted in the records (on the first arrival). */
    this.counted = false;
    /** Between two rooms (the fade): the HUD shows the slot as away. */
    this.moving = false;
    /** The key of the room they are on their way to. */
    this.goingTo = null;
    /** Said "Yes, abandon the raid.", and is on their way out. */
    this.gaveUp = false;
  }
}

// ---------------------------------------------------------------- rooms

/** Shared room behaviour: the challenge's stage, its NPCs and locs, deaths, cleanup. */
class Room {
  constructor(raid, def) {
    this.raid = raid;
    this.def = def;
    this.stage = STAGE.IDLE;
    this.npcs = new Set();
    this.objects = [];
    this.taskKey = {};
    this.startCycle = 0;
    /** The party size the room scaled for, fixed as the challenge starts (at least two, Wiki). */
    this.size = 2;
    this.destroyed = false;
  }

  get key() {
    return this.def.key;
  }

  get area() {
    return this.raid.area;
  }

  /** The world tile for one of the room's real-map tiles (the Nexus maps them into its instance). */
  worldLoc(tile) {
    return Shared.loc(tile);
  }

  /** Where someone who comes in, comes back or gets up stands. */
  arrivalTile() {
    return this.def.arrival;
  }

  isStarted() {
    return this.stage === STAGE.STARTED;
  }

  isCompleted() {
    return this.stage === STAGE.COMPLETED;
  }

  /** Whether someone who arrives now, or comes back, takes part in the fight. */
  takesFighters() {
    return this.isStarted();
  }

  /** Called once when the party reaches the room. */
  build() {
    this.size = this.raid.partySize();
    this.onBuild();
  }

  /**
   * A value from a captured per-party-size table ({ 2: ..., 3: ..., 4: ..., 5: ... }). Below
   * two counts as two (Wiki); past the largest captured size it grows by the last step
   * (an estimate).
   */
  scaled(table, size = this.size) {
    const sizes = Object.keys(table).map(Number).sort((a, b) => a - b);
    const wanted = Math.max(sizes[0], size);
    if (table[wanted] !== undefined) return table[wanted];
    const last = sizes[sizes.length - 1];
    const step = table[last] - table[sizes[sizes.length - 2] ?? last];
    return table[last] + step * (wanted - last);
  }

  /** Sets an NPC's maximum and current hitpoints. */
  setHitpoints(npc, hitpoints) {
    npc.setMaxHitpoints(hitpoints);
    npc.setHitpoints(hitpoints);
  }

  onBuild() {}

  onStart() {}

  onComplete() {}

  tick() {}

  later(ticks, action) {
    return Shared.later(this.taskKey, ticks, () => {
      if (!this.destroyed) action();
    });
  }

  repeat(ticks, action) {
    return Shared.repeat(this.taskKey, ticks, () => !this.destroyed && action() !== false);
  }

  placeObject(objectId, tile, type = 10, face = 0) {
    const { GameObject, ObjectManager } = Shared.core();
    const object = new GameObject(objectId, Shared.loc(tile), type, face, this.area);
    ObjectManager.register(object, true);
    this.objects.push(object);
    return object;
  }

  removeObject(object) {
    if (!object) return;
    Shared.core().ObjectManager.deregister(object, true);
    this.objects = this.objects.filter((other) => other !== object);
  }

  /** Swaps a placed loc for another on the same tile (a mushroom growing, a door). */
  replaceObject(object, objectId) {
    const location = object.getLocation();
    const tile = { x: location.getX(), y: location.getY(), z: location.getZ() };
    this.removeObject(object);
    return this.placeObject(objectId, tile, object.getType(), object.getFace());
  }

  /**
   * Spawns one of the room's NPCs. `scripted` NPCs move and attack only as the room drives them;
   * `fadeIn` fades it in over that many client cycles (OSRS npc transparency, as live spawns most
   * of the raid's NPCs).
   */
  spawn(npcId, tile, { face, scripted = false, fadeIn = 0 } = {}) {
    const npc = Shared.api().spawnNpc({ id: npcId, x: tile.x, y: tile.y, z: tile.z ?? 0, wanderRadius: 0, face });
    if (!npc) return null;
    npc.__skipDefaultRespawn = true;
    npc.__tfaRoom = this;
    if (scripted) {
      npc.__tfaScripted = true;
      npc.setScriptedMovement?.(true);
      npc.setFlag?.("combat:no-retaliate");
      // It keeps facing its target at any range (else the engine turns it back to its spawn facing).
      npc.setFlag?.("interaction:keep");
      // Its hitpoints are the room's to keep (the Guardian's shield and health).
      npc.setFlag?.("combat:no-regen");
      // Players don't block a boss's walk: it steps through and over them, as OSRS's do.
      npc.setFlag?.("movement:walk-through-entities");
    }
    this.area.add(npc);
    this.npcs.add(npc);
    if (fadeIn > 0) npc.fade(0, { from: 255, endCycles: fadeIn });
    return npc;
  }

  despawn(npc) {
    if (!npc) return;
    this.npcs.delete(npc);
    this.area.detach(npc);
    Shared.api().removeNpc(npc);
  }

  /** Party members in this room, alive, who are taking part in the challenge. */
  fighters() {
    return this.raid.players.filter((player) => {
      const member = this.raid.member(player);
      return member.roomKey === this.key && member.fighting && !member.dead && player.getHitpoints() > 0
        && this.raid.contains(player);
    });
  }

  roomPlayers() {
    return this.raid.players.filter((player) => this.raid.member(player).roomKey === this.key);
  }

  /**
   * The challenge starts for everyone in the room. Captured: only the Archive Guardian says
   * "Challenge started"; the other bosses just start (their bar and music).
   */
  start() {
    if (this.stage !== STAGE.IDLE) return;
    this.stage = STAGE.STARTED;
    this.startCycle = Shared.cycle();
    this.size = this.raid.partySize();
    this.raid.smallestSize = Math.min(this.raid.smallestSize ?? this.size, this.size);
    for (const player of this.roomPlayers()) {
      this.raid.member(player).fighting = true;
      if (this.def.announce) player.sendMessage(`Challenge started: ${this.def.name}.`);
      if (this.def.music) {
        Shared.api().emitCustomEvent("music:unlock-track", { player, trackId: this.def.music });
        player.getPacketSender().sendSong(this.def.music);
      }
      Shared.api().emitCustomEvent("fractured-archive:record", { player, category: this.key, field: "attempts" });
    }
    this.raid.challengeStarted(this);
    this.onStart();
  }

  /**
   * The challenge is won (captured): "Challenge complete: X. Duration: .. Total: ..", every
   * member back to full health (the dead get up), the music stops, and the Alliance Navigator
   * steps in three ticks later to lead the way back (the Archive Guardian and Ocellus have their
   * own ends).
   */
  complete() {
    if (this.stage !== STAGE.STARTED) return;
    this.stage = STAGE.COMPLETED;
    const raid = this.raid;
    const now = Shared.cycle();
    raid.challengeEnded(this);
    const duration = formatTime(now - this.startCycle);
    const total = formatTime(raid.elapsed());
    for (const player of this.roomPlayers()) {
      const member = raid.member(player);
      member.fighting = false;
      player.sendMessage(`Challenge complete: ${this.def.name}. Duration: <col=ef1020>${duration}</col>. Total: <col=ef1020>${total}</col>`);
      if (member.dead) raid.respawn(player, this);
      raid.restore(player);
      player.getPacketSender().sendSong(MUSIC.IN_RAID);
      Shared.api().emitCustomEvent("fractured-archive:record", { player, category: this.key, field: "completions" });
      Shared.api().emitCustomEvent("fractured-archive:record-time", { player, category: this.key, size: this.size, ticks: now - this.startCycle });
    }
    if (this.def.navigator) this.later(NAVIGATOR_DELAY, () => this.callNavigator());
    this.onComplete();
    raid.roomCompleted(this);
    Shared.api().emitCustomEvent("fractured-archive:room-complete", { raid, room: this.key, players: [...raid.players] });
  }

  /**
   * A player reached the room. A boss room with `autoStart` starts that many ticks after the
   * first arrival (captured for Bork: six; the others' bars started 5-12 ticks in).
   */
  onArrive() {
    if (this.def.autoStart === undefined || this.startScheduled || this.stage !== STAGE.IDLE) return;
    this.startScheduled = true;
    this.later(this.def.autoStart, () => this.start());
  }

  // ---------------------------------------------------------------- the boss bar

  /** The boss bar for everyone fighting here: its npc, maximum and colours (default red/green). */
  showBar(npcId, maximum, colours) {
    this.bar = { npcId, current: maximum, maximum, colours };
    for (const player of this.fighters()) Shared.api().emitCustomEvent("boss-hud:show", { player, npcId, current: maximum, maximum, colours });
  }

  /** The bar's value, sent when it changes. */
  barTo(current, extra = {}) {
    if (!this.bar) return;
    const value = Math.max(0, Math.round(current));
    if (value === this.bar.current && !extra.force) return;
    this.bar.current = value;
    for (const player of this.fighters()) Shared.api().emitCustomEvent("boss-hud:update", { player, current: value, ...extra });
  }

  /** The second bar under the first (the Smorks, Ocellus' first phase). */
  extraBar(current, maximum, colours) {
    for (const player of this.fighters()) Shared.api().emitCustomEvent("boss-hud:extra", { player, current: Math.max(0, Math.round(current)), maximum, colours });
  }

  /** The bars fade out and go (captured: hp_hud_fade_out, then the values cleared). */
  hideBars() {
    this.bar = null;
    for (const player of this.roomPlayers()) Shared.api().emitCustomEvent("boss-hud:hide", { player });
  }

  /** The Alliance Navigator fades in at the arena's edge (captured): "Follow" goes back to the Nexus. */
  callNavigator() {
    this.navigator = this.spawn(Shared.id("npc", "NAVIGATOR"), this.def.navigator, { face: Shared.core().Direction.EAST.getId(), fadeIn: 30 });
  }

  /** The challenge is lost: the room goes quiet (the raid moves everyone out). */
  fail() {
    this.stage = STAGE.COMPLETED;
    Shared.core().TaskManager.cancelTasks(this.taskKey);
    this.onFail?.();
  }

  // ---------------------------------------------------------------- combat helpers

  /**
   * A boss attack in one style: accuracy rolled (unless `accurate`), damage up to `maxHit`.
   * The matching protection prayer lets `prayerMultiplier` of it through (none by default);
   * `prayable: false` ignores prayer.
   */
  styledHit(npc, target, style, maxHit, delay, { accurate = false, prayerMultiplier = 0, prayable = true } = {}) {
    const { PendingHit, CombatFactory } = Shared.core();
    const hit = new PendingHit(npc, target, styleMethod(style), { delay, rollAccuracy: !accurate });
    CombatFactory.applyStyleDamage(hit, Math.max(0, Math.floor(maxHit)), { bypassProtectionPrayer: true });
    if (prayable && target.isPlayer?.() && Shared.isProtected(target, style)) {
      hit.multiplyRolls(prayerMultiplier);
    }
    return hit;
  }

  /** Queues a styled hit on a player, for attacks outside the boss's own combat swing. */
  strike(npc, player, style, maxHit, delay, options) {
    const hit = this.styledHit(npc, player, style, maxHit, delay, options);
    // Due now, it lands now: queued, it would wait for the player's next turn (a tick late,
    // as rooms tick after it). A later one is due on its own tick's turn, as it should be.
    if (delay <= 0) {
      Shared.core().CombatFactory.executeHit(hit);
      return hit;
    }
    player.getCombat().getHitQueue().addPendingHit(hit, Shared.cycle() + delay);
    return hit;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    Shared.core().TaskManager.cancelTasks(this.taskKey);
    for (const npc of [...this.npcs]) this.despawn(npc);
    const { ObjectManager } = Shared.core();
    for (const object of this.objects) ObjectManager.deregister(object, true);
    this.objects = [];
  }
}

// ---------------------------------------------------------------- the raid

class Raid {
  constructor(party, leader) {
    this.id = nextRaidId++;
    this.party = party;
    party.raid = this;
    // Ours: the party is settled as its leader goes in. The board takes no applications for it from here on
    // (Parties' rightsOf), so the ones still waiting end too.
    party.applicants = [];
    /** The client's tfa_mycontroller while inside (an opaque number on live). */
    this.controller = 0x3000000 + this.id;
    this.players = [];
    this.members = new Map();
    /** Members who logged out, by username: { fight, room }, whether they fell by it and in which room. */
    this.away = new Map();
    /** The party when the leader went in: the HUD keeps their slots. */
    this.roster = [...party.members];
    this.area = new (areaClass())(this);
    this.room = null;
    /** Every room built and still in use, by key; `room` is the one the party has reached. */
    this.rooms = new Map();
    /** The raid's clock (10036): from the first challenge, never reset, stopped after Ocellus. */
    this.raidStart = -1;
    this.finishedTicks = -1;
    /**
     * The smallest party that any challenge of the raid was scaled for, taken as each one starts. A
     * wipe ends the raid, so every challenge it holds was won once the vault asks.
     */
    this.smallestSize = null;
    /** Bosses beaten past the Guardian (0-3), and the side taken through each section. */
    this.section = 0;
    this.path = {};
    /** Spectators from outside (Spectate.*), by player: the HUD and room view without fighting. */
    this.watchers = new Map();
    this.lastCycle = -1;
    this.over = false;
    /** Wiped, with everyone moved out in a moment: nobody who logs in comes back to it. */
    this.failing = false;
    // Only the leader is in; the others join as they go through the door themselves.
    this.add(leader);
    raids.set(this.id, this);
  }

  member(player) {
    let member = this.members.get(player);
    if (!member) {
      member = new Member();
      this.members.set(player, member);
    }
    return member;
  }

  hasMember(player) {
    return this.players.includes(player);
  }

  /** Inside, or logged out in there: `rejoin` puts them back while the raid lasts. */
  keepsPlaceOf(player) {
    return this.hasMember(player) || this.away.has(player.getUsername());
  }

  /** A member's or an outside spectator's HUD state. */
  viewState(player) {
    return this.members.get(player) ?? this.watchers.get(player) ?? null;
  }

  /** Everyone who sees the HUD: the party in the Archive and the outside spectators. */
  viewers() {
    return [...this.players, ...this.watchers.keys()];
  }

  /** Members still outside can go in until the Archive Guardian is touched. */
  canJoin() {
    return !this.over && this.raidStart < 0;
  }

  /** Someone still in the fade on the way in, or null. */
  get arriving() {
    return this.players.find((player) => this.member(player).roomKey === null) ?? null;
  }

  /** The party size bosses scale for: the members in the raid, at least two (Wiki). */
  partySize() {
    return Math.max(2, this.players.length);
  }

  /** Ticks since the first challenge started (frozen once the raid is finished). */
  elapsed() {
    if (this.raidStart < 0) return 0;
    return this.finishedTicks >= 0 ? this.finishedTicks : Shared.cycle() - this.raidStart;
  }

  add(player) {
    if (!this.players.includes(player)) this.players.push(player);
    player.setAttribute(ATTR_RAID, this);
    this.member(player);
  }

  /** How far into the raid a room is: a boss, the Nexus after it, the next boss. */
  progressOf(key) {
    if (key === "GUARDIAN") return 0;
    if (key === "HUB") return 2 * this.section + 1;
    if (key === "OCELLUS") return 8;
    return key === "VAULT" ? 9 : 2 * ROOMS[key].section;
  }

  /**
   * The room for a key, built the first time the party reaches it. It becomes the current one, unless
   * the party is further on: a member who follows later must not take the raid back from its fight.
   */
  buildRoom(key) {
    let room = this.rooms.get(key);
    if (!room) {
      const RoomClass = roomTypes.get(key) ?? Room;
      room = new RoomClass(this, ROOMS[key]);
      this.rooms.set(key, room);
      room.build();
    }
    if (!this.room || this.progressOf(key) >= this.progressOf(this.room.key)) this.room = room;
    return room;
  }

  /**
   * A room stands from the first click that leads to it until nobody needs it: its NPCs, locs and
   * tasks, and the Nexus' instance with it. This takes down the ones that the party has left behind
   * and that nobody is in, on the way to or watching. The party's own room stays, also while it is
   * empty, and `dispose` takes the rest.
   */
  pruneRooms() {
    const needed = new Set([this.room?.key]);
    for (const player of this.players) needed.add(this.member(player).roomKey).add(this.member(player).goingTo);
    for (const watcher of this.watchers.values()) needed.add(watcher.parkedIn).add(watcher.roomKey);
    for (const [key, room] of [...this.rooms]) {
      if (needed.has(key)) continue;
      room.destroy();
      this.rooms.delete(key);
    }
  }

  /**
   * From one room to another (captured): a fade, the move four ticks later, the HUD again two
   * ticks after that. `tile` overrides the room's arrival (the Nexus, beside the door taken).
   */
  moveTo(player, key, tile) {
    if (!this.players.includes(player)) return;
    const room = this.buildRoom(key);
    const member = this.member(player);
    member.moving = true;
    member.goingTo = key;
    Shared.fade(player, true);
    player.getMovementQueue().reset().setBlockMovement(true);
    Shared.later(player, ROOM_MOVE_DELAY, () => {
      if (!this.players.includes(player) || this.over) return;
      member.moving = false;
      member.goingTo = null;
      member.roomKey = room.key;
      member.fighting = room.takesFighters();
      player.getMovementQueue().setBlockMovement(false);
      this.placeIn(player, room, tile ?? room.arrivalTile());
      Shared.fade(player, false);
      if (!room.isStarted()) player.getPacketSender().sendSong(MUSIC.IN_RAID);
      Shared.later(player, ROOM_HUD_DELAY, () => {
        if (this.players.includes(player)) this.openHud(player);
      });
      room.onArrive?.(player);
      this.pruneRooms();
      this.followWithWatchers(this.room);
    });
  }

  /**
   * A member found outside the Archive (alive, in a room, not between rooms) has left it some way
   * the raid didn't see (a death another plugin took, a teleport): they leave the raid, so
   * nothing keeps attacking them or showing them its HUD.
   */
  dropStrays() {
    for (const player of [...this.players]) {
      const member = this.members.get(player);
      if (!member?.roomKey || member.moving || member.dead || player.getForceMovement?.()) continue;
      if (this.contains(player)) continue;
      console.warn(`[FracturedArchive] ${player.getUsername()} left raid ${this.id} from outside it, at ${player.getLocation()}`);
      this.remove(player);
    }
  }

  // ---------------------------------------------------------------- areas

  /** Whether an area is one of this raid's: its own, or a room's instance (the Nexus). */
  ownsArea(area) {
    if (!area) return false;
    if (area === this.area) return true;
    for (const room of this.rooms.values()) if (room.area === area) return true;
    return false;
  }

  /** Whether a player is inside the raid's map (the Archive's squares or a room's instance). */
  contains(player) {
    return Shared.inArchive(player.getLocation()) || this.ownsArea(player.getArea?.());
  }

  /** Into a room's area (leaving another of the raid's) and onto one of its tiles. */
  placeIn(player, room, tile) {
    const target = room.area;
    const current = player.getArea?.();
    if (current !== target) {
      if (this.ownsArea(current) && !current.isDestroyed()) current.leave(player, false);
      target.enter(player);
    }
    player.moveTo(room.worldLoc(tile));
  }

  /** Out of whichever of the raid's areas the player is in. */
  leaveArea(player) {
    const area = player.getArea?.();
    if (this.ownsArea(area) && !area.isDestroyed()) area.leave(player, false);
  }

  // ---------------------------------------------------------------- outside spectators

  /**
   * A spectator from the Strategy board (captured): parked out of sight on local tile 62,1 of
   * the party's room, spectate mode 2, the side tabs closed and the HUD open; the external
   * spectator count (16425) goes up for everyone watching.
   */
  addWatcher(player) {
    if (this.over || this.watchers.has(player)) return false;
    const room = this.room;
    if (!room) return false;
    const watcher = { watcher: true, hud: new Map(), hudOpen: false, moving: true, spectating: -1, roomKey: room.key };
    this.watchers.set(player, watcher);
    Shared.fade(player, true);
    player.getMovementQueue().reset().setBlockMovement(true);
    Shared.later(player, ROOM_MOVE_DELAY, () => {
      if (this.watchers.get(player) !== watcher) return;
      this.park(player, room);
      watcher.parkedIn = room.key;
      watchView(player, room);
      watcher.moving = false;
      const sender = player.getPacketSender();
      sender.sendVarbit(Shared.id("varbit", "SPECTATE_MODE"), 2);
      sender.sendVarbit(Shared.id("varbit", "SPECTATE_SLOT"), 0);
      // Live closes side tabs 0-6; the inventory and combat tabs (as for the dead) are what
      // this server can put back afterwards.
      sender.closeSubInterface(Shared.id("component", "SIDE_INVENTORY"));
      sender.closeSubInterface(Shared.id("component", "SIDE_COMBAT"));
      player.sendMessage("Spectating the room. Click a fighting player's health display to spectate them.");
      Shared.fade(player, false);
      Shared.later(player, ROOM_HUD_DELAY, () => {
        if (this.watchers.get(player) === watcher) this.openHud(player);
      });
      this.sendWatcherCount();
    });
    return true;
  }

  park(player, room) {
    const at = room.def.spectate ?? TILE.SPECTATE;
    this.placeIn(player, room, { x: Math.floor(at.x / 64) * 64 + 62, y: Math.floor(at.y / 64) * 64 + 1, z: at.z ?? 0 });
    player.setUntargetable(true);
    player.getCombat().reset();
  }

  /** The party reached another room: the spectators follow, the slot they watched kept. */
  followWithWatchers(room) {
    for (const [player, watcher] of this.watchers) {
      if (watcher.roomKey === room.key) continue;
      watcher.roomKey = room.key;
      const slot = watcher.spectating;
      watcher.moving = true;
      player.getPacketSender().sendVarbit(Shared.id("varbit", "SPECTATE_SLOT"), 0);
      player.sendMessage("Spectating the room. Click a fighting player's health display to spectate them.");
      Shared.fade(player, true);
      Shared.later(player, ROOM_MOVE_DELAY, () => {
        if (this.watchers.get(player) !== watcher) return;
        this.park(player, room);
        watcher.parkedIn = room.key;
        this.pruneRooms();
        watchView(player, room);
        watcher.moving = false;
        Shared.fade(player, false);
        Shared.later(player, ROOM_HUD_DELAY, () => {
          if (this.watchers.get(player) !== watcher) return;
          this.openHud(player);
          if (slot >= 0) this.spectateSlot(player, slot);
        });
      });
    }
  }

  /** The HUD's Leave, a wipe or the party gone: back to the lobby (captured ~4117,5547). */
  removeWatcher(player) {
    const watcher = this.watchers.get(player);
    if (!watcher) return;
    this.watchers.delete(player);
    this.closeHud(player);
    this.leaveArea(player);
    this.pruneRooms();
    Shared.fade(player, true);
    Shared.later(player, ROOM_MOVE_DELAY, () => {
      player.getMovementQueue().setBlockMovement(false);
      player.setUntargetable(false);
      restoreTabs(player);
      player.moveTo(Shared.loc(TILE.SPECTATOR_LEAVE));
      Shared.fade(player, false);
      player.getPacketSender().sendSong(MUSIC.INTO_THE_ARCHIVE);
    });
    this.sendWatcherCount();
  }

  sendWatcherCount() {
    const count = this.watchers.size;
    for (const viewer of this.viewers()) viewer.getPacketSender().sendVarbit(Shared.named("varbit", "tfa_client_num_external_spectators"), count);
  }

  /** A room's challenge was won: the Nexus' next section opens (Hub.*), the raid ends after Ocellus. */
  roomCompleted(room) {
    this.forgiveAwayFalls(room);
    if (!room.def.section) return;
    this.section = Math.max(this.section, room.def.section);
    // Someone who stayed behind in the Nexus keeps it standing with the last visit's doors.
    this.rooms.get("HUB")?.refurnish();
  }

  /**
   * A logout in a fight counts as a fall, and a won fight brings its dead back: so does it for the members
   * logged out in it. Their save keeps the logout (rejoin needs it while the raid lasts) but no longer as a
   * fall, or a raid that ended before the vault (everyone left after Ocellus, or gave up after a won
   * room) would take their items at login as a wipe does, though there was none.
   */
  forgiveAwayFalls(room) {
    const persistence = Shared.core().GameConstants?.PLAYER_PERSISTENCE;
    if (!persistence) return;
    for (const [name, away] of this.away) {
      if (!away.fight || away.room !== room.key) continue;
      const member = this.roster.find((other) => other.getUsername() === name);
      const raid = this.id;
      const update = (save) => {
        const left = save.attributes?.[ATTR_LOGOUT];
        if (left?.raid !== raid || !left.fight) return;
        save.attributes = { ...save.attributes, [ATTR_LOGOUT]: { ...left, fight: false } };
      };
      Promise.resolve()
        .then(() => persistence.updateOffline(name, update, "tfa-fall-forgiven", member?.getProfile()))
        .catch((error) => console.warn(`[fractured-archive] could not forgive ${name}'s logout in a won fight`, error));
    }
  }

  /** "The Fractured Archive: Total completion time: .." (captured), and the clock stops. */
  finish() {
    if (this.finishedTicks >= 0) return;
    this.finishedTicks = this.elapsed();
    for (const player of this.players) {
      player.sendMessage(`The Fractured Archive: Total completion time: <col=ef1020>${formatTime(this.finishedTicks)}</col>`);
      // Practice mode does not count as a raid completion (Wiki): no overall record, which the login check reads, and no miniquest.
      if (this.party?.mode === Parties.MODE.PRACTICE) continue;
      Shared.api().emitCustomEvent("fractured-archive:record", { player, category: "overall", field: "completions" });
      Shared.api().emitCustomEvent("fractured-archive:record-time", { player, category: "overall", size: this.partySize(), ticks: this.finishedTicks });
      Shared.api().emitCustomEvent("fractured-archive:raid-complete", { player });
    }
  }

  /** Hitpoints and prayer back to full (captured: every slot back to full health on a win). */
  restore(player) {
    const { Skill } = Shared.core();
    const skills = player.getSkillManager();
    for (const skill of [Skill.HITPOINTS, Skill.PRAYER]) {
      if (skills.getCurrentLevel(skill) < skills.getMaxLevel(skill)) skills.setCurrentLevel(skill, skills.getMaxLevel(skill), true);
    }
  }

  /** In through the Archive Door: the fade, then the Archive (all timings captured). */
  enter(player) {
    if (!this.players.includes(player)) {
      if (!this.party.has(player) || !this.canJoin()) return false;
      this.add(player);
    }
    if (this.member(player).roomKey) return false;
    if (!this.room) this.buildRoom("GUARDIAN");
    const sender = player.getPacketSender();
    sender.sendConfig(Shared.id("varp", "SHOW_EXTRA_BAR"), 0);
    player.sendMessage("You enter the Archive...");
    Shared.api().emitCustomEvent("fractured-archive:miniquest-stage", { player, stage: 4 });
    sender.closeSubInterface(Shared.id("component", "OVERLAY_HUD"));
    Shared.fade(player, true);
    Shared.api().emitCustomEvent("boss-hud:reset", { player });
    player.getMovementQueue().reset().setBlockMovement(true);
    const coming = staying(player);
    Shared.later(player, ENTER_MOVE_DELAY, () => {
      if (coming()) this.arrive(player, this.room);
      else this.neverCameIn(player);
    });
    return true;
  }

  /** Dead or taken elsewhere on the way in: out of the raid again. In the lobby the party is still theirs. */
  neverCameIn(player) {
    if (this.over || !this.players.includes(player)) return;
    // A death or a teleport that has them frees them itself.
    if (!taken(player)) player.getMovementQueue().setBlockMovement(false);
    Shared.fade(player, false);
    this.remove(player, true);
    Shared.api().emitCustomEvent("fractured-archive:stayed-out", { player });
  }

  arrive(player, room) {
    if (this.over || !this.players.includes(player)) return;
    const member = this.member(player);
    if (player.getArea?.() !== this.area) this.area.enter(player);
    player.getMovementQueue().setBlockMovement(false);
    player.moveTo(Shared.loc(room.def.arrival));
    if (!member.counted) {
      member.counted = true;
      record(player, "overall", "attempts");
    }
    member.roomKey = room.key;
    player.getPacketSender().sendConfig(Shared.id("varp", "CONTROLLER"), this.controller);
    player.getPacketSender().sendClientScript(SCRIPT.RAID_ENTER);
    Shared.later(player, ENTER_FADE_IN_DELAY - ENTER_MOVE_DELAY, () => {
      if (!this.players.includes(player)) return;
      Shared.fade(player, false);
      player.getPacketSender().sendSong(MUSIC.IN_RAID);
    });
    Shared.later(player, ENTER_HUD_DELAY - ENTER_MOVE_DELAY, () => {
      if (this.players.includes(player)) this.openHud(player);
    });
    room.onArrive?.(player);
    this.refreshPartyStatus();
  }

  // ---------------------------------------------------------------- tick

  processOnce() {
    const now = Shared.cycle();
    if (now === this.lastCycle || this.over) return;
    this.lastCycle = now;
    this.dropStrays();
    if (this.room && !this.room.destroyed) this.room.tick();
    this.sendTimer();
    this.refreshStatuses();
  }

  // ---------------------------------------------------------------- HUD

  slotOf(player) {
    return this.roster.findIndex((other) => other.getUsername() === player.getUsername());
  }

  /** tfa_hud (974): the eight names, the viewer's slot (1-based), the timer and the slots. */
  openHud(player) {
    const sender = player.getPacketSender();
    const member = this.viewState(player) ?? this.member(player);
    sender.sendSubInterface(Shared.id("component", "OVERLAY_ATMOSPHERE"), Shared.id("iface", "HUD"), 1);
    sender.sendVarbit(Shared.id("varbit", "PARTY_SLOT"), member.watcher ? 0 : this.slotOf(player) + 1);
    const names = Array.from({ length: Shared.MAX_PARTY_SIZE }, (_, i) => (this.roster[i] ? Shared.displayName(this.roster[i]) : ""));
    sender.sendClientScript(SCRIPT.HUD_NAMES, ...names);
    member.hud.clear();
    member.hudOpen = true;
    this.sendTimer(player);
    this.refreshStatuses();
  }

  closeHud(player) {
    const sender = player.getPacketSender();
    const member = this.members.get(player);
    if (member) member.hudOpen = false;
    sender.closeSubInterface(Shared.id("component", "OVERLAY_ATMOSPHERE"));
    sender.sendVarbit(Shared.id("varbit", "PARTY_SLOT"), 0);
    sender.sendVarbit(Shared.id("varbit", "SPECTATE_MODE"), 0);
    sender.sendVarbit(Shared.id("varbit", "SPECTATE_SLOT"), 0);
    for (const varbit of Shared.ids().varbit.SLOTS) sender.sendVarbit(varbit, 0);
  }

  /** 10036 (captured): (0, 1) before the first challenge, (ticks, 0) from then on, (ticks, 1) once finished. */
  sendTimer(only) {
    const running = this.raidStart >= 0 && this.finishedTicks < 0;
    const ticks = this.elapsed();
    for (const player of only ? [only] : this.viewers()) {
      const member = this.viewState(player);
      if (!member?.hudOpen || member.moving) continue;
      player.getPacketSender().sendClientScript(SCRIPT.HUD_TIMER, ticks, running ? 0 : 1);
    }
  }

  challengeStarted() {
    if (this.raidStart < 0) this.raidStart = Shared.cycle();
    this.refreshPartyStatus();
  }

  challengeEnded() {}

  /** A slot: 1-27 health, 30 dead, 31 not in the room (ToB's scale; the HUD script reads it so). */
  statusOf(player) {
    const member = this.members.get(player);
    if (!member || member.moving || !this.room || member.roomKey !== this.room.key) return SLOT.AWAY;
    if (member.dead || player.getHitpoints() <= 0) return SLOT.DEAD;
    const { Skill } = Shared.core();
    const max = Math.max(1, player.getSkillManager().getMaxLevel(Skill.HITPOINTS));
    const current = Math.min(max, player.getHitpoints());
    return 1 + Math.round((SLOT.HEALTH_MAX - 1) * (current / max));
  }

  refreshStatuses() {
    const statuses = Array.from({ length: Shared.MAX_PARTY_SIZE }, (_, i) => {
      const player = this.roster[i];
      if (!player) return SLOT.EMPTY;
      const live = this.players.find((other) => other.getUsername() === player.getUsername());
      return live ? this.statusOf(live) : SLOT.AWAY;
    });
    const varbits = Shared.ids().varbit.SLOTS;
    for (const viewer of this.viewers()) {
      const member = this.viewState(viewer);
      if (!member?.hudOpen) continue;
      statuses.forEach((status, i) => {
        if (member.hud.get(i) === status) return;
        member.hud.set(i, status);
        viewer.getPacketSender().sendVarbit(varbits[i], status);
      });
    }
  }

  /** The lobby overlay's "Step Inside Now!" for members not in yet, while they still can. */
  refreshPartyStatus() {
    for (const player of this.party.members) {
      if (this.hasMember(player)) continue;
      player.getPacketSender().sendVarbit(Shared.id("varbit", "PARTY_STATUS"), this.canJoin() ? 2 : 1);
    }
  }

  /** A member who never came in left the party: their HUD slot goes. */
  dropFromRoster(player) {
    this.roster = this.roster.filter((other) => other.getUsername() !== player.getUsername());
    for (const other of this.players) if (this.member(other).hudOpen) this.openHud(other);
  }

  // ---------------------------------------------------------------- deaths

  /**
   * A death in the Archive. In a challenge that isn't won, the player watches from the corner
   * until it ends; otherwise they get up at the room's entrance.
   */
  onPlayerDied(player) {
    const member = this.member(player);
    const room = roomOf(player);
    const deaths = (Number(player.getAttribute(ATTR_DEATHS)) || 0) + 1;
    player.setAttribute(ATTR_DEATHS, deaths);
    record(player, "overall", "deaths");
    if (room) record(player, room.key, "deaths");
    player.sendMessage(`You have died. Total deaths: <col=ff0000>${deaths}</col>.`);
    for (const other of this.players) {
      if (other !== player) other.sendMessage(`<col=ff0000>${Shared.displayName(player)}</col> has died. Total deaths: <col=ff0000>${deaths}</col>.`);
    }
    if (!room?.isStarted() || !member.fighting) {
      player.moveTo(room ? room.worldLoc(room.arrivalTile()) : Shared.loc(TILE.RAID_ARRIVAL));
      this.checkWipe();
      return;
    }
    member.dead = true;
    this.loseRetrievals(player);
    this.deathCount = (this.deathCount ?? 0) + 1;
    if (room.fighters().length > 0) player.sendMessage("You will respawn when your party completes or fails the challenge.");
    this.spectate(player, room);
    this.checkWipe();
  }

  /**
   * Wiki (The Fractured Archive, Death mechanics): "Dying in the Fractured Archive causes the contents of an Item
   * Retrieval Service to be lost", whether or not the party goes on.
   */
  loseRetrievals(player) {
    Shared.api().emitCustomEvent(UNSAFE_DEATH_EVENT, { player });
  }

  /** At the room's corner, out of the fight, with the inventory and combat tabs closed. */
  spectate(player, room) {
    const member = this.member(player);
    member.spectating = -1;
    player.sendMessage("Spectating the room. Click a fighting player's health display to spectate them.");
    player.moveTo(room.worldLoc(room.def.spectate ?? TILE.SPECTATE));
    watchView(player, room);
    player.getMovementQueue().setBlockMovement(true).reset();
    player.setUntargetable(true);
    player.getCombat().reset();
    const sender = player.getPacketSender();
    sender.sendVarbit(Shared.id("varbit", "SPECTATE_MODE"), 1);
    sender.sendVarbit(Shared.id("varbit", "SPECTATE_SLOT"), 0);
    closeTabs(player);
    Shared.api().emitCustomEvent("boss-hud:hide", { player, fade: false, afterTicks: 0 });
  }

  /** The HUD's "Spectate" on a slot (0-7), or the whole room (-1). */
  spectateSlot(player, slot) {
    const member = this.viewState(player);
    if (!member || (!member.dead && !member.watcher)) return;
    const sender = player.getPacketSender();
    const target = slot >= 0 ? this.players.find((other) => other.getUsername() === this.roster[slot]?.getUsername()) : null;
    if (!target || this.member(target).dead) {
      member.spectating = -1;
      watchView(player, this.room);
      sender.sendVarbit(Shared.id("varbit", "SPECTATE_SLOT"), 0);
      player.sendMessage("Spectating the room. Click a fighting player's health display to spectate them.");
      sender.closeSubInterface(Shared.id("component", "SIDE_INVENTORY"));
      return;
    }
    member.spectating = slot;
    watchView(player, this.room, target);
    sender.sendVarbit(Shared.id("varbit", "SPECTATE_SLOT"), slot + 1);
    player.sendMessage(`Spectating ${Shared.displayName(target)}. Click a fighting player's health display to spectate them.`);
    this.sendSpectatedInventory(player, target);
    const items = Shared.id("component", "SPECTATE_ITEMS");
    sender.sendSubInterface(Shared.id("component", "SIDE_INVENTORY"), Shared.id("iface", "SPECTATE_INVENTORY"), 1);
    // interface_invother_init: the spectated inventory (93, sent as another's), 4x7, "Ping".
    sender.sendClientScript(INVOTHER_INIT_SCRIPT, items, INVENTORY_INV, 4, 7, 0, -1, "Ping<col=ff9040>", "", "", "", "", 1);
    sender.sendInterfaceFlagsRange(items, 0, 27, (1 << 1) | (1 << 10));
  }

  /** The spectated player's inventory, as "another's" inventory (93 + 32768), as captured. */
  sendSpectatedInventory(viewer, target) {
    const items = target.getInventory().getItems();
    const slots = Array.from({ length: 28 }, (_, slot) => {
      const item = items[slot];
      return item && item.getId() > 0 && item.getAmount() > 0 ? { id: item.getId(), amount: item.getAmount() } : null;
    });
    viewer.getPacketSender().sendInventory(INVENTORY_INV + OTHER_INVENTORY, 28, slots);
  }

  /** Back on their feet at the room's entrance once the challenge is won. */
  respawn(player, room) {
    const member = this.member(player);
    member.dead = false;
    member.spectating = -1;
    restoreTabs(player);
    player.getMovementQueue().setBlockMovement(false);
    player.setUntargetable(false);
    player.getPacketSender().sendVarbit(Shared.id("varbit", "SPECTATE_MODE"), 0).sendVarbit(Shared.id("varbit", "SPECTATE_SLOT"), 0);
    player.moveTo(room.worldLoc(room.arrivalTile()));
  }

  /**
   * The raid fails once nobody in the challenge is standing. Someone still falling is waited for. Every death that ends asks
   * for itself, so an older question no longer counts; one that never ends holds the wipe for DEATH_WAIT_TICKS at most.
   */
  checkWipe(waited = false) {
    const room = this.room;
    if (this.over || !room?.isStarted()) return;
    if (room.fighters().length > 0) return;
    const deaths = this.deathCount;
    Shared.later(this, WIPE_DELAY, () => {
      if (this.over || this.room !== room || !room.isStarted() || room.fighters().length > 0 || this.deathCount !== deaths) return;
      if (waited || !this.someoneFalling()) this.fail();
      else Shared.later(this, DEATH_WAIT_TICKS, () => this.deathCount === deaths && this.checkWipe(true));
    });
  }

  someoneFalling() {
    return this.players.some((player) => !this.member(player).dead && player.isFinishingDeath?.() === true);
  }

  /** Everyone back in the lobby, their items lost as a death would take them (captured). */
  fail() {
    if (this.over) return;
    this.failing = true;
    this.room?.fail();
    const players = [...this.players];
    for (const player of players) {
      Shared.api().emitCustomEvent("boss-hud:hide", { player, fade: false, afterTicks: 0 });
      player.sendMessage("You failed to survive the Fractured Archive.");
      Shared.fade(player, true);
      player.getPacketSender().sendSong(MUSIC.IN_RAID).sendJingle(MUSIC.FAILED_JINGLE, 0);
    }
    Shared.later(this, WIPE_MOVE_DELAY, () => {
      // What each has in an open window joins their own items first, so no offer falls as its trade closes.
      for (const player of players) {
        if (this.players.includes(player)) Shared.api().emitCustomEvent("window-items:hold", { player });
      }
      for (const player of players) {
        if (!this.players.includes(player)) continue;
        const { fighting: fought, gaveUp } = this.member(player);
        record(player, "overall", "wipes");
        // Giving up has counted this raid as a failure already (`abandon`).
        if (!gaveUp) record(player, "overall", "failures");
        this.leaveArea(player);
        this.remove(player, !gaveUp);
        player.moveTo(Shared.loc(TILE.WIPE_RETURN));
        if (fought) Shared.core().PlayerDeathTask.loseItemsAsDeath(player, Shared.loc(TILE.WIPE_RETURN));
        else Shared.api().emitCustomEvent("window-items:return", { player });
        Shared.fade(player, false);
      }
      this.dispose();
    });
  }

  // ---------------------------------------------------------------- leaving

  /**
   * "Yes, abandon the raid.": out to the lobby; there's no coming back to this run. Not for a member
   * who has fallen in the fight, or is falling: they stay for its end, which settles their items (the
   * line is the Tombs of Amascut's for its dead; no recording has the Archive's).
   */
  abandon(player) {
    if (!this.players.includes(player)) return;
    if (this.member(player)?.dead || player.isFinishingDeath?.() === true) {
      Shared.mesbox(player, "A mysterious force prevents you from doing that.");
      return;
    }
    this.member(player).gaveUp = true;
    player.sendMessage("You abandon the raid and leave the Fractured Archive.");
    record(player, "overall", "failures");
    Shared.fade(player, true);
    player.getMovementQueue().reset().setBlockMovement(true);
    Shared.later(player, LEAVE_MOVE_DELAY, () => {
      player.getMovementQueue().setBlockMovement(false);
      if (!this.players.includes(player)) return;
      this.leaveArea(player);
      this.remove(player);
      player.moveTo(Shared.loc(TILE.LEAVE));
      Shared.fade(player, false);
      player.getPacketSender().sendSong(MUSIC.INTO_THE_ARCHIVE);
    });
  }

  /** Out through the vault's Rift once the raid is won: back to the lobby, as abandoning moves you. */
  leaveFinished(player) {
    if (!this.players.includes(player)) return;
    Shared.fade(player, true);
    player.getMovementQueue().reset().setBlockMovement(true);
    Shared.later(player, LEAVE_MOVE_DELAY, () => {
      player.getMovementQueue().setBlockMovement(false);
      if (!this.players.includes(player)) return;
      this.leaveArea(player);
      this.remove(player);
      player.moveTo(Shared.loc(TILE.LEAVE));
      Shared.fade(player, false);
      player.getPacketSender().sendSong(MUSIC.INTO_THE_ARCHIVE);
    });
  }

  /** Takes a player out of the raid, and out of their party unless they keep it: wiped with it, or never let in. */
  remove(player, keepsParty = false) {
    // The room settles what the player is owed (the vault's loot), wherever in the raid they are.
    this.room?.onPlayerGone?.(player);
    const member = this.members.get(player);
    // The fade into another room ends here. Someone who is just dying stays held by their death, which lets go itself.
    if (member?.moving && player.getHitpoints() > 0) player.getMovementQueue().setBlockMovement(false);
    if (member?.dead) {
      player.getMovementQueue().setBlockMovement(false);
      player.setUntargetable(false);
      restoreTabs(player);
    }
    this.players = this.players.filter((other) => other !== player);
    this.members.delete(player);
    player.setAttribute(ATTR_RAID, null);
    player.setAttribute(ATTR_LOGOUT, null);
    this.closeHud(player);
    Shared.api().emitCustomEvent("fractured-archive:left", { player, raid: this });
    player.getPacketSender().sendConfig(Shared.id("varp", "CONTROLLER"), -1);
    Shared.api().emitCustomEvent("boss-hud:hide", { player, fade: false, afterTicks: 0 });
    if (!keepsParty) this.party.remove(player);
    // Nobody left inside: the raid ends; anyone logged out finds no party when they return.
    if (this.players.length === 0) {
      this.dispose();
      return;
    }
    if (!keepsParty) Shared.api().emitCustomEvent("fractured-archive:party-changed", { party: this.party });
    this.pruneRooms();
    this.checkWipe();
  }

  onAreaLeave(player, logout) {
    if (logout && this.watchers.delete(player)) {
      this.pruneRooms();
      this.sendWatcherCount();
      return;
    }
    if (!this.players.includes(player)) return;
    if (logout) this.onLogout(player);
    // Into another of the raid's areas, or out of it some way it did not see: with nobody left inside, no tick asks.
    else Shared.later(this, 1, () => this.dropStrays());
  }

  /** A logout in a challenge counts as a death (estimate, as the Theatre of Blood); else it's safe. */
  onLogout(player) {
    if (this.member(player).gaveUp) {
      this.remove(player); // there is no way back into the raid they are leaving
      return;
    }
    // Before the save that follows, as in `remove`.
    this.room?.onPlayerGone?.(player);
    const member = this.member(player);
    const fight = !!this.room?.isStarted() && member.fighting && !member.dead;
    // Here, not on return: a fight the others win meanwhile no longer counts as a fall then (forgiveAwayFalls).
    if (fight) this.loseRetrievals(player);
    this.away.set(player.getUsername(), { fight: fight || member.dead, room: member.roomKey });
    player.setAttribute(ATTR_LOGOUT, { raid: this.id, fight: fight || member.dead });
    this.players = this.players.filter((other) => other !== player);
    this.members.delete(player);
    player.setAttribute(ATTR_RAID, null);
    if (this.players.length === 0) {
      this.dispose();
      return;
    }
    this.pruneRooms();
    this.checkWipe();
  }

  /** Back from a logout: into the party's room, and into its fight if one is on (ours), or watching it if they fell. */
  rejoin(player) {
    const away = this.away.get(player.getUsername());
    if (!away || this.over || this.failing) return false;
    this.away.delete(player.getUsername());
    player.setAttribute(ATTR_LOGOUT, null);
    this.add(player);
    this.party.members = this.party.members.map((other) => (other.getUsername() === player.getUsername() ? player : other));
    this.roster = this.roster.map((other) => (other.getUsername() === player.getUsername() ? player : other));
    const room = this.room;
    const member = this.member(player);
    member.roomKey = room.key;
    this.placeIn(player, room, room.arrivalTile());
    // Who fell in an earlier fight is up again: the others have won it since.
    const fell = away.fight && away.room === room.key;
    member.fighting = fell ? room.isStarted() : room.takesFighters();
    if (fell && member.fighting) {
      member.dead = true;
      this.spectate(player, room);
    }
    // The others' panels have them back; their own comes with their game window (`showAfterLogin`).
    this.refreshStatuses();
    // As for any arrival: the vault rolls the loot of a member who was away and shows them their chest.
    room.onArrive?.(player);
    return true;
  }

  /**
   * What a member back from a logout sees of the raid. A login's game window is sent after `rejoin`, and again as they
   * press Play on the welcome screen: it closes the panel and has every side tab, also those a spectator doesn't have.
   */
  showAfterLogin(player) {
    this.openHud(player);
    if (this.member(player).dead) closeTabs(player);
  }

  /** The raid's end, however it came: nothing that it built stays. */
  dispose() {
    if (this.over) return;
    for (const player of [...this.watchers.keys()]) this.removeWatcher(player);
    this.over = true;
    Shared.cancel(this);
    for (const room of this.rooms.values()) room.destroy();
    this.rooms.clear();
    this.room = null;
    if (!this.area.isDestroyed()) this.area.destroy();
    raids.delete(this.id);
    this.endForParty();
  }

  /**
   * The party outlives its raid: after a wipe (the 28 October 2026 update), and for the members who were still in the lobby
   * when the last raider left or logged out (ours). It's on the board again and can go in again. Members who are logged out
   * leave it (ours), as they do in the lobby; the next one leads.
   */
  endForParty() {
    const { party } = this;
    party.raid = null;
    for (const member of [...party.members]) if (this.away.has(member.getUsername())) party.remove(member);
    if (party.members.length === 0) party.dispose();
    Shared.api().emitCustomEvent("fractured-archive:party-changed", { party });
  }
}

/** Counts something in the player's Alliance records (Records.*). */
function record(player, category, field) {
  Shared.api().emitCustomEvent("fractured-archive:record", { player, category, field });
}

/** The inventory (93) and the flag the client reads an inventory as someone else's with. */
const INVENTORY_INV = 93;
const OTHER_INVENTORY = 32768;
/** interface_invother_init. */
const INVOTHER_INIT_SCRIPT = 158;

/** A spectator has no inventory or combat tab. */
function closeTabs(player) {
  const sender = player.getPacketSender();
  sender.closeSubInterface(Shared.id("component", "SIDE_INVENTORY"));
  sender.closeSubInterface(Shared.id("component", "SIDE_COMBAT"));
}

/** The inventory and combat tabs back after spectating. */
function restoreTabs(player) {
  endWatchView(player);
  const sender = player.getPacketSender();
  sender.sendSubInterface(Shared.id("component", "SIDE_INVENTORY"), Shared.id("iface", "INVENTORY"), 1);
  sender.sendTabInterface(0, Shared.id("iface", "COMBAT"));
  Shared.core().WeaponInterfaceManager.assign(player);
  player.getInventory().refreshItems();
}

/** How far a spectator sees players and NPCs: the room, from its parking spot in the room's map square. */
const WATCH_VIEW_DISTANCE = 64;

/**
 * A spectator's view, the dead's and outside watchers' (captured cam_target): the camera on the
 * room's middle, or on the fighter they follow, with the room's players and NPCs in sight.
 */
function watchView(player, room, target = null) {
  player.setFixedViewDistance?.(WATCH_VIEW_DISTANCE);
  // A world configured to see NPCs further keeps its own distance.
  player.setNpcViewDistance?.(Math.max(player.getNpcViewDistance?.() ?? 0, WATCH_VIEW_DISTANCE));
  const sender = player.getPacketSender();
  if (target) sender.sendCameraTarget({ player: target.getIndex() });
  else if (room?.def.camera) sender.sendCameraTarget({ x: room.def.camera.x, y: room.def.camera.y, level: room.def.camera.z ?? 0 });
}

/** Back to their own view (captured cam_reset). */
function endWatchView(player) {
  player.setFixedViewDistance?.(null);
  player.setNpcViewDistance?.(null);
  player.getPacketSender().sendCameraReset();
}

/** The dead watch from the south-west corner of their room's map square (captured: local tile 1,1). */
function corner(mx, my, z = 0) {
  return { x: mx * 64 + 1, y: my * 64 + 1, z };
}

/**
 * The rooms, from the captures: where the party arrives, the corner the dead watch from, the
 * tile a spectator's camera looks at (cam_target), the room's music, the Nexus section its boss belongs to, and where the Alliance Navigator appears
 * once it falls. Bosses whose arrival isn't captured carry an estimate.
 */
const ROOMS = {
  GUARDIAN: {
    key: "GUARDIAN", name: "Archive Guardian", announce: true,
    music: MUSIC.ARCHIVE_GUARDIAN,
    arrival: TILE.RAID_ARRIVAL,
    spectate: TILE.SPECTATE,
    camera: { x: 4127, y: 5599, z: 0 },
  },
  HUB: {
    key: "HUB", name: "The Nexus",
    arrival: { x: 4127, y: 5590, z: 2 },
    spectate: corner(64, 87, 2),
    camera: { x: 4127, y: 5599, z: 2 },
  },
  BORK: {
    key: "BORK", name: "Bork", section: 1,
    music: 888,
    arrival: { x: 4173, y: 5599, z: 0 },
    /** The Archive transporter's landing tile in the arena (captured: where fighters first stand). */
    transporter: { x: 4184, y: 5599, z: 0 },
    spectate: corner(65, 87),
    camera: { x: 4191, y: 5599, z: 0 },
    navigator: { x: 4184, y: 5599, z: 0 },
  },
  EZEKIEL: {
    key: "EZEKIEL", name: "Ezekiel", section: 1,
    music: 890,
    arrival: { x: 4079, y: 5536, z: 0 },
    /** The Archive transporter's landing tile in the arena (captured: where fighters first stand). */
    transporter: { x: 4067, y: 5535, z: 0 },
    spectate: corner(63, 86),
    // Estimate: as Bork's, Dreadnoth's and Xarth's (their square + 31,31); not captured.
    camera: { x: 4063, y: 5535, z: 0 },
    navigator: { x: 4067, y: 5535, z: 0 },
  },
  DREADNOTH: {
    key: "DREADNOTH", name: "Dreadnoth the Jellied", section: 2,
    music: 895,
    arrival: { x: 4174, y: 5664, z: 0 },
    /** The Archive transporter's landing tile in the arena (captured: where fighters first stand). */
    transporter: { x: 4184, y: 5663, z: 0 },
    spectate: corner(65, 88),
    camera: { x: 4191, y: 5663, z: 0 },
    navigator: { x: 4184, y: 5663, z: 0 },
  },
  XARTH: {
    key: "XARTH", name: "Xarth", section: 3,
    music: 896,
    arrival: { x: 4175, y: 5535, z: 0 },
    /** The Archive transporter's landing tile in the arena (captured: where fighters first stand). */
    transporter: { x: 4184, y: 5535, z: 0 },
    spectate: corner(65, 86),
    camera: { x: 4191, y: 5535, z: 0 },
    navigator: { x: 4184, y: 5535, z: 0 },
  },
  OCELLUS: {
    key: "OCELLUS", name: "Ocellus",
    music: 893,
    /** Estimate: the spectator only saw the room; this is south of its entrance. */
    arrival: { x: 4127, y: 5656, z: 1 },
    spectate: corner(64, 88, 1),
    camera: { x: 4127, y: 5673, z: 1 },
  },
  VAULT: {
    key: "VAULT", name: "The Vault",
    arrival: { x: 4127, y: 5779, z: 2 },
    spectate: corner(64, 90, 2),
    camera: { x: 4127, y: 5798, z: 2 },
  },
};

/** The leader opens the Archive for the party. */
function begin(leader) {
  const party = Parties.partyOf(leader);
  if (!party) return null;
  if (party.raid) return party.raid;
  // "group-pvm:can-start" / "group-pvm:started": content may refuse or follow who raids together.
  const check = { players: [...party.members], activity: "The Fractured Archive", allowed: true, reason: null };
  Shared.api().emitCustomEvent("group-pvm:can-start", check);
  if (check.allowed === false) {
    if (check.reason) leader.sendMessage(check.reason);
    return null;
  }
  const raid = new Raid(party, leader);
  raid.refreshPartyStatus();
  Shared.api().emitCustomEvent("group-pvm:started", { players: [...party.members], activity: "The Fractured Archive" });
  return raid;
}

/** The raid a player watches from outside, if any. */
function watchedBy(player) {
  for (const raid of raids.values()) if (raid.watchers.has(player)) return raid;
  return null;
}

function byId(raidId) {
  return raids.get(raidId) ?? null;
}

const styleMethods = new Map();

/**
 * A bare combat method of one style, for scripted attacks that build their own hits: it only
 * tells the hit its style (protection prayers, hitsplats).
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

module.exports = {
  formatTime, STAGE, ATTR_RAID, ATTR_LOGOUT, ATTR_DEATHS, ROOMS, Room, Raid, registerRoom, raidOf, roomOf, begin, byId, watchedBy, raids, styleMethod,
};
