"use strict";

const Common = require("./Common.MaggotKing");
const Achievements = require("./CombatAchievements.MaggotKing");
const { died } = require("../../world/Landing");

const INSTANCE_ATTRIBUTE = "maggot-king:instance";
/** Set by the first entry in the lair: from then on the entrance board's "Read" op is unlocked. */
const ENTERED_ATTRIBUTE = "maggot-king:entered";
const MUSIC_TRACK = 880; // maggot_boss
/** The wide boss bar over the boss's head (live: headbar 20 on 1,207 of 1,207 updates; the larvae keep the default). */
const HEALTH_BAR = { id: 20, width: 120 };
const HUD_HIDE_TICKS = 4;
/**
 * Live (4 of 4 kills with the player on the row in front of the boss, inside its three middle columns): four ticks
 * into the death animation the player is shoved clear with the strafe animation (myq6_strafe 14239), one tile
 * west or east to the boss's outer column (2 cycles of 8 a tile), or two tiles south from the middle column.
 */
const SHOVE_TICKS = 4;
const SHOVE_ANIMATION = 14239;
const SHOVE_CYCLES_PER_TILE = 8;
/** ForceMovement directions: the way the player faces while sliding (backwards from the boss). */
const FACE = { north: 0, east: 1, south: 2, west: 3 };
// The boss's removal, the kill count message and the corpse come 7 ticks after its death animation starts (live: 7 of 7
// kills; the Fight's death handling). After the corpse is claimed it is removed RELOAD_DELAY_TICKS later and the boss
// is added again CORPSE_RESPAWN_TICKS after that (live: 7 of 7).
const CORPSE_RESPAWN_TICKS = 6;
const RELOAD_DELAY_TICKS = 4;
/**
 * Live times the fight from the boss's add to the kill message, both as a recording shows them: the
 * add shows two ticks after the spawn task runs, the message one tick after it, so one tick is lost.
 */
const SPAWN_SYNC_TICKS = 1;
/** Respawn attempts after a failed spawn before giving up on the session (see scheduleRespawn). */
const RESPAWN_ATTEMPTS = 5;
const sessions = new Map();
// Death observers outlive the live session marker. Only actors spawned by this encounter
// forfeit automatic loot while the separate corpse-choice reward chain is deferred.
const encounterBosses = new WeakSet();
let AreaClass = null;

/** The core's own key for the hold (PlayerSession.MUSIC_HOLD_ATTRIBUTE): the area music waits while it is true. */
function musicHold() {
  return Common.core().PlayerSession.MUSIC_HOLD_ATTRIBUTE;
}

function areaClass() {
  if (AreaClass) return AreaClass;
  const { TemplatedInstanceArea } = Common.core();
  AreaClass = class MaggotKingLair extends TemplatedInstanceArea {
    constructor(session) {
      const [width, height] = Common.data.instanceChunks;
      super(width, height);
      this.session = session;
      this.copyLairMap();
    }

    getName() {
      return "Maggot King's lair";
    }

    isMulti() {
      return true;
    }

    copyLairMap() {
      // The 8x8 chunk block the lair's own map is copied from: its own Darkwood tree exit
      // (map loc 61049 at 2910,8028) and the whole arena come with it.
      const [sourceX, sourceY] = Common.data.sourceMin;
      const sourceChunkX = sourceX >> 3;
      const sourceChunkY = sourceY >> 3;
      // Live rebuilds all four planes of the 8x8 block (256 build_area entries).
      for (let plane = 0; plane < 4; plane++) {
        for (let x = 0; x < this.widthChunks; x++) {
          for (let y = 0; y < this.heightChunks; y++) {
            this.setChunk(plane, x, y, {
              sourceChunkX: sourceChunkX + x,
              sourceChunkY: sourceChunkY + y,
              sourcePlane: plane,
              rotation: 0,
            });
          }
        }
      }
    }

    canAttack(attacker, target, method) {
      const { player, boss, fight } = this.session;
      if (attacker === player && target?.__maggotLarva?.fight === fight && fight?.larvae.has(target.__maggotLarva)) return true;
      if (attacker === player && target === boss) {
        return !method || method.type() !== Common.core().CombatType.MELEE || fight?.phase === "melee";
      }
      return attacker === boss && target === player;
    }

    process(mobile) {
      if (mobile === this.session.player) this.session.fight?.processFloor();
    }

    destroy() {
      if (this.isDestroyed()) return;
      this.session.close();
      super.destroy();
    }

    postLeave(mobile, logout) {
      if (mobile?.isPlayer?.() && mobile.getAsPlayer() === this.session.player) {
        // The logout's area leave runs before the logout hooks and closes the session, so a harvest rolled on the corpse
        // click and not yet delivered is given here, before the character is saved.
        if (logout) this.session.pendingLoot?.(true);
        if (logout) mobile.moveTo(Common.loc(Common.data.outside));
        this.session.close();
      }
      super.postLeave(mobile, logout);
    }
  };
  return AreaClass;
}

