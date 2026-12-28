"use strict";
/**
 * The Leagues VI Echo Dagannoth Kings (Wiki: Dagannoth Kings (Echo)): the three normal kings,
 * dressed by EchoBosses in their Echo appearance and Wiki statistics, in a private copy of the
 * public lair, fighting as one encounter (EchoFight.DagannothKings.js): a shared pool of
 * hitpoints, one attack cycle, rotating prayers, the water creatures' poison and the enrage.
 * The room's spinolyps are not there: the Echo's water creatures take their place. While the
 * player stays in the room with the orb, the kings come back 50 ticks after each kill as a new
 * encounter. The ordinary public and Slayer lairs are unchanged. See docs/dagannoth-kings.md.
 */
const Common = require("./Common.DagannothKings");
const Hud = require("./Hud.DagannothKings");
const EchoFight = require("./EchoFight.DagannothKings");
const KillingHit = require("../../achievements/combatachievements/KillingHit.CombatAchievements");
const BOSS = "dagannoth-kings";
const KINGS = { rex: Common.REX_ID, prime: Common.PRIME_ID, supreme: Common.SUPREME_ID };
const KING_ORDER = ["rex", "prime", "supreme"];
const RETURN_ATTRIBUTE = "dagannoth-kings:echo-return";
const sessions = new Map();
const ECHO = Common.ECHO;

function end(session) {
  if (session.ended) return;
  session.ended = true; sessions.delete(session.player); Hud.hideForLeaver(session.player);
  session.fight?.stop();
  session.player.setAttribute(RETURN_ATTRIBUTE, null);
  Common.api.emitCustomEvent("echo-boss:release", { player: session.player, token: session.token });
  if (!session.area.isDestroyed()) session.area.destroy();
  Common.api.emitCustomEvent("persistence:save", { player: session.player, reason: "echo-dagannoth-kings-exit" });
}

/** The room's water creatures, at their homes round the edge; some start under the water. */
function spawnCreatures(session, random) {
  const { creatures } = ECHO;
  const surfaced = Common.cacheId("npc", creatures.npc), submerged = Common.cacheId("npc", creatures.submerged);
  if (surfaced < 0 || submerged < 0) return;
  for (const [x, y] of creatures.homes) {
    const under = random() < creatures.submergedChance;
    const npc = Common.api.spawnNpc({ id: under ? submerged : surfaced, x, y, z: 0, owner: session.player, wanderRadius: creatures.wanderRadius });
    if (!npc) continue;
    npc.__skipDefaultRespawn = true; npc.__echoKingsCreature = session;
    session.area.add(npc);
    session.fight.addCreature(npc, under);
  }
}

/** The three kings at their spawns, dressed as the session's encounter's Echo actors. */
function spawnKings(session) {
  const { player } = session;
  session.npcs = []; session.kings = {}; session.damaged = new Map(); session.gone = new Map(); session.credited = false;
  for (const role of KING_ORDER) {
    const [x, y, z] = ECHO.spawns[role], npc = Common.api.spawnNpc({ id: KINGS[role], x, y, z, owner: player, wanderRadius: 0 });
    if (!npc) throw new Error("Echo King could not spawn");
    npc.__echoKings = session; npc.__echoKingRole = role; npc.__skipDefaultRespawn = true;
    session.area.add(npc); session.npcs.push(npc); session.kings[role] = npc;
    const configure = { player, boss: BOSS, role, npc, token: session.token, configured: false };
    Common.api.emitCustomEvent("echo-boss:configure", configure);
    if (!configure.configured) throw new Error("Echo King could not be configured");
  }
}

