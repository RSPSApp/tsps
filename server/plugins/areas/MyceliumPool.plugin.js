// Fossil Island's mycelium pool: fossils, calcite and pyrophosphite become enriched bones
// (rsprox 231/00711, a normal world; Wiki: Mycelium pool, rev 15167894; rsprox 227/01862, a Leagues
// world, only for what neither of those has: the phosphate button's full line, the rare button, which of
// several fossils a button takes, and what happens to one that is up when the minerals run low).
// - Hopper > Use opens the contents (interface 613) and the progress overlay (606). Each button adds one
//   item; an item used on the hopper goes in too (Wiki). A plant fossil just dissolves. A size's button takes
//   that size identified or not (711 tick 11819; clientscript 2013 lights it for either), the lowest numbered
//   first whatever its slot (1862 ticks 9021-9054).
// - With a fossil and 3 of each mineral the pool bubbles. 10 steps follow, each of which may use one of
//   both minerals and may bring a fossil to the surface. One not poked back by the next step may dissolve.
//   Below 3 of either mineral the process waits, and a fossil that is up then sinks unharmed (1862 tick 9052).
//   Each fossil or mineral that goes in sets it back one step, up to 10.
// - Until it is finished the Sluice Gate offers to flush the pool, which loses everything in it,
//   also before it bubbles.
// - Finished, the gate moves the bones to the rinsing pool, where Check takes them all at once.
// The pool is the player's own: its varbits show the bobbing fossil, the open gate and the full rinsing pool.
//
// The process counts ticks left, so it waits while the player is logged out and carries on after.
//
// Ours, measured over the 47 steps of both recordings, as nothing gives the rates: a step every 10-13
// ticks (each equally likely), a bobbing fossil on 3 steps in 4, and 1 in 4 of those not poked dissolving
// (36 bobs; 3 of 14 dissolved). Also ours: which fossil dissolves is random; a button takes
// identified fossils before unidentified ones, and Unidentified takes the smallest size first; an item used
// on the hopper adds one; a fossil past the 28th is refused without a line; and the overlay comes back with
// the next Use after leaving or logging in.
const DATA = require("./data/mycelium-pool.json");

const STATE_ATTRIBUTE = "mycelium-pool:state";
const MODAL = 0;
const OVERLAY = 1;
const UNIDENTIFIED = "unidentified";
const PLANT = "plant";

let api;
/** The task that runs a player's pool and overlay, one per player. */
const runners = new WeakMap();

const cache = () => api.core.CacheDefinitions;
const objId = (name) => cache().getObjId(name);
const isLoc = (event, key) => event.objectId === cache().getLocId(DATA.locs[key]);
const text = (key, values = {}) => DATA.messages[key].replace(/\{(\w+)\}/g, (_, name) => values[name]);
const interfaceId = () => cache().getInterfaceId(DATA.interface);
const overlayId = () => cache().getInterfaceId(DATA.overlay);
const chance = ([wins, outOf]) => Math.random() * outOf < wins;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// ---------------------------------------------------------------- the pool's contents

/** An empty pool. `lost` counts by size too; `ticks` is what is left of the running step, 0 when it isn't running. */
const emptyPool = () => ({
  added: { small: 0, medium: 0, large: 0, rare: 0 },
  lost: { small: 0, medium: 0, large: 0, rare: 0 },
  calcite: 0, pyrophosphite: 0,
  stepsLeft: 0, ticks: 0, bob: 0, previousBob: 0, poked: false, finished: false, rinsed: false,
});

function poolOf(player) {
  const saved = player.getAttribute(STATE_ATTRIBUTE);
  if (saved) return saved;
  const pool = emptyPool();
  player.setAttribute(STATE_ATTRIBUTE, pool);
  return pool;
}

const total = (counts) => DATA.sizes.reduce((sum, size) => sum + counts[size], 0);
const leftOf = (pool, size) => pool.added[size] - pool.lost[size];
const fossilsLeft = (pool) => total(pool.added) - total(pool.lost);
const enoughMinerals = (pool) => Math.min(pool.calcite, pool.pyrophosphite) >= DATA.mineralsNeeded;

/** Every varbit of the pool that differs from what the player's client has. */
function sendVarbits(player, pool) {
  const values = {
    fossil_pool_iterations: pool.stepsLeft,
    fossil_pool_hit_bobber: pool.poked ? 1 : 0,
    fossil_pool_finished: pool.finished ? 1 : 0,
    fossil_pool_rinsed: pool.rinsed ? 1 : 0,
    fossil_pool_bob: pool.bob,
    fossil_pool_bob_previous: pool.previousBob,
  };
  for (const size of DATA.sizes) values[`fossil_pool_degraded_${size}`] = pool.lost[size];
  const sender = player.getPacketSender();
  for (const [name, value] of Object.entries(values)) {
    const varbit = cache().getVarbitId(name);
    if (sender.getVarbit(varbit) !== value) sender.sendVarbit(varbit, value);
  }
}