class Session {
  constructor(player) {
    this.player = player;
    this.area = new (areaClass())(this);
    this.boss = null;
    this.fight = null;
    this.ended = false;
    /** This visit, for the Combat Achievements: the owner's kills, their fight durations added up, and his poison. */
    this.campingKills = 0;
    this.combatTicks = 0;
    this.poisoned = false;
    /** The last fight's record: the fight is gone by the time its kill counts. */
    this.challenges = null;
    this.corpse = null;
    this.corpseClaimed = false;
    /** The harvest rolled on the click and not yet delivered (Rewards.claim); a logout or shutdown delivers it. */
    this.pendingLoot = null;
    this.corpseRespawn = CORPSE_RESPAWN_TICKS;
    this.spawnCycle = 0;
    this.leaving = false;
    this.spawned = false;
    this.firstBoss = true;
    this.respawnAttempts = 0;
  }

  tile(worldTile) {
    const [sourceX, sourceY] = Common.data.sourceMin;
    return this.area.tile(worldTile[0] - sourceX, worldTile[1] - sourceY, worldTile[2] ?? 0);
  }

  worldTile(location) {
    return [location.getX() - this.area.getBaseX() + Common.data.sourceMin[0],
      location.getY() - this.area.getBaseY() + Common.data.sourceMin[1]];
  }

  /** The arena tile nearest this one: north of the floor the bone wall keeps the player out. */
  floorTile([x, y]) {
    const { FLOOR } = require("./Fight.MaggotKing");
    return this.tile([Math.min(Math.max(x, FLOOR.minX), FLOOR.maxX), Math.min(Math.max(y, FLOOR.minY), FLOOR.maxY), 0]);
  }

  /**
   * The entry cutscene, by the offsets the live runs show from the Darkwood trees click (each entry is a
   * tick later than the exit's, whose rebuild is click+2). Live: busy, fade out and
   * the HP HUD emptied at click+1; the minimap off at +2; the region rebuild and teleport at +3; the boss,
   * the minimap and busy back, the fade in and the music twice at +4; the HP bar and the overlay closing
   * at +6. The same ticks here, a recording shows a handler's packets on its own tick.
   */
  enter() {
    const player = this.player;
    const sender = player.getPacketSender();
    const alive = () => !this.ended && player.isRegistered();
    Common.later(1, () => {
      if (!alive()) return;
      sender.sendVarbit(Common.BUSY_VARBIT, 1);
      Common.fade(player, true);
      Common.api().emitCustomEvent("boss-hud:reset", { player });
    });
    Common.later(2, () => {
      if (alive()) sender.sendVarbit(Common.MINIMAP_STATE_VARBIT, 2);
    });
    Common.later(3, () => {
      if (!alive()) return;
      if (died(player)) this.area.destroy();
      else this.place();
    });
    Common.later(4, () => {
      // The lair's song follows the area change a tick after the rebuild (the held area music, released here, goes
      // out with this tick's flush) beside one send of the plugin's own: two on the boss's tick, as live.
      player.setAttribute(musicHold(), false);
      if (!player.isRegistered()) return;
      sender.sendVarbit(Common.MINIMAP_STATE_VARBIT, 0);
      sender.sendVarbit(Common.BUSY_VARBIT, 0);
      Common.fade(player, false);
      if (!this.ended) this.sendMusic();
      if (alive() && !this.boss) this.arriveBoss();
    });
    Common.later(6, () => {
      if (player.isRegistered()) Common.closeFade(player);
    });
    return true;
  }

  sendMusic() {
    this.player.getPacketSender().sendSong(MUSIC_TRACK);
  }

