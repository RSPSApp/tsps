"use strict";

const { groundItemsSeen } = require("../../player-sdk/client/mirror/ClientView.PlayerSdk");

// The agent MCP's admin view of any player: the server's own lists of NPCs, map objects, ground items and players around them, read
// on demand (nothing is cached). This is not the player SDK: a script never sees these lists (its reads are the client's scene,
// player-sdk/client/mirror/ClientWorld.PlayerSdk.js).

const tile = (location) => ({ x: location.getX(), y: location.getY(), z: location.getZ() });

/** An NPC's five menu options as this player's client shows them; null in a slot that is empty or switched off (NPC.setEnabledOps). */
const npcOptions = (p, npc) => (npc.getCurrentDefinition(p)?.getActions() ?? [])
  .map((action, slot) => (action && npc.isOptionEnabled?.(slot + 1) !== false ? action : null));

/** The scene around the player: `{ npcs, objects, groundItems, players }`. */
function scene(core, p, radius, { npcs: withNpcs = true, players: withPlayers = true } = {}) {
  const { World, MapObjects, ObjectDefinition, RegionManager, BoatManager } = core;
  const here = p.getLocation();
  const privateArea = p.getPrivateArea?.() ?? null;
  const isDeck = !!privateArea?.boat && privateArea.countsAsMainWorld?.() === true;
  const viewedArea = privateArea && !privateArea.countsAsMainWorld() ? privateArea : null;
  const deckArea = isDeck ? privateArea : null;
  const root = isDeck ? BoatManager.rootLocation(p) : here;
  const near = (loc, center) => loc.getZ() === center.getZ()
    && Math.abs(loc.getX() - center.getX()) <= radius && Math.abs(loc.getY() - center.getY()) <= radius;

  const sceneObjects = new Map();
  // Scene identity is tile + loc type: a personal/owner overlay replaces the base cache loc.
  const keyOf = (object) => {
    const at = object.getLocation();
    return `${at.getX()},${at.getY()},${at.getZ()},${object.getType()}`;
  };
  const loadRegions = (center) => {
    const minX = center.getX() - radius;
    const maxX = center.getX() + radius;
    const minY = center.getY() - radius;
    const maxY = center.getY() + radius;
    for (let regionX = Math.floor(minX / 64); regionX <= Math.floor(maxX / 64); regionX++) {
      const firstX = Math.max(minX, regionX * 64);
      for (let regionY = Math.floor(minY / 64); regionY <= Math.floor(maxY / 64); regionY++) {
        const firstY = Math.max(minY, regionY * 64);
        RegionManager?.loadMapFiles?.(firstX, firstY, false);
      }
    }
  };
  const addWorldObjects = (center) => {
    loadRegions(center);
    for (let x = center.getX() - radius; x <= center.getX() + radius; x++) {
      for (let y = center.getY() - radius; y <= center.getY() + radius; y++) {
        const objects = MapObjects.mapObjects.get(MapObjects.getHash(x, y, center.getZ()));
        for (const object of objects ?? []) {
          const at = object.getLocation();
          if (at.getX() === x && at.getY() === y && at.getZ() === center.getZ()) sceneObjects.set(keyOf(object), object);
        }
        if (viewedArea) {
          const at = new core.Location(x, y, center.getZ());
          for (const object of viewedArea.getTemplateObjects?.(at) ?? []) {
            const location = object.getLocation();
            if (location.getX() === x && location.getY() === y && location.getZ() === center.getZ()) {
              sceneObjects.set(keyOf(object), object);
            }
          }
        }
      }
    }
    for (const object of MapObjects.ownerObjectsInScene?.(
      p, center.getX() - radius, center.getY() - radius, radius * 2 + 1,
    ) ?? []) {
      if (near(object.getLocation(), center)) sceneObjects.set(keyOf(object), object);
    }
  };

  // A boat deck has two coordinate spaces: main-world locs/NPCs around the root tile, and
  // deck locs/NPCs around the player's local deck tile. Ordinary worlds and templated
  // instances keep their single here/viewedArea space.
  addWorldObjects(root);
  const deckObjects = deckArea?.getObjects?.() ?? [];
  const deckObjectSet = deckArea ? new Set(deckObjects) : null;
  const viewedObjectSet = viewedArea ? new Set(viewedArea.getObjects?.() ?? []) : null;
  if (isDeck) {
    for (const object of deckObjects) {
      if (near(object.getLocation(), here)) sceneObjects.set(keyOf(object), object);
    }
  } else {
    for (const object of viewedObjectSet ?? []) {
      if (near(object.getLocation(), here)) sceneObjects.set(keyOf(object), object);
    }
  }
  for (const removed of World.getRemovedObjects()) {
    const area = removed.getPrivateArea();
    if ((area === viewedArea || area === deckArea) && sceneObjects.get(keyOf(removed))?.getId() === removed.getId()) {
      sceneObjects.delete(keyOf(removed));
    }
  }
  // Map locs hidden from this player alone: their client has had a removal for each.
  for (const hidden of core.ObjectManager?.hiddenMapObjectsFor(p) ?? []) {
    const listed = sceneObjects.get(keyOf(hidden));
    if (listed && !listed.getOwner?.() && listed.getId() === hidden.getId()) sceneObjects.delete(keyOf(hidden));
  }
  const objects = [];
  for (const object of sceneObjects.values()) {
    if (object.getId() < 0) continue;
    const definition = ObjectDefinition.forPlayer(object.getId(), require("../../player-sdk/client/navigation/Doors.PlayerSdk").clientVars(p, core.World, core.CacheDefinitions));
    const options = definition?.getInteractions()?.filter(Boolean);
    const at = object.getLocation();
    const name = definition?.getName?.();
    const isDeckObject = deckObjectSet?.has(object) ?? false;
    const isViewedAreaObject = viewedObjectSet?.has(object) ?? false;
    if (options?.length || isDeckObject || isViewedAreaObject || (name && name !== "null")) {
      const spawnedBy = object.getSpawnedBy?.();
      objects.push({
        id: object.getId(), displayId: definition?.id ?? object.getId(), name, options: options ?? [],
        type: object.getType(), orientation: object.getFace(), x: at.getX(), y: at.getY(), z: at.getZ(), ...(spawnedBy ? { spawnedBy } : {}),
      });
    }
  }

  const npcsByIndex = new Map();
  const addNpcs = (center, area) => {
    for (const npc of World.getNpcsNear(center, radius, area)) {
      if (npc.isOwnerOnly?.() && npc.getOwner?.() !== p) continue;
      npcsByIndex.set(npc.getIndex(), npc);
    }
  };
  if (withNpcs) {
    addNpcs(root, isDeck ? null : viewedArea);
    if (isDeck) addNpcs(here, deckArea);
  }
  const npcs = [];
  for (const npc of withNpcs ? npcsByIndex.values() : []) {
    const definition = npc.getCurrentDefinition(p);
    const faced = npc.getInteractingMobile?.();
    npcs.push({
      index: npc.getIndex(), id: npc.getContentId?.(p) ?? definition?.getId?.() ?? npc.getId(), name: definition?.getName(),
      hitpoints: npc.getHitpoints(), maxHitpoints: npc.getMaxHitpoints(), headIcon: npc.getHeadIcon?.() ?? -1,
      combatLevel: definition?.getCombatLevel?.() ?? 0, interactingIndex: faced?.getIndex?.() ?? -1,
      // Players and NPCs are numbered apart, so the index alone does not say which it is.
      interactingPlayer: faced?.isPlayer?.() === true,
      animation: npc.getAnimation?.()?.getId?.() ?? null, chat: npc.forcedChat ?? null,
      options: npcOptions(p, npc).filter(Boolean), ...tile(npc.getLocation()),
      spawnedBy: npc.getSpawnLineage?.()?.owner ?? null,
    });
  }

  // What the client was sent (the ground-item frames, decoded into the mirror), not the server's list.
  const groundByKey = new Map();
  for (const stack of groundItemsSeen(p, World)) {
    const at = { getX: () => stack.x, getY: () => stack.y, getZ: () => stack.level };
    if (!near(at, root) && !(isDeck && near(at, here))) continue;
    groundByKey.set(`${stack.itemId}@${stack.x},${stack.y},${stack.level}`, {
      id: stack.itemId, name: core.ItemDefinition.forId(stack.itemId)?.getName?.(),
      amount: stack.quantity, ...tile(at),
    });
  }

  return { npcs, objects, groundItems: Array.from(groundByKey.values()), players: withPlayers ? players(core, p, radius) : [] };
}

