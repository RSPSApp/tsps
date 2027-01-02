"use strict";

/**
 * A raid: its party's private copy of the chambers, who is inside, the stage, points, deaths
 * and the timer. Rooms are classes registered by the room units; every room of the layout gets
 * one, and the raid ticks them.
 *
 * Not on the Wiki (to check against a capture):
 * - Entering builds the layout the first time (rsprox 2528: a fade, then inside); everyone lands at
 *   the first room's spawn. The leader starts the raid from the party tab; no one can join after that.
 * - Stages: 1 started, 2 the upper floor done (reaching plane 2), 3 the middle floor done
 *   (Challenge Mode, plane 1), 4 the Olm reached. Each announces "<Floor> level complete!
 *   Duration: mm:ss" and moves the respawn to that floor's start.
 * - The overlay (513) shows total and personal points; the party tab (500) the raiders.
 * - The raid ends when its last raider goes, or when its leader leaves for good and no one left
 *   inside can lead it: a raider who can kick from the chat-channel. A leader who only logs out
 *   ends nothing (Wiki: a logout takes you out once the raid party has all left): with no one to
 *   pass the lead to, they are still the leader when they come back.
 * Wiki:
 * - Deaths are safe. A death costs 40% of the player's points, or 5% of the team's total if
 *   the player had under 5% of it; raid-only items drop where the player died.
 * - Points come from damage dealt and from many activities; personal points are not capped during
 *   the raid (only the loot is, at 131,071).
 * - You can't teleport out.
 */

const Shared = require("./Shared.ChambersOfXeric");
const Monsters = require("./Monsters.ChambersOfXeric");
const Layout = require("./Layout.ChambersOfXeric");
const CoxMap = require("./Map.ChambersOfXeric");
const Parties = require("./Parties.ChambersOfXeric");
const { difficultyOf } = require("../RaidDifficulty");
const { onTheWay, taken } = require("../../world/Landing");

const ATTR_RAID = "cox:raid";
const raids = new Set();
/** Raiders who logged out mid-raid: username -> raid, to put them back when they log in. */
const rejoining = new Map();
/**
 * Deaths that are the raid's (safe) though the player is no longer a raider: under way, or begun, between
 * the raid letting them go and the move out. Raid.ChambersOfXeric keeps their items and respawns them outside.
 */
const raidDeaths = new WeakSet();
/** Let go by the raid and not yet moved out (the fade's tick). */
const leaving = new WeakMap();
/** Leaders who asked for a Reload, on the old raid's map until the new one takes them in. */
const reloading = new WeakSet();
/** Everyone on their way into a raid, until its overlay and tab open: player -> that way in. */
const comingIn = new WeakMap();
/** Room key -> Room subclass; the room units fill this in. */
const roomTypes = new Map();

const STAGE = { WAITING: 0, STARTED: 1, UPPER_DONE: 2, MIDDLE_DONE: 3, OLM: 4 };
const STAGE_COMPLETE = 5;
const DEATH = { personalLoss: 0.4, teamLoss: 0.05, smallShare: 0.05 };
const SOCIAL_SIDE_BUTTON = 7;
const BEGIN_BUTTON = (Shared.INTERFACE.PARTY_TAB << 16) | 14;
const ENTER_SOUND = 1952;
const LEAVE_SOUND = 1956;
const DISSOLVED = "The raiding party has dissolved.";
const MESSAGE_BOX = 229;
const MESSAGE_BOX_CONTINUE = (MESSAGE_BOX << 16) | 4;
const FADE_CAPTION = (Shared.FADE_OVERLAY << 16) | 4;
/** Ticks a raid's map stays after the raid's end, for whoever is still in the fade out. */
const MAP_CLOSE_DELAY = 3;
/** Ticks to the fade and to landing inside, the fade's client cycles, a sound or none: every entry (rsprox 2528, 820), and a Reload (2528). */
const ENTRY = { fadeAfter: 1, landAfter: 2, fadeCycles: 15, sound: ENTER_SOUND };
const RELOAD = { fadeAfter: 0, landAfter: 2, fadeCycles: 50, sound: null };
/** rsprox 2528, 820: the party tab's counts (raiders, scale, highest combat) come this long after landing in a new raid. */
const COUNTS_DELAY = 8;
/** The most ticks a way out waits for a death to finish: twice the 5 a death takes, so only a stuck one runs out. */
const DEATH_WAIT_TICKS = 10;
/** Captures: one beat of 4 ticks for the whole raid, kept from room to room. */
const PULSE = 4;
/** rsprox CM runs: raids_timer is sent at least every 7 ticks. */
const TIMER_REFRESH = 7;

function registerRoom(key, RoomClass) {
  roomTypes.set(key, RoomClass);
}

/** Units' per-tick work for every raid: `hook(raid)`. */
const tickHooks = [];

function onTick(hook) {
  tickHooks.push(hook);
}

/** Units' work when a raider leaves the raid for good or logs out: `hook(raid, player, logout)`. */
const leaveHooks = [];

function onLeave(hook) {
  leaveHooks.push(hook);
}

/** Units' work when a raid is completed (the Olm slain): `hook(raid)`. */
const completeHooks = [];

function onComplete(hook) {
  completeHooks.push(hook);
}

/** Units' work for a raider back in a raid that was completed while they were logged out: `hook(raid, player)`. */
const returnHooks = [];

function onReturn(hook) {
  returnHooks.push(hook);
}

function raidOf(player) {
  const raid = player?.getAttribute?.(ATTR_RAID);
  return raid && raids.has(raid) ? raid : null;
}

/** A room of the raid. Room units subclass this; plain rooms (resources, edges) use it as is. */
class Room {
  constructor(raid, record) {
    this.raid = raid;
    this.record = record;
    this.key = record.key;
    this.npcs = new Set();
  }

  get map() {
    return this.raid.map;
  }

  /** A tile of this room, as it is on the cache's map; `size` for an NPC's south-west tile. */
  tile(x, y, size = 1, sizeY = size) {
    return this.map.roomTile(this.record, x, y, size, sizeY);
  }

  /** One of three tiles by which version of the room this is (the path turning west, north, east). */
  respective(west, north, east) {
    return this.map.respective(this.record, [west, north, east]);
  }

  /** The raid has started: spawn what the room holds. */
  load() {}

  enter() {}

  tick() {}

  /** The room's template objects with these ids, as the map placed them. */
  templateObjects(ids) {
    const wanted = new Set([].concat(ids));
    const found = [];
    for (let x = 0; x < 4; x++) {
      for (let y = 0; y < 4; y++) {
        for (const object of this.map.getChunkObjects(this.record.plane, this.record.gridX * 4 + x, this.record.gridY * 4 + y)) {
          if (wanted.has(object.getId())) found.push(object);
        }
      }
    }
    return found;
  }

