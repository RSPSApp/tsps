/**
 * The Ironman rooms under the Queen's tunnel (Wiki, Kalphite Queen, 9 March 2022: "Ironmen now have their own separate
 * Kalphite Queen instance"; the update: it "works exactly the same as the regular lair"). An Ironman's roped tunnel has two
 * ways down: "Climb-down (normal)" to the room all Ironmen share, "Climb-down (private)" to a fresh one of their own.
 *
 * Recorded (rsprox 227/00095, 227/01864, Ironmen of a league, whose rooms are the main game's):
 * - varbit kalphite_chamber_entrance_rope is 1, which gives the tied rope (10230) both options; a diary Ironman's own rope
 *   sets kalphite_chamber_entrance to 2, not 1. The two braziers show by the account's own varbit, ironman (1777).
 * - Both options build a new scene and land on the usual tile; the private one opens with every NPC on its spawn and the
 *   five potato cacti out.
 * - The braziers' locs are swapped for everyone; other players' varbit shows them stalagmites. They were off before the
 *   recorder used the normal way down (227/00095 tick 5098), and on once they had climbed out (tick 5110).
 *
 * Ours: the shared room closes, and the braziers go out, SHARED_LINGER ticks after its last Ironman leaves, the five
 * minutes after which the Wiki has the Queen reset.
 */
const CHAMBER = [3456, 3519, 9472, 9535, 0];
const ENTRY = [3508, 9493, 0];
const OUTSIDE = [3508, 9497, 2];
const SHARED_LINGER = 500;
const ROPE_VARBIT = "kalphite_chamber_entrance_rope";
const BRAZIERS = { off: "kalphite_ironman_brazier_multi_off", on: "kalphite_ironman_brazier_multi_on" };
const BRAZIER_SPOTS = [[3507, 9491, 2, 0], [3507, 9505, 2, 3]]; // x, y, z, rotation
const BRAZIER_SHAPE = 10;
const QUEEN_RESPAWN = 50; // the public Queen's (Encounter.KalphiteQueen.js, awardConditionalDrops)
const CACTUS_RESPAWN = 100; // ground-items.json, the public chamber's
const CACTI = [[3467, 9493], [3470, 9502], [3474, 9509], [3479, 9483], [3486, 9517]];

let api, core, Room;
let shared = null;

function isIronman(player) {
  const query = { player, mode: "none" };
  api.emitCustomEvent("ironman:mode", query);
  return query.mode !== "none";
}

function inChamber(at) {
  const [minX, maxX, minY, maxY, z] = CHAMBER;
  return at.getZ() === z && at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY;
}

const roomOf = (entity) => {
  const area = entity?.getPrivateArea?.();
  return Room && area instanceof Room ? area : null;
};

function later(ticks, room, action) {
  const task = new core.Task(ticks, room, false);
  task.execute = () => {
    task.stop();
    if (!room.isDestroyed()) action();
  };
  core.TaskManager.submit(task);
}

function defineRoom() {
  return class IronmanQueenRoom extends core.PrivateArea {
    pluginName = "KalphiteQueen";
    /** Her kill here counts as one in the public chamber where a private area's otherwise doesn't (the Desert Diary). */
    isIronmanQueenRoom = true;

    constructor(isShared) {
      super([new core.Boundary(...CHAMBER)]);
      this.isShared = isShared;
      this.visit = 0;
    }

    getName() { return "Kalphite Queen (Ironman)"; }
    isMulti() { return true; }

    postEnter(mobile) {
      super.postEnter(mobile);
      if (mobile.isPlayer?.()) this.visit++;
    }

    /** The private room closes behind its Ironman (PrivateArea's way); the shared one lingers. */
    postLeave(mobile, logout) {
      if (this.isShared) this.remove(mobile);
      else super.postLeave(mobile, logout);
      if (!mobile.isPlayer?.()) return;
      if (logout) mobile.setLocation(new core.Location(...OUTSIDE));
      if (!this.isShared || this.getPlayers().length > 0) return;
      const visit = this.visit;
      later(SHARED_LINGER, this, () => { if (this.visit === visit) closeShared(); });
    }
  };
}