  place() {
    const { data } = Common;
    this.player.setAttribute(musicHold(), true);
    this.area.enter(this.player);
    this.player.setAttribute(INSTANCE_ATTRIBUTE, true);
    unlockScoreboard(this.player);
    this.player.moveTo(this.tile(data.arrival));
  }

  /** The boss joins a tick after the rebuilt map (live: rebuild+1, 18 of 18 entries); no boss, no lair. */
  arriveBoss() {
    if (this.spawnBoss()) return;
    this.player.moveTo(Common.loc(Common.data.outside));
    this.area.leave(this.player, false);
  }

  /** The exit's cutscene: fade out on the click, the minimap off and busy a tick later, the move outside at +2, back in at +3, overlay closed at +5. */
  leaveThroughExit() {
    if (this.leaving) return;
    this.leaving = true;
    const player = this.player;
    const sender = player.getPacketSender();
    Common.fade(player, true);
    Common.api().emitCustomEvent("boss-hud:reset", { player });
    Common.later(1, () => {
      if (!player.isRegistered()) return;
      sender.sendVarbit(Common.MINIMAP_STATE_VARBIT, 2);
      sender.sendVarbit(Common.BUSY_VARBIT, 1);
    });
    Common.later(2, () => {
      if (!player.isRegistered() || this.ended || died(player)) return;
      // Live sends the surface song a tick after the rebuild, not on it: hold the area music one tick.
      player.setAttribute(musicHold(), true);
      player.moveTo(Common.loc(Common.data.outside));
      this.area.leave(player, false);
    });
    Common.later(3, () => {
      player.setAttribute(musicHold(), false);
      if (!player.isRegistered()) return;
      sender.sendVarbit(Common.MINIMAP_STATE_VARBIT, 0);
      sender.sendVarbit(Common.BUSY_VARBIT, 0);
      Common.fade(player, false);
    });
    Common.later(5, () => {
      if (player.isRegistered()) Common.closeFade(player);
    });
  }

  /**
   * A player standing on the row in front of the dying boss, under its three middle columns, is shoved clear
   * (live: the edge column on the near side, or two tiles back from the middle column).
   */
  shoveClearOfCorpse(anchorX, anchorY) {
    const player = this.player;
    if (this.ended || !player.isRegistered() || player.getPrivateArea() !== this.area) return;
    const { FLOOR } = require("./Fight.MaggotKing");
    const [x, y] = this.worldTile(player.getLocation());
    if (y !== anchorY - 1 || x < anchorX + 1 || x > anchorX + 3) return;
    const inFloor = (tx, ty) => tx >= FLOOR.minX && tx <= FLOOR.maxX && ty >= FLOOR.minY && ty <= FLOOR.maxY;
    let step = null;
    if (x === anchorX + 2) step = { dx: 0, dy: -2, face: FACE.north };
    else {
      const west = x === anchorX + 1;
      const preferred = { dx: west ? -1 : 1, dy: 0, face: west ? FACE.east : FACE.west };
      const other = { dx: west ? 1 : -1, dy: 0, face: west ? FACE.west : FACE.east };
      step = [preferred, other].find(option => inFloor(x + option.dx, y + option.dy)) ?? null;
    }
    if (!step || !inFloor(x + step.dx, y + step.dy)) return;
    const { ForceMovement, Location } = Common.core();
    const from = player.getLocation().clone();
    const cycles = (Math.abs(step.dx) + Math.abs(step.dy)) * SHOVE_CYCLES_PER_TILE;
    player.getMovementQueue().reset();
    player.moveTo(from.transform(step.dx, step.dy, 0));
    const slide = new ForceMovement(from, new Location(step.dx, step.dy, 0), 0, cycles, step.face, SHOVE_ANIMATION);
    player.setForceMovement(slide);
    Common.later(Math.ceil(cycles / 30) + 1, () => {
      if (player.getForceMovement() === slide) player.setForceMovement(null);
    });
  }

  /** The Maggot King Corpse the player harvests; the boss waits until it is used. */
  spawnCorpse(location, respawnTicks) {
    if (this.ended || this.corpse || !location) return null;
    this.corpseClaimed = false;
    this.corpseRespawn = Math.max(1, Math.trunc(respawnTicks ?? CORPSE_RESPAWN_TICKS));
    const corpse = Common.api().spawnNpc({
      id: Common.core().NpcIdentifiers.MAGGOT_KING_CORPSE,
      x: location.getX(), y: location.getY(), z: location.getZ(),
      owner: this.player, ownerOnly: true, wanderRadius: 0,
    });
    if (!corpse) return null;
    corpse.__maggotKingCorpse = this;
    this.corpse = corpse;
    this.area.add(corpse);
    return corpse;
  }

