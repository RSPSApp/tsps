"use strict";

/**
 * One player's run through the Gauntlet: the maze, the preparation timer, the boss phase and
 * the way out. The run owns everything the player carries inside; leaving it - by the exit,
 * the barrier's Escape, death, a disconnect, or the timer running out on the Hunllef - takes
 * all of it and puts them back in the lobby.
 *
 * Wiki: you start with a crystal sceptre (wielded), axe, pickaxe, harpoon, pestle and mortar
 * and a teleport crystal; you have 10 minutes (Corrupted 7:30) to prepare, then you are taken
 * into the boss room.
 */

const Shared = require("./Shared.Gauntlet");
const Equipment = require("./Equipment.Gauntlet");
const GauntletMap = require("./Map.Gauntlet");
const Resources = require("./Resources.Gauntlet");
const Monsters = require("./Monsters.Gauntlet");
const { HunllefFight } = require("./Hunllef.Gauntlet");
const Rewards = require("./Rewards.Gauntlet");
const Scoreboard = require("./Scoreboard.Gauntlet");
const { staying } = require("../../world/Landing");

const ATTR_RUN = "gauntlet:run";
const ATTR_STATS = "gauntlet:stats";

const runs = new Map();

function items() {
  const I = Shared.core().ItemIdentifiers;
  return {
    regular: {
      sceptre: I.CRYSTAL_SCEPTRE,
      tools: [I.CRYSTAL_AXE_3, I.CRYSTAL_PICKAXE_3, I.CRYSTAL_HARPOON_3, I.PESTLE_AND_MORTAR_3, I.TELEPORT_CRYSTAL],
      teleportCrystal: I.TELEPORT_CRYSTAL,
    },
    corrupted: {
      sceptre: I.CORRUPTED_SCEPTRE,
      tools: [I.CORRUPTED_AXE, I.CORRUPTED_PICKAXE, I.CORRUPTED_HARPOON, I.PESTLE_AND_MORTAR_3, I.CORRUPTED_TELEPORT_CRYSTAL],
      teleportCrystal: I.CORRUPTED_TELEPORT_CRYSTAL,
    },
  };
}

function runOf(player) {
  return runs.get(player.getUsername?.()) ?? null;
}

/** The player's run, while they are in its maze. */
function runInside(player) {
  const run = runOf(player);
  return run && player.getArea?.() === run.map ? run : null;
}

// Nodes beside a lit neighbour show lit (the unclickable version two ids on).
const NODES = { regular: [36101, 36102], corrupted: [35998, 35999] };
const LIT_NODE_OFFSET = 2;
/** A completed run's fade: the lobby comes 3 ticks after its times (rsprox 3285 ticks 2352-2355). */
const LEAVE_AFTER_TIMES = 3;

function statsOf(player) {
  const saved = player.getAttribute(ATTR_STATS);
  return {
    completions: { regular: 0, corrupted: 0, ...(saved?.completions ?? {}) },
    deaths: { regular: 0, corrupted: 0, ...(saved?.deaths ?? {}) },
    // Fastest completions, start to kill, in ticks (-1 none yet).
    bestTicks: { regular: -1, corrupted: -1, ...(saved?.bestTicks ?? {}) },
  };
}

/** Records a completion's time; true when it is a personal best. */
function recordBest(player, mode, ticks) {
  const stats = statsOf(player);
  const best = stats.bestTicks[mode];
  if (best > 0 && best <= ticks) return false;
  stats.bestTicks[mode] = ticks;
  player.setAttribute(ATTR_STATS, stats);
  return true;
}

function recordStat(player, kind, mode) {
  const stats = statsOf(player);
  stats[kind][mode]++;
  player.setAttribute(ATTR_STATS, stats);
}

function hasCompleted(player) {
  const { completions } = statsOf(player);
  return completions.regular + completions.corrupted > 0;
}

/** The entrance offers Enter-corrupted once any Gauntlet is completed (varp 2353). */
function sendCompletionVarp(player) {
  player.getPacketSender().sendConfig(Shared.VARP.COMPLETED, hasCompleted(player) ? 1 : 0);
}

class GauntletRun {
  constructor(player, { corrupted = false, random = Math.random, echo = null } = {}) {
    this.player = player;
    this.echo = echo;
    this.corrupted = corrupted;
    this.mode = corrupted ? "corrupted" : "regular";
    this.random = random;
    this.map = GauntletMap.createMap({ corrupted, random });
    this.map.run = this;
    this.stage = "entering";
    /** Whether the player is still to be let in: alive, and where the run began for them. */
    this.coming = staying(player);
    this.calledOff = false;
    this.prepTicks = Shared.PREP_TICKS[this.mode];
    this.prepLeft = this.prepTicks;
    this.startCycle = 0;
    this.bossCycle = 0;
    this.timer = null;
    this.room = null;
    // Kills by tier and the weapon components dropped, for the drop rules (GauntletMonsters).
    this.kills = { weak: 0, strong: 0, demi: 0 };
    // Reward points for a run that doesn't kill the Hunllef (GauntletRewards).
    this.points = 0;
    this.strongFrame = false;
    this.components = new Set();
    // What the player made, for the Combat Achievements that limit it.
    this.made = { armour: 0, attunedWeapons: 0, egniol: 0 };
    runs.set(player.getUsername(), this);
  }