  /** One of the room's NPCs died; `killer` is a player or null. */
  onNpcDeath() {}

  /**
   * The server reports no death that is nobody's kill (NPCDeathTask): felled by what a ring of recoil or Vengeance
   * returned, with no raider's own hit in the last 60 seconds. The room hears of it the tick after the body is gone, or
   * its way on would stay shut.
   */
  hearUncreditedDeaths() {
    for (const npc of this.npcs) {
      if (!npc.__coxDying || npc.isRegistered()) continue;
      this.npcs.delete(npc);
      this.onNpcDeath(npc, null);
    }
  }

  /** One of the room's NPCs is about to die; true keeps it alive. */
  beforeNpcDeath() {
    return false;
  }

  /** A hit about to land on one of the room's NPCs; change its damage here. */
  modifyHit() {}

  /**
   * A resistance (a fraction of the damage, or a weakness above 1) one of the room's NPCs has to a
   * hit, applied to each rolled hitsplat before it is capped at the NPC's hitpoints, as OSRS does.
   * Applied at the impact instead, a third of a hit capped at 2 hitpoints is 0 and the NPC can't
   * die. Return 1 where nothing applies; an immunity is `immune`'s.
   * A hit it changed has `rolledResistance` set, so modifyHit leaves its damage alone.
   */
  resistance() {
    return 1;
  }

  /**
   * Whether a hit now being rolled at one of the room's bosses does nothing (onNpcImmune): it pays no
   * damage XP and no points, and modifyHit finds what it would have done in `hit.getBlockedDamage()`.
   */
  immune() {
    return false;
  }

  /**
   * Whether what a raider's ring of recoil, Vengeance or another reflection returns to one of the room's NPCs does
   * nothing just now: it still goes off, and lands as a 0.
   */
  blocksRebounds() {
    return false;
  }

  /** The room's raiders: players standing in it. */
  raiders() {
    return [...this.raid.players].filter((player) => this.raid.roomAt(player.getLocation()) === this);
  }

  /** Sets an NPC on the nearest raider in the room, if it has no target. */
  engage(npc) {
    if (!npc?.isRegistered?.() || npc.getCombat().getTarget()) return;
    const raiders = this.raiders().filter((player) => player.getHitpoints() > 0);
    if (!raiders.length) return;
    raiders.sort((a, b) => a.getLocation().getDistance(npc.getLocation()) - b.getLocation().getDistance(npc.getLocation()));
    npc.getCombat().attack(raiders[0]);
  }

  /** Whether a player may go through the room's passage onward. */
  canPass() {
    return true;
  }

  spawnNpc(id, tile, options = {}) {
    const location = tile.getX ? tile : this.tile(tile.x, tile.y, options.size ?? 1);
    const npc = Shared.api().spawnNpc({
      id, x: location.getX(), y: location.getY(), z: location.getZ(), wanderRadius: 0, ...options,
    });
    if (!npc) return null;
    npc.__skipDefaultRespawn = true;
    npc.__coxRoom = this;
    if (options.scale !== false) Monsters.apply(npc, this.raid.scaling ?? this.raid.scalingInputs());
    this.map.add(npc);
    this.npcs.add(npc);
    return npc;
  }

  /**
   * Blocks the room's exit with a crystal (30018, 2x2) at one of three cache tiles by the room's
   * version (west, north, east), turned with the room (unverified tiles).
   */
  blockExit(tiles, crystalId = Shared.OBJECT.CRYSTAL) {
    const tile = tiles[this.record.variant];
    if (!tile) return null;
    const { GameObject, ObjectManager } = Shared.core();
    const at = this.tile(tile.x, tile.y, 2);
    // rsprox captures: every exit crystal has rotation 0, whatever the room's turn.
    this.exitCrystal = new GameObject(crystalId, at, 10, 0, this.map);
    ObjectManager.register(this.exitCrystal, true);
    return this.exitCrystal;
  }

  /**
   * The room is done: its crystal shatters (rsprox captures: loc anim 7506, area sounds 1021 and
   * 3821 five cycles later, range 10) and is gone 4 ticks later.
   */
  clearExit() {
    this.completed = true;
    const crystal = this.exitCrystal;
    if (!crystal) return;
    this.exitCrystal = null;
    const { Animation, ObjectManager } = Shared.core();
    const viewers = [...this.raid.players].filter((player) => player.getLocation().getZ() === crystal.getLocation().getZ());
    for (const player of viewers) player.getPacketSender().sendObjectAnimation(crystal, new Animation(7506));
    Shared.areaSound(viewers, 1021, crystal.getLocation(), { range: 10 });
    Shared.areaSound(viewers, 3821, crystal.getLocation(), { delay: 5, range: 10 });
    Shared.later(this.raid, 4, () => ObjectManager.deregister(crystal, true));
  }

  /** Ticks until the raid's next 4-tick pulse, 0 on one: what follows a boss's end waits for it (eight captures). */
  ticksToPulse() {
    return (PULSE - (this.raid.ticks % PULSE)) % PULSE;
  }

  removeNpc(npc) {
    this.npcs.delete(npc);
    if (npc?.isRegistered?.()) Shared.api().removeNpc(npc);
  }

  cleanup() {
    for (const npc of [...this.npcs]) this.removeNpc(npc);
  }
}

/** The first room: no one goes past its passage until the leader starts the raid. */
class EntranceRoom extends Room {
  /** rsprox capture 843: the first room's bank chest is shut as the raid begins (Wiki too). */
  load() {
    for (const chest of this.templateObjects(Shared.OBJECT.BANK_CHEST)) Shared.replaceObject(this.map, chest, Shared.OBJECT.BANK_CHEST_SHUT);
  }

  canPass(player) {
    if (this.raid.stage !== STAGE.WAITING) return true;
    // 2528 t698 and 3389 t3059/3062: open the controls silently before showing the box.
    if (this.raid.party.isLeader(player)) {
      this.raid.showPartyTab(player);
      player.getPacketSender().sendTab(SOCIAL_SIDE_BUTTON);
      Shared.statement(player, "Use the controls on the <col=7f0000>side-panel</col><br>when you are ready to begin the raid.");
    } else {
      Shared.statement(player, `You cannot proceed until ${this.raid.party.leader} has started the raid.`);
    }
    return false;
  }
}

registerRoom("RAID_START", EntranceRoom);

/**
 * Wiki (6 January 2017): "It is no longer possible to logout within the Olm room in order to drop supplies without
 * losing points." They stay with the raider, and login takes them if the raid is over by then.
 */
function keepsItemsAtLogout(raid, player) {
  return raid.map?.inOlmChamber(player.getLocation()) === true;
}

