/**
 * The Leagues Echo Kalphite Queen (Wiki: Kalphite Queen (Echo)): the normal Queen, dressed by
 * EchoBosses in the Echo appearance and Wiki statistics for each of her two forms, alone with
 * the chamber's larvae and guardians in a private copy of it. She molts as the normal Queen does
 * (Encounter.KalphiteQueen.js) and fights as the Echo (EchoFight.KalphiteQueen.js). Her airborne
 * form's death completes the encounter: the normal Queen's loot and the Echo's unique.
 * See docs/echo-kalphite-queen.md.
 */
const Encounter = require("./Encounter.KalphiteQueen");
const EchoFight = require("./EchoFight.KalphiteQueen");
const RETURN_ATTRIBUTE = "kalphite-queen:echo-return";
const OUTSIDE = [3508, 9497, 2], ENTRY = [3508, 9493, 0], SPAWN = [3474, 9496, 0];
/** The Queen's chamber (map square 54,148, level 0): minX, maxX, minY, maxY, level. */
const CHAMBER = [3456, 3519, 9472, 9535, 0];
const sessions = new Map();
let api;
function end(session) {
  if (session.ended) return;
  session.ended = true; sessions.delete(session.player);
  session.fight?.stop();
  session.player.setAttribute(RETURN_ATTRIBUTE, null);
  api.emitCustomEvent("echo-boss:release", { player: session.player, token: session.token });
  if (!session.area.isDestroyed()) session.area.destroy();
  api.emitCustomEvent("persistence:save", { player: session.player, reason: "echo-kalphite-queen-exit" });
}
function start(request) {
  if (request.boss !== "kalphite-queen" || request.handled) return;
  request.handled = true; const { player } = request;
  if (sessions.has(player)) return;
  const claim = { player, boss: request.boss, token: null }; api.emitCustomEvent("echo-boss:claim", claim);
  if (!claim.token) return;
  const { PrivateArea, Boundary, Location } = api.core;
  const session = { player, token: claim.token, area: null, npc: null, ended: false, completed: false, fight: null };
  class EchoQueenArea extends PrivateArea {
    constructor() { super([new Boundary(...CHAMBER)]); }
    getName() { return "Echo Kalphite Queen"; }
    isMulti() { return true; }
    canAttack(attacker, target) { if (attacker.isPlayer?.() && attacker !== player || target.isPlayer?.() && target !== player) return false; return null; }
    postLeave(mobile, logout) {
      if (mobile === player) { if (logout) player.setLocation(new Location(...OUTSIDE)); end(session); }
      super.postLeave(mobile, logout);
    }
  }
  try {
    session.area = new EchoQueenArea();
    const npc = api.spawnNpc({ id: api.core.NpcIdentifiers.KALPHITE_QUEEN_2, x: SPAWN[0], y: SPAWN[1], z: 0, owner: player, wanderRadius: 0 });
    if (!npc) throw new Error("Echo Kalphite Queen could not spawn");
    session.npc = npc; npc.__echoKq = session; npc.__skipDefaultRespawn = true;
    session.area.add(npc);
    if (!Encounter.configureEcho(npc, "ground")) throw new Error("Echo Kalphite Queen could not be configured");
    copyRoom(session);
    // Live times the Echo from her first attack to her death.
    session.retime = (role) => api.emitCustomEvent("echo-boss:configure",
      { player, boss: request.boss, role, npc, token: session.token, configured: false, timeFromNow: true });
    EchoFight.begin(session, npc, request.random);
    sessions.set(player, session); player.setAttribute(RETURN_ATTRIBUTE, OUTSIDE);
    session.area.enter(player); player.moveTo(new Location(...ENTRY)); npc.getCombat().attack(player);
    api.emitCustomEvent("persistence:save", { player, reason: "echo-kalphite-queen-entry" });
  } catch (error) {
    if (session.area && player.getPrivateArea?.() === session.area) player.moveTo(new Location(...OUTSIDE));
    if (session.area) end(session); else api.emitCustomEvent("echo-boss:release", { player, token: session.token });
    player.sendMessage("The Echo encounter could not start. Your orb has not been consumed."); api.log?.(String(error));
  }
}
/** The chamber's larvae and guardians where the world spawns them, whether or not the public ones are alive. */
function copyRoom(session) {
  const room = new Set(EchoFight.resolveIds().room);
  for (const spawn of api.core.NpcSpawnDefinition.all()) {
    const at = spawn.getPosition();
    if (!room.has(spawn.getId()) || !inChamber(at)) continue;
    const radius = spawn.getRadius?.();
    const npc = api.spawnNpc({ id: spawn.getId(), x: at.getX(), y: at.getY(), z: at.getZ(), owner: session.player,
      ...(Number.isInteger(radius) ? { wanderRadius: radius } : {}) });
    if (npc) { npc.__skipDefaultRespawn = true; session.area.add(npc); }
  }
}
function inChamber(at) {
  const [minX, maxX, minY, maxY, z] = CHAMBER;
  return at.getZ() === z && at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY;
}
function died({ npc, killer }) {
  const session = npc?.__echoKq;
  if (!session || session.ended || session.completed || !Encounter.isAirborne(npc) || killer !== session.player) return;
  session.completed = true;
  api.emitCustomEvent("echo-boss:completed", { player: session.player, boss: "kalphite-queen", token: session.token, npcs: [npc],
    location: Encounter.middleTile(npc), privateArea: session.area, endedAt: session.fight?.diedAt ?? undefined });
}
function recover({ player }) { if (!player.getAttribute(RETURN_ATTRIBUTE) || sessions.has(player)) return; player.setAttribute(RETURN_ATTRIBUTE, null); player.moveTo(new api.core.Location(...OUTSIDE)); api.emitCustomEvent("persistence:save", { player, reason: "echo-kalphite-queen-recovery" }); }
function grave(request) { if (sessions.has(request.player)) request.tile = { x: OUTSIDE[0], y: OUTSIDE[1], z: OUTSIDE[2] }; }
function shutdown() { for (const session of [...sessions.values()]) { session.player.moveTo(new api.core.Location(...OUTSIDE)); end(session); } }
function attach(pluginApi) {
  api = pluginApi;
  EchoFight.init(api.core);
  api.persistAttribute(RETURN_ATTRIBUTE, null, { boundToPlace: true });
  api.onCustomEvent("echo-boss:start", start);
  api.onCustomEvent("gravestones:grave-location", grave);
  api.onNpcDeath(died);
  api.onPlayerLogin(recover);
  api.onServerShutdown(shutdown);
}
module.exports = attach;
module.exports._test = { start, died, sessions, end, recover };
