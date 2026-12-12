/**
 * Possessed chairs in the Draynor Manor garden (npc 3567, no options). rsprox 1710: with the player standing
 * directly in front of a chair (the tile its face points at; a diagonal does nothing), two ticks later the
 * chair turns to them and walks after them (the task message); 6594 has it idle again at its post. Ours: the
 * walk home once the player is 12 tiles away or gone, and the chair's own tick count after the turn.
 * Emits `chair:followed` { player } when one starts following.
 */
const CHAIR = 3567, WAIT = 2, LEASH = 12;
const waiting = new Map(), following = new Map();
let core, emit, task, ticks = 0;

function chairs() {
  const found = [];
  core.World.getNpcs().forEach((npc) => { if (npc.getId() === CHAIR && npc.isRegistered() && !npc.getOwner?.()) found.push(npc); });
  return found;
}

function front(chair) {
  const at = chair.getLocation(), direction = chair.getFace().getDirection();
  return { x: at.getX() + direction.getX(), y: at.getY() + direction.getY(), z: at.getZ() };
}

function release(chair) {
  following.delete(chair);
  chair.setFollowing(null);
  chair.moveTo(chair.getSpawnPosition());
}

function tick() {
  const players = [];
  core.World.getPlayers().forEach((player) => { if (player?.isRegistered()) players.push(player); });
  for (const [chair, player] of following) {
    const gone = !chair.isRegistered() || !player.isRegistered() || chair.getLocation().getDistance(player.getLocation()) > LEASH;
    if (gone) release(chair);
  }
  if (ticks++ % 50 === 0 || !tick.list) tick.list = chairs();
  for (const chair of tick.list) {
    if (following.has(chair) || !chair.isRegistered()) continue;
    const spot = front(chair);
    const player = players.find((p) => { const at = p.getLocation(); return at.getX() === spot.x && at.getY() === spot.y && at.getZ() === spot.z; });
    const since = waiting.get(chair);
    if (!player || (since && since.player !== player)) { waiting.delete(chair); if (!player) continue; }
    if (!waiting.has(chair)) { waiting.set(chair, { player, at: ticks }); continue; }
    if (ticks - waiting.get(chair).at < WAIT) continue;
    waiting.delete(chair);
    following.set(chair, player);
    chair.setFollowing(player);
    emit("chair:followed", { player });
  }
}

module.exports = {
  name: "PossessedChair",
  description: "Possessed chairs in the Draynor Manor garden follow a player standing in front of them.",
  members: true,
  register(api) {
    core = api.core;
    emit = api.emitCustomEvent.bind(api);
    api.onServerStartup(() => { task = new (class extends core.Task { execute() { tick(); } })(1); core.TaskManager.submit(task); });
    api.onServerShutdown(() => { task?.stop?.(); waiting.clear(); following.clear(); });
  },
  _test: { tick, following, waiting },
};
