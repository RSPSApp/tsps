// Wiki 15402882/15202362: two boulders, Mine with a pickaxe/10 Mining,
// Push with 16 Strength. Existing private areas isolate the ordinary cache map.
// Action presentation is uncaptured; no animation, delay, XP or roll is invented.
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
    if (mining) {
      const request = {
        player,
        pickaxe: null
      };
      api.emitCustomEvent("mining:best-pickaxe", request);
      if (!request.pickaxe) {
        player.sendMessage("You need a pickaxe to mine this boulder.");
        return;
      }
    }
    c.ObjectManager.deregister(object, true);
    room.objects.delete(b.id);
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