/** The counts in the interface. As recorded, a dissolved fossil isn't taken off them. */
function sendContents(player, pool) {
  const sender = player.getPacketSender();
  if (!sender.isSubInterfaceOpen(interfaceId())) return;
  sender.sendInterfaceScript(DATA.contentsScript, [...DATA.sizes.map((size) => pool.added[size]), pool.calcite, pool.pyrophosphite]);
}

function sendProgress(player, stepsLeft) {
  const sender = player.getPacketSender();
  if (sender.isSubInterfaceOpen(overlayId())) sender.sendInterfaceScript(DATA.progressScript, [stepsLeft]);
}

function box(player, key) {
  const { DialogueChainBuilder, StatementDialogue } = api.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, text(key))));
}

const say = (player, key) => player.sendMessage(text(key).replace("<br>", " "));

// ---------------------------------------------------------------- the hopper

/** Nothing goes in between the end of a process and the bones being taken: a line and a box say what to do. */
function mustEmpty(player, pool) {
  if (!pool.finished) return false;
  const key = pool.rinsed ? "rinsingFull" : "finished";
  say(player, key);
  box(player, key);
  return true;
}

function openHopper(event) {
  if (!isLoc(event, "hopper")) return false;
  const { player } = event;
  const pool = poolOf(player);
  if (mustEmpty(player, pool)) return true;
  const sender = player.getPacketSender();
  sender.sendInterfaceRemoval();
  sender.sendSubInterface(cache().getComponentId(DATA.interfaceTarget), interfaceId(), MODAL);
  sendContents(player, pool);
  if (!sender.isSubInterfaceOpen(overlayId())) {
    sender.sendSubInterface(cache().getComponentId(DATA.overlayTarget), overlayId(), OVERLAY);
  }
  sendProgress(player, pool.stepsLeft);
  run(player);
  return true;
}

/** item id -> { kind, size?, mineral? } for everything the hopper takes, in the order the buttons take them. */
let hopperItems;
function hopperKinds() {
  if (!hopperItems) {
    hopperItems = new Map();
    for (const [size, names] of Object.entries(DATA.fossils)) for (const name of names) hopperItems.set(objId(name), { kind: size, size });
    for (const [size, name] of Object.entries(DATA.unidentified)) hopperItems.set(objId(name), { kind: UNIDENTIFIED, size });
    for (const [mineral, { item }] of Object.entries(DATA.minerals)) hopperItems.set(objId(item), { kind: mineral, mineral });
  }
  return hopperItems;
}
const kindOf = (itemId) => hopperKinds().get(itemId);

const takeOne = (player, itemId) => {
  player.getInventory().deleteNumber(itemId, 1);
  player.performAnimation(new api.core.Animation(cache().getSeqId(DATA.addAnimation)));
};

/** One carried item into the pool. The item leaves the inventory as the pool gains it, never one without the other. */
function add(player, itemId) {
  const pool = poolOf(player);
  const { size, mineral } = kindOf(itemId);
  if (size === PLANT) {
    takeOne(player, itemId);
    return say(player, "plant");
  }
  if (mineral) {
    const { added, full } = DATA.minerals[mineral];
    if (pool[mineral] >= DATA.maxMinerals) return void player.sendMessage(full);
    takeOne(player, itemId);
    pool[mineral]++;
    player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, added);
  } else {
    if (total(pool.added) >= DATA.maxFossils) return;
    takeOne(player, itemId);
    pool.added[size]++;
  }
  const shown = pool.stepsLeft;
  pool.stepsLeft = shown === 0 ? DATA.steps : Math.min(DATA.steps, shown + 1);
  sendVarbits(player, pool);
  sendContents(player, pool);
  // As recorded: the bar gets the count from before this item, and catches up at the next one or the next step.
  sendProgress(player, shown);
  if (pool.ticks > 0 || fossilsLeft(pool) === 0 || !enoughMinerals(pool)) return;
  say(player, "bubble");
  pool.ticks = stepTicks();
  run(player);
}

const usingHopper = (player) => player.getPacketSender().isSubInterfaceOpen(interfaceId()) && !poolOf(player).finished;

