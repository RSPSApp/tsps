const { z } = require("zod");

// Shared helpers for the AgentMcp tool files: finding and driving players, waiting for them to
// finish, and resolving things by name.

const MAX_MESSAGES = 100;
const MAX_WAIT_TICKS = 50;
// Idle this many ticks in a row (no activity, same tile) before a wait counts as finished.
const STILL_TICKS = 2;
// Shop clicks move fixed amounts (1/5/10/50), so larger amounts are sent as several clicks.
const MAX_CLICKS = 50;
// Skilling plugins replay their animation every 4-5 ticks, so one this recent means still at it.
const ANIMATION_TICKS = 5;
const tracked = new WeakMap();
const npcAnimations = new WeakMap();

function lastNpcAnimation(npc, World) {
  let animation = npcAnimations.get(npc);
  if (!animation) {
    animation = { id: npc.getAnimation?.()?.getId?.() ?? null, tick: World.getProcessCycle(), chat: npc.forcedChat ?? null, chatTick: World.getProcessCycle() };
    npcAnimations.set(npc, animation);
    const perform = npc.performAnimation?.bind(npc);
    if (perform) npc.performAnimation = (next) => {
      animation.id = next?.getId?.() ?? null;
      animation.tick = World.getProcessCycle();
      return perform(next);
    };
    const chat = npc.forceChat?.bind(npc);
    if (chat) npc.forceChat = (text) => {
      animation.chat = text;
      animation.chatTick = World.getProcessCycle();
      return chat(text);
    };
  }
  return animation;
}

// Records game messages, animation timing and what the client was told (varbits, varps,
// interfaces, interaction modes) for players an agent has touched; the client still receives everything.
function track(player, World) {
  let state = tracked.get(player);
  if (state) return state;
  state = { messages: [], animatedAt: -Infinity, client: emptyClientLog() };
  tracked.set(player, state);
  const sender = player.getPacketSender();
  const send = sender.sendMessage.bind(sender);
  sender.sendMessage = (message) => {
    state.messages.push(String(message));
    if (state.messages.length > MAX_MESSAGES) state.messages.shift();
    return send(message);
  };
  // Messages on another chat channel (spam, an NPC's line) are game messages too.
  const sendTyped = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (chatType, message, from) => {
    state.messages.push(String(message));
    if (state.messages.length > MAX_MESSAGES) state.messages.shift();
    return sendTyped(chatType, message, from);
  };
  recordClient(sender, state);
  const animate = player.performAnimation?.bind(player);
  if (animate) {
    player.performAnimation = (animation) => {
      if (animation) state.animatedAt = World.getProcessCycle?.() ?? 0;
      return animate(animation);
    };
  }
  return state;
}

const emptyClientLog = () => ({ varbits: {}, varps: {}, interfaces: [], graphics: [], interactionModes: [] });

// Wraps the PacketSender calls a test asserts on. Varbits and varps keep their latest value;
// interface and interaction mode events keep their order.
function recordClient(sender, state) {
  // Only sendSubInterface delegates immediately to mount; sendInterface first emits player callbacks.
  const legacyMountCalls = [];
  const wrap = (name, record, legacyMount = false) => {
    const original = sender[name]?.bind(sender);
    if (!original) return;
    sender[name] = (...args) => {
      if (legacyMount) legacyMountCalls.push({ pending: true });
      try {
        record(...args);
        while (state.client.interfaces.length > MAX_MESSAGES) state.client.interfaces.shift();
        if (state.client.interactionModes.length > MAX_MESSAGES) state.client.interactionModes.shift();
        return original(...args);
      } finally {
        if (legacyMount) legacyMountCalls.pop();
      }
    };
  };
  wrap("sendGraphic", (graphic, at) => {
    // PacketSender.sendGraphic reads `graphic.id`, so plain `{ id, delay, height }` objects are valid.
    state.client.graphics.push({ id: graphic.getId?.() ?? graphic.id, x: at.getX(), y: at.getY(), z: at.getZ() });
    if (state.client.graphics.length > MAX_MESSAGES) state.client.graphics.shift();
  });
  wrap("sendVarbit", (id, value) => { state.client.varbits[id] = value; });
  wrap("sendConfig", (id, value) => { state.client.varps[id] = value; });
  wrap("sendInterface", (id) => state.client.interfaces.push(`open ${id}`));
  wrap("sendSubInterface", () => {}, true);
  wrap("mountSubInterface", (target, group, type = 1) => {
    const legacy = legacyMountCalls.at(-1);
    if (legacy?.pending) legacy.pending = false;
    else if (target === ((161 << 16) | 16) && type === 0) state.client.interfaces.push(`open ${group}`);
    state.client.interfaces.push(`open ${group} on ${target >>> 16}:${target & 0xffff}`);
  });
  wrap("closeSubInterface", (target) => state.client.interfaces.push(`close ${target >>> 16}:${target & 0xffff}`));
  wrap("sendInterfaceRemoval", () => state.client.interfaces.push("close main"));
  wrap("sendInterfaceDisplayState", (uid, hide) => state.client.interfaces.push(`${hide ? "hide" : "show"} ${uid >>> 16}:${uid & 0xffff}`));
  wrap("sendInteractionMode", (world, tile, entity) => state.client.interactionModes.push(`set ${world} tile=${tile} entity=${entity}`));
  wrap("sendResetInteractionMode", (world) => state.client.interactionModes.push(`reset ${world}`));
  // The flashing hint arrow (an Agility arena's marked pillar), and its removal.
  wrap("sendPositionalHint", (at) => { if (at?.getX) state.client.hint = { x: at.getX(), y: at.getY() }; });
  wrap("clearHintArrow", () => { state.client.hint = { cleared: true }; });
}

