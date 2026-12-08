// What a travelling player can see and click, and whether they are in the middle of something.
// The defaults a trip runs on; a caller with its own view of the player (the agent MCP tracks
// animations and game messages) passes its own in the request's `host`.

const tile = (location) => ({ x: location.getX(), y: location.getY(), z: location.getZ() });

function createScene(core) {
  const { World, MapObjects, ObjectDefinition, ItemDefinition, TaskManager, MultiChatboxPrompt, RegionManager, BoatManager, Location } = core;

  const items = (container) => container.getItems()
    .map((item, slot) => item && item.getId() >= 0 && item.getAmount() > 0
      ? { slot, id: item.getId(), name: ItemDefinition.forId(item.getId()).getName(), amount: item.getAmount() }
      : null)
    .filter(Boolean);

  // What the player is in the middle of; empty means idle.
  const activity = (p) => {
    const busy = [];
    if (p.getMovementQueue?.()?.hasPendingWork()) busy.push("moving");
    if (TaskManager?.hasActiveTask(p.getIndex(), "MovementTask")) busy.push("walking to interact");
    if (p.getCombat?.()?.hasPendingWork()) busy.push("combat");
    return busy;
  };

  // An open dialogue or interface needs answering before anything else happens.
  const waitingOn = (p) => p.getDialogueManager?.()?.isActive() || MultiChatboxPrompt?.getPending(p)
    ? "dialogue" : p.getInterfaceId?.() > 0 ? "interface" : null;

  const movementBlocked = (p) => p.getMovementQueue?.()?.isMovementBlocked?.() === true;

  const npcClick = (p, npc, option) => {
    const actions = npc.getCurrentDefinition(p)?.getActions() ?? [];
    const clickType = actions.findIndex((action) => action?.toLowerCase() === option.toLowerCase()) + 1;
    if (!clickType) throw new Error(`NPC has no "${option}" option; options: ${actions.filter(Boolean).join(", ")}`);
    return { type: "npc_option", index: npc.getIndex(), clickType };
  };

  // Every loc and NPC with a menu within `radius` tiles of the player.
  const nearby = (p, radius) => {
    const here = p.getLocation();
    const privateArea = p.getPrivateArea?.() ?? null;
    const isDeck = !!privateArea?.boat && privateArea.countsAsMainWorld?.() === true;
    const viewedArea = privateArea && !privateArea.countsAsMainWorld() ? privateArea : null;
    const deckArea = isDeck ? privateArea : null;
    const root = isDeck ? BoatManager.rootLocation(p) : here;
    const near = (loc, center) => loc.getZ() === center.getZ()
      && Math.abs(loc.getX() - center.getX()) <= radius && Math.abs(loc.getY() - center.getY()) <= radius;

    // Scene identity is tile + loc type: a personal/owner overlay replaces the base cache loc.
    const sceneObjects = new Map();
    const keyOf = (object) => {
      const at = object.getLocation();
      return `${at.getX()},${at.getY()},${at.getZ()},${object.getType()}`;
    };
    const minX = root.getX() - radius, maxX = root.getX() + radius;
    const minY = root.getY() - radius, maxY = root.getY() + radius;
    for (let regionX = minX >> 6; regionX <= maxX >> 6; regionX++) {
      for (let regionY = minY >> 6; regionY <= maxY >> 6; regionY++) {
        RegionManager?.loadMapFiles?.(Math.max(minX, regionX * 64), Math.max(minY, regionY * 64), false);
      }
    }
    for (let x = minX; x <= maxX; x++) {
      for (let y = minY; y <= maxY; y++) {
        for (const object of MapObjects.mapObjects.get(MapObjects.getHash(x, y, root.getZ())) ?? []) {
          const at = object.getLocation();
          if (at.getX() === x && at.getY() === y && at.getZ() === root.getZ()) sceneObjects.set(keyOf(object), object);
        }
        if (!viewedArea) continue;
        for (const object of viewedArea.getTemplateObjects?.(new Location(x, y, root.getZ())) ?? []) {
          const at = object.getLocation();
          if (at.getX() === x && at.getY() === y && at.getZ() === root.getZ()) sceneObjects.set(keyOf(object), object);
        }
      }
    }
    for (const object of MapObjects.ownerObjectsInScene?.(p, minX, minY, radius * 2 + 1) ?? []) {
      if (near(object.getLocation(), root)) sceneObjects.set(keyOf(object), object);
    }
    for (const object of (isDeck ? deckArea : viewedArea)?.getObjects?.() ?? []) {
      if (near(object.getLocation(), here)) sceneObjects.set(keyOf(object), object);
    }
    for (const removed of World.getRemovedObjects()) {
      const area = removed.getPrivateArea();
      if ((area === viewedArea || area === deckArea) && sceneObjects.get(keyOf(removed))?.getId() === removed.getId()) {
        sceneObjects.delete(keyOf(removed));
      }
    }
    const objects = [];
    for (const object of sceneObjects.values()) {
      if (object.getId() < 0) continue;
      const definition = ObjectDefinition.forPlayer(object.getId(), p);
      const options = definition?.getInteractions()?.filter(Boolean) ?? [];
      const name = definition?.getName?.();
      if (!options.length && !(name && name !== "null")) continue;
      objects.push({ id: object.getId(), displayId: definition?.id ?? object.getId(), name, options, type: object.getType(), ...tile(object.getLocation()) });
    }

    const npcsByIndex = new Map();
    const addNpcs = (center, area) => {
      for (const npc of World.getNpcsNear(center, radius, area)) {
        if (npc.isOwnerOnly?.() && npc.getOwner?.() !== p) continue;
        npcsByIndex.set(npc.getIndex(), npc);
      }
    };
    addNpcs(root, isDeck ? null : viewedArea);
    if (isDeck) addNpcs(here, deckArea);
    const npcs = [];
    for (const npc of npcsByIndex.values()) {
      const definition = npc.getCurrentDefinition(p);
      npcs.push({
        index: npc.getIndex(), id: npc.getContentId?.(p) ?? definition?.getId?.() ?? npc.getId(), name: definition?.getName(),
        options: (definition?.getActions() ?? []).filter(Boolean), ...tile(npc.getLocation()),
      });
    }
    return { npcs, objects };
  };

  return { tile, items, activity, waitingOn, movementBlocked, npcClick, nearby };
}

module.exports = { createScene, tile };
