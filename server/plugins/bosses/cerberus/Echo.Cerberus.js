/**
 * The Leagues Echo Cerberus (Wiki: Cerberus (Echo)): the normal Cerberus, dressed by EchoBosses in
 * the Echo appearance and Wiki statistics, alone with the player in a private copy of the arena
 * whose winch they turned. No task is needed, 91 Slayer is. As live: the winch's message box and
 * fade as Yes is chosen, the player at the arena's entrance 2 ticks later behind the fire wall, the
 * box again as the screen fades in, and Cerberus sitting, with her fire wall, the tick after the
 * player's first input closes it. She fights as the Echo (EchoFight.Cerberus.js); her death
 * completes the encounter, her loot on her middle tile, and she comes back 20 ticks after she
 * despawns to a player who stays. See docs/echo-cerberus.md.
 */
const { died: fell } = require("../../world/Landing");
const Common = require("./Common.Cerberus");
const Lair = require("./Lair.Cerberus");
const FireWall = require("./FireWall.Cerberus");
const EchoFight = require("./EchoFight.Cerberus");
const { GHOST_BUSTER_NEGATED } = require("./Fight.Cerberus");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const BOSS = "cerberus";
const RETURN_ATTRIBUTE = "cerberus:echo-return";
const sessions = new Map();

const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;

const echo = () => Common.data.echo;

function release(session) {
  if (session.ended) return;
  session.ended = true;
  sessions.delete(session.player);
  session.fight?.stop();
  FireWall.clear(session.arena);
  Common.api.emitCustomEvent("echo-boss:release", { player: session.player, token: session.token });
  session.player.setAttribute(RETURN_ATTRIBUTE, null);
  if (!session.area.isDestroyed()) session.area.destroy();
  Common.api.emitCustomEvent("persistence:save", { player: session.player, reason: "echo-cerberus-exit" });
}

/** The arena whose winch the player stands at. */
function arenaAtWinch(location) {
  return Lair.arenas.find((arena) => arena.def.winch[0] === location.getX() && Math.abs(arena.def.winch[1] - location.getY()) <= 2) ??
    Lair.arenas.find((arena) => Math.max(Math.abs(arena.def.winch[0] - location.getX()), Math.abs(arena.def.winch[1] - location.getY())) <= 3);
}

function start(request) {
  if (request.boss !== BOSS || request.handled) return;
  const { player } = request;
  const source = arenaAtWinch(player.getLocation());
  request.handled = true;
  if (!source || sessions.has(player)) return;
  // No task is needed for the Echo, but the level is (the cache's leagues_echo_cerberus row: "91 Slayer").
  if (player.getSkillManager().getMaxLevel(Common.core.Skill.SLAYER) < echo().slayerLevel) {
    player.sendMessage(`You need a Slayer level of ${echo().slayerLevel} to fight the Echo of Cerberus.`);
    return;
  }
  try {
    EchoFight.resolveIds();
  } catch (error) {
    player.sendMessage("The Echo encounter could not start. Your orb has not been consumed.");
    Common.api.log?.(String(error));
    return;
  }
  const claim = { player, boss: BOSS, token: null };
  Common.api.emitCustomEvent("echo-boss:claim", claim);
  if (!claim.token) return;
  turnWinch(player, source, claim.token);
}

/** The winch turns under the fade; the player is let in 2 ticks later, if still there and eligible. */
function turnWinch(player, source, token) {
  const { moveTicks, message } = echo().entry;
  const movement = player.getMovementQueue?.();
  movement?.setBlockMovement?.(true)?.reset?.();
  const from = player.getLocation().clone?.() ?? player.getLocation();
  player.performAnimation?.(new Common.core.Animation(EchoFight.resolveIds().seqs.winch));
  box(player, message);
  fade(player, true);
  Common.later(moveTicks, () => {
    movement?.setBlockMovement?.(false);
    const check = { player, boss: BOSS, token, valid: false };
    Common.api.emitCustomEvent("echo-boss:validate", check);
    const at = player.getLocation();
    const stayed = at.getX() === from.getX() && at.getY() === from.getY() && at.getZ() === from.getZ();
    if (!player.isRegistered?.() || !check.valid || !stayed || fell(player)) {
      Common.api.emitCustomEvent("echo-boss:release", { player, token });
      if (player.isRegistered?.()) fade(player, false);
      return;
    }
    const session = enter(player, source, token);
    if (!session) {
      fade(player, false);
      return;
    }
    // The tick after the move: the box again as the screen fades in, both up until the player's first input.
    Common.later(1, () => {
      if (session.ended || !player.isRegistered?.()) return;
      box(player, message, session);
      fade(player, false);
      session.awaiting = true;
    });
  });
}

