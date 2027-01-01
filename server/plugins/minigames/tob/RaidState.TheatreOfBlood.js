"use strict";

/**
 * A raid in progress: the party, its private copy of the theatre, the room it has reached,
 * the HUD, deaths and the jail, wipes, leaving and coming back after a logout.
 *
 * Wiki ("Theatre of Blood"):
 * - The rooms come in a fixed order. Bosses have 75/87.5/100% of their hitpoints for teams of
 *   up to three, four and five.
 * - The dead wait outside the fight and come back only if the rest of the party completes the
 *   room. If everyone dies, unprotected items go to the retrieval chest (Retrieval.*).
 * - Logging out during a fight counts as a death; logging back in returns the player to their
 *   party, among the dead, while the raid lasts. A logout outside a fight is safe.
 * - Teleports are blocked; only escape crystals get out.
 * Captured: the HUD (28) with its varbits (6440-6449) and scripts (2301, 2306, 2307), the
 * entry, barrier and completion messages, the restore on completing a room ("You feel
 * refreshed as your health is replenished."), the completion jingle (250). Estimates: the
 * room flow (the leader starts each fight, the passage needs the room completed), the jail
 * tiles and their stance.
 */

const { randomUUID } = require("node:crypto");
const Shared = require("./Shared.TheatreOfBlood");
const { comingIn } = require("../../world/Landing");
const Parties = require("./Parties.TheatreOfBlood");
const { difficultyOf, buffDefence } = require("../RaidDifficulty");
const { UNSAFE_DEATH_EVENT } = require("../../world/gravestones/Extras.Gravestones");

const { ROOMS, VARBIT, SCRIPT, INTERFACE } = Shared;

const ATTR_RAID = "tob:raid";
/** Persisted: the raid a player logged out of, and whether it was mid-fight. */
const ATTR_LOGOUT = "tob:logout";
/** RuneLite: TOB_PURGATORY_STANCE, the jail's stance, used as a render set (estimate). */
const PURGATORY_STANCE = 8070;
const JAIL_RENDER = Array(7).fill(PURGATORY_STANCE);
/** The gameframe's inventory and worn equipment tabs, closed while jailed (estimate). */
const JAIL_TABS = [{ uid: (161 << 16) | 79, group: 149 }, { uid: (161 << 16) | 80, group: 387 }];
const WIPE_DELAY = 3;
/** As captured: the message and fade, the move a tick later. */
const ENTER_DELAY = 1;
const ENTER_SOUND = 1952;
/** The room bar's maximum: the bar is in thousandths. */
const BAR_SCALE = 1000;
/** The audio setting holding the music player's mode (0 plays each area's track). */
const MUSIC_MODE_SETTING = 18;
/** The jingle when a room is completed, as captured. */
const ROOM_COMPLETE_JINGLE = 250;

/** The line of a party's end at the notice board (captured, 224/01430 tick 22). */
const DISBANDED = "Your party has disbanded.";
/** What the dead read as they are put in the jail, and as they log back in to it. */
const JAILED_LINE = "If your party survives the wave, you will respawn.";
/** On the screen of everybody the end of the wave lets out of the jail (rsprox 1852 t1110 and t1935, 1837 t3044, 1758 t167). */
const RELEASED_LINE = "The wave ended, so you're released.";
/** Every how many ticks a raider is let out of the jail of a won room (`freeOnBeat`). */
const RELEASE_EVERY = 3;

const STAGE = { IDLE: "idle", STARTED: "started", COMPLETED: "completed" };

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

function areaClass() {
  if (AreaClass) return AreaClass;
  const { PrivateArea, Boundary } = Shared.core();
  const { THEATRE, THEATRE_PLANES } = Shared;
  AreaClass = class TheatreOfBloodArea extends PrivateArea {
    /** Whatever opened it (a chat option runs as no plugin): Deadman knows a raid by it. */
    pluginName = "TheatreOfBlood";

    constructor(raid) {
      super(THEATRE_PLANES.map((z) => new Boundary(THEATRE.minX, THEATRE.maxX, THEATRE.minY, THEATRE.maxY, z)));
      this.raid = raid;
    }

    getName() {
      return "Theatre of Blood";
    }

    isMulti() {
      return true;
    }

    allowSummonPet() {
      return false;
    }

    postLeave(mobile, logout) {
      if (mobile.isPlayer?.() && this.raid.isSpectator(mobile.getAsPlayer())) this.raid.stopWatching(mobile.getAsPlayer(), logout);
      else if (mobile.isPlayer?.()) this.raid.onAreaLeave(mobile.getAsPlayer(), logout);
      super.postLeave(mobile, logout);
    }

    /**
     * The raid ticks once a turn, on its first mobile (an NPC, before players move). A player's own
     * call comes after their movement, while the step's direction is still set: rooms that need what a
     * player stepped over read it then (`onPlayerMoved`). An NPC's own call comes after its combat
     * this turn and after the raid's tick, whichever mobile ran that: rooms that time an NPC's attacks
     * against the raid's clock do it then (`onNpcProcessed`).
     */
    process(mobile) {
      this.raid.processOnce();
      if (mobile.isPlayer?.()) this.raid.room?.onPlayerMoved?.(mobile.getAsPlayer());
      else if (mobile.isNpc?.()) this.raid.room?.onNpcProcessed?.(mobile.getAsNpc?.() ?? mobile);
    }

    canTeleport(player) {
      if (this.raid.isSpectator(player)) return true;
      Shared.statement(player, "You can't teleport from the Theatre of Blood.");
      return false;
    }

    /** Scripted NPCs (an entrance, a phase change) and the jailed don't attack. */
    canAttack(attacker) {
      if (attacker?.__tobScripted) return false;
      if (attacker?.isPlayer?.() && (this.raid.isSpectator(attacker) || this.raid.member(attacker)?.jailed)) return false;
      return null;
    }
  };
  return AreaClass;
}

class Member {
  constructor() {
    /** The room the player is in, or null while still on their way in. */
    this.roomKey = null;
    /** Whether they have been in the raid before it was won: it is theirs from then on, dead or logged out too. */
    this.tookPart = false;
    /** The last wave's line, for one who was logged out as Verzik fell: their completion waits for their return. */
    this.wonAway = null;
    this.jailed = false;
    /** The cell they wait in, while jailed (`freeCell`), the room it belongs to and the tick they got there. */
    this.cell = null;
    this.cellRoom = null;
    this.jailedAt = 0;
    /** The tick they first came in: the jail lets them out by it (`freeOnBeat`). */
    this.arrivedAt = null;
    this.inFight = false;
    this.deaths = 0;
    this.hud = new Map();
    /** Supply points (varbit 6460), and a stamina potion bought at the current chest. */
    this.supplyPoints = 0;
    this.staminaBought = false;
    /** Per room key: damage dealt and deaths, for the supply chest's grading. */
    this.rooms = {};
    /** Fell as a room was won: that death has been counted, and is told as they get up. */
    this.fellAtWin = null; // the room won while they were falling in it
    this.restoreOwed = false; // and its restore, until they have it
    this.redScreen = false; // red before the cell (redBeforeCell)
    this.fall = null; // the last death they began to fall in, called off by a relic or not
  }