function runHooks(hooks, what, ...args) {
  for (const hook of hooks) {
    try {
      hook(...args);
    } catch (error) {
      console.warn(`[cox] ${what} hook failed`, error);
    }
  }
}

/** What is left of a reward once `given` of it is out: all up to `full`, then a straight line down to none at `limit`. */
function taperedShare(given, full, limit) {
  return Math.max(0, Math.min(1, (limit - given) / (limit - full)));
}

class Raid {
  constructor(party, { random = Math.random } = {}) {
    this.party = party;
    this.random = random;
    this.players = new Set();
    this.original = new Set();
    /** Raiders who are logged out and may come back while the raid lasts: username -> the player as they left. */
    this.absent = new Map();
    /** Of those, who has the completion's messages and counts waiting for them. */
    this.owed = new Set();
    /** The raid goes on without its leader: they only logged out and nobody inside could take the lead, or they never came in (neverCameIn). */
    this.leaderAway = false;
    this.points = new Map();
    this.totalPoints = 0;
    this.stage = STAGE.WAITING;
    this.startCycle = 0;
    this.map = null;
    this.rooms = [];
    this.roomOfPlayer = new Map();
    this.respawn = null;
    this.timer = null;
    this.ticks = 0;
    this.destroyed = false;
    /** Whoever the raid is being built for, until they are let in or go. */
    this.firstIn = null;
    /** The first to land in it: they call the party, and wait for their tab's counts. */
    this.opener = null;
    /** The raid's tick from which the opener's party tab has its counts. */
    this.countsFrom = 0;
    this.deaths = [];
    /** Each raider's timings within this raid (by `ticks`), gone when they leave it. */
    this.raiderState = new Map();
    raids.add(this);
  }

  /** A raider's state for this raid only, such as when an effect on them ends. */
  stateOf(player) {
    let state = this.raiderState.get(player);
    if (!state) this.raiderState.set(player, (state = {}));
    return state;
  }

  get challenge() {
    return this.party.challenge;
  }

  /**
   * How many raiders the raid scales to: those who were there when it started, or the party's
   * scale if that's higher (rsprox capture 820: a party scaled to 50 is a 24+ team).
   */
  get scale() {
    return Math.max(1, this.original.size || this.players.size, this.party.scaling ?? 0);
  }

  /**
   * The raiders who were there when it started. Team-size Combat Achievements count these: no
   * source says a scaled raid counts as its scale (the 2023 update only calls it invisible players).
   */
  get teamSize() {
    return Math.max(1, this.original.size || this.players.size);
  }

  // ---------------------------------------------------------------- building and entering

  build() {
    const layout = Layout.forPool(this.party.layout, this.challenge, this.random);
    this.layout = layout;
    this.map = CoxMap.createMap(layout, this.random);
    this.map.raid = this;
    this.rooms = this.map.rooms.map((record) => new (roomTypes.get(record.key) ?? Room)(this, record));
    // The Olm's chamber isn't one of the layout's rooms; its unit registers a room for it.
    const OlmRoom = roomTypes.get("OLM");
    if (OlmRoom) {
      this.olmRoom = new OlmRoom(this, { key: "OLM", index: this.rooms.length, plane: 0, variant: 0, rotation: 0 });
      this.rooms.push(this.olmRoom);
    }
    this.respawn = this.map.startTile();
    this.timer = Shared.repeat(this, 1, () => this.tick());
  }

  /** A raider enters, until the raid has begun: it is built for the first of them. */
  enter(player) {
    // Clicked again on the way in: the first click takes them there.
    if (this.destroyed || this.firstIn === player || this.players.has(player)) return;
    if (this.stage !== STAGE.WAITING) {
      player.sendMessage("The raid has already been started.");
      return;
    }
    if (this.players.size + this.placesKeptFrom(player) >= Shared.MAX_RAIDERS) {
      player.sendMessage("The raid is full!");
      return;
    }
    // Another raid may still have to put them outside: that move doesn't take them anywhere else.
    const onWay = leaving.has(player) ? () => true : onTheWay(player);
    // Held still, something else has them: the Ectophial's pour, before its teleport.
    const coming = () => onWay() && !taken(player) && player.getForceMovement?.() == null && player.getMovementQueue?.().isMovementBlocked?.() !== true;
    if (this.map && !coming()) this.neverCameIn(player);
    else this.bringIn(player, ENTRY, coming);
  }

  /** Tells the party on the mountain that the raid is there to join, as the first raider lands (rsprox 820 t2324). */
  callParty(player) {
    for (const member of this.party.members()) {
      if (member === player || !Shared.onMount(member)) continue;
      Shared.raidMessage(member, "Your party has entered the dungeons! Come and join them now.");
      Shared.sound(member, ENTER_SOUND);
    }
  }

  /**
   * Takes a player in through the fade: from the mountain, or from the raid a Reload ends (`from`). The raid is built for the
   * first; any other has their place in it from the click. `coming` says whether they still are; one who isn't stays out
   * (a death or a teleport on the way: Landing), and nobody stays on the old raid's map.
   */
  bringIn(player, { fadeAfter, landAfter, fadeCycles, sound }, coming, from = null) {
    const first = !this.map;
    const way = {};
    comingIn.set(player, way);
    if (first) {
      this.build();
      this.firstIn = player;
    } else {
      this.letIn(player);
      this.refreshTabs();
    }
    const awaited = () => comingIn.get(player) === way && !this.destroyed && player.isRegistered?.() === true;
    let faded = false;
    const fade = () => {
      if (!awaited() || !coming()) return;
      faded = true;
      Shared.fadeToBlack(player, fadeCycles);
    };
    if (fadeAfter > 0) Shared.later(this, fadeAfter, fade);
    else fade();
    Shared.later(this, landAfter, () => {
      reloading.delete(player);
      const comes = awaited() && coming();
      if (awaited()) {
        if (first) this.firstIn = null;
        if (!comes) this.neverCameIn(player);
      }
      if (!comes) {
        if (!player.isRegistered?.()) return;
        if (from) from.putOut(player);
        else if (first && faded) player.getPacketSender().closeSubInterface(Shared.OVERLAY_UID);
        return;
      }
      if (from) {
        from.keepRaidItems(player);
        from.map.leave(player, false);
      }
      if (first) this.letIn(player);
      if (sound !== null) Shared.sound(player, sound);
      this.map.enter(player);
      player.moveTo(this.respawn);
      if (!this.opener) {
        this.opener = player;
        this.countsFrom = this.ticks + COUNTS_DELAY;
        Shared.raidMessage(player, "Inviting party...");
        this.callParty(player);
      }
      Shared.later(this, 1, () => awaited() && this.showNewRaid(player, from !== null));
    });
  }