/** The item id a button takes next: "small" is any small fossil, "unidentified" only those not yet identified. */
function nextFor(player, button) {
  const fits = [...hopperKinds()].find(([itemId, { kind, size }]) =>
    (kind === button || size === button) && player.getInventory().containsNumber(itemId));
  return fits?.[0];
}

function addFrom(player, kind, noneKey) {
  if (!usingHopper(player)) return;
  const itemId = nextFor(player, kind);
  if (itemId !== undefined) add(player, itemId);
  else say(player, noneKey);
}

const fossilButton = (kind) => function addFossil({ player }) {
  addFrom(player, kind, "noFossil");
  return true;
};

const mineralButton = (mineral) => function addMineral({ player }) {
  addFrom(player, mineral, "noMineral");
  return true;
};

/** Wiki: "Items can also be selected and used on the hopper, but the current status of the contents will be more ambiguous." */
function itemOnHopper(event) {
  if (!isLoc(event, "hopper") || !kindOf(event.itemId)) return;
  event.handled = true;
  if (!mustEmpty(event.player, poolOf(event.player))) add(event.player, event.itemId);
}

// ---------------------------------------------------------------- the process

const stepTicks = () => {
  const [least, most] = DATA.stepTicks;
  return least + Math.floor(Math.random() * (most - least + 1));
};

/** The fossil that was up and not poked back may be gone; either way the surface is clear for the next. */
function clearSurface(player, pool) {
  if (pool.bob > 0 && !pool.poked && chance(DATA.dissolveChance)) {
    const fossils = DATA.sizes.flatMap((size) => Array(leftOf(pool, size)).fill(size));
    if (fossils.length > 0) {
      pool.lost[pick(fossils)]++;
      say(player, "dissolved");
    }
  }
  pool.previousBob = pool.bob;
  pool.bob = 0;
  pool.poked = false;
}

function step(player, pool) {
  if (!enoughMinerals(pool)) {
    pool.bob = 0;
    pool.ticks = 0;
  } else {
    clearSurface(player, pool);
    if (chance(DATA.mineralUse)) {
      pool.calcite--;
      pool.pyrophosphite--;
    }
    if (fossilsLeft(pool) > 0 && chance(DATA.bobChance)) {
      pool.bob = 1 + Math.floor(Math.random() * DATA.bobbers.length);
      player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, text("bob"));
    }
    pool.stepsLeft--;
    pool.ticks = pool.stepsLeft > 0 ? stepTicks() : 0;
  }
  if (pool.stepsLeft <= 0) return finish(player, pool);
  sendVarbits(player, pool);
  sendContents(player, pool);
  sendProgress(player, pool.stepsLeft);
}

function finish(player, pool) {
  Object.assign(pool, { finished: true, bob: 0, previousBob: 0, poked: false });
  sendVarbits(player, pool);
  sendContents(player, pool);
  sendProgress(player, 0);
  say(player, "finished");
  const sender = player.getPacketSender();
  for (const id of [overlayId(), interfaceId()]) if (sender.isSubInterfaceOpen(id)) sender.closeInterface(id);
  later(() => {
    // Ours: the box doesn't cut into a fight's death, a trade or a talk; the line above has said it.
    if (player.isRegistered() && pool.finished && !pool.rinsed && !player.busy() && !sender.hasModalInterface()) box(player, "finished");
  });
}

function later(action) {
  const { Task, TaskManager } = api.core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, {}, false); }
    execute() { this.stop(); action(); }
  })());
}

/** The overlay stays up to 10 tiles from the pool, measured in a straight line (rsprox 711 ticks 20299-20423). */
function nearPool(player) {
  const [x, y, z] = DATA.overlayCentre;
  const at = player.getLocation();
  return at.getZ() === z && Math.hypot(at.getX() - x, at.getY() - y) < DATA.overlayReach;
}

function leaveOverlay(player) {
  const sender = player.getPacketSender();
  if (!sender.isSubInterfaceOpen(overlayId())) return false;
  if (nearPool(player)) return true;
  sender.closeInterface(overlayId());
  return false;
}

/**
 * Runs while the player's process or overlay does. Its key is its own rather than the player's index: walking
 * off, a fight or another action doesn't stop the pool.
 */
function run(player) {
  if (runners.get(player)?.isRunning()) return;
  const { Task, TaskManager } = api.core;
  const runner = new (class extends Task {
    constructor() { super(1, {}, false); }
    execute() {
      if (runners.get(player) !== this || !player.isRegistered()) return void this.stop();
      const pool = poolOf(player);
      if (pool.ticks > 0 && --pool.ticks === 0) step(player, pool);
      const showing = leaveOverlay(player);
      if (pool.ticks <= 0 && !showing) this.stop();
    }
  })();
  runners.set(player, runner);
  TaskManager.submit(runner);
}