function enter(player, source, token) {
  const { PrivateArea, Boundary } = Common.core;
  const arena = new Lair.Arena(source.def);
  const session = { player, token, arena, area: null, ended: false, completed: false, fight: null, awaiting: false, continuedAt: null };
  class EchoCerberusArea extends PrivateArea {
    constructor() { const b = arena.bounds; super([new Boundary(b.minX, b.maxX, b.minY, b.maxY, 0)]); }
    getName() { return "Echo Cerberus"; }
    isMulti() { return false; }
    canAttack(attacker, target) {
      if (Common.isSoul(target)) return false;
      if (attacker.isPlayer?.() && attacker !== player || target.isPlayer?.() && target !== player) return false;
      return null;
    }
    /**
     * The player's own turn, after their clicks: the entry box closing, and a soul's prayer (a
     * switch on its tick counts).
     */
    process(mobile) {
      if (mobile !== player) return;
      if (session.awaiting) watchBox(session);
      session.fight?.afterInput();
    }
    postLeave(mobile, logout) {
      if (mobile === player) {
        if (logout) {
          // Agility's own logout hook runs later and would land a crossing of the fire wall back inside.
          ObstacleRunner.completeNow(player);
          player.setLocation(Common.toLocation(source.def.outside));
        }
        release(session);
      }
      super.postLeave(mobile, logout);
    }
  }
  try {
    session.area = new EchoCerberusArea(); arena.area = arena.privateArea = session.area;
    sessions.set(player, session);
    player.setAttribute(RETURN_ATTRIBUTE, [...source.def.outside]);
    session.area.enter(player); player.moveTo(Common.toLocation(source.def.entry));
    Common.api.emitCustomEvent("persistence:save", { player, reason: "echo-cerberus-entry" });
    return session;
  } catch (error) {
    failed(session, error);
    return null;
  }
}

/** Entry went wrong: out, the claim released, the orb kept. */
function failed(session, error) {
  const { player, arena } = session;
  if (session.area && player.getPrivateArea?.() === session.area) player.moveTo(Common.toLocation(arena.def.outside));
  if (session.area) release(session);
  else Common.api.emitCustomEvent("echo-boss:release", { player, token: session.token });
  player.sendMessage("The Echo encounter could not start. Your orb has not been consumed.");
  Common.api.log?.(String(error));
}

/**
 * The entry box closes on the player's first input: at once for a click elsewhere, the tick after
 * for Continue. The fade goes with it, and she and her fire wall appear the tick after (live, 7 of 7).
 */
function watchBox(session) {
  const { player } = session;
  const dialogues = player.getDialogueManager?.();
  if (session.continuedAt != null && session.continuedAt < Common.core.World.getProcessCycle()) dialogues?.advance?.();
  if (dialogues?.isActive?.()) return;
  session.awaiting = false;
  player.getPacketSender?.()?.closeSubInterface?.(OVERLAY_ATMOSPHERE_UID);
  Common.later(echo().entry.appearAfterClose, () => appear(session));
}

/** She appears sitting behind her fire wall, dressed as the Echo, and her fight begins. */
function appear(session) {
  const { player, arena } = session;
  if (session.ended || player.getPrivateArea?.() !== session.area) return;
  try {
    const [dx, dy] = echo().spawnFromEntry;
    const [ex, ey] = arena.def.entry;
    const npc = Common.api.spawnNpc({ id: Common.ids.npcs.attacking, x: ex + dx, y: ey + dy, z: 0, wanderRadius: 0, owner: player });
    if (!npc) throw new Error("Echo Cerberus could not spawn");
    // Radius zero stops wandering, not combat's overlap step-out. Her fight owns attacks
    // from this anchor through every form; each respawn takes its own lifetime hold too.
    npc.getMovementQueue().setBlockMovement(true).reset();
    npc.__skipDefaultRespawn = true; npc.__echoCerberus = session; npc.setFlag?.("combat:no-regen");
    session.area.add(npc);
    const configure = { player, boss: BOSS, role: "boss", npc, token: session.token, configured: false };
    Common.api.emitCustomEvent("echo-boss:configure", configure);
    if (!configure.configured) throw new Error("Echo Cerberus could not be configured");
    // She sits until the player crosses the fire wall.
    npc.setNpcTransformationId(Common.ids.npcs.sitting);
    arena.cerberus = npc;
    // Live times the Echo from her first attack to her death.
    session.retime = () => Common.api.emitCustomEvent("echo-boss:configure",
      { player, boss: BOSS, role: "boss", npc, token: session.token, configured: false, timeFromNow: true });
    FireWall.place(arena);
    EchoFight.begin(session, npc);
  } catch (error) {
    failed(session, error);
  }
}