  roomStats(key) {
    return (this.rooms[key] ??= { damage: 0, deaths: 0, fought: false });
  }
}

// ---------------------------------------------------------------- rooms

/** Shared room behaviour: the fight's stage, barriers, the orator, deaths, cleanup. */
class Room {
  constructor(raid, def) {
    this.raid = raid;
    this.def = def;
    this.stage = STAGE.IDLE;
    this.npcs = new Set();
    this.objects = [];
    this.taskKey = {};
    this.startCycle = 0;
    /** Someone died in this room's fight, or logged out in it (a death too, Wiki): the jail's places miss a member who is away. */
    this.anyDeath = false;
    /** Damage each player dealt in this room, for the MVP and the supply points. */
    this.damage = new Map();
    this.destroyed = false;
  }

  get key() {
    return this.def.key;
  }

  get area() {
    return this.raid.area;
  }

  isStarted() {
    return this.stage === STAGE.STARTED;
  }

  isCompleted() {
    return this.stage === STAGE.COMPLETED;
  }

  /** Called once when the party reaches the room: the orator and the room's own things. */
  build() {
    const orator = this.def.orator;
    if (orator) this.placeObject(orator.id, orator, orator.type, orator.face);
    // As captured, the supply chest after Bloat and Sotetseg stands closed through the fight.
    const chest = this.def.chest;
    if (chest) this.supplyChest = this.placeObject(Shared.OBJECT.SUPPLY_CHEST, { ...chest, z: this.def.entrance.z }, 10, chest.face);
    this.onBuild();
  }

  onBuild() {}

  onStart() {}

  onComplete() {}

  tick() {}

  /** The room's health bar, { kind, current, maximum }, or null to hide it. */
  healthBar() {
    return null;
  }

  later(ticks, action) {
    return Shared.later(this.taskKey, ticks, () => {
      if (!this.destroyed) action();
    });
  }

  repeat(ticks, action) {
    return Shared.repeat(this.taskKey, ticks, () => !this.destroyed && action() !== false);
  }

  placeObject(id, tile, type = 10, face = 0) {
    const { GameObject, ObjectManager } = Shared.core();
    const object = new GameObject(id, Shared.loc(tile), type, face, this.area);
    ObjectManager.register(object, true);
    this.objects.push(object);
    return object;
  }

  /**
   * Spawns one of the room's NPCs, its hitpoints scaled for the party's size and mode.
   * `scripted` NPCs move and attack only as their room drives them.
   */
  spawn(id, tile, { scale = true, face, scripted = false } = {}) {
    const npc = Shared.api().spawnNpc({ id, x: tile.x, y: tile.y, z: tile.z ?? 0, wanderRadius: 0, face });
    if (!npc) return null;
    npc.__skipDefaultRespawn = true;
    npc.__tobRoom = this;
    if (scripted) {
      npc.__tobScripted = true;
      npc.setScriptedMovement?.(true);
      npc.setFlag?.("combat:no-retaliate");
    }
    this.area.add(npc);
    this.npcs.add(npc);
    if (scale) this.raid.scale(npc);
    return npc;
  }

  despawn(npc) {
    if (!npc) return;
    this.npcs.delete(npc);
    this.area.detach(npc);
    Shared.api().removeNpc(npc);
  }

  /** Party members in this room, alive and not jailed, who crossed into the fight. */
  fighters() {
    return this.raid.players.filter((player) => {
      const member = this.raid.member(player);
      return member.roomKey === this.key && member.inFight && !member.jailed && player.getHitpoints() > 0;
    });
  }

  /** Whether what the room has on its way may still hurt or move them as it arrives: not once the room is won, nor outside its fight. */
  reaches(player) {
    return this.isStarted() && this.fighters().includes(player);
  }

  roomPlayers() {
    return this.raid.players.filter((player) => this.raid.member(player).roomKey === this.key);
  }

  start() {
    if (this.stage !== STAGE.IDLE) return;
    this.stage = STAGE.STARTED;
    this.startCycle = Shared.cycle();
    // The overall time runs from the Maiden's fight (rsprox 237/01163, 227/01758).
    if (!this.raid.startCycle) {
      this.raid.startCycle = this.startCycle;
      // Captured (227/01764): as the first fight starts, Hard Mode states its target.
      const target = Shared.MODES[this.raid.mode].challengeTicks?.[this.raid.size];
      if (target) for (const player of this.raid.players) player.sendMessage(`Time to beat: <col=ff0000>${Math.floor((target * 0.6) / 60)}:00</col>`);
    }
    this.onStart();
  }

  /**
   * Completing a room restores everyone in the raid (captured message) - hitpoints, prayer, special attack and
   * run energy - frees the jailed and reports the times.
   */
  complete() {
    const raid = this.raid;
    // A raid that has failed is over for everybody, though they are still on their way out.
    if (this.stage === STAGE.COMPLETED || raid.failed) return;
    raid.countFalling(this);
    this.stage = STAGE.COMPLETED;
    const ticks = Shared.cycle() - (this.startCycle || Shared.cycle());
    raid.totalTicks += ticks;
    raid.roomTicks[this.key] = ticks;
    if (this.def.next === "REWARDS") {
      raid.overallTicks = Shared.cycle() - (raid.startCycle || Shared.cycle());
      // Who took part, kept for the strategy table even if they leave or log out in the vault.
      raid.roster = raid.takingPart();
    }
    const duration = `Duration: <col=ff0000>${Shared.formatTicks(ticks)}</col>`;
    const total = `Total: <col=ff0000>${Shared.formatTicks(raid.totalTicks)}</col>`;
    const wave = `Wave '${this.def.name}' ${Shared.MODES[raid.mode].tag} complete!<br>${duration}`;
    for (const player of raid.raiders()) {
      player.getPacketSender().sendJingle?.(ROOM_COMPLETE_JINGLE, 0);
      // The last wave's line and the raid's records come from Stats (as captured).
      if (this.def.next === "REWARDS") Shared.api().emitCustomEvent("tob:raid-won", { raid, player, wave });
      else player.sendMessage(`${wave} ${total}`);
      Shared.api().emitCustomEvent("tob:room-won", { raid, room: this, player });
      // What reached them earlier this tick hasn't been taken off yet: it comes before the restore, not after.
      player.getCombat().getHitQueue().clear();
      // One who is falling has no hitpoints until they get up, and is told a tick later (onPlayerDied).
      if (!raid.member(player).fellAtWin) raid.restore(player);
    }
    raid.freeOnBeat();
    // Those logged out for now have won it too: like their chest, it waits for them while the raid lasts (rejoin).
    if (this.def.next === "REWARDS") for (const { member } of raid.away.values()) if (member.tookPart) member.wonAway = wave;
    this.onComplete();
    if (this.def.chest) {
      raid.grantSupplyPoints(this);
      this.openSupplyChest();
    }
    raid.refreshHealthBars();
  }