  /** The tick after landing (rsprox 2528, 820): the raid's HUD, and the old raid's first put away. */
  showNewRaid(player, reloaded) {
    comingIn.delete(player);
    if (reloaded) player.getPacketSender().sendVarbit(Shared.VARBIT.TAB_ICON, 0).sendVarbit(Shared.VARBIT.STAGE, STAGE_COMPLETE);
    this.showRaidHud(player);
    player.getPacketSender().sendClientScript(Shared.SCRIPT.FADE_IN);
    this.refreshTabs();
  }

  /** Theirs is a place in the raid from here. */
  letIn(player) {
    this.absent.delete(player.getUsername());
    if (this.party.isLeader(player)) this.leaderAway = false;
    this.players.add(player);
    player.setAttribute(ATTR_RAID, this);
    player.setAttribute(Shared.ATTR.INSIDE, true);
    player.getPacketSender().sendVarbit(Shared.VARBIT.REWARD_LIGHT, 0);
    // Supplies a logout kept beside a full inventory would come back where they logged in, before the fade is over.
    this.takeFromWindows(player, this.respawn);
  }

  /**
   * The places this player can't take: whoever the raid is being built for is on their way in, and a leader who only logged
   * out is put back in at login, as nobody else can begin the raid. By name, so that one person counts once.
   */
  placesKeptFrom(player) {
    const kept = new Set();
    if (this.firstIn) kept.add(this.firstIn.getUsername());
    if (this.leaderAway) kept.add(this.party.leader);
    kept.delete(player.getUsername());
    return kept.size;
  }

  /** Login puts a raider back, through the fade: they are this raid's already, and always go in. */
  admit(player) {
    if (this.destroyed || !player.isRegistered?.()) return;
    this.letIn(player);
    Shared.sound(player, ENTER_SOUND);
    Shared.fadeMove(player, () => {
      this.map.enter(player);
      player.moveTo(this.respawn);
      this.showRaidHud(player);
      if (this.owed.delete(player.getUsername())) runHooks(returnHooks, "return", this, player);
    });
    this.refreshTabs();
  }

  /**
   * Dead or teleported away on their way in: they aren't in the raid. Their party is still theirs, so a leader keeps it, and
   * their place inside, while anyone else is in or on their way.
   */
  neverCameIn(player) {
    comingIn.delete(player);
    if (this.players.delete(player)) {
      this.roomOfPlayer.delete(player);
      this.raiderState.delete(player);
      player.setAttribute(ATTR_RAID, null);
      player.setAttribute(Shared.ATTR.INSIDE, null);
      this.hideRaidHud(player);
    }
    this.refreshTabs();
    if (this.players.size === 0 && !this.firstIn) this.destroy("empty");
    else if (this.party.isLeader(player)) this.leaderAway = true;
  }

  /** Someone still on their way in, or null: whoever the raid is being built for, or a raider in the fade, not on its map yet. */
  get arriving() {
    return this.firstIn ?? [...this.players].find((player) => !this.map.contains(player.getLocation())) ?? null;
  }

  /** Whoever the raid is being built for logged out or left the channel: their place is free, and with nobody else in, it closes. */
  firstInGone(player) {
    if (this.firstIn !== player) return;
    this.firstIn = null;
    comingIn.delete(player);
    if (this.players.size === 0) this.destroy("empty");
  }

  /** A raider who was logged out is not coming back to this raid: they left it, and what waited for them goes. */
  forget(username) {
    this.absent.delete(username);
    this.owed.delete(username);
    this.rewards?.delete(username);
  }

  /** The party tab replaces the chat-channel tab. */
  showPartyTab(player) {
    const sender = player.getPacketSender();
    Shared.api().emitCustomEvent("side-channels:replace-chat-channel", {
      player,
      group: Shared.INTERFACE.PARTY_TAB,
      onMount: () => {
        sender.sendInterfaceFlagsRange(BEGIN_BUTTON, 0, 0, Shared.EVENT.OP1);
        this.refreshTab(player);
      },
    });
  }

  showRaidHud(player) {
    this.showPartyTab(player);
    const sender = player.getPacketSender();
    sender.sendVarbit(Shared.VARBIT.TAB_ICON, 1).sendVarbit(Shared.VARBIT.TAB_ICON_2, 2);
    this.showPoints(player);
  }

  showPoints(player) {
    player.getPacketSender().sendSubInterface(Shared.OVERLAY_UID, Shared.INTERFACE.OVERLAY, 1);
    this.refreshPoints(player);
  }

  hideRaidHud(player, keepOverlay = false) {
    const sender = player.getPacketSender();
    Shared.api().emitCustomEvent("side-channels:replace-chat-channel", { player, group: null });
    if (!keepOverlay) sender.closeSubInterface(Shared.OVERLAY_UID);
    sender.sendVarbit(Shared.VARBIT.TAB_ICON, 0);
    if (!keepOverlay) sender.sendVarbit(Shared.VARBIT.STAGE, 0);
    sender.sendConfig(Shared.VARP.RAID_STATE, 0);
  }

  // ---------------------------------------------------------------- starting and progress

  /** The leader begins the raid: no one can join from here, and the rooms come alive. */
  start() {
    if (this.stage !== STAGE.WAITING || this.destroyed) return;
    this.stage = STAGE.STARTED;
    this.startCycle = Shared.cycle();
    for (const player of this.players) this.original.add(player.getUsername());
    this.scaling = this.scalingInputs();
    for (const room of this.rooms) {
      try {
        room.load();
      } catch (error) {
        console.warn("[cox] room failed to load", room.key, error);
      }
    }
    Parties.delist(this.party);
    // rsprox captures: "Map Layout: Small." / "Large." / "Challenge Mode (Full).".
    const layoutName = this.challenge ? "Challenge Mode (Full)" : Shared.LAYOUT_NAMES[this.party.layout];
    for (const player of this.players) {
      Shared.raidMessage(player, "The raid has begun!");
      Shared.raidNotice(player, `Map Layout: ${layoutName}.`);
    }
    this.refreshTabs();
  }

  /** What the monsters scale by, fixed when the raid starts (Wiki: the party's highest stats). */
  scalingInputs() {
    const { Skill } = Shared.core();
    const raiders = [...this.players];
    const best = (read) => Math.max(1, ...raiders.map(read));
    const mining = raiders.reduce((sum, player) => sum + player.getSkillManager().getMaxLevel(Skill.MINING), 0);
    return {
      size: this.scale,
      maxCombat: best((player) => player.getSkillManager().getCombatLevel()),
      maxHitpoints: best((player) => player.getSkillManager().getMaxLevel(Skill.HITPOINTS)),
      averageMining: raiders.length ? mining / raiders.length : 1,
      challenge: this.challenge,
      buffs: this.difficulty,
    };
  }

