"use strict";

// What a client draws around the player: NPCs, players, map objects and ground items within `radius` tiles on the player's plane.
// NPCs and players are the client scene (ClientScene); objects and ground stacks are the server's lists projected to the fields the
// client's packets carry (headless bots are never sent those packets), and names, options and levels come from the cache.

const { clientScene, healthRatio } = require("./ClientScene.PlayerSdk");

const tile = (location) => ({ x: location.getX(), y: location.getY(), z: location.getZ() });

function clientWorld(core, p, radius) {
  const { World, NpcDefinition } = core;
  const scene = clientScene(core, p);
  const here = scene.self;
  const near = (at) => at.z === here.z && Math.abs(at.x - here.x) <= radius && Math.abs(at.y - here.y) <= radius;

  const npcs = scene.npcs.filter(near).map((entry) => {
    const definition = NpcDefinition.forId(entry.typeId);
    const max = definition?.getHitpoints?.() || entry.maxHp || 1;
    const bar = entry.bar;
    return {
      index: entry.index, id: entry.typeId, name: definition?.getName?.(),
      // The client knows a full bar until it is hit; a bar shows a fraction of the cache's maximum.
      hitpoints: bar ? Math.round(healthRatio(entry) * max) : max, maxHitpoints: max, headIcon: entry.headIcon ?? -1,
      combatLevel: definition?.getCombatLevel?.() ?? 0, interactingIndex: entry.faces?.getIndex?.() ?? -1,
      animation: lastAnimation(entry.actor, World).id, animationTick: lastAnimation(entry.actor, World).tick,
      chat: lastAnimation(entry.actor, World).chat, chatTick: lastAnimation(entry.actor, World).chatTick,
      options: (definition?.getActions() ?? []).filter(Boolean), x: entry.x, y: entry.y, z: entry.z,
    };
  });

  // Map objects and ground stacks: headless bots are never sent the per-player world packets (loc changes, ground items), so these two
  // lists are the server's own, projected to the fields the client's packets carry (LOC_ADD_CHANGE: id, tile, shape, rotation; GROUND_ITEMS:
  // item, amount, tile) plus the cache's name and options. Same rule as ClientScene's NPC and player lists.
  const lists = require("./WorldLists.PlayerSdk").scene(core, p, radius, { npcs: false, players: false });
  const objects = lists.objects.map(({ spawnedBy, ...object }) => object);
  const groundItems = lists.groundItems;

  // Other players in view: what the client draws (worn gear, skull, overhead prayer, who they face, a health bar while fighting).
  const players = scene.players.filter((entry) => entry !== here && near(entry)).map((entry) => ({
    index: entry.index, name: entry.name, username: entry.name, combatLevel: entry.combat, x: entry.x, y: entry.y, z: entry.z,
    equipment: entry.worn, skull: entry.skull, overheadPrayer: entry.prayerIcon, animation: null,
    interactingIndex: entry.faces?.getIndex?.() ?? -1, inCombat: !!entry.bar,
    ...(entry.bar ? { healthPercent: Math.round(100 * healthRatio(entry)) } : {}),
  }));
  return { npcs, objects, groundItems, players, here: { x: here.x, y: here.y, z: here.z } };
}

function lastAnimation(actor, World) {
  return require("./ClientView.PlayerSdk").lastNpcAnimation(actor, World);
}

module.exports = { clientWorld, tile };