  /** Not let in: they died, went elsewhere or logged out on the way. There is no run, and a death is one outside. */
  callOff() {
    if (this.stage !== "entering") return;
    this.stage = "ended";
    this.calledOff = true;
    forgetRun(this);
    this.map.destroy();
    if (this.echo) Shared.api().emitCustomEvent("echo-boss:release", { player: this.player, token: this.echo.token });
    Equipment.letGo(this.player);
  }

  /** Takes the player in: fade, starting kit, the timer, and the maze varbits. */
  start() {
    if (this.echo) return require("./Echo.Gauntlet").startRun(this);
    const player = this.player;
    player.setAttribute(ATTR_RUN, this.mode);
    Equipment.begin(this, () => Shared.fadeMove(player, () => {
      if (this.stage === "ended" || player.isRegistered?.() === false) return;
      if (!this.coming()) return this.callOff();
      try {
      Equipment.replace(this);
      Shared.clearItems(player);
      this.giveStartingItems();
      player.resetAttributes();
      this.map.enter(player);
      this.stage = "prep";
      this.lightNodesAround(this.map.room(this.map.start.x, this.map.start.y));
      // The Hunllef waits in its room from the start (the room is lit and can be seen into).
      this.hunllef = new HunllefFight(this);
      player.moveTo(this.map.startTile(this.random));
      player.sendMessage("You enter the Gauntlet.");
      this.startCycle = Shared.core().World.getProcessCycle();
      this.sendMazeVarbits();
      const sender = player.getPacketSender();
      sender.sendSubInterface(Shared.OVERLAY_HUD_UID, Shared.INTERFACE.TIMER, 1);
      sender.sendClientScript(Shared.SCRIPT.TIMER_START, this.prepLeft);
      this.timer = Shared.repeat(this, 1, () => this.tick());
      Equipment.entered(this);
      } catch (error) {
        this.end("entry-failed", { fade: false });
        console.warn("[gauntlet] entry failed", player.getUsername(), error);
      }
    }, Shared.RUN_FADE.move, Shared.RUN_FADE.lift));
  }

  giveStartingItems() {
    const { Item, Equipment } = Shared.core();
    const kit = items()[this.mode];
    const equipment = this.player.getEquipment();
    equipment.setItem(Equipment.WEAPON_SLOT, new Item(kit.sceptre));
    equipment.refreshItems();
    for (const id of kit.tools) this.player.getInventory().adds(id, 1);
    this.player.getInventory().refreshItems();
  }

  sendMazeVarbits() {
    const sender = this.player.getPacketSender();
    sender.sendVarbit(Shared.VARBIT.CORRUPTED, this.corrupted ? 1 : 0);
    sender.sendVarbit(Shared.VARBIT.MAZE_MAP, 1);
    sender.sendVarbit(Shared.VARBIT.BOSS_PHASE, 0);
    sender.sendVarbit(Shared.VARBIT.START_ROOM, this.map.start.y * GauntletMap.GRID + this.map.start.x);
    for (const room of this.map.rooms.flat()) {
      sender.sendVarbit(Shared.VARBIT.ROOM_LIT_FIRST + room.gridY * GauntletMap.GRID + room.gridX, room.lit ? 1 : 0);
    }
    this.updateRoom();
  }

  /** The maze map marks the room the player stands in. */
  updateRoom() {
    const room = this.map.roomAt(this.player.getLocation());
    if (!room || room === this.room) return;
    this.room = room;
    const sender = this.player.getPacketSender();
    sender.sendVarbit(Shared.VARBIT.CURRENT_ROOM_X, room.gridX);
    sender.sendVarbit(Shared.VARBIT.CURRENT_ROOM_Y, room.gridY);
  }

  tick() {
    if (this.stage !== "prep") return false;
    this.prepLeft--;
    // The overlay counts down on its own; keep it in step now and then, and closely at the end.
    if (this.prepLeft % 50 === 0 || this.prepLeft < 15) {
      this.player.getPacketSender().sendClientScript(Shared.SCRIPT.TIMER_START, Math.max(0, this.prepLeft));
    }
    if (this.prepLeft <= 0) {
      this.startBossPhase({ forced: true });
      return false;
    }
    return true;
  }