  get difficulty() {
    return difficultyOf(this, Shared.api(), this.players, { raid: "cox", hardMode: this.challenge });
  }

  /** The Great Olm is slain: the raid is over, its time fixed; rewards and records follow. */
  complete() {
    if (this.completed || this.destroyed) return;
    this.duration = this.ticksSinceStart();
    this.completed = true;
    // rsprox captures: progress 5 stops the client's timer as the raid is complete.
    // The music falls silent through the map's getMusicTrack.
    for (const player of this.players) {
      player.getPacketSender().sendVarbit(Shared.VARBIT.TIMER, this.duration).sendVarbit(Shared.VARBIT.STAGE, STAGE_COMPLETE);
    }
    for (const name of this.absent.keys()) this.owed.add(name);
    runHooks(completeHooks, "completion", this);
  }

  ticksSinceStart() {
    if (this.completed) return this.duration;
    // rsprox CM runs: 7:52.80 is exactly 788 ticks after "The raid has begun!", and raids_timer reads 2 two ticks in.
    return this.stage === STAGE.WAITING ? 0 : Shared.cycle() - this.startCycle;
  }

  tick() {
    if (this.destroyed) return false;
    this.ticks++;
    if (this.ticks === this.countsFrom) this.refreshTabs();
    for (const player of [...this.players]) this.trackRoom(player);
    for (const room of this.rooms) {
      room.hearUncreditedDeaths();
      room.tick();
    }
    for (const hook of tickHooks) hook(this);
    if (this.ticks % TIMER_REFRESH === 0) {
      for (const player of this.players) player.getPacketSender().sendVarbit(Shared.VARBIT.TIMER, this.ticksSinceStart());
    }
    return true;
  }

  roomAt(location) {
    if (!this.map) return null;
    if (this.map.inOlmChamber(location)) return this.olmRoom ?? null;
    return this.rooms[this.map.roomAt(location)?.index] ?? null;
  }

  /** Notices a raider moving into another room, and a floor being reached. */
  trackRoom(player) {
    const location = player.getLocation();
    const room = this.roomAt(location);
    const previous = this.roomOfPlayer.get(player) ?? null;
    if (room === previous) return;
    this.roomOfPlayer.set(player, room);
    room?.enter(player);
    if (this.stage === STAGE.WAITING) return;
    const plane = location.getZ();
    if (this.map.inOlmChamber(location)) this.reachStage(STAGE.OLM, this.map.olmEntrance);
    else if (plane === 2) this.reachStage(STAGE.UPPER_DONE, this.floorStart(2));
    else if (plane === 1) this.reachStage(STAGE.MIDDLE_DONE, this.floorStart(1));
  }

  floorStart(plane) {
    const start = this.rooms.find((room) => room.record.plane === plane && room.key === "FLOOR_START_UPSTAIRS");
    const above = start ? this.rooms[start.record.index - 1] : null;
    return above?.record.bound ?? null;
  }

  /** "Upper / Middle / Lower level complete! Duration: mm:ss", and the respawn moves on. */
  reachStage(stage, respawn) {
    if (this.stage >= stage) return;
    this.stage = stage;
    if (respawn) this.respawn = this.map.landing(respawn);
    const prefix = stage === STAGE.UPPER_DONE ? "Upper" : stage === STAGE.OLM ? "Lower" : "Middle";
    const ticks = this.ticksSinceStart();
    // rsprox captures: "<col=ff289d>Upper level complete! Duration: </col><col=ff0000>9:03</col>".
    for (const player of this.players) Shared.raidNotice(player, `<col=ff289d>${prefix} level complete! Duration: </col><col=ff0000>${Shared.formatTicks(ticks, player)}</col>`);
    this.refreshTabs();
  }

  // ---------------------------------------------------------------- points

  pointsOf(player) {
    return this.points.get(player.getUsername()) ?? 0;
  }

  /** Points for a raider who was there when the raid began. */
  addPoints(player, amount) {
    const name = player.getUsername();
    if (!this.original.has(name) || amount <= 0) return;
    const gained = Math.floor(amount);
    this.points.set(name, this.pointsOf(player) + gained);
    this.totalPoints += gained;
    for (const raider of this.players) this.refreshPoints(raider);
  }

  /**
   * Points for damage rolled at one of the raid's monsters. Live captures: each has a limit of its scaled hitpoints x
   * the points a damage gives, which the whole party shares: in full up to half of it, then less in a straight line to
   * nothing (taperedShare). What was given counts unrounded; the award is rounded, and at least 1 until the limit.
   * Exact but for 10 of about 1,830 awards over four solo raids, those 1-3 points off. Shared: 820's portal (limit 56,000) and Tekton, four raiders.
   */
  addDamagePoints(player, npc, damage) {
    if (!this.original.has(player.getUsername())) return;
    const rate = Monsters.pointsPerDamage(npc.getId()) * (npc.__coxPointsMultiplier ?? 1);
    if (rate <= 0 || damage <= 0) return;
    const points = (npc.__coxPoints ??= { limit: this.pointsLimit(npc), given: 0 });
    const earned = damage * rate * taperedShare(points.given, points.limit / 2, points.limit);
    if (earned <= 0) return;
    points.given += earned;
    this.addPoints(player, Math.max(1, Math.round(earned)));
  }

  pointsLimit(npc) {
    const id = npc.getId();
    const hitpoints = Monsters.scale(id, this.scaling ?? this.scalingInputs()).hitpoints;
    // Each of Vasa's crystals after the first: 3% less, rounded down (live: 595, 575, 555 and 535 solo; no source says why).
    let left = hitpoints;
    for (let i = npc.__coxCrystalsBefore ?? 0; i > 0; i--) left = Math.floor(left * 0.97);
    return left * Monsters.pointsPerDamage(id);
  }

  refreshPoints(player) {
    // rsprox captures: the personal score is the raids_playerscore varp, and isn't capped.
    const sender = player.getPacketSender();
    sender.sendVarbit(Shared.VARBIT.TOTAL_POINTS, Math.min(this.totalPoints, Shared.MAX_POINTS));
    sender.sendConfig(Shared.VARP.PERSONAL_POINTS, this.pointsOf(player));
  }

  // ---------------------------------------------------------------- the party tab

  /** Not for one on their way in: their tab opens the tick after they land. */
  refreshTabs() {
    for (const player of this.players) if (!comingIn.has(player)) this.refreshTab(player);
  }

