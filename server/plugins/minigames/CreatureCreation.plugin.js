/** Creature Creation, the solo post-quest activity in the Tower of Life dungeon. */
const QUEST_KEY = "tower_of_life";
const DUNGEON = { minX: 3008, maxX: 3071, minY: 4352, maxY: 4415, z: 0 };
const ALTAR_ATTRIBUTE = {
  newtroost: "creature-creation:newtroost",
  unicow: "creature-creation:unicow",
  swordchick: "creature-creation:swordchick",
  spidine: "creature-creation:spidine",
  frogeel: "creature-creation:frogeel",
  jubster: "creature-creation:jubster",
};
const ALTAR_SECOND_ATTRIBUTE = {
  newtroost: "creature-creation:newtroost-second",
  unicow: "creature-creation:unicow-second",
  swordchick: "creature-creation:swordchick-second",
  spidine: "creature-creation:spidine-second",
  frogeel: "creature-creation:frogeel-second",
  jubster: "creature-creation:jubster-second",
};
// Transcript:Symbol of life oldid 15325174. The inscription, not inventory
// order, determines which ingredient Activate can place on its own.
// The data file interchanges the side walls and southern pair. Keep the save
// keys with the creatures. World 310, 713118fcbffd42ab8aba06c472001d65 t1022-25.
const SYMBOLS = {
  newtroost: ["3058,4410", "FEATHER", "a feather", "an eye of newt", "Feather of chicken and eye of newt..."],
  unicow: ["3018,4410", "UNICORN_HORN", "a unicorn horn", "a cow hide", "Horn of unicorn and hide of cow..."],
  swordchick: ["3034,4361", "RAW_SWORDFISH", "a raw swordfish", "a raw chicken", "Swordfish raw and chicken uncooked..."],
  spidine: ["3043,4361", "RED_SPIDERS_EGGS", "some red spider eggs", "a raw sardine", "Red spider's eggs and a sardine raw..."],
  frogeel: ["3012,4380", "GIANT_FROG_LEGS", "giant frogs legs", "a raw cave eel", "Legs of giant frog and a cave eel uncooked..."],
  jubster: ["3066,4380", "RAW_JUBBLY", "some raw jubbly meat", "a raw lobster", "Raw meat of jubbly bird and a lobster raw..."],
};
const ALTARS = require("./data/creature-creation.json").map((altar) => {
  const [tile, lead, first, second, inscription] = SYMBOLS[altar.key];
  const ingredients = altar.ingredients[0] === lead ? altar.ingredients : [...altar.ingredients].reverse();
  return { ...altar, tile, ingredients, labels: [first, second], inscription };
});
const READY = "You have all the materials necessary to activate this altar!";
const CHAT = (162 << 16) | 568;
const ITEM_BOX = 193, DOUBLE_BOX = 11, NPC_BOX = 231;
const PICK_UP = 827, APPEAR = 3417, CALM = 589, BUSY = 12393;
const { gone } = require("../world/ScopedTalks");
const { tileOf, isThere } = require("../world/LastClick");
const talks = new Map();
const mounts = new WeakSet();
const routes = new WeakMap();
let shutdowns = 0;

function available(core, player) {
  const channel = player.getSession?.()?.getChannel?.();
  const open = typeof channel?.isOpen === "function" ? channel.isOpen() : channel?.isOpen;
  return open !== false && !gone(player) && !player.isLeavingWorld?.() && !core.Server?.isShuttingDown()
    && !player.isLocked?.() && !player.getMovementQueue?.().isMovementBlocked()
    && !player.getPacketSender().hasInputPrompt?.() && !player.getPacketSender().isBusyModal?.();
}

function checkpoint(core, player) {
  const queue = player.getMovementQueue();
  const serial = player.getTeleportSerial(), starts = player.getTeleportStarts(), force = player.getForceMovementGeneration();
  const block = queue.getBlockMovementGeneration(), main = player.getInterfaceOpens(), stop = shutdowns;
  return () => available(core, player) && stop === shutdowns && main === player.getInterfaceOpens()
    && serial === player.getTeleportSerial() && starts === player.getTeleportStarts()
    && block === queue.getBlockMovementGeneration() && force === player.getForceMovementGeneration();
}