  /** The way through a barrier: into the fight (the leader starts it), or out once it's won. */
  passBarrier(player, barrier) {
    const raid = this.raid;
    const member = raid.member(player);
    const at = Shared.tileOf(player);
    const side = { x: barrier.getLocation().getX(), y: barrier.getLocation().getY(), face: barrier.getFace() };
    if (this.def.entering(side, at)) {
      if (this.isCompleted()) {
        cross(player, side);
        return;
      }
      if (this.stage === STAGE.IDLE) {
        const leader = raid.leaderInside();
        if (leader !== player) {
          Shared.statement(player, `Your leader, ${Shared.partyDisplayName(leader)}, must go first.`);
          return;
        }
        const ask = () => Shared.options(player, "Is your party ready to fight?",
          "Yes, let's begin.", () => this.enterFight(player, side),
          "No, don't start yet.", () => {});
        if (raid.players.every((other) => raid.member(other).roomKey === this.key)) {
          ask();
          return;
        }
        const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = Shared.core();
        player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
          new StatementDialogue(0, "Some of your party don't seem to have arrived yet.<br>If you proceed, they will be abandoned."),
          new ActionDialogue(1, { execute: ask }),
        ));
        return;
      }
      this.enterFight(player, side);
      return;
    }
    if (this.isStarted() && member.inFight) {
      player.sendMessage("You must stay and fight!");
      Shared.npcSay(player, Shared.NPC.VYRE_ORATOR, "You must stay and fight!");
      return;
    }
    member.inFight = false;
    cross(player, side);
  }

  enterFight(player, side) {
    const member = this.raid.member(player);
    member.roomStats(this.key).fought = true;
    this.start();
    member.inFight = true;
    cross(player, side);
    this.raid.refreshHealthBars();
  }

  /**
   * The jail cell for the next death: the first of the room's nobody waits in (rsprox 1852: the third of Verzik's, empty again
   * as its raider left at t7866, took the next to die at t8139). Ours: with every cell taken, the first again.
   */
  freeCell() {
    const { jails } = this.def;
    const taken = this.raid.players.map((player) => this.raid.member(player)).filter((member) => member.jailed).map((member) => member.cell);
    return jails.find((cell) => !taken.includes(cell)) ?? jails[0] ?? null;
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
    player.getCombat().getHitQueue().addPendingHit(hit, Shared.cycle() + Math.max(0, delay));
    return hit;
  }

  /** Damage a party member dealt to one of this room's NPCs. */
  recordDamage(player, amount) {
    if (amount <= 0) return;
    this.damage.set(player, (this.damage.get(player) ?? 0) + amount);
    this.raid.member(player).roomStats(this.key).damage += amount;
  }

  /** Whoever dealt the most damage here. */
  mvp() {
    let best = null;
    for (const [player, dealt] of this.damage) if (!best || dealt > this.damage.get(best)) best = player;
    return best;
  }

  /** The supply chest after this room (Bloat's and Sotetseg's) opens as the room is won, as captured. */
  openSupplyChest() {
    const chest = this.def.chest;
    if (!chest) return;
    const { ObjectManager } = Shared.core();
    if (this.supplyChest) {
      // Removed for the clients first: the client redraws the whole map square for a removal,
      // and only then reliably shows a loc added there (a lone add can stay invisible).
      ObjectManager.deregister(this.supplyChest, true);
      this.objects = this.objects.filter((object) => object !== this.supplyChest);
    }
    this.supplyChest = this.placeObject(Shared.OBJECT.SUPPLY_CHEST_OPEN, { ...chest, z: this.def.entrance.z }, 10, chest.face);
    for (const player of this.roomPlayers()) if (!this.raid.member(player).fellAtWin) this.tellOfChest(player);
  }

  /** Captured: Entry Mode's chest holds bandages rather than points. */
  tellOfChest(player) {
    if (!this.def.chest) return;
    player.sendMessage(`The Vampyres are impressed by your prowess. <col=ff0000>Check the chest</col> to see ${this.raid.isEntry ? "what they've sent you" : "how many points they've granted you"}.`);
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

/** Steps through a barrier to the tile on its far side. */
function cross(player, barrier) {
  const at = Shared.tileOf(player);
  const across = barrier.face === 0 || barrier.face === 2
    ? { x: at.x, y: barrier.y + (at.y > barrier.y ? -1 : 1), z: at.z }
    : { x: barrier.x + (at.x > barrier.x ? -1 : 1), y: at.y, z: at.z };
  player.getMovementQueue().reset();
  player.moveTo(Shared.loc(across));
}

// ---------------------------------------------------------------- the raid

class Raid {
  constructor(party) {
    this.id = nextRaidId++;
    this.party = party;
    party.raid = this;
    this.mode = party.mode;
    /** Every member who isn't logged out, those who haven't gone in yet too (`isInside`). */
    this.players = [];
    this.members = new Map();
    /** Members in the entrance's fade: on their way in, though the area hasn't got them yet. */
    this.entering = new Set();
    /** Members who logged out, by username: { fight, member, player } (see ATTR_LOGOUT); `player` as they left. */
    this.away = new Map();
    this.size = party.members.length;
    this.area = new (areaClass())(this);
    this.room = null;
    this.totalTicks = 0;
    /**
     * For the strategy table: each room's fight time by key, the cycle the Maiden's fight began,
     * the time from then to Verzik's defeat, and who took part ({ name, member }) at her defeat.
     */
    this.roomTicks = {};
    this.startCycle = 0;
    this.overallTicks = 0;
    this.roster = null;
    /** The vault's chests, as first set out (Rewards.*). */
    this.vault = null;
    /** Whether the party has taken the Dawnbringer from the skeleton in Xarpus' room (Verzik.*). */
    this.dawnbringerFound = false;
    this.lastCycle = -1;
    /** Players watching (Spectate.*): never members; they see what the raid's area sees. */
    this.spectators = new Set();
    /** Combat Achievement tasks already failed this raid. */
    this.failedTasks = new Set();
    /** Whether anyone has died in the raid, kept here: a member who died and is logged out is in no list of members. */
    this.hadDeath = false;
    /** How often, whoever it was: the chat's death count (`tellDeath`). */
    this.deaths = 0;
    this.over = false;
    this.failed = false;
    for (const player of party.members) this.add(player);
    raids.set(this.id, this);
  }

  isSpectator(player) {
    return this.spectators.has(player);
  }

  /** A spectator is an ordinary player again, whichever way they left the area: a teleport, the HUD's Exit, a logout. */
  stopWatching(player, logout = false) {
    if (!this.spectators.delete(player)) return;
    this.members.delete(player);
    player.getMovementQueue().setBlockMovement(false);
    player.setUntargetable(false);
    if (!logout) this.closeHud(player);
  }

  get isEntry() {
    return this.mode === "entry";
  }

  get isHard() {
    return this.mode === "hard";
  }

  /**
   * Combat Achievements (CombatAchievements.*): a task the raid can still earn. Rooms name the
   * task as the Wiki does and say why it failed, as the captured "You have failed" message does.
   */
  failTask(task, reason) {
    Shared.api().emitCustomEvent("tob:task-failed", { raid: this, task, reason });
  }

  completeTask(task, players = this.raiders()) {
    Shared.api().emitCustomEvent("tob:task-complete", { raid: this, task, players });
  }

  taskLive(task) {
    return !this.failedTasks.has(task);
  }

  member(player) {
    let member = this.members.get(player);
    if (!member) {
      member = new Member();
      this.members.set(player, member);
    }
    return member;
  }

  /**
   * The members who have gone in. A party member who never did is in Ver Sinhaza still: the raid's rooms, tasks and loot
   * aren't theirs (ours; the leader leaves without them).
   */
  raiders() {
    return this.players.filter((player) => this.member(player).tookPart);
  }

  /** The strategy table's rows, for the same members as the chests: a name and what they did. */
  takingPart() {
    return this.roll().map(([player, member]) => ({ name: Shared.displayName(player), member }));
  }

  /** Everyone who went in and is still in the raid, those logged out for now too, in party order: [player, member] pairs. */
  roll() {
    const order = this.party.members.map((player) => player.getUsername());
    const place = ([player]) => order.indexOf(player.getUsername());
    return [
      ...this.raiders().map((player) => [player, this.member(player)]),
      ...[...this.away.values()].map(({ player, member }) => [player, member]),
    ].sort((a, b) => place(a) - place(b));
  }

  add(player) {
    if (!this.players.includes(player)) this.players.push(player);
    player.setAttribute(ATTR_RAID, this);
    this.member(player);
  }

  get difficulty() {
    return difficultyOf(this, Shared.api(), this.players, { raid: "tob", hardMode: this.mode === "hard" });
  }

  /** Wiki: hitpoints by team size (Shared.MODES); the team is whoever started the raid. */
  scale(npc) {
    const base = npc.getDefinition()?.getHitpoints?.() ?? npc.getHitpoints();
    // Rounded down: the Wiki's 11-hitpoint nylocas have 9 for four players and 8 for three.
    this.toughen(npc, Math.max(1, Math.floor(base * Shared.MODES[this.mode].hitpoints(this.size))));
  }

  /** Sets a monster's hitpoints (the team's share), with the raid's difficulty on top and on its Defence; returns them. */
  toughen(npc, hitpoints) {
    const tough = Math.floor(hitpoints * this.difficulty.hitpoints);
    npc.setMaxHitpoints?.(tough);
    npc.setHitpoints(tough);
    buffDefence(npc, this.difficulty, Shared.core().Skill);
    return tough;
  }

  buildRoom(key) {
    const RoomClass = roomTypes.get(key) ?? Room;
    this.room?.destroy();
    this.room = new RoomClass(this, ROOMS[key]);
    this.room.build();
    Shared.api().emitCustomEvent("tob:room-built", { raid: this, room: this.room });
    return this.room;
  }

  /** The leader steps in first and the theatre opens; everyone else follows the same way. */
  enter(player) {
    if (!this.players.includes(player)) return;
    if (!this.room) this.buildRoom("MAIDEN");
    Shared.sound(player, ENTER_SOUND);
    player.sendMessage(`You enter the Theatre of Blood ${Shared.MODES[this.mode].tag}...`);
    Shared.fade(player, 0, "The Theatre awaits...");
    const coming = comingIn(player);
    this.entering.add(player);
    Shared.later(player, ENTER_DELAY, () => {
      if (this.over || !this.players.includes(player)) return;
      if (!coming()) {
        this.neverCameIn(player);
        return;
      }
      Shared.api().emitCustomEvent("tob:raid-entered", { raid: this, player });
      this.arrive(player, this.room);
      this.entering.delete(player);
    });
  }

  /** Dead or taken elsewhere in the entrance's fade: still outside, as a member who hasn't gone in yet. */
  neverCameIn(player) {
    this.entering.delete(player);
    Shared.fade(player, 200);
    Shared.api().emitCustomEvent("tob:stayed-out", { player });
    this.closeIfEmpty();
  }

  /** Inside the theatre, or in the fade on the way in. */
  isInside(player) {
    return this.players.includes(player) && (player.getArea?.() === this.area || this.entering.has(player));
  }

  /** Who starts each room: the party's leader, or the next member inside while the leader is away (ours). */
  leaderInside() {
    return this.party.members.find((member) => this.isInside(member)) ?? this.party.leader;
  }

  /** Puts a player at a room's entrance, faded in with its name. */
  arrive(player, room) {
    if (this.over || !this.players.includes(player)) return;
    const member = this.member(player);
    if (player.getArea?.() !== this.area) this.area.enter(player);
    player.moveTo(Shared.loc(room.def.entrance));
    member.arrivedAt ??= Shared.cycle();
    member.roomKey = room.key;
    member.inFight = false;
    // Too late once Verzik has fallen: the roster is set then.
    if (!this.roster) member.tookPart = true;
    Shared.fade(player, 255, room.def.name);
    this.openHud(player);
    this.playMusic(player, room);
    this.redrawObjects(player, room);
    room.onArrive?.(player);
  }

  /**
   * Workaround for a client bug: a loc added on its own can stay invisible (though clickable)
   * until the client redraws its whole map square, which it does for a removal. So the room's
   * placed objects (the chests) are re-sent to an arriving player as a removal, then an add.
   */
  redrawObjects(player, room) {
    Shared.later(player, 1, () => {
      if (!this.players.includes(player) || this.member(player).roomKey !== room.key) return;
      const sender = player.getPacketSender();
      for (const object of room.objects) {
        sender.sendObjectRemoval(object);
        sender.sendObject(object);
      }
    });
  }

  /**
   * Each room's track, as captured on arrival. Sent a tick later so it follows the music area's
   * own track, which the move to the room would otherwise play (Xarpus' room has another).
   */
  playMusic(player, room) {
    const track = room.def.music;
    if (!track) return;
    Shared.later(player, 1, () => {
      if (!this.players.includes(player) || this.member(player).roomKey !== room.key) return;
      Shared.api().emitCustomEvent("music:unlock-track", { player, trackId: track });
      // Only in the music player's area mode, as the region music.
      if ((player.getAudioSettings?.()?.[MUSIC_MODE_SETTING] ?? 0) === 0) player.getPacketSender().sendSong(track);
    });
  }

  /** A room's passage: on to the next room once this one is completed. */
  advance(player, { force = false } = {}) {
    const room = this.room;
    const member = this.member(player);
    if (!room || member.roomKey !== room.key || !room.def.next) return;
    if (!room.isCompleted() && !force) {
      player.sendMessage("You can't proceed until the challenge is complete.");
      return;
    }
    const next = this.buildRoom(room.def.next);
    for (const other of this.players) {
      if (other !== player) other.sendMessage(`${Shared.displayName(player)} has advanced to Wave ${next.def.wave}. Join ${Shared.objectPronoun(player)}...`);
    }
    this.follow(player);
  }

  /** A player left behind walks through the passage into the room the party has reached. */
  follow(player) {
    const room = this.room;
    Shared.fadeRed(player, "");
    Shared.later(player, ENTER_DELAY, () => this.arrive(player, room));
  }

  // ---------------------------------------------------------------- tick

  processOnce() {
    const now = Shared.cycle();
    if (now === this.lastCycle || this.over) return;
    this.lastCycle = now;
    if (this.room && !this.room.destroyed) this.room.tick();
    this.freeOnBeat();
    Shared.api().emitCustomEvent("tob:raid-tick", { raid: this });
    this.refreshHealthBars();
    this.refreshStatuses();
  }

  // ---------------------------------------------------------------- HUD

  /** The party HUD (28) with the names, the viewer's slot and each slot's state, as captured. */
  openHud(player) {
    const sender = player.getPacketSender();
    sender.sendSubInterface(Shared.OVERLAY_HUD_UID, INTERFACE.PARTY_HUD, 1);
    sender.sendVarbit(VARBIT.PARTY_STATE, 2);
    sender.sendVarbit(VARBIT.MY_SLOT, this.players.indexOf(player) + 1);
    const names = Array.from({ length: Shared.MAX_PARTY_SIZE }, (_, i) => (this.players[i] ? Shared.displayName(this.players[i]) : ""));
    sender.sendClientScript(SCRIPT.HUD_NAMES, ...names);
    this.member(player).hud.clear();
    this.refreshStatuses();
    this.refreshHealthBars();
  }

  closeHud(player) {
    const sender = player.getPacketSender();
    sender.sendVarbit(VARBIT.HEALTH_BAR, Shared.HEALTH_BAR.REMOVED);
    sender.sendVarbit(VARBIT.PARTY_STATE, 0);
    for (let i = 0; i < Shared.MAX_PARTY_SIZE; i++) sender.sendVarbit(VARBIT.SLOT_BASE + i, 0);
  }

  /** Each slot: 1-27 health, 30 dead or jailed, 31 elsewhere (the captured values). */
  statusOf(player) {
    const member = this.member(player);
    if (!this.room || member.roomKey !== this.room.key) return 31;
    // Not from the last hitpoint on: a falling raider's slot stays at 1 until the cell (84 of 91 recorded, none sooner).
    if (member.jailed) return 30;
    const { Skill } = Shared.core();
    const max = Math.min(99, Math.max(1, player.getSkillManager().getMaxLevel(Skill.HITPOINTS)));
    const current = Math.min(99, player.getHitpoints());
    return 1 + Math.round(26 * (current / max));
  }

  refreshStatuses() {
    const statuses = Array.from({ length: Shared.MAX_PARTY_SIZE }, (_, i) => (this.players[i] ? this.statusOf(this.players[i]) : 0));
    for (const viewer of this.players) {
      const member = this.member(viewer);
      statuses.forEach((status, i) => {
        const value = this.players[i] === viewer ? 1 : status;
        if (member.hud.get(i) === value) return;
        member.hud.set(i, value);
        viewer.getPacketSender().sendVarbit(VARBIT.SLOT_BASE + i, value);
      });
    }
  }

  /**
   * Varbits 6447-6449 (tob_client_waveprogress_type/val/max) carry the room's bar. As captured,
   * the maximum is always 1000 and the value is the boss's hitpoints in thousandths.
   */
  refreshHealthBars() {
    const bar = this.room?.isStarted() ? this.room.healthBar() : null;
    const value = bar && bar.current > 0
      ? [bar.kind ?? Shared.HEALTH_BAR.REGULAR, Math.max(1, Math.round((BAR_SCALE * bar.current) / Math.max(1, bar.maximum))), BAR_SCALE]
      : [Shared.HEALTH_BAR.REMOVED, 0, 0];
    const key = value.join(",");
    for (const player of this.players) {
      const member = this.member(player);
      const shown = member.roomKey === this.room?.key ? key : "0,0,0";
      if (member.hud.get("bar") === shown) continue;
      member.hud.set("bar", shown);
      const [kind, current, maximum] = shown.split(",").map(Number);
      const sender = player.getPacketSender();
      sender.sendVarbit(VARBIT.HEALTH_BAR, kind);
      if (kind !== Shared.HEALTH_BAR.REMOVED) sender.sendVarbit(VARBIT.HEALTH_CURRENT, current).sendVarbit(VARBIT.HEALTH_MAXIMUM, maximum);
    }
  }

  // ---------------------------------------------------------------- supplies

  /** Each player's points for the chest after `room`; the onion if they died in both rooms. */
  grantSupplyPoints(room) {
    const keys = SUPPLY_ROOMS[room.key] ?? [room.key];
    for (const player of this.raiders()) {
      const member = this.member(player);
      member.staminaBought = false;
      member.onion = keys.every((key) => member.roomStats(key).deaths > 0);
      if (member.onion) continue;
      const [min, max] = SUPPLY_BANDS[supplyGrade(this, player, keys)];
      member.supplyPoints += Shared.random(min, max);
      player.getPacketSender().sendVarbit(VARBIT.SUPPLY_POINTS, member.supplyPoints);
    }
  }

  // ---------------------------------------------------------------- deaths

  /**
   * As `room` is won: whoever is falling in its fight has died in it. Captured in all four such deaths: none left at rsprox 1852
   * t1099, the Bloat won at t1102, "You have died." with the count one up at t1108; the others' at 1852 t2342 and 1833 t6642 and
   * t6643, 2 or 3 ticks after the win. Ours: it counts for this room's supply points and tasks and for the reward, so it is
   * noted before those; the chat tells it as they get up.
   */
  countFalling(room) {
    for (const player of this.fightMembers()) {
      const member = this.member(player);
      if (member.jailed || !player.isDyingReturn?.()) continue;
      member.fellAtWin = room;
      member.restoreOwed = true;
      member.deaths++;
      this.deaths++;
      this.hadDeath = true;
      room.anyDeath = true;
      member.roomStats(room.key).deaths++;
      this.loseRetrievals(player);
      Shared.api().emitCustomEvent("tob:player-died", { raid: this, player });
    }
  }

  /**
   * A death in the theatre. In a fight that isn't won, the player waits in the room's jail
   * until it is (or everyone is down); otherwise they get up at the entrance of the party's room,
   * and are in that room from then on, also if the party had left them behind in an earlier one.
   * Whoever fell in the fight and gets up in a room won meanwhile waits in its jail for a moment, as the other dead did (rsprox
   * 1852: down at t1099, won at t1102, in the cell at t1108, out at t1110; also 1852 t2342, 1833 t6642 and t6643, 1163 t1187).
   */
  onPlayerDied(player) {
    const member = this.member(player);
    const room = this.room;
    const { fellAtWin } = member;
    if (fellAtWin) {
      member.fellAtWin = null;
      this.tellDeath(player);
      // In the cell at rsprox 1852 t1108 with all their hitpoints, and both lines at t1109.
      Shared.later(this, 1, () => {
        if (this.giveOwedRestore(player) && this.room === fellAtWin) fellAtWin.tellOfChest(player);
      });
    }
    if (!this.isFighting(player)) {
      if (room && member.roomKey !== room.key) this.arrive(player, room);
      else if (fellAtWin && room?.isCompleted()) this.jail(player, room);
      else {
        if (member.redScreen) Shared.fade(player, 255);
        player.moveTo(Shared.loc((room?.isCompleted() && room.def.getUp) || (room?.def.entrance ?? Shared.OUTSIDE)));
      }
      member.redScreen = false;
      return;
    }
    member.deaths++;
    this.deaths++;
    this.hadDeath = true;
    room.anyDeath = true;
    member.roomStats(room.key).deaths++;
    // A room can take something off the dead before the jail: Verzik's Dawnbringer is dropped
    // for the rest of the party (Wiki: "drop instantly on death so other players can use it").
    room.onMemberGone?.(player);
    this.loseRetrievals(player);
    this.tellDeath(player);
    Shared.api().emitCustomEvent("tob:player-died", { raid: this, player });
    this.jail(player, room);
    this.checkWipe();
  }

  /** On their way to a cell, a tick before it, in the `death` they fell in last. It is clear again a tick after it (jail). */
  redBeforeCell(player, death) {
    const member = this.members.get(player);
    if (member?.fall !== death || !this.isInside(player) || !player.isDyingReturn?.() || !(member.fellAtWin || this.isFighting(player))) return;
    member.redScreen = true;
    Shared.fadeRed(player, JAILED_LINE);
  }

  /** The win's restore of somebody who was falling at it: a tick after the cell, or after they are back if they were gone by then. */
  giveOwedRestore(player) {
    const member = this.members.get(player);
    if (!member?.restoreOwed || !this.players.includes(player)) return false;
    member.restoreOwed = false;
    this.restore(player);
    return true;
  }

  /**
   * Wiki (Theatre of Blood, Death mechanics): "Dying in the Theatre of Blood causes the contents of an Item Retrieval
   * Service to be lost", whether or not the party goes on. Not in Entry Mode: the warning on its own page
   * (Theatre of Blood/Entry Mode) has a death there "count as a safe death for deathbanks".
   */
  loseRetrievals(player) {
    if (!this.isEntry) Shared.api().emitCustomEvent(UNSAFE_DEATH_EVENT, { player });
  }

  /**
   * Captured: "You have died. Death count: N." and "<name> has died. Death count: N.", N the deaths in the raid so far, whoever's
   * (rsprox 1852 t835 to t3355: one raider's 1, another's 2, the first's 3, "You" 4, on to 14 between three). Those falling as
   * a room is won are counted before they are told of, each as they get up: 1, then 2 (1833 t6642 and t6643).
   */
  tellDeath(player) {
    const untold = this.players.filter((other) => this.member(other).fellAtWin).length;
    const count = `Death count: <col=ff0000>${this.deaths - untold}</col>.`;
    player.sendMessage(`You have died. ${count}`);
    for (const other of this.players) if (other !== player) other.sendMessage(`<col=ff0000>${Shared.displayName(player)}</col> has died. ${count}`);
  }

  jail(player, room) {
    const member = this.member(player);
    const tile = room.freeCell() ?? room.def.entrance;
    Object.assign(member, { cell: tile, cellRoom: room, jailedAt: Shared.cycle() });
    member.jailed = true;
    member.inFight = false;
    player.moveTo(Shared.loc(tile, tile.z ?? room.def.entrance.z));
    player.getMovementQueue().setBlockMovement(true).reset();
    player.setUntargetable(true);
    player.getCombat().reset();
    player.setRenderAnimations?.(JAIL_RENDER);
    player.getUpdateFlag().flag(Shared.core().Flag.APPEARANCE);
    this.closeJailTabs(player);
    member.redScreen = false;
    Shared.later(this, 1, () => { if (this.members.get(player)?.jailed) Shared.fade(player, 255, JAILED_LINE); });
  }

  /**
   * The dead of a won room get out one by one: each raider on every third tick, counted from the one they came into the Theatre on
   * (all 56 recorded, up to six times in one raid, docs/theatre-of-blood.md). The tick of the win counts, the tick they reach the cell
   * doesn't. The party may have gone on to the next room by then.
   */
  freeOnBeat() {
    const now = Shared.cycle();
    for (const player of [...this.players]) {
      const member = this.member(player);
      const { cellRoom } = member;
      // A developer's ::tobroom takes the party on from a room that is then never won.
      const over = cellRoom?.isCompleted() || (cellRoom && this.room && cellRoom !== this.room);
      if (!member.jailed || !over || member.jailedAt === now) continue;
      if ((now - member.arrivedAt - 1) % RELEASE_EVERY !== 0) continue;
      this.release(player, cellRoom);
      Shared.fade(player, 255, RELEASED_LINE);
      if (this.room && this.room !== cellRoom) this.arrive(player, this.room);
    }
  }

  closeJailTabs(player) {
    for (const { uid } of JAIL_TABS) player.getPacketSender().closeSubInterface(uid);
  }

  /** Out of the jail, to where the room's dead get up. */
  release(player, room) {
    const member = this.member(player);
    if (!member.jailed) return;
    member.jailed = false;
    player.getMovementQueue().setBlockMovement(false);
    player.setUntargetable(false);
    player.setRenderAnimations?.(null);
    player.getUpdateFlag().flag(Shared.core().Flag.APPEARANCE);
    const sender = player.getPacketSender();
    for (const { uid, group } of JAIL_TABS) sender.sendSubInterface(uid, group, 1);
    player.getInventory().refreshItems();
    player.getEquipment().refreshItems();
    player.moveTo(Shared.loc(room.def.getUp));
  }

  /** Hitpoints, prayer, special attack and run energy back to full, with the captured message. */
  restore(player) {
    const { Skill } = Shared.core();
    const skills = player.getSkillManager();
    for (const skill of [Skill.HITPOINTS, Skill.PRAYER]) {
      if (skills.getCurrentLevel(skill) < skills.getMaxLevel(skill)) skills.setCurrentLevel(skill, skills.getMaxLevel(skill), true);
    }
    player.setSpecialPercentage?.(100);
    Shared.core().CombatSpecial?.updateBar?.(player);
    player.setRunEnergy?.(100);
    player.getPacketSender().sendRunEnergy?.();
    // A filtered line: 170 of 170.
    player.getPacketSender().sendTypedMessage(Shared.core().ChatType.SPAM, "You feel refreshed as your health is replenished.");
  }

  /**
   * Members actually in the current fight: those who crossed its barrier and those already dead
   * in it. A party member who never entered, or was left behind at the barrier's "they will be
   * abandoned", has no business keeping a wipe alive.
   */
  fightMembers() {
    const room = this.room;
    if (!room) return [];
    return this.players.filter((player) => {
      const member = this.member(player);
      return member.jailed || (member.roomKey === room.key && member.inFight);
    });
  }

  /** Whether a member is up and fighting in the party's room. One left behind in a won room isn't, whatever the party is doing by then. */
  isFighting(player) {
    const { room } = this;
    const member = this.member(player);
    return !!room?.isStarted() && member.roomKey === room.key && member.inFight && !member.jailed;
  }

  /** The raid fails once every member in the fight is jailed. */
  checkWipe() {
    if (this.over || !this.room?.isStarted()) return;
    const inFight = this.fightMembers();
    if (inFight.length === 0 || inFight.some((player) => !this.member(player).jailed)) return;
    Shared.later(this, WIPE_DELAY, () => {
      const waiting = this.fightMembers();
      if (this.over || !this.room?.isStarted() || waiting.length === 0 || waiting.some((player) => !this.member(player).jailed)) return;
      // A death still under way finishes first.
      if (waiting.some((player) => player.isDyingReturn?.())) {
        this.checkWipe();
        return;
      }
      if (this.isEntry) this.retryRoom();
      else this.fail();
    });
  }

  /**
   * Wiki: Entry Mode has unlimited attempts, and a wipe hands the team bandages. The room starts
   * again from nothing, with everyone restored at its entrance. Our wording and the room restart
   * are estimates: no capture has an Entry Mode wipe.
   */
  retryRoom() {
    const room = this.room;
    if (!room) return;
    const rebuilt = this.buildRoom(room.key);
    for (const player of this.players) {
      // Someone who never reached this room stays where they are instead of being pulled in.
      if (this.member(player).roomKey !== room.key) continue;
      this.release(player, rebuilt);
      this.restore(player);
      this.arrive(player, rebuilt);
      Shared.api().emitCustomEvent("tob:entry-wipe", { raid: this, player });
      player.sendMessage("You may retry this challenge. Entry Mode has unlimited attempts.");
    }
    rebuilt.onRetry?.();
  }

  fail() {
    // Once only: everyone's items are stored here.
    if (this.over || this.failed) return;
    this.failed = true;
    const Retrieval = require("./Retrieval.TheatreOfBlood");
    // Everyone's first: the Dawnbringer stays behind from an open window too, before a trade closes and gives offers back.
    for (const player of this.players) {
      if (player.getArea?.() !== this.area) continue;
      Shared.api().emitCustomEvent("price-checker:remove-temporary-items", { player, keepOpen: true, discard: (id) => id === Shared.ITEM.DAWNBRINGER });
    }
    // Then what each of the dead has in an open window joins their own items, so no offer falls as its trade closes.
    for (const player of this.players) {
      if (player.getArea?.() === this.area && this.member(player).jailed) Shared.api().emitCustomEvent("window-items:hold", { player });
    }
    for (const player of [...this.players]) {
      if (player.getArea?.() !== this.area) {
        this.letGo(player);
        player.sendMessage(DISBANDED);
        continue;
      }
      // Only the dead have items to retrieve. A member who never joined the fight keeps
      // theirs: a wipe in a room they aren't in must not take anything off them.
      if (this.member(player).jailed) {
        Retrieval.storeAfterWipe(player, { free: this.isEntry });
        player.sendMessage(Retrieval.RETRIEVED_LINE);
      }
      this.leave(player, "Your party has failed.", { heal: true });
    }
  }

  // ---------------------------------------------------------------- leaving

  /** Out of the theatre to Ver Sinhaza (resigning, an escape crystal, the end, a wipe). */
  leave(player, text, { heal = false } = {}) {
    if (!this.players.includes(player)) return;
    Shared.fadeRed(player, text);
    Shared.later(player, ENTER_DELAY, () => {
      this.remove(player);
      if (player.getArea?.() === this.area) this.area.leave(player, false);
      player.moveTo(Shared.loc(Shared.OUTSIDE));
      Shared.fade(player, 200, text);
      if (heal) this.restore(player);
    });
  }

  /** A member who never went in leaves the raid and its party right where they are. */
  letGo(player) {
    const entering = this.entering.has(player);
    this.remove(player);
    if (entering) Shared.fade(player, 200);
    Shared.api().emitCustomEvent("tob:let-go", { player });
  }

  /**
   * Wiki (changes of 26 July 2018): a relog returns you to the party "so long as any of them remain in the instance". With
   * nobody inside, the raid is over, for members away or still outside too.
   */
  closeIfEmpty() {
    if (this.over || this.players.some((player) => this.isInside(player))) return;
    const waiting = this.players;
    this.players = [];
    this.dispose();
    for (const player of waiting) {
      this.letGo(player);
      player.sendMessage(DISBANDED);
    }
  }

  /** Takes a player out of the raid and their party. */
  remove(player) {
    const member = this.members.get(player);
    // What the party still needs stays with it when a living member leaves the fight, by any way out.
    if (!this.failed && this.isFighting(player)) this.room.onMemberGone?.(player);
    // Their own items must not fall in the instance they are leaving.
    Shared.removeDawnbringer(player, { overflowAt: this.isInside(player) ? Shared.loc(Shared.OUTSIDE) : undefined });
    Shared.removeBandages(player);
    // One whose connection is gone can't pick anything up: an open window closes while they are still inside, where what
    // doesn't fit waits for the next login.
    if (this.isInside(player) && player.isHeldInInstance?.()) {
      Shared.api().emitCustomEvent("price-checker:close", { player, overflowAt: Shared.loc(Shared.OUTSIDE) });
    }
    if (member?.jailed) {
      member.jailed = false;
      player.getMovementQueue().setBlockMovement(false);
      player.setUntargetable(false);
      player.setRenderAnimations?.(null);
      player.getUpdateFlag().flag(Shared.core().Flag.APPEARANCE);
      const sender = player.getPacketSender();
      for (const { uid, group } of JAIL_TABS) sender.sendSubInterface(uid, group, 1);
    }
    this.players = this.players.filter((other) => other !== player);
    this.entering.delete(player);
    this.members.delete(player);
    player.setAttribute(ATTR_RAID, null);
    player.setAttribute(ATTR_LOGOUT, null);
    this.closeHud(player);
    this.party.remove(player);
    for (const other of this.players) this.openHud(other);
    this.closeIfEmpty();
    this.checkWipe();
  }

  onAreaLeave(player, logout) {
    if (!this.players.includes(player)) return;
    if (logout) return this.onLogout(player);
    // Taken elsewhere as they fell (an administrator's teleport): no cell, and nothing of the win's, waits for them.
    const member = this.member(player);
    if (member.redScreen) Shared.fade(player, 255);
    Object.assign(member, { redScreen: false, fellAtWin: null, restoreOwed: false });
  }

  /**
   * Wiki: a logout during a fight is a death; outside one it's safe. Either way the player
   * returns to the party on logging back in, while the raid lasts.
   */
  onLogout(player) {
    const member = this.member(player);
    const fight = this.isFighting(player);
    if (fight) {
      member.deaths++;
      this.deaths++;
      // A logout in a fight is a death (Wiki), also for the tasks that need none; the member may not be back by the end.
      this.hadDeath = true;
      this.room.anyDeath = true;
      member.roomStats(this.room.key).deaths++; // the grade for the room's chest
      this.failTask("Perfect Theatre", `${Shared.displayName(player)} has died.`);
      // As in any death here, what the party still needs stays with it: Verzik's Dawnbringer.
      this.room.onMemberGone?.(player);
    }
    // Once the raid has failed, the dead have paid: their items are in the chest already. Once the room is won, nobody is dead,
    // though they may still wait in its cell for a moment (`freeOnBeat`).
    const jailed = member.jailed && !member.cellRoom.isCompleted();
    const died = !this.failed && (fight || jailed);
    // The member (deaths, damage, supply points) is kept for when they come back.
    this.away.set(player.getUsername(), { fight: died, member, player });
    // `dead` also once the raid has failed: an escape crystal works for a living member (returnAfterLogout).
    // `death`: this logout is itself a death, for Hardcore status. Only the player's own doing is, not a kick or an update.
    const death = died && fight && player.wasRemovedByServer?.() !== true;
    const crystal = player.getInventory().contains(Shared.ITEM.ESCAPE_CRYSTAL);
    // The scoreboard's, saved with this logout. An escape crystal saves the one who leaves, as if clicked.
    if (death && !crystal) Shared.api().emitCustomEvent("tob:player-died", { raid: this, player });
    player.setAttribute(ATTR_LOGOUT, { raid: this.id, fight: died, dead: jailed, death, crystal, id: randomUUID(), mode: this.mode });
    this.players = this.players.filter((other) => other !== player);
    this.members.delete(player);
    player.setAttribute(ATTR_RAID, null);
    for (const other of this.players) this.openHud(other);
    this.closeIfEmpty();
    this.checkWipe();
  }

  /** A member who logged out won't come back (their crystal took them out). */
  forget(player) {
    this.away.delete(player.getUsername());
    this.party.members = this.party.members.filter((member) => member.getUsername() !== player.getUsername());
  }

  /** Back from a logout: into the room the party is in, among the dead if they died. */
  rejoin(player) {
    const away = this.away.get(player.getUsername());
    if (!away || this.over || this.failed) return false;
    this.away.delete(player.getUsername());
    player.setAttribute(ATTR_LOGOUT, null);
    if (away.member) this.members.set(player, away.member);
    this.add(player);
    // The jail is entered anew below, if their fight is still on.
    Object.assign(this.member(player), { jailed: false, inFight: false, fellAtWin: null });
    if (this.party.members.every((member) => member.getUsername() !== player.getUsername())) this.party.members.push(player);
    else this.party.members = this.party.members.map((member) => (member.getUsername() === player.getUsername() ? player : member));
    this.area.enter(player);
    const room = this.room;
    // Wiki: a logout during a fight "is treated as a death", also if the others have won it since. Not done at the
    // logout: an escape crystal still makes that one safe at login (returnAfterLogout).
    if (away.fight) this.loseRetrievals(player);
    if (away.fight && room?.isStarted()) {
      this.member(player).roomKey = room.key;
      this.jail(player, room);
      // Finishing logging in lifts movement blocks, so the jail takes hold again a tick on.
      Shared.later(player, 1, () => {
        if (this.members.get(player)?.jailed) player.getMovementQueue().setBlockMovement(true).reset();
      });
      // Nobody may be left in the fight to win it or lose it.
      this.checkWipe();
    } else {
      this.arrive(player, room);
    }
    // Their name is back in the others' panels. Their own comes with their game window (`showAfterLogin`).
    for (const other of this.players) if (other !== player) this.openHud(other);
    const member = this.member(player);
    if (member.restoreOwed) Shared.later(this, 1, () => this.giveOwedRestore(player));
    if (member.wonAway) {
      // Once the login is done; gone again by then, it keeps waiting.
      Shared.later(player, 1, () => {
        const wave = member.wonAway;
        if (!wave || this.members.get(player) !== member) return;
        member.wonAway = null;
        Shared.api().emitCustomEvent("tob:raid-won", { raid: this, player, wave });
      });
    }
    return true;
  }

  /**
   * What a member back from a logout sees of the raid. A login's game window is sent after `rejoin`, and again as they
   * press Play on the welcome screen: it closes the panel and has every side tab, also those the dead don't have.
   * One back in the jail reads what the dead read, not that they are with their party again.
   */
  showAfterLogin(player) {
    const { jailed } = this.member(player);
    this.openHud(player);
    if (jailed) this.closeJailTabs(player);
    Shared.fade(player, 255, jailed ? JAILED_LINE : "You have rejoined your party.");
  }

  dispose() {
    if (this.over) return;
    this.over = true;
    Shared.api().emitCustomEvent("tob:raid-over", { raid: this });
    this.room?.destroy();
    this.room = null;
    if (!this.area.isDestroyed()) this.area.destroy();
    raids.delete(this.id);
    // A party ends with its raid: leaving takes each member out of it.
    this.party.raid = null;
    this.party.dispose();
  }
}

/** The leader opens the theatre for the party. */
function begin(leader) {
  const party = Parties.partyOf(leader);
  if (!party) return null;
  if (party.raid) return party.raid;
  // "group-pvm:can-start" / "group-pvm:started": content may refuse or follow who raids together.
  const check = { players: [...party.members], activity: "the Theatre of Blood", allowed: true, reason: null };
  Shared.api().emitCustomEvent("group-pvm:can-start", check);
  if (check.allowed === false) {
    if (check.reason) leader.sendMessage(check.reason);
    return null;
  }
  const raid = new Raid(party);
  Shared.api().emitCustomEvent("tob:raid-begun", { raid });
  Shared.api().emitCustomEvent("group-pvm:started", { players: [...party.members], activity: "the Theatre of Blood" });
  for (const member of raid.players) {
    if (member === leader) continue;
    member.getPacketSender().sendVarbit(VARBIT.PARTY_STATE, 2);
    member.sendMessage(`${Shared.partyDisplayName(leader)} has entered the Theatre of Blood ${Shared.MODES[raid.mode].tag}. Step inside to join ${Shared.objectPronoun(leader)}...`);
  }
  return raid;
}

function byId(id) {
  return raids.get(id) ?? null;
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

/**
 * Supply points for the chest after Bloat and Sotetseg (Wiki, "Theatre of Blood/Strategies"):
 * 10-13 above average, 8-11 average, 6-9 below; dying in both rooms since the last chest
 * leaves only an onion. Performance here is a player's share of the damage dealt in those two
 * rooms against the team's average, a band lower per death (an estimate: the Wiki gives the
 * bands, not how they're judged).
 *
 * Hard Mode's chest gives fewer points (Wiki, "Theatre of Blood/Hard Mode": "they give less
 * points than normal mode - assuming no deaths before or during Sotetseg, the player will
 * usually have an average of 15 points, though the highest is 18"). A band lower is our fit to
 * that line, since the Wiki gives no rule (estimate).
 */
const SUPPLY_BANDS = [[6, 9], [8, 11], [10, 13]];
const SUPPLY_ROOMS = { BLOAT: ["MAIDEN", "BLOAT"], SOTETSEG: ["NYLOCAS", "SOTETSEG"] };

function supplyGrade(raid, player, keys) {
  const damageOf = (other) => keys.reduce((sum, key) => sum + raid.member(other).roomStats(key).damage, 0);
  const raiders = raid.raiders();
  const average = raiders.reduce((sum, other) => sum + damageOf(other), 0) / Math.max(1, raiders.length);
  const share = average > 0 ? damageOf(player) / average : 1;
  let grade = share >= 1.25 ? 2 : share <= 0.75 ? 0 : 1;
  for (const key of keys) grade -= raid.member(player).roomStats(key).deaths;
  if (raid.isHard) grade--;
  return Math.max(0, grade);
}

module.exports = {
  STAGE, ATTR_RAID, ATTR_LOGOUT, Room, Raid, registerRoom, raidOf, begin, byId, raids, cross, styleMethod,
  SUPPLY_BANDS, supplyGrade,
};