  /** The tab's raiders, scale (rsprox CM runs: 3 for a party of 3 with scaling cleared to 0) and highest combat level. */
  tabCounts() {
    const combat = [...this.players].map((raider) => raider.getSkillManager().getCombatLevel());
    return { players: this.players.size, scale: this.scale, combat: Math.max(1, ...combat) };
  }

  sendCounts(player, { players, scale, combat }) {
    player.getPacketSender().sendVarbit(Shared.VARBIT.TAB_PLAYERS, players)
      .sendVarbit(Shared.VARBIT.SCALED_SIZE, scale)
      .sendVarbit(Shared.VARBIT.HIGHEST_COMBAT, combat);
  }

  refreshTab(player) {
    const sender = player.getPacketSender();
    const started = this.stage !== STAGE.WAITING;
    // Until then the scale is the party's own: 50 for one scaled to 50 (rsprox 820 t1333-1340), 0 when cleared (2528).
    const counted = started || player !== this.opener || this.ticks >= this.countsFrom;
    const listed = started ? [...this.players] : this.party.members().filter((member) => raidOf(member) === this || Shared.onMount(member));
    this.sendCounts(player, counted ? this.tabCounts() : { players: 0, scale: this.party.scaling ?? 0, combat: 0 });
    sender.sendVarbit(Shared.VARBIT.TAB_LEADER, this.party.isLeader(player) ? 1 : 0)
      .sendVarbit(Shared.VARBIT.LAYOUT_POOL, this.party.layout)
      .sendVarbit(Shared.VARBIT.STAGE, this.completed ? STAGE_COMPLETE : this.stage)
      .sendVarbit(Shared.VARBIT.TIMER, this.ticksSinceStart());
    sender.sendClientScript(Shared.SCRIPT.TAB_SIZE, listed.length);
    listed.forEach((member, index) => {
      const colour = !started || this.players.has(member) ? "ffffff" : "969696";
      const skills = member.getSkillManager();
      sender.sendClientScript(Shared.SCRIPT.TAB_MEMBER, index,
        `<col=${colour}>${Shared.displayName(member)}</col>|${skills.getCombatLevel()}|${skills.getTotalLevel()}`);
    });
    const channel = this.party.channel(player);
    const canKick = channel && channel.rankOf(player) >= channel.kickRank;
    sender.sendClientScript(Shared.SCRIPT.TAB_KICKABLE, canKick ? this.players.size : 0);
  }

  /**
   * The leader's Reload on the first room's steps: a new layout, and anyone else inside is put
   * out (Wiki). rsprox 2528, 16 reloads: the leader goes from one raid straight into the next.
   */
  reload(player) {
    if (this.destroyed || this.stage !== STAGE.WAITING) return;
    // Not while someone inside is dying: their death finishes in this raid first.
    if ([...this.players].some((raider) => raider.isFinishingDeath?.() === true)) return;
    const { party } = this;
    const onWay = onTheWay(player);
    const countsDue = this.countsFrom - this.ticks;
    const counts = this.tabCounts();
    this.destroy("reload", 0, player);
    // The end of a raid whose leader isn't in the channel disbands the party.
    if (Parties.partyOf(player) !== party) {
      Shared.fadeMove(player, () => this.putOut(player));
      return;
    }
    reloading.add(player);
    // rsprox 2528 t527 and t565: this raid's counts still come if they fall due before the leader lands in the next.
    if (countsDue > 0 && countsDue < RELOAD.landAfter) {
      Shared.later(this, countsDue, () => reloading.has(player) && this.sendCounts(player, counts));
    }
    party.raid = new Raid(party);
    party.raid.bringIn(player, RELOAD, () => onWay() && !taken(player) && player.getForceMovement?.() == null && this.map.contains(player.getLocation()), this);
  }

  // ---------------------------------------------------------------- deaths

  /**
   * A safe death: 40% of the player's points go (or 5% of the team's if they had under 5% of
   * it), raid-only items drop where they fell, and they wake at the floor's respawn.
   */
  onDeath(player) {
    const deathSpot = player.getLocation().clone();
    const personal = this.pointsOf(player);
    if (this.original.has(player.getUsername())) {
      if (personal >= this.totalPoints * DEATH.smallShare && personal > 0) {
        const lost = Math.floor(personal * DEATH.personalLoss);
        this.points.set(player.getUsername(), personal - lost);
        this.totalPoints -= lost;
      } else {
        this.totalPoints -= Math.floor(this.totalPoints * DEATH.teamLoss);
      }
    }
    // No dose outlives a death, so the next sip is a first one again (live: an overload 345 ticks after the last, with a death between, paid).
    this.lastSips?.delete(player.getUsername());
    const room = this.roomAt(deathSpot);
    this.deaths.push(`${player.getUsername()}: death at ${room?.key ?? (this.map.inOlmChamber(deathSpot) ? "Great Olm" : "the chambers")}`);
    this.dropRaidItems(player, deathSpot, this.respawn.clone?.() ?? this.respawn);
    player.moveTo(this.respawn);
    for (const raider of this.players) this.refreshPoints(raider);
  }

  /** `comeBackAt`: where the player's own things go if the inventory cannot take them back from Guide prices. */
  dropRaidItems(player, spot, comeBackAt = player.getLocation().clone()) {
    this.takeBack(player, spot);
    // The window or trade closes into the room that made.
    Shared.api().emitCustomEvent("price-checker:close", { player, overflowAt: comeBackAt, everyone: this.destroyed });
  }

  /**
   * The raid's items drop at `spot`: carried, in Guide prices or on offer in a trade. A raider who has just logged in is
   * not on the raid's map until the fade is over: theirs drop where they would have come in.
   */
  takeBack(player, spot) {
    const at = this.map?.contains?.(spot) === false && this.respawn ? this.respawn : spot;
    this.takeFromWindows(player, at);
    const { Item } = Shared.core();
    const inventory = player.getInventory();
    const items = inventory.getItems?.() ?? [];
    let dropped = false;
    items.forEach((item, slot) => {
      if (!item || item.getId() < 0 || !Shared.isRaidItem(item.getId())) return;
      this.dropItem(player, item, at);
      inventory.setItem(slot, new Item(-1, 0));
      dropped = true;
    });
    if (dropped) inventory.refreshItems();
  }

  /** The raid's items in Guide prices, on offer in a trade, or kept from those beside a full inventory (OpenWindowItems). */
  takeFromWindows(player, spot) {
    Shared.api().emitCustomEvent("price-checker:remove-temporary-items", {
      player, keepOpen: true,
      discard: (id, item) => {
        if (!Shared.isRaidItem(id)) return false;
        this.dropItem(player, item, spot);
        return true;
      },
    });
  }