// Hold the actual objects, including the chosen stack, over the walk to the symbol.
function route(core, { player, objectId, object, itemId, action }) {
  if (objectId !== core.ObjectIdentifiers.SYMBOL_OF_LIFE && objectId !== core.ObjectIdentifiers.SYMBOL_OF_LIFE_2) return;
  const loc = object.getLocation();
  const altar = atAltar(core, objectId, { x: loc.getX(), y: loc.getY(), z: loc.getZ() });
  if (!altar) return;
  const sender = player.getPacketSender(), valid = checkpoint(core, player);
  const opens = sender.getInterruptibleInterfaceOpens(), busy = sender.getBusyWrites();
  const items = player.getInventory().getItems(), ids = ingredientIds(core, altar);
  const inputs = itemId === undefined ? ids.map((id) => items.findIndex((item) => item?.getId() === id)) : [];
  const held = inputs.map((slot) => items[slot]);
  routes.set(player, { action, altar, valid: () => valid() && busy === sender.getBusyWrites()
    && opens === sender.getInterruptibleInterfaceOpens() && inputs.every((slot, i) =>
      slot === player.getInventory().getItems().findIndex((item) => item?.getId() === ids[i])
      && held[i] === player.getInventory().getItems()[slot]) });
}

function reached(core, player, altar, action) {
  const pending = routes.get(player);
  routes.delete(player);
  return available(core, player) && (!pending || (pending.altar === altar
    && (!action || pending.action === action) && pending.valid()));
}

function retire(player) {
  const talk = talks.get(player);
  if (!talk) return;
  talks.delete(player);
  talk.task.stop();
  const sender = player.getPacketSender(), manager = player.getDialogueManager();
  if (talk.wroteBusy && talk.busy === sender.getBusyWrites()) sender.sendVarbit(BUSY, 0);
  sender.closeChatboxFor(talk, talk.mount);
  if (manager.getOwner() === talk) manager.reset();
}

function current(player, talk) {
  const sender = player.getPacketSender();
  return !talk.interrupted && talk.valid() && isThere(player, talk) && sender.getChatboxOwner() === talk
    && player.getDialogueManager().getOwner() === talk && sender.getSubInterfaceAt(CHAT) === talk.mount
    && talk.busy === sender.getBusyWrites() && talk.opens === sender.getInterruptibleInterfaceOpens();
}

// Every native send (including refreshCurrent on Play) gets its own mount.
// Only the mount changes on redraw. A previous interruption still counts.
function show(core, player, entries, held = false) {
  retire(player);
  const sender = player.getPacketSender(), chain = new core.DialogueChainBuilder();
  const talk = { from: tileOf(player), valid: checkpoint(core, player), busy: sender.getBusyWrites(), held };
  for (const entry of entries) {
    const original = entry.send.bind(entry);
    entry.send = () => {
      // A transient amount prompt can open and close before a redraw.
      if (talk.mount && talk.opens !== sender.getInterruptibleInterfaceOpens()) talk.interrupted = true;
      original(player);
      if (held) sender.sendString("", (NPC_BOX << 16) | 5).sendInterfaceFlagsRange((NPC_BOX << 16) | 5, -1, -1, 0);
      talk.mount = sender.getSubInterfaceAt(CHAT);
      mounts.add(talk.mount);
      talk.opens = sender.getInterruptibleInterfaceOpens();
    };
    chain.add(entry);
  }
  talk.task = new (class extends core.Task {
    constructor() { super(1, talk, false); }
    execute() {
      if (!current(player, talk) || talk.wroteBusy) return retire(player);
      if (held) {
        sender.sendVarbit(BUSY, 1);
        talk.wroteBusy = true;
        talk.busy = sender.getBusyWrites();
      }
    }
  })();
  player.getDialogueManager().startDialogues(chain, talk);
  talks.set(player, talk);
  core.TaskManager.submit(talk.task);
}