/**
 * She comes back to a player still in the arena, 20 ticks after she despawned (live, 3 of 3): a
 * new encounter, with its own claim (the orb still carried), kill and loot.
 */
function respawn(session) {
  const { player } = session;
  if (session.ended || player.getPrivateArea?.() !== session.area || player.getHitpoints() <= 0) return;
  Common.api.emitCustomEvent("echo-boss:release", { player, token: session.token });
  const claim = { player, boss: BOSS, token: null };
  Common.api.emitCustomEvent("echo-boss:claim", claim);
  session.token = claim.token;
  if (!claim.token) return;
  session.completed = false;
  appear(session);
}

/** The message box; with a `session`, its Continue is noted rather than closing it (watchBox closes it). */
function box(player, text, session) {
  const { DialogueChainBuilder, StatementDialogue, EndDialogue, ActionDialogue } = Common.core;
  const next = session
    ? new ActionDialogue(1, { execute: () => { session.continuedAt = Common.core.World.getProcessCycle(); } }, true)
    : new EndDialogue(1);
  player.getDialogueManager?.()?.startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text), next));
}

/** The screen fading to black (`out`) or back, as the Catacombs of Kourend's entrance does it. */
function fade(player, out) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  player.getPacketSender?.()?.sendSubInterface?.(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
}

/** Her middle tile, where her loot lands. */
function middleTile(npc) {
  const half = Math.floor(Math.max(1, npc.getSize?.() ?? 1) / 2);
  const at = npc.getLocation();
  return new Common.core.Location(at.getX() + half, at.getY() + half, at.getZ());
}

function died({ npc, killer }) {
  const session = npc?.__echoCerberus;
  if (!session) return;
  // Her fire wall goes as she despawns.
  FireWall.clear(session.arena);
  if (session.ended || session.completed || killer !== session.player) return;
  session.completed = true;
  const completion = { player: session.player, boss: BOSS, token: session.token,
    npcs: [npc], location: middleTile(npc), privateArea: session.area, endedAt: session.fight?.diedAt ?? undefined, completed: false };
  Common.api.emitCustomEvent("echo-boss:completed", completion);
  // The one of her fight tasks recorded on an Echo kill (rsprox 227/910490 tick 2151: nine souls, three of them hitting).
  if (completion.completed && session.fight?.negated >= GHOST_BUSTER_NEGATED) {
    Common.api.emitCustomEvent("combat-achievements:complete", { player: session.player, task: "Ghost Buster" });
  }
  Common.later(echo().respawn.afterDespawn, () => respawn(session));
}

/** Her normal loot lands on her middle tile, with the Echo's unique. */
function lootOnMiddle(where) {
  if (!where.npc?.__echoCerberus || !where.location) return;
  where.location = middleTile(where.npc);
}

function recover({ player }) {
  const outside = player.getAttribute(RETURN_ATTRIBUTE);
  if (!Array.isArray(outside) || sessions.has(player)) return;
  player.setAttribute(RETURN_ATTRIBUTE, null); player.moveTo(Common.toLocation(outside));
  Common.api.emitCustomEvent("persistence:save", { player, reason: "echo-cerberus-recovery" });
}
function grave(request) {
  const session = sessions.get(request.player);
  if (!session) return;
  const [x, y, z = 0] = session.arena.def.outside; request.tile = { x, y, z };
}
function shutdown() {
  for (const session of [...sessions.values()]) {
    ObstacleRunner.completeNow(session.player); // Agility's own shutdown hook runs later, as at a logout
    session.player.moveTo(Common.toLocation(session.arena.def.outside));
    release(session);
  }
}
function attach(api) {
  ObstacleRunner.init(api);
  api.persistAttribute(RETURN_ATTRIBUTE, null, { boundToPlace: true });
  api.onCustomEvent("echo-boss:start", start);
  api.onCustomEvent("gravestones:grave-location", grave);
  api.onCustomEvent("npc-drops:location", lootOnMiddle);
  api.onNpcDeath(died);
  api.onPlayerLogin(recover);
  api.onServerShutdown(shutdown);
}
/** The player's Echo Cerberus, while they fight her. */
function cerberusOf(player) {
  return sessions.get(player)?.arena.cerberus ?? null;
}
module.exports = attach;
module.exports.cerberusOf = cerberusOf;
module.exports._test = { start, died, recover, sessions, release, respawn };