  /** On the raid's floor, and gone with it, wherever the player is. */
  dropItem(player, item, spot) {
    const { ItemOnGroundManager, Item } = Shared.core();
    ItemOnGroundManager.registerLocation(player, new Item(item.getId(), item.getAmount(), item.getMeta()), spot, this.map ?? player.getPrivateArea());
  }

  // ---------------------------------------------------------------- leaving

  /** Only cancel a task that started on this raid's map. */
  stopMovement(player) {
    const start = player.getForceMovement?.()?.getStart();
    if (start && this.map?.contains?.(start)) player.setForceMovement(null);
  }

  /** Recover items picked up after removal before releasing the place-bound login marker. */
  keepRaidItems(player) {
    if (raidOf(player)) return;
    this.takeBack(player, player.getLocation().clone());
    player.setAttribute(Shared.ATTR.INSIDE, null);
  }

  /** Let go on the raid's map: until they are off it, a save still has the login put them out without its supplies. */
  markUntilOut(player) {
    if (this.map?.contains?.(player.getLocation())) player.setAttribute(Shared.ATTR.INSIDE, true);
  }

  /** The fade's move out to Mount Quidamortem, unless something else has moved them off the map; whether it did. */
  putOut(player, keepOverlay = false) {
    this.keepRaidItems(player);
    movedOut(player);
    this.stopMovement(player);
    this.hideRaidHud(player, keepOverlay);
    if (!this.map?.contains?.(player.getLocation())) return false;
    this.map.leave(player, false);
    player.moveTo(Shared.loc(Shared.OUTSIDE));
    return true;
  }

  /**
   * 2528 t944-948: black on the points overlay, outside a tick later, then the plain fade.
   * `dissolved` (820 t2306-2320 and a later solo capture, the same ticks): the leader left the chat-channel and the party with
   * it. No sound; a box says so, without its continue until the fade back in, which stays until the box is closed.
   */
  leaveBySteps(player, dissolved = false) {
    const sender = player.getPacketSender();
    const hud = sender.getSubInterfaceAt(Shared.OVERLAY_UID);
    if (dissolved) {
      this.clearTab(player);
      sender.sendVarbit(Shared.VARBIT.TAB_LEADER, 0);
      Shared.core().StatementDialogue.send(player, DISSOLVED, false);
    }
    if (hud?.groupId === Shared.INTERFACE.OVERLAY) sender.sendClientScript(Shared.SCRIPT.FADE_OUT);
    if (!dissolved) Shared.sound(player, LEAVE_SOUND);
    // Cut short by something else: the box without a continue must not stay.
    const letGo = () => {
      if (dissolved && player.isRegistered() && sender.isChatboxPauseOff(MESSAGE_BOX_CONTINUE)) sender.closeInterface(MESSAGE_BOX);
    };
    // Once released the raider must still be put out if their own tasks are cancelled.
    Shared.later(this, 1, () => {
      if (!player.isRegistered() || raidOf(player)) return letGo();
      const outside = this.putOut(player, true);
      this.clearTab(player);
      if (dissolved) {
        sender.sendConfig(Shared.VARP.PERSONAL_POINTS, 0);
        Shared.core().PrayerHandler.deactivatePrayers(player, false);
      }
      if (hud?.groupId !== Shared.INTERFACE.OVERLAY) {
        if (dissolved) Shared.statement(player, DISSOLVED);
        return undefined;
      }
      const serial = player.getTeleportSerial();
      Shared.later(this, 1, () => {
        if (!player.isRegistered() || sender.getSubInterfaceAt(Shared.OVERLAY_UID) !== hud) return letGo();
        if (!outside || player.getTeleportSerial() !== serial || raidOf(player) || player.isTeleportingReturn()
            || player.isDyingReturn() || player.getHitpoints() <= 0 || player.getForceMovement()) {
          sender.closeSubInterfaceMount(hud);
          return letGo();
        }
        return this.fadeInOutside(player, dissolved);
      });
      return undefined;
    });
  }

  /** The party tab's counts, timer and stage as a raider goes. */
  clearTab(player) {
    this.sendCounts(player, { players: 0, scale: 0, combat: 0 });
    player.getPacketSender().sendVarbit(Shared.VARBIT.TIMER, 0).sendVarbit(Shared.VARBIT.STAGE, STAGE_COMPLETE);
  }