function input(event) {
  const { player, packet, clickedMount } = event;
  if (packet.type !== "widget_action" && packet.type !== "dialogue_continue") return;
  const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
  if (![ITEM_BOX, DOUBLE_BOX, NPC_BOX].includes(group)) return;
  const talk = talks.get(player), mount = player.getPacketSender().getSubInterfaceAt(CHAT);
  if (talk && !current(player, talk)) retire(player);
  if (clickedMount !== undefined && clickedMount !== mount && (mounts.has(clickedMount) || mounts.has(mount))) event.handled = true;
  if (talk?.held && mount === talk.mount && group === NPC_BOX) event.handled = true;
}

// Accept old decimal strings without coercing corrupt data into an empty slot.
function materials(core, player, altar) {
  const ids = ingredientIds(core, altar);
  const values = [attribute(altar), secondAttribute(altar)].map((key) => {
    const value = player.getAttribute(key) ?? 0;
    return typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  });
  if (values.some((id) => id !== 0 && !ids.includes(id))) return null;
  if (values[1] && !isPrimed(ids, ...values)) return null;
  return values;
}

function inspect(api, core, { player, objectId, location }) {
  const altar = atAltar(core, objectId, location);
  if (!altar || !inDungeon(player.getLocation())) return false;
  if (!reached(core, player, altar) || !hasCompletedQuest(api, player)) return true;
  const ids = ingredientIds(core, altar);
  const stored = materials(core, player, altar);
  if (!stored) return true;
  const entries = [];
  if (isPrimed(ids, ...stored)) entries.push(new core.DoubleItemStatementDialogue(0, ...ids, READY));
  else {
    const index = ids.findIndex((id) => stored.includes(id));
    if (index >= 0) entries.push(new core.ItemStatementDialogue(0, ids[index], `There is ${altar.labels[index]} placed on the altar.`));
  }
  entries.push(new core.DoubleItemStatementDialogue(entries.length, ...ids,
    `You see some text scrolled above the altar on a symbol: ${altar.inscription}`));
  show(core, player, entries);
  return true;
}

function homunculus(core, player, success) {
  const line = success ? "You haveee materials need.<br>Here goes!" : "You no haveee the two materials need.";
  show(core, player, [new core.NpcDialogue(0, core.NpcIdentifiers.HOMUNCULUS, line, "Homunculus", CALM)], success);
}

// shortcut: one live creature per player per altar, upgrade when an OSRS capture confirms whether multiple same-altar creatures can coexist.
// NPCs are scoped to an owner and altar. A player can have one living creature at each altar.
const ownedNpcs = new Map();
const activityNpcs = new WeakSet();
const ownerByNpc = new WeakMap();
const altarByNpc = new WeakMap();
const activeByAltar = new WeakMap();
const busyPlayers = new WeakSet();

function attribute(altar) { return ALTAR_ATTRIBUTE[altar.key]; }
function secondAttribute(altar) { return ALTAR_SECOND_ATTRIBUTE[altar.key]; }

function atAltar(core, objectId, location) {
  const ids = core.ObjectIdentifiers;
  if ((objectId !== ids.SYMBOL_OF_LIFE && objectId !== ids.SYMBOL_OF_LIFE_2) || location?.z !== DUNGEON.z) return null;
  return ALTARS.find((altar) => altar.tile === `${location.x},${location.y}`) ?? null;
}

function ingredientIds(core, altar) { return altar.ingredients.map((name) => core.ItemIdentifiers[name]); }
function npcId(core, altar) { return core.NpcIdentifiers[altar.npc]; }

function notedIngredientIds(easy, medium) {
  return [
    ...(easy || medium ? ["RAW_JUBBLY", "RAW_CAVE_EEL"] : []),
    ...(medium ? ["EYE_OF_NEWT", "UNICORN_HORN", "RED_SPIDERS_EGGS"] : []),
  ];
}