  /** Lights the room next to a node; false when there is none or it is already lit. */
  lightRoom(gridX, gridY) {
    if (this.stage !== "prep") return false;
    if (!this.map.lightRoom(gridX, gridY)) return false;
    this.player.getPacketSender().sendVarbit(Shared.VARBIT.ROOM_LIT_FIRST + gridY * GauntletMap.GRID + gridX, 1);
    const room = this.map.room(gridX, gridY);
    Resources.stockRoom(this.map, room, this.random);
    Monsters.populateRoom(this, room, this.random);
    this.lightNodesAround(room);
    return true;
  }

  /** Lights the nodes on both sides of every passage between this room and a lit neighbour. */
  lightNodesAround(room) {
    for (const side of GauntletMap.SIDES) {
      const next = this.map.room(room.gridX + side.dx, room.gridY + side.dy);
      if (!next?.lit) continue;
      this.lightNodes(room, side);
      this.lightNodes(next, GauntletMap.SIDES.find((other) => other.dx === -side.dx && other.dy === -side.dy));
    }
  }

  lightNodes(room, side) {
    const ids = NODES[this.mode];
    const last = GauntletMap.ROOM_TILES - 1;
    for (let i = 0; i <= last; i++) {
      for (const depth of [0, 1]) {
        const x = side.dx > 0 ? last - depth : side.dx < 0 ? depth : i;
        const y = side.dy > 0 ? last - depth : side.dy < 0 ? depth : i;
        const tile = this.map.roomTile(room, x, y);
        const spawned = this.map.getObjects().some((object) => object.getLocation().equals(tile) && object.getType() === 10);
        if (spawned) continue;
        const node = this.map.getTemplateObjects(tile).find((object) => ids.includes(object.getId()));
        if (node) Resources.replaceObject(this.map, node, node.getId() + LIT_NODE_OFFSET);
      }
    }
  }

  addPoints(points) {
    if (this.stage !== "ended") this.points += points;
  }

  /** Back to the start room, as the teleport crystal does. */
  teleportToStart() {
    if (this.stage !== "prep") return false;
    this.player.moveTo(this.map.startTile(this.random));
    return true;
  }

  inStartRoom(location) {
    return this.map.roomAt(location) === this.map.room(this.map.start.x, this.map.start.y);
  }

  /** Through the barrier, or dragged in when the timer runs out. */
  startBossPhase({ forced = false } = {}) {
    if (this.stage !== "prep") return false;
    this.stage = "boss";
    this.bossCycle = Shared.core().World.getProcessCycle();
    this.timer?.stop?.();
    const player = this.player;
    const sender = player.getPacketSender();
    sender.sendVarbit(Shared.VARBIT.BOSS_PHASE, 1);
    sender.sendClientScript(Shared.SCRIPT.TIMER_BOSS);
    this.hunllef?.start();
    if (forced) {
      // Whatever is open goes: the bowl's menu comes back after every item, so it often is.
      sender.sendInterfaceRemoval();
      player.getCombat().reset();
      player.getMovementQueue().reset();
      player.moveTo(this.map.roomTile(this.map.room(GauntletMap.CENTRE, GauntletMap.CENTRE), 4, 4));
      player.sendMessage("You have run out of time, and are taken to face the Hunllef.");
    }
    Shared.api()?.emitCustomEvent?.("gauntlet:boss-phase", { run: this, player, forced });
    return true;
  }

  /** The Hunllef's 12x12 floor, inside the boss room's walls and barriers. */
  inArena(location) {
    const corner = this.map.roomTile(this.map.room(GauntletMap.CENTRE, GauntletMap.CENTRE), 0, 0);
    const x = location.getX() - corner.getX();
    const y = location.getY() - corner.getY();
    return location.getZ() === corner.getZ() && x >= 2 && x <= 13 && y >= 2 && y <= 13;
  }