  /** The fade goes after 2 ticks, or `untilRead` with the message box over it. */
  fadeInOutside(player, untilRead = false) {
    const sender = player.getPacketSender();
    sender.sendString("", FADE_CAPTION);
    const fade = sender.mountSubInterface(Shared.OVERLAY_UID, Shared.FADE_OVERLAY, 1);
    sender.sendClientScript(Shared.SCRIPT.FADE, 0, 0, 0, 255, 50);
    Shared.hideTargetHud(player);
    if (untilRead) {
      const { ActionDialogue, DialogueChainBuilder, EndDialogue, StatementDialogue } = Shared.core();
      player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
        new StatementDialogue(0, DISSOLVED),
        new ActionDialogue(1, { execute: () => {
          sender.closeSubInterfaceMount(fade);
          player.getDialogueManager().advance();
        } }),
        new EndDialogue(2),
      ));
      // Closed some other way (a walk, another box), the fade goes too.
      Shared.repeat(this, 1, () => {
        if (!player.isRegistered()) return false;
        if (sender.isChatboxInterface(MESSAGE_BOX)) return true;
        sender.closeSubInterfaceMount(fade);
        return false;
      });
      return;
    }
    Shared.later(this, 2, () => {
      if (player.isRegistered()) sender.closeSubInterfaceMount(fade);
    });
  }

  /**
   * Out through the steps, or kicked: back to Mount Quidamortem. A death under way finishes first, as
   * the raid's safe death at the floor's respawn, and then the player goes (as a logout waits for one).
   */
  leave(player, { logout = false, afterDeath = false, steps = false, channel = false } = {}) {
    if (!this.players.has(player)) return;
    if (!logout && !afterDeath && this.waitForDeath(player, () => this.leave(player, { afterDeath: true, channel }))) return;
    const led = this.party?.isLeader(player);
    this.removePlayer(player, logout);
    if (channel && led) {
      this.markUntilOut(player);
      this.afterSomeoneLeft(player, false);
      // With someone to take the lead the party goes on; what its old leader then sees is not recorded.
      if (this.destroyed || this.destroyWaiting) this.leaveBySteps(player, true);
      else this.fadeOutside(player);
      return;
    }
    if (logout) {
      player.moveTo(Shared.loc(Shared.OUTSIDE));
    } else {
      this.markUntilOut(player);
      if (steps) this.leaveBySteps(player);
      else this.fadeOutside(player);
    }
    this.afterSomeoneLeft(player, logout);
  }

  fadeOutside(player) {
    Shared.fadeMove(player, () => {
      if (this.putOut(player)) Shared.sound(player, LEAVE_SOUND);
    });
  }

  /**
   * Runs `then` once the player's death has finished, if one is under way, and says whether it waits.
   * A death that never ends holds them for DEATH_WAIT_TICKS at most.
   */
  waitForDeath(player, then, waited = 0) {
    if (player.isFinishingDeath?.() !== true || waited >= DEATH_WAIT_TICKS) return false;
    Shared.later(this, 1, () => {
      if (!this.waitForDeath(player, then, waited + 1)) then();
    });
    return true;
  }

  /** The area noticed a raider leaving (a logout, or a move it didn't make itself). */
  playerLeftArea(player, logout) {
    this.stopMovement(player);
    if (!this.players.has(player)) {
      // Let go by the raid but not yet moved out (the fade): a logout saves them outside, not on the map.
      if (!leaving.delete(player)) return;
      if (!logout) this.keepRaidItems(player);
      else if (this.map?.contains?.(player.getLocation())) player.moveTo(Shared.loc(Shared.OUTSIDE));
      return;
    }
    // Before the raid begins anyone can walk in again, but only its leader can begin it: they are put back as well.
    if (logout && (this.stage !== STAGE.WAITING || this.party.isLeader(player))) {
      rejoining.set(player.getUsername(), this);
      if (this.original.has(player.getUsername())) this.absent.set(player.getUsername(), player);
    }
    this.removePlayer(player, logout);
    // Already off the map: there is no move out to wait for.
    leaving.delete(player);
    if (!logout) this.hideRaidHud(player);
    this.afterSomeoneLeft(player, logout);
  }

  removePlayer(player, logout) {
    this.players.delete(player);
    comingIn.delete(player);
    this.roomOfPlayer.delete(player);
    this.raiderState.delete(player);
    player.setAttribute(ATTR_RAID, null);
    // Kept through a logout: the player is saved inside, and login puts them back out.
    if (!logout) player.setAttribute(Shared.ATTR.INSIDE, null);
    if (!logout) {
      leaving.set(player, this);
      keepDeath(player);
    }
    // Out of the raid: stats go back to base. Not on a logout: the raider may rejoin, and login resets them if not.
    if (!logout) Shared.restoreStats(player);
    if (!logout || !keepsItemsAtLogout(this, player)) this.dropRaidItems(player, player.getLocation().clone(), Shared.loc(Shared.OUTSIDE));
    if (logout) this.hideRaidHud(player);
    for (const hook of leaveHooks) hook(this, player, logout);
  }

  afterSomeoneLeft(player, logout) {
    if (this.party.isLeader(player)) this.leaderGone(player, logout);
    this.refreshTabs();
    if (this.players.size === 0) this.destroy("empty");
    else if (!this.hasLeader()) this.destroy("no-leader");
  }

  /**
   * The party's leader has gone. The lead passes to a raider inside who can kick from the channel; if there is none, a
   * leader who only logged out keeps it while anyone is inside. False if the party is left without a leader.
   */
  leaderGone(player, logout) {
    const passed = Parties.appointLeader(this.party, player);
    this.leaderAway = !passed && logout && this.players.size > 0;
    return passed || this.leaderAway;
  }

  /** Someone can run the raid: the leader (inside, or only logged out), or a raider inside who can kick from the channel. */
  hasLeader() {
    if (this.leaderAway) return true;
    for (const player of this.players) {
      if (this.party.isLeader(player)) return true;
      const channel = this.party.channel(player);
      if (channel && channel.rankOf(player) >= channel.kickRank) return true;
    }
    return false;
  }

  /** `staying`: the leader a Reload keeps on the map until the new raid takes them in. */
  destroy(reason, waited = 0, staying = null) {
    if (this.destroyed || (this.destroyWaiting && waited === 0)) return;
    // Whoever is still dying finishes as the raid's safe death before anyone is put out.
    if (waited < DEATH_WAIT_TICKS && [...this.players].some((player) => player.isFinishingDeath?.() === true)) {
      this.destroyWaiting = true;
      Shared.later(this, 1, () => this.destroy(reason, waited + 1));
      return;
    }
    this.destroyWaiting = false;
    this.destroyed = true;
    // Nobody can rejoin a raid that's gone: drop its entries, or a raider who never came back kept this raid (its map,
    // rooms and party) in memory until a restart.
    for (const [username, raid] of rejoining) if (raid === this) rejoining.delete(username);
    this.absent.clear();
    this.owed.clear();
    this.timer?.stop?.();
    raids.delete(this);
    if (this.party.raid === this) this.party.raid = null;
    // A leader who logged out and is not back in the channel can't disband the party any more, and it would keep the channel
    // from making another.
    if (!Parties.leaderInChannel(this.party)) Parties.disband(this.party);
    // Everyone's first: the first trade to close gives a raider's offer back too, into the room this makes.
    for (const player of this.players) this.takeBack(player, player.getLocation().clone());
    for (const player of [...this.players]) {
      if (reason === "no-leader") player.sendMessage("As there is no one else eligible to kick players from this channel, the raid has been destroyed.");
      this.removePlayer(player, false);
      this.markUntilOut(player);
      if (player === staying) continue;
      Shared.fadeMove(player, () => this.putOut(player));
    }
    for (const room of this.rooms) room.cleanup();
    Shared.later(this, MAP_CLOSE_DELAY, () => {
      if (this.map && !this.map.isDestroyed()) this.map.destroy();
    });
  }
}

/** Let go and still on the raid's map: a death is the raid's until the move out. One let go in the fade in was never there. */
function stillInside(player) {
  return leaving.get(player)?.map?.contains?.(player.getLocation()) === true;
}

/** A death already under way in the raid stays the raid's wherever it finishes. */
function keepDeath(player) {
  if (stillInside(player) && player.isFinishingDeath?.() === true) raidDeaths.add(player);
}

/** The fade's move out. */
function movedOut(player) {
  keepDeath(player);
  leaving.delete(player);
}

function all() {
  return [...raids];
}

/** The raid a player logged out of, if it is still going and they were in it from the start, or still lead it before that. */
function takeRejoin(username) {
  const raid = rejoining.get(username);
  rejoining.delete(username);
  return raid && !raid.destroyed && (raid.original.has(username) || raid.party.leader === username) ? raid : null;
}

module.exports = { raidDeaths, leaving, stillInside, reloading, ATTR_RAID, STAGE, DEATH, taperedShare, Room, EntranceRoom, Raid, registerRoom, onTick, onComplete, onReturn, onLeave, onRaidArea: CoxMap.onRaidArea, raidOf, all, takeRejoin, keepsItemsAtLogout, roomTypes, _test: { rejoining } };