function start(request) {
  if (request.boss !== BOSS || request.handled) return;
  request.handled = true; const { player } = request;
  if (sessions.has(player)) return;
  const claim = { player, boss: request.boss, token: null }; Common.api.emitCustomEvent("echo-boss:claim", claim);
  if (!claim.token) return;
  const session = { player, token: claim.token, area: null, npcs: [], kings: {}, ended: false, completed: false, fight: null, random: request.random };
  const { PrivateArea, Boundary } = Common.core, b = Common.PUBLIC_LAIR;
  class EchoKingsArea extends PrivateArea {
    constructor() { super([new Boundary(b.minX, b.maxX, b.minY, b.maxY, 0)]); }
    getName() { return "Echo Dagannoth Kings"; }
    isMulti() { return true; }
    // Wiki: all three are aggressive wherever the player stands; the water creatures never attack.
    npcAggression(target, npc) { return npc.__echoKings ? target === player : npc.__echoKingsCreature ? false : null; }
    npcAggressionTolerance() { return true; }
    canAttack(attacker, target) {
      if (attacker.isPlayer?.() && attacker !== player || target.isPlayer?.() && target !== player) return false;
      if (target.__echoKingsCreature || attacker.__echoKingsCreature) return false;
      return null;
    }
    postLeave(mobile, logout) {
      if (mobile === player) { if (logout) player.setLocation(Common.location(Common.OUTSIDE_TILE)); end(session); }
      super.postLeave(mobile, logout);
    }
  }
  try {
    session.area = new EchoKingsArea();
    spawnKings(session);
    session.onComplete = (killed) => complete(session, killed);
    session.onKilled = () => keepCredit(session);
    EchoFight.begin(session, request.random);
    spawnCreatures(session, request.random ?? Math.random);
    // Live opens the bar on Supreme as Yes is answered, then follows the king fought.
    Hud.show(player, session.kings.supreme);
    sessions.set(player, session); player.setAttribute(RETURN_ATTRIBUTE, [...Common.OUTSIDE_TILE]);
    session.area.enter(player); player.moveTo(Common.location(Common.PUBLIC_SPAWN));
    Common.api.emitCustomEvent("persistence:save", { player, reason: "echo-dagannoth-kings-entry" });
  } catch (error) {
    if (session.area && player.getPrivateArea?.() === session.area) player.moveTo(Common.location(Common.OUTSIDE_TILE));
    if (session.area) end(session); else Common.api.emitCustomEvent("echo-boss:release", { player, token: session.token });
    player.sendMessage("The Echo encounter could not start. Your orb has not been consumed."); Common.api.log?.(String(error));
  }
}

/** The three kings are dead: one encounter completion, at the last king's loot. */
function complete(session, killed) {
  if (session.ended || session.completed) return;
  session.completed = true;
  const completion = { player: session.player, boss: BOSS, token: session.token,
    npcs: session.npcs, location: killed.getLocation(), privateArea: session.area, completed: false };
  Common.api.emitCustomEvent("echo-boss:completed", completion);
  session.credited = completion.completed;
  judgeTasks(session);
  const { Task, TaskManager } = Common.core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(Math.max(1, ECHO.respawn.afterKillTicks - ECHO.death.completeAfterTicks), null, false); }
    execute() { this.stop(); respawn(session); }
  })());
}

/**
 * The kings come back to a player who stayed in the room: a new encounter (its own orb claim,
 * kill and loot), Rex walking up at once. The water creatures stay as they are.
 */
function respawn(session) {
  const { player } = session;
  if (session.ended || player.getPrivateArea?.() !== session.area || player.getHitpoints() <= 0) return;
  Common.api.emitCustomEvent("echo-boss:release", { player, token: session.token });
  const claim = { player, boss: BOSS, token: null }; Common.api.emitCustomEvent("echo-boss:claim", claim);
  session.token = claim.token;
  if (!claim.token) return;
  const creatures = session.fight?.creatures ?? [];
  try {
    session.completed = false;
    spawnKings(session);
    EchoFight.begin(session, session.random, { respawned: true });
    for (const creature of creatures) session.fight.addCreature(creature.npc, creature.submerged);
    Hud.show(player, session.kings.supreme);
  } catch (error) {
    Common.api.log?.(String(error));
    player.moveTo(Common.location(Common.OUTSIDE_TILE));
    end(session);
  }
}

/** The player's hit on a king, as it is rolled. */
function hitQueued({ target, hit }) {
  const fight = target?.__echoKings?.fight;
  if (fight && !fight.stopped) fight.onHitQueued(hit);
}