  removeCorpse() {
    const corpse = this.corpse;
    this.corpse = null;
    if (!corpse) return;
    corpse.__maggotKingCorpse = null;
    this.area.detach(corpse);
    Common.api().removeNpc(corpse);
  }

  spawnBoss() {
    if (this.ended || this.boss) return null;
    this.removeCorpse();
    const spawn = this.tile(Common.data.bossSpawn);
    const boss = Common.api().spawnNpc({
      id: Common.core().NpcIdentifiers.MAGGOT_KING,
      x: spawn.getX(), y: spawn.getY(), z: spawn.getZ(),
      owner: this.player, ownerOnly: true, wanderRadius: 0,
    });
    if (!boss) return null;
    boss.setHealthBar?.(HEALTH_BAR);
    encounterBosses.add(boss);
    boss.__skipDefaultRespawn = true;
    boss.__maggotKingSession = this;
    this.respawnAttempts = 0;
    this.area.add(boss);
    this.boss = boss;
    this.spawnCycle = Common.core().World.getProcessCycle();
    this.firstBoss = !this.spawned;
    this.spawned = true;
    const { Fight } = require("./Fight.MaggotKing");
    this.fight = new Fight(this, boss);
    this.challenges = this.fight.ca;
    this.fight.start();
    return boss;
  }

  /** How long the fight has run, as the kill's message tells it. */
  fightTicks() {
    return Common.core().World.getProcessCycle() - this.spawnCycle - SPAWN_SYNC_TICKS;
  }

  scheduleRespawn(ticks) {
    if (this.ended) return;
    this.respawnTask?.stop();
    const session = this;
    const { Task, TaskManager } = Common.core();
    const task = new (class extends Task {
      constructor() {
        super(Math.max(1, Math.trunc(ticks)), session, false);
      }

      execute() {
        this.stop();
        if (session.respawnTask === this) session.respawnTask = null;
        if (session.ended || session.boss) return;
        if (session.spawnBoss()) return;
        // A spawn that fails is the server's (a full NPC index, a missing definition): a few attempts,
        // then stop rather than retrying every tick for the rest of the session.
        session.respawnAttempts++;
        if (session.respawnAttempts >= RESPAWN_ATTEMPTS) {
          console.warn(`[maggot-king] the boss could not respawn after ${RESPAWN_ATTEMPTS} attempts`);
          return;
        }
        session.scheduleRespawn(1);
      }
    })();
    this.respawnTask = task;
    TaskManager.submit(task);
  }

  close() {
    if (this.ended) return;
    this.ended = true;
    Common.api().emitCustomEvent("boss-hud:hide", { player: this.player, fade: false, afterTicks: 0 });
    this.fight?.stop();
    this.fight = null;
    this.respawnTask?.stop();
    this.respawnTask = null;
    this.removeCorpse();
    sessions.delete(this.player);
    this.player.setAttribute(INSTANCE_ATTRIBUTE, null);
    if (this.boss) {
      this.boss.__maggotKingSession = null;
      this.area.detach(this.boss);
      Common.api().removeNpc(this.boss);
      this.boss = null;
    }
  }
}

function sessionOf(player) {
  const session = sessions.get(player);
  return session && !session.ended ? session : null;
}

/**
 * The entrance board's "Read" op is blanked while its varbit is 0 (cache 243: a conditional op name), so the first
 * entry in the lair sends it once, as live does, and never again.
 */
function unlockScoreboard(player) {
  if (player.getAttribute(ENTERED_ATTRIBUTE) === true) return;
  player.setAttribute(ENTERED_ATTRIBUTE, true);
  player.getPacketSender().sendVarbit(Common.SCOREBOARD_READ_VARBIT, 1);
}

/** A client's varbits start empty, so a character who has entered the lair gets the flag again on login. */
function restoreScoreboard({ player }) {
  if (player.getAttribute(ENTERED_ATTRIBUTE) !== true) return;
  player.getPacketSender().sendVarbit(Common.SCOREBOARD_READ_VARBIT, 1);
}