/** Other players this player's client draws: same plane and private area, within `radius`. */
function players(core, p, radius) {
  const { World } = core;
  const here = p.getLocation();
  const area = p.getPrivateArea?.() ?? null;
  const out = [];
  for (const other of World.getPlayers()) {
    if (!other || other === p || !other.isRegistered?.()) continue;
    if ((other.getPrivateArea?.() ?? null) !== area) continue;
    const at = other.getLocation();
    if (at.getZ() !== here.getZ()) continue;
    if (Math.max(Math.abs(at.getX() - here.getX()), Math.abs(at.getY() - here.getY())) > radius) continue;
    const appearance = other.getAppearance?.();
    const combat = other.getCombat?.();
    out.push({
      index: other.getIndex(), name: other.getDisplayName?.() ?? other.getUsername(), username: other.getUsername(),
      combatLevel: other.getSkillManager?.().getCombatLevel?.() ?? 0, ...tile(at),
      // What the client draws: worn gear, skull and overhead prayer, the animation playing.
      equipment: other.getAppearanceEquipmentIds?.() ?? [],
      skull: other.getHeadSkullIcon?.() ?? -1, overheadPrayer: appearance?.getHeadHint?.() ?? -1,
      animation: other.getAnimation?.()?.getId?.() ?? null,
      interactingIndex: other.getInteractingMobile?.()?.getIndex?.() ?? -1,
      inCombat: !!(combat?.getTarget?.() || combat?.getAttacker?.()),
      // A health bar is drawn only over someone in combat.
      ...(combat?.getTarget?.() || combat?.getAttacker?.() ? {
        healthPercent: Math.round(100 * other.getHitpoints() / Math.max(1, other.getSkillManager().getMaxLevel(core.Skill.HITPOINTS))),
      } : {}),
    });
  }
  return out;
}

module.exports = { scene, players, tile, npcOptions };