/** A hit has come off a king's hitpoints: the shared pool and the boss bar follow it. */
function damageApplied({ target, hit }) {
  const session = target?.__echoKings;
  if (!session?.fight || session.fight.stopped || session.ended) return;
  const byPlayer = (hit.getSource?.() ?? hit.getAttacker?.()) === session.player;
  // Each king the player damages this encounter, and by how much: his loot claim at the end.
  if (byPlayer) session.damaged.set(target, (session.damaged.get(target) ?? 0) + hit.getHealthLost());
  session.fight.onDamageApplied(target, hit);
  if (byPlayer) Hud.engaged(target, session.player);
}

/**
 * Wiki: a player who dealt at least 1 damage to a king gets his loot. Once the pool is out, each king
 * the player damaged credits the player afresh with that damage, so a king struck only early in a
 * long fight still drops.
 */
function keepCredit(session) {
  for (const [king, damage] of session.damaged) {
    const combat = king.getCombat();
    combat.removeDamager(session.player);
    combat.addDamage(session.player, damage);
  }
}

/** A king dead some other way than a hit (its hitpoints set to 0): the fight ends all the same. */
function kingDied(event) {
  const fight = event.npc?.__echoKings?.fight;
  if (!fight || fight.stopped) return;
  if (!fight.over) fight.finish(event.npc);
  if (fight.fallsAtOnce(event.npc)) event.animateNow = true;
}

/** A king the player damaged is gone from the room (the others' deaths are nobody's kill, and don't come here). */
function kingGone({ npc }) {
  const session = npc?.__echoKings;
  if (!session || session.kings[npc.__echoKingRole] !== npc) return;
  session.gone.set(npc, Common.core.World.getProcessCycle());
  judgeTasks(session);
}

/**
 * The kings' Combat Achievements an Echo kill finishes, once the kill has counted and every king the
 * player damaged is gone. Recorded in Leagues V (rsprox 227): only kings the player damaged count, however
 * early in the encounter. Eleven kills in 910469 where Prime was never hurt completed neither task.
 * - Rapid Succession: all three; sharing one pool, they are always within the 9 seconds.
 * - Toppling the Diarchy: Rex and another gone on one tick (910477: not on kill 12, where each went on a tick
 *   of its own, nor on kill 13, where Prime went with Rex unhurt; done on kill 14, both hurt).
 * - A Frozen King: Rex struck last, while held in place (910520 tick 17425).
 */
function judgeTasks(session) {
  if (session.ended || !session.credited) return;
  const damaged = KING_ORDER.map((role) => session.kings[role]).filter((king) => session.damaged.get(king) > 0);
  if (!damaged.every((king) => session.gone.has(king))) return;
  session.credited = false;
  const done = (task) => Common.api.emitCustomEvent("combat-achievements:complete", { player: session.player, task });
  const { rex } = session.kings;
  if (damaged.includes(rex) && damaged.some((king) => king !== rex && session.gone.get(king) === session.gone.get(rex))) done("Toppling the Diarchy");
  if (damaged.length === KING_ORDER.length) done("Rapid Succession");
  if (KillingHit.whileHeld(rex)) done("A Frozen King");
}

function recover({ player }) { if (!player.getAttribute(RETURN_ATTRIBUTE) || sessions.has(player)) return; player.setAttribute(RETURN_ATTRIBUTE, null); player.moveTo(Common.location(Common.OUTSIDE_TILE)); Common.api.emitCustomEvent("persistence:save", { player, reason: "echo-dagannoth-kings-recovery" }); }
function grave(request) { if (sessions.has(request.player)) { const [x, y, z] = Common.OUTSIDE_TILE; request.tile = { x, y, z }; } }
function shutdown() { for (const session of [...sessions.values()]) { session.player.moveTo(Common.location(Common.OUTSIDE_TILE)); end(session); } }
function attach(api) {
  api.persistAttribute(RETURN_ATTRIBUTE, null, { boundToPlace: true });
  api.onCustomEvent("echo-boss:start", start);
  api.onCustomEvent("gravestones:grave-location", grave);
  api.onCustomEvent("combat:hit-queued", hitQueued);
  api.onCustomEvent("combat:damage-applied", damageApplied);
  api.onNpcBeforeDeath(kingDied);
  api.onNpcDeath(kingGone);
  api.onPlayerLogin(recover);
  api.onServerShutdown(shutdown);
}
module.exports = attach;
module.exports._test = { start, sessions, end, recover, complete, respawn, hitQueued, damageApplied, kingDied };