function enter(player) {
  if (!player || sessionOf(player)) return false;
  const session = new Session(player);
  sessions.set(player, session);
  try { return session.enter(); }
  catch (error) {
    player.moveTo(Common.loc(Common.data.outside));
    session.area.leave(player, false);
    throw error;
  }
}

/**
 * A logout or a dropped socket. Leaving the world only calls the area's own `postLeave` for a player
 * already in it, so a cutscene still in flight (the click at t0, the rebuild at t+3) would otherwise
 * keep its session and its map copy alive for the rest of the process.
 */
function closeOnLeave({ player }) {
  const session = sessionOf(player);
  if (!session) return;
  // A harvest rolled between the corpse click and the loot tick would be lost with the session.
  session.pendingLoot?.(true);
  if (player.getPrivateArea() === session.area) session.area.leave(player, false);
  session.close();
  session.area.destroy();
}

/** The boss's death animation starts: clear its hazards and show the death graphic. */
function onBossDeathAnimation({ npc }) {
  const session = npc?.__maggotKingSession;
  if (!session || session.ended || session.boss !== npc) return;
  const { Graphic } = Common.core();
  npc.performGraphicInSlot(7, new Graphic(3795)); // in the NPC's own update, on the death animation's tick
  npc.setFaceAngle?.(0);
  Common.later(1, () => npc.setFaceAngle?.(null));
  session.fight?.stop();
  session.fight = null;
  const [ax, ay] = session.worldTile(npc.getLocation());
  Common.later(SHOVE_TICKS, () => session.shoveClearOfCorpse(ax, ay));
}

function onBossDeath(event) {
  const { npc, killer } = event;
  const session = npc?.__maggotKingSession;
  if (!session || session.ended || session.boss !== npc) return;
  const ownerKill = killer === session.player && sessions.get(killer) === session
    && encounterBosses.has(npc) && killer.getPrivateArea() === session.area;
  session.fight?.stop();
  session.fight = null;
  npc.__maggotKingSession = null;
  npc.__skipDefaultRespawn = true;
  session.boss = null;
  // Live: the bar fades out four ticks after the boss is removed, and clears four ticks after that (BossHud's default).
  Common.later(HUD_HIDE_TICKS, () => {
    if (!session.ended) Common.api().emitCustomEvent("boss-hud:hide", { player: session.player });
  });
  // On the melee row, wherever he died: from his far row the bone wall keeps it out of the player's reach.
  const { ROWS } = require("./Fight.MaggotKing");
  const [x] = session.worldTile(npc.getLocation());
  if (!session.spawnCorpse(session.tile([x, ROWS.melee]), CORPSE_RESPAWN_TICKS)) {
    session.scheduleRespawn(CORPSE_RESPAWN_TICKS);
  }
  // Achievement notification must not interrupt authoritative retirement/respawn,
  // including accepted boss deaths with a missing or different killer.
  if (ownerKill) Achievements.ownerKilled(session, session.challenges, session.fightTicks());
}

function claimBossDrops(claim) {
  if (encounterBosses.has(claim.npc)) claim.handled = true;
}
/**
 * "npc-drops:location": a Slayer key falls in the player's arena (Wiki, update of 15 July 2026), not on the row he dies
 * on. On which of its tiles isn't known; the nearest one is ours. For a player who has left the lair before he falls it
 * lies by the way in, as every such boss's loot (docs/npc-drops.md, "Leaving a private room"; ours).
 */
function keyInArena(where) {
  if (!encounterBosses.has(where.npc)) return;
  const session = sessionOf(where.player);
  if (session?.area === where.npc.getPrivateArea()) {
    where.location = session.floorTile(session.worldTile(where.location));
    return;
  }
  where.location = Common.loc(Common.data.outside);
  where.area = null;
}

module.exports = {
  enter, sessionOf, sessions, areaClass, onBossDeath, onBossDeathAnimation, claimBossDrops, keyInArena, closeOnLeave,
  unlockScoreboard, restoreScoreboard,
  INSTANCE_ATTRIBUTE, ENTERED_ATTRIBUTE, CORPSE_RESPAWN_TICKS, RELOAD_DELAY_TICKS, MUSIC_TRACK, RESPAWN_ATTEMPTS,
};