const tile = (location) => ({ x: location.getX(), y: location.getY(), z: location.getZ() });

function createContext(core, server) {
  const {
    World, MapObjects, ObjectDefinition, ItemDefinition, GameConstants, TaskManager, MultiChatboxPrompt,
    RegionManager, BoatManager,
  } = core;

  const find = (username) => {
    const player = World.getPlayerByName(username);
    if (!player) throw new Error(`${username} is not online`);
    track(player, World);
    return player;
  };
  const sendAll = (player, messages) => {
    if (!core.dispatchClientMessages(player, messages)) {
      throw new Error(`${player.getUsername()} has no client connection (bots cannot be driven)`);
    }
  };
  const send = (player, message) => {
    sendAll(player, [message]);
    return { sent: message };
  };
  const items = (container) => container.getItems()
    .map((item, slot) => item && item.getId() >= 0 && item.getAmount() > 0
      ? { slot, id: item.getId(), name: ItemDefinition.forId(item.getId()).getName(), amount: item.getAmount() }
      : null)
    .filter(Boolean);

  // Waits for `ticks` game ticks, counted by the world, not the clock: the server acts on input
  // at the start of the player's next turn, so what was sent before has then happened.
  const sleepTicks = (ticks) => new Promise((resolve) => {
    const target = World.getProcessCycle() + ticks;
    const pollMs = Math.max(1, Math.floor(GameConstants.GAME_ENGINE_PROCESSING_CYCLE_RATE / 12));
    const poll = () => (World.getProcessCycle() >= target ? resolve() : setTimeout(poll, pollMs));
    setTimeout(poll, pollMs);
  });
  // What the player is in the middle of; empty means idle.
  const activity = (p) => {
    const busy = [];
    if (p.getMovementQueue?.()?.hasPendingWork()) busy.push("moving");
    if (TaskManager?.hasActiveTask(p.getIndex(), "MovementTask")) busy.push("walking to interact");
    if (p.getCombat?.()?.hasPendingWork()) busy.push("combat");
    const now = World.getProcessCycle?.();
    if (now !== undefined && now - track(p, World).animatedAt <= ANIMATION_TICKS) busy.push("animating");
    return busy;
  };
  // An open dialogue or interface needs the agent's input before anything else happens.
  const waitingOn = (p) => p.getDialogueManager?.()?.isActive() || MultiChatboxPrompt?.getPending(p)
    ? "dialogue" : p.getInterfaceId?.() > 0 ? "interface" : null;
  // Game messages since the last call; each message is returned once.
  const takeMessages = (p) => track(p, World).messages.splice(0);
  // What the client was told since the last call, leaving out empty parts.
  const takeClient = (p) => {
    const state = track(p, World);
    const log = state.client;
    state.client = emptyClientLog();
    return Object.fromEntries(Object.entries(log).filter(([, value]) => Object.keys(value).length > 0));
  };
  const area = (p) => {
    const current = p.getArea?.();
    return current ? { name: current.getName(), plugin: current.pluginName ?? null, private: !!p.getPrivateArea?.() } : null;
  };
  const movementBlocked = (p) => p.getMovementQueue?.()?.isMovementBlocked?.() === true;
  const status = (p) => ({
    ...tile(p.getLocation()), hitpoints: p.getHitpoints(), movementBlocked: movementBlocked(p),
    busy: activity(p), open: waitingOn(p),
    area: area(p), messages: takeMessages(p), client: takeClient(p),
  });
  // Polls each tick until the player reaches `target`, opens a dialogue/interface, or has been
  // idle (no activity, same tile) for STILL_TICKS; gives up after maxTicks.
  const settle = async (username, maxTicks, target) => {
    let last = tile(find(username).getLocation());
    let idle = 0;
    for (let ticks = 1; ticks <= maxTicks; ticks++) {
      await sleepTicks(1);
      const p = find(username);
      const here = tile(p.getLocation());
      if (target && here.x === target.x && here.y === target.y) return { result: "arrived", ticks, ...status(p) };
      const open = waitingOn(p);
      if (open) return { result: open, ticks, ...status(p) };
      const moved = here.x !== last.x || here.y !== last.y || here.z !== last.z;
      idle = moved || activity(p).length ? 0 : idle + 1;
      last = here;
      if (idle >= STILL_TICKS) return { result: target ? "stuck" : "idle", ticks, ...status(p) };
    }
    return { result: "timeout", ticks: maxTicks, ...status(find(username)) };
  };
  const npcClick = (p, npc, option) => {
    const actions = npc.getCurrentDefinition(p)?.getActions() ?? [];
    const clickType = actions.findIndex((action) => action?.toLowerCase() === option.toLowerCase()) + 1;
    if (!clickType) throw new Error(`NPC has no "${option}" option; options: ${actions.filter(Boolean).join(", ")}`);
    return { type: "npc_option", index: npc.getIndex(), clickType };
  };
  // Everything with a menu within `radius` tiles of the player.
  const nearby = (p, radius) => {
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
    const keyOf = object => {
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
            const tile = new core.Location(x, y, center.getZ());
            for (const object of viewedArea.getTemplateObjects?.(tile) ?? []) {
              const at = object.getLocation();
              if (at.getX() === x && at.getY() === y && at.getZ() === center.getZ()) sceneObjects.set(keyOf(object), object);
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
    const objects = [];
    for (const object of sceneObjects.values()) {
      if (object.getId() < 0) continue;
      const definition = ObjectDefinition.forPlayer(object.getId(), p);
      const options = definition?.getInteractions()?.filter(Boolean);
      const at = object.getLocation();
      const name = definition?.getName?.();
      const isDeckObject = deckObjectSet?.has(object) ?? false;
      const isViewedAreaObject = viewedObjectSet?.has(object) ?? false;
      if (options?.length || isDeckObject || isViewedAreaObject || (name && name !== "null")) {
        const spawnedBy = object.getSpawnedBy?.();
        objects.push({ id: object.getId(), displayId: definition?.id ?? object.getId(), name, options: options ?? [], type: object.getType(), orientation: object.getFace(), x: at.getX(), y: at.getY(), z: at.getZ(), ...(spawnedBy ? { spawnedBy } : {}) });
      }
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
      const animation = lastNpcAnimation(npc, World);
      npcs.push({
        index: npc.getIndex(), id: npc.getContentId?.(p) ?? definition?.getId?.() ?? npc.getId(), name: definition?.getName(),
        hitpoints: npc.getHitpoints(), maxHitpoints: npc.getMaxHitpoints(), headIcon: npc.getHeadIcon?.() ?? -1,
        combatLevel: definition?.getCombatLevel?.() ?? 0, interactingIndex: npc.getInteractingMobile?.()?.getIndex?.() ?? -1,
        animation: animation.id, animationTick: animation.tick,
        chat: animation.chat, chatTick: animation.chatTick,
        options: (definition?.getActions() ?? []).filter(Boolean), ...tile(npc.getLocation()),
        spawnedBy: npc.getSpawnLineage?.()?.owner ?? null,
      });
    }

    const groundByKey = new Map();
    for (const item of World.getItems()) {
      const at = item.getPosition();
      if (!near(at, root) && !(isDeck && near(at, here))) continue;
      groundByKey.set(`${item.getItem().getId()}@${at.getX()},${at.getY()},${at.getZ()}`, {
        id: item.getItem().getId(), name: item.getItem().getDefinition().getName(),
        amount: item.getItem().getAmount(), ...tile(at),
      });
    }

    return { npcs, objects, groundItems: Array.from(groundByKey.values()) };
  };
  // Nearest NPC/object/ground item called `target` (that has `option`, when given). Errors name
  // what is nearby so the agent can correct itself.
  const nearest = (p, target, option, radius) => {
    const here = p.getLocation();
    const { npcs, objects, groundItems } = nearby(p, radius);
    const named = (thing) => thing.name?.toLowerCase() === target.toLowerCase();
    const hasOption = (thing) => !option || thing.options.some((o) => o.toLowerCase() === option.toLowerCase());
    // Ground items carry no option list, so any option is allowed on them.
    const candidates = [
      ...npcs.filter(named).filter(hasOption).map((thing) => ({ kind: "npc", thing })),
      ...objects.filter(named).filter(hasOption).map((thing) => ({ kind: "object", thing })),
      ...groundItems.filter(named).map((thing) => ({ kind: "ground item", thing })),
    ];
    const distance = ({ thing }) => Math.max(Math.abs(thing.x - here.getX()), Math.abs(thing.y - here.getY()));
    const pick = candidates.sort((a, b) => distance(a) - distance(b))[0];
    if (pick) return pick;
    const matches = [...npcs, ...objects].filter(named);
    if (matches.length) {
      const options = [...new Set(matches.flatMap((thing) => thing.options))];
      throw new Error(`No nearby "${target}" has a "${option}" option; options: ${options.join(", ")}`);
    }
    const names = [...new Set([...npcs, ...objects, ...groundItems].map((thing) => thing.name).filter(Boolean))];
    throw new Error(`Nothing named "${target}" within ${radius} tiles; nearby: ${names.join(", ")}`);
  };
  const inventorySlot = (p, name, exceptSlot) => {
    const inventory = items(p.getInventory());
    const entry = inventory.find((e) => e.slot !== exceptSlot && e.name?.toLowerCase() === name.toLowerCase());
    if (!entry) throw new Error(`No "${name}" in inventory; have: ${inventory.map((e) => e.name).join(", ") || "nothing"}`);
    return entry.slot;
  };
  const carried = (p, itemId) =>
    items(p.getInventory()).filter((e) => e.id === itemId).reduce((sum, e) => sum + e.amount, 0);
  const byName = (list, name, where) => {
    const entry = list.find((e) => e.name?.toLowerCase() === name.toLowerCase());
    if (!entry) throw new Error(`No "${name}" in ${where}; it has: ${list.map((e) => e.name).join(", ") || "nothing"}`);
    return entry;
  };
  // Splits `amount` into the fixed click sizes an interface offers, largest first.
  const clicks = (amount, sizes) => {
    const out = [];
    for (const size of sizes) while (amount >= size) { out.push(size); amount -= size; }
    if (out.length > MAX_CLICKS) throw new Error(`That needs ${out.length} clicks; use a smaller amount or "all"`);
    return out;
  };
  // Sends one packet per step. `oneByOne` spaces them a tick apart and re-resolves each, for
  // non-stackable items where a click empties the slot the next one would use.
  const clickEach = async (username, steps, message, oneByOne) => {
    if (!oneByOne) {
      const p = find(username);
      sendAll(p, steps.map((step) => message(p, step)).filter(Boolean));
      await sleepTicks(1);
      return status(find(username));
    }
    for (const step of steps) {
      const p = find(username);
      const packet = message(p, step);
      if (!packet) break;
      send(p, packet);
      await sleepTicks(1);
    }
    return status(find(username));
  };

  const tool = (name, description, inputSchema, handler, formatResult) =>
    server.registerTool(name, { description, inputSchema }, async (args) => {
      try {
        const result = await handler(args);
        return formatResult?.(result, args) ?? { content: [{ type: "text", text: JSON.stringify(result) }] };
      } catch (error) {
        return { content: [{ type: "text", text: String(error?.message ?? error) }], isError: true };
      }
    });

  return {
    core, z, tool, MAX_WAIT_TICKS,
    player: z.string().describe("Username of an online player"),
    amountSchema: z.union([z.number().int().min(1), z.literal("all")]).default(1),
    find, send, items, tile, sleepTicks, takeMessages, takeClient, area, status, movementBlocked, settle, npcClick, nearby, nearest,
    activity, waitingOn,
    inventorySlot, carried, byName, clicks, clickEach,
  };
}

module.exports = { createContext };
