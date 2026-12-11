// Wiki revisions 15402882/15202362: Mine with a pickaxe and 10 Mining, then Push with
// 16 Strength. Pins and square footprints are cache-checked. No recorded action
// timing/animation/XP is available. Like the Uzer eyrie, this is a shared visit,
// not a new private instance: clearing helps everyone until the cave is empty.
const BOULDERS = [
  { id: 32503, x: 1180, y: 9972, size: 4, option: "Mine" },
  { id: 32504, x: 1200, y: 9959, size: 3, option: "Push" },
];

function createCaveBoulders(api, { zone, active }) {
  const c = api.core;
  let visiting = false;
  const objects = new Map();
  const inCave = point => {
    if (!point) return false;
    const x = point.getX?.() ?? point.x, y = point.getY?.() ?? point.y;
    const z = point.getZ?.() ?? point.z;
    return z === 0 && x >= zone.minX && x <= zone.maxX && y >= zone.minY && y <= zone.maxY;
  };
  const inside = mobile => mobile?.isRegistered?.() && !mobile.getPrivateArea() && inCave(mobile.getLocation());
  const occupants = except => [...c.World.getPlayers()].some(p => p !== except && inside(p));
  const onFootprint = (mobile, b) => mobile?.isRegistered?.() && !mobile.getPrivateArea()
    && mobile.getLocation().getZ() === 0
    && mobile.getLocation().getX() >= b.x && mobile.getLocation().getX() < b.x + b.size
    && mobile.getLocation().getY() >= b.y && mobile.getLocation().getY() < b.y + b.size;
  const stands = object => c.MapObjects.get(object.getId(), object.getLocation(), null) === object;

  function clear() {
    for (const object of objects.values()) if (stands(object)) c.ObjectManager.deregister(object, true);
    objects.clear();
  }

  // A fresh visit must not put the player's dropped tool or existing death storage
  // behind a new obstacle. Query the owning systems; never move/refund their items.
  function retrieving(player) {
    if (api.getItemOnGroundManager().ownedBy(player.getUsername())
      .some(item => !item.getPrivateArea() && inCave(item.getPosition()))) return true;
    const query = { player, grave: null };
    api.emitCustomEvent("gravestones:state", query);
    return query.grave?.items?.length > 0 && inCave(query.grave.location);
  }

  // Only a fresh rope entry into an otherwise empty cave may install obstacles.
  // A saved interior position never becomes evidence of an earned quest flag.
  function enter(player) {
    if (!active(player) || retrieving(player)) { visiting = true; clear(); return; }
    if (visiting) return;
    visiting = true;
    if (occupants(player)) return;
    const mobiles = [...c.World.getPlayers(), ...c.World.getNpcs()];
    if (BOULDERS.some(b => mobiles.some(m => onFootprint(m, b)))) return;
    for (const b of BOULDERS) {
      const object = new c.GameObject(b.id, new c.Location(b.x, b.y, 0), 10, 0, null);
      c.ObjectManager.register(object, true);
      objects.set(b.id, object);
    }
  }

  function arrive(player) {
    visiting = true;
    if (!active(player)) clear();
  }

  function login(player) {
    if (!inside(player)) return;
    visiting = true;
    clear(); // Never trap an interior/legacy save, with or without tools.
  }

  function leave(player) {
    if (occupants(player)) return;
    clear();
    visiting = false;
  }

  function interact(event) {
    const { player, object } = event;
    const b = BOULDERS.find(b => b.id === (event.definition?.id ?? event.objectId));
    if (!b) return;
    event.handled = true;
    if (!inside(player) || !active(player) || player.isDyingReturn() || player.getHitpoints() <= 0
      || !object || objects.get(b.id) !== object || !stands(object) || String(event.option).toLowerCase() !== b.option.toLowerCase()) return;
    const at = player.getLocation();
    const dx = Math.max(b.x - at.getX(), at.getX() - (b.x + b.size - 1), 0);
    const dy = Math.max(b.y - at.getY(), at.getY() - (b.y + b.size - 1), 0);
    if (Math.max(dx, dy) > 1 || onFootprint(player, b)) return;
    const mining = b.option === "Mine";
    const skill = mining ? c.Skill.MINING : c.Skill.STRENGTH;
    const level = mining ? 10 : 16;
    if (player.getSkillManager().getMaxLevel(skill) < level) {
      player.sendMessage(`You need a ${mining ? "Mining" : "Strength"} level of ${level} to ${b.option.toLowerCase()} this boulder.`);
      return;
    }
    if (mining) {
      const request = { player, pickaxe: null };
      api.emitCustomEvent("mining:best-pickaxe", request);
      if (!request.pickaxe) { player.sendMessage("You need a pickaxe to mine this boulder."); return; }
    }
    c.ObjectManager.deregister(object, true);
    objects.delete(b.id);
  }

  return { enter, arrive, login, leave, interact };
}

module.exports = { createCaveBoulders };