function ingredientSlot(ingredients, first, second, itemId) {
  if (!ingredients.includes(itemId) || second || first === itemId) return -1;
  return first ? 1 : 0;
}

function isPrimed(ingredients, first, second) {
  return ingredients.includes(first) && ingredients.includes(second) && first !== second;
}

function primeFromInventory(core, player, altar, first, second) {
  const ingredients = ingredientIds(core, altar);
  const stored = new Set([first, second].filter(Boolean));
  const inventory = player.getInventory();
  const additions = ingredients
    .filter((itemId) => !stored.has(itemId))
    .map((itemId) => ({ itemId, slot: inventory.getItems().findIndex((item) => item?.getId?.() === itemId) }))
    .filter(({ slot }) => slot >= 0);
  if (!additions.length || (!first && !second && additions[0].itemId !== ingredients[0])) return { first, second };

  const key = attribute(altar);
  const secondKey = secondAttribute(altar);
  const consumed = [];
  for (const { itemId, slot } of [...additions].sort((a, b) => b.slot - a.slot)) {
    const before = inventory.getAmount(itemId);
    if (inventory.getItems()[slot]?.getId?.() !== itemId) continue;
    inventory.deleteAtSlot(slot, 1);
    if (inventory.getAmount(itemId) !== before - 1) {
      for (const id of consumed) inventory.adds(id, 1);
      return { first, second };
    }
    consumed.push(itemId);
  }

  const next = [first, second];
  for (const itemId of consumed) {
    const emptySlot = next.findIndex((value) => !value);
    if (emptySlot >= 0) next[emptySlot] = itemId;
  }
  try {
    if (next[0] !== first) player.setAttribute(key, next[0]);
    if (next[1] !== second) player.setAttribute(secondKey, next[1]);
  } catch (error) {
    player.setAttribute(key, first);
    player.setAttribute(secondKey, second);
    for (const id of consumed) inventory.adds(id, 1);
    throw error;
  }

  return { first: next[0], second: next[1] };
}

function inDungeon(location) {
  return location && location.getZ() === DUNGEON.z
    && location.getX() >= DUNGEON.minX && location.getX() <= DUNGEON.maxX
    && location.getY() >= DUNGEON.minY && location.getY() <= DUNGEON.maxY;
}