  /**
   * Ends the run. `reason`: "exit", "escape", "death", "logout", "left", "completed".
   * Everything carried is taken; the player is put back in the lobby. `fromArea` when the maze
   * itself is being left (a logout), which then needs no leaving.
   */
  end(reason, { fade = reason === "exit" || reason === "escape" || reason === "completed", fromArea = false, restore = true } = {}) {
    if (this.stage === "ended") {
      if (reason === "logout") this.finishLeave?.();
      return;
    }
    if (this.echo) return require("./Echo.Gauntlet").endRun(this, reason, { fromArea, restore });
    this.stage = "ended";
    this.timer?.stop?.();
    this.hunllef?.stop();
    Resources.stopGathering(this.player);
    const player = this.player;
    if (restore) Equipment.hold(player);
    const now = Shared.core().World.getProcessCycle();
    if (reason === "death") {
      recordStat(player, "deaths", this.mode);
      Scoreboard.recordGlobal(this.mode, "death");
    }
    // A completed run's times and count come now, before what the kill completes (the
    // "gauntlet:end" listeners' Combat Achievements); the reward's line waits for the lobby
    // (rsprox 3285 ticks 2352-2355 and 3417-3420).
    if (reason === "completed") for (const message of this.completionMessages(now)) player.sendMessage(message);
    const reward = Rewards.rewardFor(this, reason);
    Shared.api()?.emitCustomEvent?.("gauntlet:end", { run: this, player, reason, reward });

    const leave = () => {
      if (!this.finishLeave) return;
      this.finishLeave = null;
      forgetRun(this);
      player.setAttribute(ATTR_RUN, null);
      const sender = player.getPacketSender();
      sender.closeSubInterface(Shared.OVERLAY_HUD_UID);
      sender.sendVarbit(Shared.VARBIT.BOSS_PHASE, 0);
      sender.sendVarbit(Shared.VARBIT.MAZE_MAP, 0);
      sendCompletionVarp(player);
      // Leave before moving, so the scene goes straight back to the normal map.
      if (!fromArea && player.getArea?.() === this.map) this.map.leave(player, reason === "logout");
      player.moveTo(Shared.loc(Shared.LOBBY));
      this.map.destroy();
      Rewards.setReward(player, this.mode, reward);
      if (restore) Equipment.recover(player);
      if (reason === "death") player.sendMessage("Oh dear, you are dead!");
      else if (reason !== "logout" && reason !== "completed") player.sendMessage("You leave the Gauntlet.");
      if (reward) player.sendMessage("Your reward awaits you in the nearby chest.");
    };
    this.finishLeave = leave;
    if (fade && reason === "completed") Shared.fadeMove(player, leave, LEAVE_AFTER_TIMES, Shared.RUN_FADE.lift);
    else if (fade) Shared.fadeMove(player, leave);
    else leave();
  }
}

/** Live's red for the completion times (rsprox.net 1158: <col=ff0000>). */
const RED = (text) => `<col=ff0000>${text}</col>`;

/**
 * The completion's times, as live writes them (rsprox.net 1158): "Corrupted challenge duration"
 * in the Corrupted Gauntlet, "Challenge duration" in the normal one, with the personal best.
 * An Echo run (Leagues, Echo.Gauntlet) shares the Corrupted personal best (live's first Echo run
 * beat a normal 4:24 with 1:38.40) but is not a Corrupted completion: no count line, and live's
 * total_completed_gauntlet_hm is unchanged. Its Echo kill count comes from EchoBosses.
 */
GauntletRun.prototype.completionMessages = function completionMessages(now, { echo = false } = {}) {
  const player = this.player;
  const total = Math.max(1, now - this.startCycle);
  const prep = Math.max(0, (this.bossCycle || now) - this.startCycle);
  const kill = Math.max(0, now - (this.bossCycle || now));
  if (!echo) recordStat(player, "completions", this.mode);
  // A finished run and its time (a league's "Corrupted Gauntlet in 4:30" counts only Echo runs: rsprox 237/01158).
  Shared.api()?.emitCustomEvent?.("gauntlet:timed", { player, corrupted: this.corrupted, echo, ticks: total });
  const best = recordBest(player, this.mode, total);
  if (!echo) Scoreboard.recordGlobal(this.mode, "completion", total);
  const stats = statsOf(player);
  const name = this.corrupted ? "Corrupted Gauntlet" : "Gauntlet";
  if (best) Shared.api()?.emitCustomEvent?.("boss:personal-best", { player, boss: name, ticks: total });
  // A time of 0 ticks (an Echo run starts at the boss) is 0:00.00, not the scoreboard's "-".
  const time = (ticks) => (ticks > 0 ? Scoreboard.formatTicks(ticks) : "0:00.00");
  const lines = [
    `${this.corrupted ? "Corrupted challenge" : "Challenge"} duration: ${RED(time(total))}${best ? " (new personal best)." : `. Personal best: ${time(stats.bestTicks[this.mode])}.`}`,
    `Preparation time: ${RED(time(prep))}. Hunllef kill time: ${RED(time(kill))}.`,
  ];
  if (!echo) lines.push(`Your ${name} completion count is: ${RED(stats.completions[this.mode])}.`);
  return lines;
};

function startRun(player, options) {
  if (runOf(player) || Equipment.has(player)) return null;
  const run = new GauntletRun(player, options);
  try { run.start(); }
  catch (error) { run.end("entry-failed", { fade: false, restore: Equipment.has(player) }); throw error; }
  return run;
}
function forgetRun(run) { if (runs.get(run.player.getUsername()) === run) runs.delete(run.player.getUsername()); }

module.exports = {
  ATTR_RUN, ATTR_STATS, GauntletRun, runOf, runInside, startRun, statsOf, hasCompleted, sendCompletionVarp, items, forgetRun, recordStat,
};
