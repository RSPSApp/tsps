// Wiki 15402882/15202362: two boulders, Mine with a pickaxe/10 Mining,
// Push with 16 Strength. Existing private areas isolate the ordinary cache map.
// Recordings 243/923028 (ticks 2957-2961, 2983) and 243/923982 (10294-10298, 10357):
// Mine says "You swing your pickaxe at the blockage...", sets busy and plays the
// pickaxe's mining animation; 4 ticks later "...and successfully mine through it.",
// busy clears, the animation stops, the loc goes and mine_ore plays. No XP, no roll.
// Push says "You push the boulder out of the way." with human_push and the loc goes
// at once. Both face (x+1, y+1) of the boulder's origin on the swing/push tick.
// The push rolls the boulder south (923028 ticks 2983-2991, 923982 from 10357, 923341,
// 921179): NPC 8188 appears on the boulder's tile on the push tick, steps one tile south
// each of the next 6 ticks with a rumbling area sound (1678, range 6) at x+1 of the tile
// it leaves, and 2 ticks after the last step it goes and loc 32505 rests at (1200, 9953).
const MINE_TICKS = 4;
const MINE_SOUND = 3600; // mine_ore
const PUSH_ANIMATION = 810; // human_push
const ROLLING_BOULDER_NPC = 8188; // shayzienquest_boulder
const RESTING_BOULDER_LOC = 32505; // shayzienquest_boulder_noop
const RUMBLING_SOUND = 1678;
const ROLL_STEPS = 6;
const ROLL_SETTLE_TICKS = 2;
const BOULDERS = [{
  id: 32503,
  x: 1180,
  y: 9972,
  option: "Mine"
}, {
  id: 32504,
  x: 1200,
  y: 9959,
  option: "Push"
}];
function createCaveBoulders(api, {
  zone,
  active,
  outside,
  onClose
}) {
  const c = api.core;
  const rooms = new Map();
  const dying = new WeakSet();
  const inCave = point => {
    if (!point) return false;
    const x = point.getX?.() ?? point.x,
      y = point.getY?.() ?? point.y;
    const z = point.getZ?.() ?? point.z;
    return z === 0 && x >= zone.minX && x <= zone.maxX && y >= zone.minY && y <= zone.maxY;
  };
  const owns = player => rooms.get(player) != null && player.getPrivateArea() === rooms.get(player);
  const retrievalOnly = player => active(player) && inCave(player.getLocation()) && !owns(player);
  function hasRetrieval(player) {
    if (api.getItemOnGroundManager().ownedBy(player.getUsername()).some(item => !item.getPrivateArea() && inCave(item.getPosition()))) return true;
    const query = {
      player,
      grave: null
    };
    api.emitCustomEvent("gravestones:state", query);
    return query.grave?.items?.length > 0 && inCave(query.grave.location);
  }
  function drain(area) {
    const ground = api.getItemOnGroundManager();
    for (const item of [...c.World.getItems()]) {
      if (!item.isPendingRemoval() && item.getPrivateArea() === area) {
        ground.relocate(item, item.getPosition().clone(), null);
      }
    }
  }
  class CaveVisit extends c.PrivateArea {
    constructor(owner) {
      super([new c.Boundary(zone.minX, zone.maxX, zone.minY, zone.maxY, 0)]);
      this.owner = owner;
      this.objects = new Map();
    }
    destroy() {
      if (this.isDestroyed() || this.closing) return;
      this.closing = true;
      drain(this); // Before PrivateArea.destroy's floor removal, on EVERY exit.
      if (rooms.get(this.owner) === this) rooms.delete(this.owner);
      onClose(this.owner);
      super.destroy();
    }
  }
  function enter(player) {
    if (!active(player) || hasRetrieval(player)) return;
    if (owns(player)) return;
    const room = new CaveVisit(player);
    rooms.set(player, room);
    room.enter(player);
    for (const b of BOULDERS) {
      const object = new c.GameObject(b.id, new c.Location(b.x, b.y, 0), 10, 0, room);
      c.ObjectManager.register(object, true);
      room.objects.set(b.id, object);
    }
  }
  function attach(player, npc) {
    if (owns(player) && npc) rooms.get(player).add(npc);
  }
  function leave(player) {
    const room = rooms.get(player);
    if (!room) return;
    if (player.getPrivateArea() === room) room.leave(player, false);else room.destroy();
  }

  // Like existing rented instances, a saved visit resumes outside, not past the
  // gates. This also closes retrieval-only walk-past/relogin bypasses. No flag.
  function login(player) {
    if (active(player) && inCave(player.getLocation())) {
      leave(player);
      player.moveTo(new c.Location(outside.x, outside.y, outside.z));
    }
  }

  // Detach at the same death tile before case 0 selects supplies/UIM/Graves-off
  // drops. Retain the original shared-world classification, not safe death.
  function playerDying({
    player
  }) {
    dying.delete(player);
    if (!owns(player)) return;
    dying.add(player);
    leave(player);
  }
  function graveLocation(event) {
    if (!dying.has(event.player)) return;
    dying.delete(event.player);
    if (inCave(event.location)) event.tile = {
      ...outside
    };
  }
  function interact(event) {
    const b = BOULDERS.find(b => b.id === (event.definition?.id ?? event.objectId));
    if (!b) return;
    event.handled = true;
    const {
      player,
      object
    } = event;
    const room = rooms.get(player);
    if (!owns(player) || !active(player) || player.isDyingReturn() || player.getHitpoints() <= 0 || !object || room.objects.get(b.id) !== object || object.getPrivateArea() !== room || !room.getObjects().includes(object) || String(event.option).toLowerCase() !== b.option.toLowerCase()) return;
    const at = player.getLocation(),
      definition = c.ObjectDefinition.forId(b.id);
    const width = definition.getSizeX(),
      length = definition.getSizeY();
    const dx = Math.max(b.x - at.getX(), at.getX() - b.x - width + 1, 0);
    const dy = Math.max(b.y - at.getY(), at.getY() - b.y - length + 1, 0);
    if (Math.max(dx, dy) > 1 || dx === 0 && dy === 0) return;
    const mining = b.option === "Mine",
      skill = mining ? c.Skill.MINING : c.Skill.STRENGTH;
    const level = mining ? 10 : 16;
    if (player.getSkillManager().getMaxLevel(skill) < level) {
      player.sendMessage(`You need a ${mining ? "Mining" : "Strength"} level of ${level} to ${b.option.toLowerCase()} this boulder.`);
      return;
    }
    if (!mining) {
      player.setPositionToFace(new c.Location(b.x + 1, b.y + 1, 0));
      player.performAnimation(new c.Animation(PUSH_ANIMATION));
      player.sendMessage("You push the boulder out of the way.");
      c.ObjectManager.deregister(object, true);
      room.objects.delete(b.id);
      roll(player, room, b);
      return;
    }
    if (room.mining) return;
    const request = {
      player,
      pickaxe: null
    };
    api.emitCustomEvent("mining:best-pickaxe", request);
    if (!request.pickaxe) {
      player.sendMessage("You need a pickaxe to mine this boulder.");
      return;
    }
    mine(player, room, object, b, request.pickaxe);
  }
  function sendBusy(player, busy) {
    const varbit = c.CacheDefinitions.getVarbitId("busy");
    if (varbit != null) player.getPacketSender().sendVarbit(varbit, busy ? 1 : 0);
  }
  function roll(player, room, b) {
    const boulder = api.spawnNpc({ id: ROLLING_BOULDER_NPC, x: b.x, y: b.y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true });
    if (!boulder) return;
    attach(player, boulder);
    let ticks = 0;
    const live = () => rooms.get(player) === room && !room.isDestroyed() && player.isRegistered();
    c.TaskManager.submit(new (class extends c.Task {
      constructor() { super(1, room, false); }
      execute() {
        ticks++;
        if (!live()) {
          api.removeNpc(boulder);
          return this.stop();
        }
        if (ticks <= ROLL_STEPS) {
          const from = boulder.getLocation();
          player.getPacketSender().sendAreaSound(RUMBLING_SOUND, from.getX() + 1, from.getY(), 0, 1, 0, 6);
          boulder.moveTo(new c.Location(from.getX(), from.getY() - 1, 0));
          return;
        }
        if (ticks < ROLL_STEPS + ROLL_SETTLE_TICKS) return;
        const at = boulder.getLocation();
        api.removeNpc(boulder);
        const rest = new c.GameObject(RESTING_BOULDER_LOC, new c.Location(at.getX(), at.getY(), 0), 10, 0, room);
        c.ObjectManager.register(rest, true);
        room.objects.set(RESTING_BOULDER_LOC, rest);
        this.stop();
      }
    })());
  }
  function mine(player, room, object, b, pickaxe) {
    room.mining = true;
    player.setPositionToFace(new c.Location(b.x + 1, b.y + 1, 0));
    player.performAnimation(pickaxe.animation);
    player.sendMessage("You swing your pickaxe at the blockage...");
    const queue = player.getMovementQueue();
    queue.reset();
    queue.setBlockMovement(true);
    const hold = queue.getBlockMovementGeneration();
    sendBusy(player, true);
    // Keyed on the visit, not the player, so cancelling the player's tasks cannot leave them held.
    c.TaskManager.submit(new c.CountdownTask(room, MINE_TICKS, () => {
      room.mining = false;
      if (!player.isRegistered()) return;
      if (queue.getBlockMovementGeneration() === hold) queue.setBlockMovement(false);
      sendBusy(player, false);
      if (!owns(player) || rooms.get(player) !== room || room.objects.get(b.id) !== object) return;
      player.performAnimation(new c.Animation(-1));
      player.sendMessage("...and successfully mine through it.");
      player.getPacketSender().sendSound(MINE_SOUND, 1, 0);
      c.ObjectManager.deregister(object, true);
      room.objects.delete(b.id);
    }));
  }
  return {
    enter,
    attach,
    owns,
    retrievalOnly,
    login,
    leave,
    interact,
    playerDying,
    graveLocation
  };
}
module.exports = {
  createCaveBoulders
};