function hasCompletedQuest(api, player) {
  const request = { player, key: QUEST_KEY, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function message(core, player, text) {
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, text);
}

function putIngredient(api, core, event) {
  const { player, objectId, location, itemId, itemSlot } = event;
  const altar = atAltar(core, objectId, location);
  if (!altar || event.handled) return;
  const ingredients = ingredientIds(core, altar);
  if (!reached(core, player, altar, event.action) || busyPlayers.has(player)) {
    event.handled = true;
    return;
  }
  if (!ingredients.includes(itemId)) {
    if (inDungeon(player.getLocation()) && hasCompletedQuest(api, player)) {
      event.handled = true;
      message(core, player, "That's not the right item to add.");
    }
    return;
  }
  const key = attribute(altar);
  const stored = materials(core, player, altar);
  if (!stored) {
    event.handled = true;
    return;
  }
  const [first, second] = stored;
  const slot = ingredientSlot(ingredients, first, second, itemId);
  if (slot < 0) {
    event.handled = true;
    message(core, player, second ? "The altar already has both ingredients." : "The altar already contains that ingredient.");
    return;
  }
  const inventory = player.getInventory();
  const item = inventory.getItems()[itemSlot];
  if (itemSlot < 0 || item?.getId?.() !== itemId || (event.item && event.item !== item)) return;
  if (!inDungeon(player.getLocation())) return;
  event.handled = true;
  if (!hasCompletedQuest(api, player)) {
    message(core, player, "You need to complete the Tower of Life quest first.");
    return;
  }

  const before = inventory.getAmount(itemId);
  inventory.deleteAtSlot(itemSlot, 1);
  if (inventory.getAmount(itemId) !== before - 1) {
    message(core, player, "The ingredient could not be removed from your inventory.");
    return;
  }
  try {
    player.setAttribute(slot ? secondAttribute(altar) : key, itemId);
  } catch (error) {
    inventory.adds(itemId, 1);
    throw error;
  }
  const label = altar.labels[ingredients.indexOf(itemId)];
  show(core, player, [new core.ItemStatementDialogue(0, itemId, `You place ${label} on the altar.${slot ? " " + READY : ""}`)]);
}

function setActive(player, altar, npc) {
  let byAltar = activeByAltar.get(player);
  if (!byAltar) activeByAltar.set(player, byAltar = new Map());
  byAltar.set(altar.key, npc);
}

function clearActive(player, altarKey, npc) {
  const byAltar = activeByAltar.get(player);
  if (byAltar?.get(altarKey) === npc) byAltar.delete(altarKey);
  if (byAltar?.size === 0) activeByAltar.delete(player);
}

function activate(api, core, { player, objectId, location }) {
  const altar = atAltar(core, objectId, location);
  if (!altar || !inDungeon(player.getLocation())) return false;
  if (!reached(core, player, altar)) return true;
  if (!hasCompletedQuest(api, player)) {
    message(core, player, "You need to complete the Tower of Life quest first.");
    return true;
  }
  const key = attribute(altar);
  const stored = materials(core, player, altar);
  if (!stored) return true;
  const [first, second] = stored;
  const ingredients = ingredientIds(core, altar);
  if (busyPlayers.has(player)) return true;
  const existing = activeByAltar.get(player)?.get(altar.key);
  if (existing && !existing.isRegistered() && !core.World.getAddNPCQueue().includes(existing)) {
    forgetNpc({ npc: existing });
  }
  if (activeByAltar.get(player)?.has(altar.key)) {
    message(core, player, "The creature at this altar must be defeated before another can be created here.");
    return true;
  }

  const primed = isPrimed(ingredients, first, second)
    ? { first, second }
    : primeFromInventory(core, player, altar, first, second);
  if (!isPrimed(ingredients, primed.first, primed.second)) {
    const missing = ingredients.findIndex((id) => id !== primed.first && id !== primed.second);
    if (primed.first || primed.second || player.getInventory().getAmount(ingredients[1])) {
      show(core, player, [new core.ItemStatementDialogue(0, ingredients[missing], `You need ${altar.labels[missing]} to do that.`)]);
    } else homunculus(core, player, false);
    return true;
  }

  busyPlayers.add(player);
  let npc;
  try {
    player.setAttribute(key, 0);
    player.setAttribute(secondAttribute(altar), 0);
    const tile = player.getLocation();
    npc = api.spawnNpc({
      id: npcId(core, altar),
      x: tile.getX(),
      y: tile.getY(),
      z: tile.getZ(),
      wanderRadius: 3,
      owner: player,
      ownerOnly: true,
    });
    if (!npc) throw new Error("Creature Creation spawn returned no NPC");
    activityNpcs.add(npc);
    ownerByNpc.set(npc, player);
    altarByNpc.set(npc, altar.key);
    let owned = ownedNpcs.get(player);
    if (!owned) ownedNpcs.set(player, owned = new Set());
    owned.add(npc);
    setActive(player, altar, npc);
    player.performAnimation(new core.Animation(PICK_UP));
    homunculus(core, player, true);
    player.getPacketSender().sendSound(APPEAR, 1, 0);
  } catch (error) {
    if (npc) {
      retire(player);
      forgetNpc({ npc });
      api.removeNpc(npc);
    }
    player.setAttribute(key, primed.first);
    player.setAttribute(secondAttribute(altar), primed.second);
    if (error.message !== "Creature Creation spawn returned no NPC") throw error;
  } finally {
    busyPlayers.delete(player);
  }
  return true;
}

function forgetNpc({ npc }) {
  if (!activityNpcs.has(npc)) return;
  const player = ownerByNpc.get(npc);
  const npcs = ownedNpcs.get(player);
  npcs?.delete(npc);
  clearActive(player, altarByNpc.get(npc), npc);
  if (npcs?.size === 0) ownedNpcs.delete(player);
}

function clearCreatures(api, player) {
  retire(player);
  const npcs = ownedNpcs.get(player);
  if (!npcs) return;
  for (const npc of [...npcs]) {
    forgetNpc({ npc });
    api.removeNpc(npc);
  }
  ownedNpcs.delete(player);
}

function onPlayerGone(api, { player }) { clearCreatures(api, player); }
function postLeave(api, mobile) { if (mobile.isPlayer()) clearCreatures(api, mobile.getAsPlayer()); }
function onServerShutdown(api) {
  shutdowns++;
  for (const player of talks.keys()) retire(player);
  for (const player of [...ownedNpcs.keys()]) clearCreatures(api, player);
}

function onDropRoll(api, core, event) {
  if (!activityNpcs.has(event.npc) || ownerByNpc.get(event.npc) !== event.player) return;
  if (event.npcId === core.NpcIdentifiers.SWORDCHICK && altarByNpc.get(event.npc) === "swordchick") {
    api.emitCustomEvent("diary:task", {
      player: event.player,
      diary: "ardougne",
      task: "kill-a-swordchick-in-the-tower-of-life",
    });
  }
  const easy = { player: event.player, diary: "ardougne", tier: "easy", complete: false };
  const medium = { player: event.player, diary: "ardougne", tier: "medium", complete: false };
  api.emitCustomEvent("diary:is-complete", easy);
  api.emitCustomEvent("diary:is-complete", medium);
  const notedIds = new Set(notedIngredientIds(easy.complete, medium.complete).map((name) => core.ItemIdentifiers[name]));
  for (const drop of event.drops ?? []) if (notedIds.has(drop.itemId)) drop.noted = true;
}

function createDungeonArea(api, core) {
  class CreatureCreationDungeon extends core.Area {
    getName() { return "Creature Creation dungeon"; }
    postLeave(mobile) { postLeave(api, mobile); }
  }
  return new CreatureCreationDungeon([
    new core.Boundary(DUNGEON.minX, DUNGEON.maxX, DUNGEON.minY, DUNGEON.maxY, DUNGEON.z),
  ]);
}

function setup(api) {
  for (const altar of ALTARS) {
    api.persistAttribute(attribute(altar), 0);
    api.persistAttribute(secondAttribute(altar), 0);
  }
  api.registerArea(createDungeonArea(api, api.core));
}

module.exports = {
  name: "CreatureCreation",
  description: "Adds the solo Creature Creation activity in the Tower of Life dungeon, started from the symbol of life.",
  members: true,
  _test: {
    ALTARS, ingredientIds, atAltar, inDungeon, notedIngredientIds, ingredientSlot, isPrimed,
    putIngredient, activate, onPlayerGone, onDropRoll, forgetNpc,
  },
  register(pluginApi) {
    pluginApi.onServerStartup(setup.bind(null, pluginApi));
    pluginApi.onItemOnObject(putIngredient.bind(null, pluginApi, pluginApi.core), { noted: false });
    pluginApi.onObjectRoute(route.bind(null, pluginApi.core));
    pluginApi.onCustomEvent("player:input", input);
    pluginApi.onObjectInteraction("Symbol of life", {
      Activate: activate.bind(null, pluginApi, pluginApi.core),
      Inspect: inspect.bind(null, pluginApi, pluginApi.core),
    });
    pluginApi.onPlayerDisconnect(onPlayerGone.bind(null, pluginApi));
    pluginApi.onNpcDeath(forgetNpc);
    pluginApi.onPlayerLogout(onPlayerGone.bind(null, pluginApi));
    pluginApi.onPlayerDeath(onPlayerGone.bind(null, pluginApi));
    pluginApi.onServerShutdown(onServerShutdown.bind(null, pluginApi));
    pluginApi.onCustomEvent("npc-drops:roll", onDropRoll.bind(null, pluginApi, pluginApi.core));
  },
};