function spawnInto(room, spawn) {
  const at = spawn.getPosition(), radius = spawn.getRadius?.();
  const npc = api.spawnNpc({ id: spawn.getId(), x: at.getX(), y: at.getY(), z: at.getZ(),
    ...(Number.isInteger(radius) ? { wanderRadius: radius } : {}) });
  if (!npc) return;
  // Its respawn would come back in the public chamber (NPC.clone keeps no room): onDeath brings it back here.
  npc.__skipDefaultRespawn = true;
  npc.__ironmanRoomSpawn = spawn;
  room.add(npc);
}

function growCacti(room) {
  const id = core.ItemIdentifiers.POTATO_CACTUS;
  const lying = core.World.getItems().filter((item) => item.getPrivateArea() === room && item.getItem().getId() === id);
  for (const [x, y] of CACTI) {
    const at = new core.Location(x, y, 0);
    if (lying.some((item) => item.getPosition().equals(at))) continue;
    core.ItemOnGroundManager.register(new core.ItemOnGround(core.GroundItemState.SEEN_BY_EVERYONE, undefined, at, new core.Item(id, 1), false, -1, room, true));
  }
  later(CACTUS_RESPAWN, room, () => growCacti(room));
}

function openRoom(isShared) {
  Room ??= defineRoom();
  const room = new Room(isShared);
  for (const spawn of core.NpcSpawnDefinition.all()) if (inChamber(spawn.getPosition())) spawnInto(room, spawn);
  growCacti(room);
  return room;
}

function lightBraziers(lit) {
  const id = core.CacheDefinitions.getLocId(lit ? BRAZIERS.on : BRAZIERS.off);
  for (const [x, y, z, face] of BRAZIER_SPOTS) {
    core.ObjectManager.register(new core.GameObject(id, new core.Location(x, y, z), BRAZIER_SHAPE, face, null), true);
  }
}

function closeShared() {
  shared?.destroy();
  shared = null;
  lightBraziers(false);
}

/** Down to an Ironman room. */
function enter(player, isPrivate) {
  let room;
  if (isPrivate) room = openRoom(false);
  else {
    if (!shared || shared.isDestroyed()) {
      shared = openRoom(true);
      lightBraziers(true);
    }
    room = shared;
  }
  player.moveTo(new core.Location(...ENTRY));
  room.enter(player);
}

/** The Ironmen in their shared room: what an Ironman's Look-inside counts. */
function sharedCount() {
  return shared && !shared.isDestroyed() ? shared.getPlayers().length : 0;
}

function onDeath({ npc }) {
  const room = roomOf(npc), spawn = npc?.__ironmanRoomSpawn;
  if (!room || !spawn) return;
  npc.__ironmanRoomSpawn = null;
  const queen = spawn.getId() === core.NpcIdentifiers.KALPHITE_QUEEN_2;
  later(queen ? QUEEN_RESPAWN : Math.max(1, npc.getDefinition().getRespawn()), room, () => spawnInto(room, spawn));
}

/** The varbit that gives the tunnel its two ways down. The braziers go by `ironman` (1777), which the Ironman plugin sends. */
function sendAccess({ player }) {
  player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId(ROPE_VARBIT), isIronman(player) ? 1 : 0);
}

function onLogin(event) {
  const { player } = event;
  sendAccess(event);
  // Saved in a room the server then stopped with: it is gone, and the public chamber is not theirs.
  if (isIronman(player) && !player.getPrivateArea() && inChamber(player.getLocation())) player.moveTo(new core.Location(...OUTSIDE));
}

/** The ::teleports row: an Ironman lands at the top of the tunnel, where their two ways down are; anyone else on the row's tile. */
function teleportDestination(request) {
  if (request.player && isIronman(request.player)) request.tile = [...OUTSIDE];
}

function grave(request) {
  if (roomOf(request.player)) request.tile = { x: OUTSIDE[0], y: OUTSIDE[1], z: OUTSIDE[2] };
}

function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  api.onServerStartup(() => lightBraziers(false));
  api.onPlayerLogin(onLogin);
  api.onCustomEvent("ironman:mode-changed", sendAccess);
  api.onCustomEvent("gravestones:grave-location", grave);
  api.onCustomEvent("kalphite-queen:teleport-destination", teleportDestination);
  api.onNpcDeath(onDeath);
}

module.exports = attach;
Object.assign(module.exports, { enter, isIronman, sharedCount, SHARED_LINGER });
