/**
 * A quest's item keeper is a multinpc or multiloc that only shows during its part of the quest (docs/gravestones.md,
 * "Quest item retrieval services"). While a player has items there and can't see the keeper, because the quest is
 * finished, was reset or moved on, they see their own copy of it on the same tile, so the items can always be collected.
 */
const VIEW = 32;

/**
 * @param {object} api the plugin api
 * @param {object} keeper
 * @param {{ held: (player) => object | null }} keeper.service
 * @param {"npc" | "object"} keeper.kind
 * @param {number} keeper.parent the map's multi id
 * @param {number} keeper.form the visible form that hands items over
 * @param {{ x: number, y: number, z: number }} keeper.tile
 */
function keepReachable(api, { service, kind, parent, form, tile }) {
  const { CacheDefinitions, GameObject, Location, MapObjects, ObjectDefinition, ObjectManager } = api.core;
  const copies = new Map();
  const at = () => new Location(tile.x, tile.y, tile.z);

  function sees(player) {
    const shown = kind === "npc" ? CacheDefinitions.resolveNpc(parent, player.getPacketSender()) : ObjectDefinition.forPlayer(parent, player);
    return (shown?.id ?? shown?.getId?.()) === form;
  }

  function add(player) {
    if (kind === "npc") return api.spawnNpc({ id: form, ...tile, wanderRadius: 0, owner: player, ownerOnly: true });
    const base = MapObjects.get(parent, at(), null);
    const object = new GameObject(form, at(), base?.getType() ?? 10, base?.getFace() ?? 0, null).setOwner(player);
    ObjectManager.register(object, true);
    return object;
  }

  function remove(player, online = true) {
    const copy = copies.get(player);
    if (!copy) return;
    copies.delete(player);
    if (kind === "npc") {
      api.removeNpc(copy);
      return;
    }
    ObjectManager.deregister(copy, true);
    // The copy replaced the map's own loc on the client.
    const base = MapObjects.get(parent, at(), null);
    if (online && base) player.getPacketSender().sendObject(base);
  }

  function sync({ player }) {
    const near = service.held(player) && !player.getPrivateArea?.() && player.getLocation().isWithinDistance(at(), VIEW);
    if (!near || sees(player)) remove(player);
    else if (!copies.has(player)) {
      const copy = add(player);
      if (copy) copies.set(player, copy);
    }
  }

  api.onPlayerProcess(sync);
  api.onPlayerLogout(({ player }) => remove(player, false));
}

module.exports = { keepReachable };