/** Poke: the fossil sinks at once, and nothing says so (rsprox 711 ticks 14308, 16130). */
function poke({ player }) {
  const pool = poolOf(player);
  if (pool.bob <= 0) return true;
  pool.previousBob = pool.bob;
  pool.bob = 0;
  pool.poked = true;
  sendVarbits(player, pool);
  return true;
}

/**
 * A poke at a bobber the fossil has left by the time the player gets there still counts for the one that is up
 * (rsprox 711 tick 21003). That bobber has no definition for the player any more, so no name to hook.
 */
function pokeTooLate(event) {
  const { npc, definition, clickType } = event;
  if (definition || clickType !== 1 || !DATA.bobbers.some((name) => cache().getNpcId(name) === npc.getId())) return;
  event.handled = poke(event);
}

// ---------------------------------------------------------------- the gate and the rinsing pool

/** As recorded, the gate asks this of an empty pool too (rsprox 711 ticks 10525, 10610). */
function askToFlush(player) {
  const { DialogueChainBuilder, OptionDialogue } = api.core;
  const { title, flush, leave } = DATA.flushQuestion;
  const executeOption = (option) => {
    if (Number(option) !== 1) return box(player, "leave");
    player.getPacketSender().sendInterfaceRemoval();
    // The process goes on behind the question, so it may have finished by now.
    if (poolOf(player).finished) return;
    const emptied = emptyPool();
    player.setAttribute(STATE_ATTRIBUTE, emptied);
    sendVarbits(player, emptied);
    sendProgress(player, 0);
  };
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new OptionDialogue(0, { executeOption }, flush, leave).setTitle(title)));
  return true;
}

function openGate(event) {
  if (!isLoc(event, "gate")) return false;
  const { player } = event;
  const pool = poolOf(player);
  if (pool.rinsed) return false;
  if (!pool.finished) return askToFlush(player);
  pool.rinsed = true;
  player.performAnimation(new api.core.Animation(cache().getSeqId(DATA.reachAnimation)));
  sendVarbits(player, pool);
  box(player, "sluice");
  return true;
}

/** All the bones or none, one slot each; the pool is empty from then on, its last minerals with it (Wiki). */
function takeBones(event) {
  if (!isLoc(event, "rinsing")) return false;
  const { player } = event;
  const pool = poolOf(player);
  if (!pool.finished) box(player, "unfinished");
  else if (!pool.rinsed) say(player, "notMoved");
  else {
    const inventory = player.getInventory();
    const bones = fossilsLeft(pool);
    if (inventory.getFreeSlots() < bones) return void player.sendMessage(text("noRoom", { bones }));
    const emptied = emptyPool();
    player.setAttribute(STATE_ATTRIBUTE, emptied);
    for (const size of DATA.sizes) {
      const count = leftOf(pool, size);
      if (count > 0) inventory.add(new api.core.Item(objId(DATA.bones[size]), count));
    }
    sendVarbits(player, emptied);
  }
  return true;
}

// ---------------------------------------------------------------- logging in and out

function login({ player }) {
  const pool = poolOf(player);
  sendVarbits(player, pool);
  if (pool.ticks > 0) run(player);
}

function logout({ player }) {
  runners.get(player)?.stop();
  runners.delete(player);
}

function registerButtons() {
  for (const [name, kind] of Object.entries(DATA.fossilButtons)) api.onInterfaceActionButton(cache().getComponentId(name), fossilButton(kind));
  for (const [name, mineral] of Object.entries(DATA.mineralButtons)) api.onInterfaceActionButton(cache().getComponentId(name), mineralButton(mineral));
}

module.exports = {
  name: "MyceliumPool",
  description: "Fossil Island's mycelium pool: the hopper, bobbing fossils, sluice gate and rinsing pool that turn fossils into enriched bones.",
  members: true,
  DATA,
  STATE_ATTRIBUTE,
  register(pluginApi) {
    api = pluginApi;
    api.persistAttribute(STATE_ATTRIBUTE, emptyPool());
    api.onObjectInteraction("Hopper", { Use: openHopper });
    api.onItemOnObject(itemOnHopper);
    registerButtons();
    api.onNpcInteraction("Bobbing fossil", { Poke: poke });
    api.onNpcInteraction(pokeTooLate);
    api.onObjectInteraction("Sluice Gate", { Open: openGate });
    api.onObjectInteraction("Rinsing pool", { Check: takeBones });
    api.onPlayerLogin(login);
    api.onPlayerLogout(logout);
  },
};
