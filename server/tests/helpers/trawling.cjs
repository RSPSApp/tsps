"use strict";

// Deep sea trawling in a test: the real sailing plugin units on real boats, the shoals at sea and a
// clock that runs tasks, boats and shoals as the world does. Players are the real Mobile with their
// chat, XP, varbits and prompts recorded.
const { Server } = require("../../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../../dist/game/cache/CachePipeline");
const { PluginManager } = require("../../dist/plugins/PluginManager");
const { Sailing } = require("../../dist/game/content/sailing/Sailing");
const { BoatManager } = require("../../dist/game/content/sailing/BoatManager");
const { Mobile } = require("../../dist/game/entity/impl/Mobile");
const { Inventory } = require("../../dist/game/model/container/impl/Inventory");
const { ItemDefinition } = require("../../dist/game/definition/ItemDefinition");
const { ObjectDefinition } = require("../../dist/game/definition/ObjectDefinition");
const { CacheDefinitions } = require("../../dist/game/cache/CacheDefinitions");
const { Location } = require("../../dist/game/model/Location");
const { MovementQueue } = require("../../dist/game/model/movement/MovementQueue");
const { PlayerRights } = require("../../dist/game/model/rights/PlayerRights");
const { TaskManager } = require("../../dist/game/task/TaskManager");
const { World } = require("../../dist/game/World");
const { ObjectActionPacketListener } = require("../../dist/net/packet/impl/ObjectActionPacketListener");
const { PacketSender } = require("../../dist/net/packet/PacketSender");
const { ChatType } = require("../../dist/net/protocol/ClientProtocol");
const { emptySailingState } = require("../../dist/game/content/sailing/SailingState");

const SAILING_DIRECTORY = "../../plugins/skills/sailing";
const facilities = require(`${SAILING_DIRECTORY}/BoatFacilities.Sailing`);
const crewmates = require(`${SAILING_DIRECTORY}/crew/Common.Crew`);
const assign = require(`${SAILING_DIRECTORY}/crew/Assign.Crew`);
const shoals = require(`${SAILING_DIRECTORY}/trawling/Shoals.Trawling`);
const nets = require(`${SAILING_DIRECTORY}/trawling/Nets.Trawling`);

const DOCK = "the_pandemonium";
const OPTIONS = { Operate: 1, Raise: 2, Lower: 3, "Collect-from": 4 };

const prompts = [];
/** Every shoal; a test has only its own at sea, whose fish stay put, so that Math.random goes to the nets. */
let fleet = [];
let ready = false;

/** Loads the cache, registers the units and puts the shoals to sea, once a file; `withoutCooking` runs before Cooking registers. */
function start({ withoutCooking } = {}) {
  if (ready) return;
  ready = true;
  CachePipeline.initialize();
  ItemDefinition.forId = (id) => {
    const item = CacheDefinitions.getItem(id);
    return {
      getId: () => id, getName: () => item?.name ?? "", getExamine: () => "",
      isStackable: () => item?.stackability === 1 || (item?.noteTemplate ?? -1) >= 0,
      isNoted: () => (item?.noteTemplate ?? -1) >= 0,
    };
  };
  require(`${SAILING_DIRECTORY}/SailingContent.Sailing`).content();
  const api = {
    ...PluginManager.createApi("Sailing"),
    onServerStartup() {},
    persistAttribute() {},
    sendMultiChatboxPrompt: (player, title, ...pairs) => {
      const options = pairs.filter((_, i) => i % 2 === 0);
      prompts.push({ player, title, options, choose: (option) => pairs[options.indexOf(option) * 2 + 1](player, 0, option) });
      return true;
    },
  };
  for (const unit of ["Panel", "SeaCombat", "CargoHold", "Gangplank", "Crew", "Kegs", "Trawling"]) require(`${SAILING_DIRECTORY}/${unit}.Sailing`).register(api);
  Sailing.initialize();
  World.isLocationActive = () => true;
  World.processCycle = 0;
  shoals.spawnAll();
  fleet = [...shoals.all()];
  for (const { fish } of fleet) for (const one of fish) one.wanders = false;
  withoutCooking?.();
  // What a chum station cuts, and the knife's cut beside a net.
  require("../../plugins/skills/Cooking.plugin").register(api);
}

let nextIndex = 700;

function sailor({ levels = {}, name = "sailor" } = {}) {
  const player = Object.create(Mobile.prototype);
  const index = nextIndex++;
  const varbits = new Map();
  const attributes = new Map();
  const chat = [];
  /** Those of `chat` on the spam channel. */
  const spam = [];
  const sounds = [];
  const xp = [];
  const animations = [];
  let location = new Location(3069, 2987, 0);
  let sailing = emptySailingState();
  const boxes = [];
  /** Only what the real one has: a call by any other name fails here as it does in the game. */
  const sender = new Proxy(PacketSender.prototype, {
    get: (real, key) => (!(key in real) ? undefined : (...args) => {
      if (key === "getVarbit") return varbits.get(args[0]) ?? 0;
      if (key === "getVarp") return 0;
      if (key === "sendVarbit") varbits.set(args[0], args[1]);
      if (key === "sendTypedMessage") chat.push(args[1]);
      if (key === "sendTypedMessage" && args[0] === ChatType.SPAM) spam.push(args[1]);
      if (key === "sendAreaSound") sounds.push(args);
      return sender;
    }),
  });
  Object.assign(player, {
    varbits, attributes, chat, spam, sounds, xp, animations, boxes,
    levels: { Sailing: 99, Fishing: 99, Cooking: 99, ...levels },
    getIndex: () => index,
    isPlayer: () => true,
    isNpc: () => false,
    isRegistered: () => true,
    getHitpoints: () => 99,
    getAsPlayer: () => player,
    getUsername: () => name, getDisplayName: () => name,
    sendMessage: (message) => chat.push(message),
    forceChat: () => player,
    performAnimation: (animation) => animations.push(animation.getId()),
    setPositionToFace: () => player,
    getLocation: () => location,
    setLocation: (next) => { location = next; return player; },
    getMovementQueue: () => ({ reset() {}, walkToReset() {}, handleRegionChange() {}, size: () => 0 }),
    setNeedsPlacement() {}, setResetMovementQueue() {}, setMobileInteraction() {},
    getLocalPlayers: () => [],
    getSailing: () => sailing,
    setSailing: (next) => { sailing = next; },
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => player.levels[skill.getName()] ?? 1,
      getMaxLevel: (skill) => player.levels[skill.getName()] ?? 1,
      addExperiences: (skill, amount) => xp.push([skill.getName(), amount]),
    }),
    getEquipment: () => ({ get: () => undefined, getItems: () => [], contains: () => false, getAmount: () => 0 }),
    getBanks: () => [],
    getDialogueManager: () => ({ startDialogues: (chain) => boxes.push(chain), reset() {}, isActive: () => false }),
    getPacketSender: () => sender,
    getInterfaceId: () => player.interfaceId ?? -1,
    setInterfaceId: (id) => { player.interfaceId = id; },
  });
  player.inventory = new Inventory(player);
  player.inventory.resetItems();
  player.getInventory = () => player.inventory;
  return player;
}

/** Builds a facility by name on a hotspot (of a side, if given) that takes it: a free one, if there is one. */
function build(owned, name, side) {
  const row = facilities.facilityNamed(name);
  const taking = facilities.hotspotsOf(owned.type).filter((candidate) => (side === undefined || candidate.side === side)
    && candidate.allowed.some((allowed) => sameName(allowed, row)));
  const hotspot = taking.find((candidate) => facilities.facilityAt(owned, candidate.id) === undefined) ?? taking[0];
  facilities.setFacility(owned, hotspot.id, hotspot.allowed.find((allowed) => sameName(allowed, row)));
  return hotspot.id;
}

function sameName(a, b) {
  return facilities.facilityRequirements(a).name === facilities.facilityRequirements(b).name;
}

/**
 * A captain at sea on their own sloop, beside a shoal and keeping pace with it: `phase` is the tick
 * of the shoal's lap it starts on, `offset` how far east of the shoal's middle the boat keeps, in tiles;
 * with `anchored` set on what this gives, the boat stays where it is.
 * `crew` are the crewmates in the captain's slots, by id.
 */
function atShoal(route, { captain = sailor(), type = "sloop", facilities: built = [], crew = [], phase = 0, offset = 0 } = {}) {
  start();
  crewmates.update(captain, (state) => {
    crew.forEach((id, slot) => {
      state.recruited.push(id);
      state.met.push(id);
      state.slots[slot] = id;
    });
  });
  const owned = Sailing.giveBoat(captain, type, DOCK);
  const hotspots = built.map((one) => (Array.isArray(one) ? build(owned, ...one) : build(owned, one)));
  const refusal = Sailing.board(captain, DOCK);
  if (refusal) throw new Error(refusal);
  TaskManager.process();
  const boat = Sailing.instanceAboard(captain);
  const shoal = fleet.find((candidate) => candidate.route.name === route);
  shoals.all().splice(0, Infinity, shoal);
  const { lap } = shoal.route;
  const at = { boat, captain, owned, hotspots, shoal, offset };
  const follow = () => {
    if (at.anchored) return;
    boat.fineX = shoal.boat.fineX + at.offset * 128;
    boat.fineY = shoal.boat.fineY + (at.north ?? 0) * 128;
  };
  /** Runs `count` ticks, `each` after every one and `clicks` where the players' clicks and steps come in it: after the tasks. */
  at.tick = (count = 1, each, clicks) => {
    for (let i = 0; i < count; i++) {
      World.processCycle++;
      TaskManager.process();
      clicks?.();
      BoatManager.tick();
      follow();
      each?.(World.processCycle);
    }
  };
  /** Runs on to a tick of the shoal's lap. */
  at.runTo = (tick, each) => at.tick((tick - (World.processCycle % lap) + lap) % lap, each);
  /** The option of the net on a hotspot, clicked by a player standing by it. */
  at.click = (player, hotspot, option) => {
    const { loc } = nets.netAt(boat, hotspot);
    return clickLoc(player, boat, loc, OPTIONS[option]);
  };
  /** Has the crewmate in a slot take the facility on a hotspot, and puts them there. Gives what they say from then on. */
  at.assign = (slot, hotspot) => {
    const member = crewmates.crewAboard(boat)[slot];
    const said = [];
    const played = [];
    member.npc.forceChat = (text) => said.push(text);
    member.npc.performAnimation = (animation) => played.push([World.processCycle, animation.getId()]);
    assign.order(captain, boat, owned, member, assign.jobAt(owned, crewmates.POSITION.HOTSPOT0 + hotspot));
    at.tick(22);
    return { member, said, played };
  };
  at.leave = () => {
    if (Sailing.instanceAboard(captain)) Sailing.escape(captain);
  };
  // As it swims between two stops; a jump of the clock runs none of what comes with the ticks.
  shoal.depth = shoal.own.movingDepth === "shallow" ? 1 : 2;
  // Whole ticks before the asked one, so that the boat is beside the shoal when it comes.
  World.processCycle += lap - (World.processCycle % lap) + phase - 2;
  BoatManager.tick();
  follow();
  at.tick(2);
  return at;
}

function clickLoc(player, boat, loc, clickType) {
  const own = CacheDefinitions.getObject(loc.id);
  // A cargo hold is a multiloc whose first form is the one with its options.
  const definition = own.transforms?.length ? CacheDefinitions.getObject(own.transforms[0]) : own;
  const location = { x: boat.deckBaseX + loc.x, y: boat.deckBaseY + loc.y, z: 0 };
  return PluginManager.emitObjectInteraction({
    player, objectId: loc.id, clickType, location, handled: false, object: {},
    definition: { getName: () => definition.name, getInteractions: () => definition.actions },
  });
}

/**
 * Gives a player on a boat's deck feet: a click, sent as the client's own message, is walked to and answered as
 * it is in the game. What this gives clicks a deck loc; its `stand` puts the player on a tile of the deck and
 * `where` is the one they are on.
 */
function onFeet(player, boat) {
  ObjectDefinition.init();
  const queue = new MovementQueue(player);
  // What a step brings besides the step.
  for (const rest of ["walkToReset", "handleRegionChange", "syncWildernessStateForMovedPlayer", "drainRunEnergy"]) queue[rest] = () => {};
  const idle = { getButtonDelay: () => ({ finished: () => true }), inDuel: () => false };
  Object.assign(player, {
    getMovementQueue: () => queue, getPrivateArea: () => BoatManager.getDeck(boat), getSize: () => 1, getTeleportSerial: () => 0,
    busy: () => false, getRights: () => PlayerRights.NONE, isPlayerBot: () => false, isRunningReturn: () => false,
    getCombat: () => ({ reset() {}, setCastSpell() {}, isAnimationStalled: () => false }),
    getTimers: () => ({ has: () => false }), isNeedsPlacement: () => false, getForceMovement: () => null, endHeldPose() {},
    getTrading: () => idle, getDueling: () => idle,
  });
  const click = (loc, option, ticks = 8) => {
    new ObjectActionPacketListener().executeAction(player, loc.id, boat.deckBaseX + loc.x, boat.deckBaseY + loc.y, option);
    for (let i = 0; i < ticks; i++) {
      TaskManager.process();
      queue.process();
      TaskManager.processWalkTo(player.getIndex());
    }
  };
  click.stand = (x, y) => player.setLocation(new Location(boat.deckBaseX + x, boat.deckBaseY + y, 0));
  click.where = () => [player.getLocation().getX() - boat.deckBaseX, player.getLocation().getY() - boat.deckBaseY];
  return click;
}

/** An item from the inventory used on a deck loc. */
function useOnLoc(player, boat, loc, itemId) {
  const definition = CacheDefinitions.getObject(loc.id);
  const event = {
    player, objectId: loc.id, itemId, itemSlot: player.getInventory().getItems().findIndex((item) => item?.getId() === itemId),
    location: { x: boat.deckBaseX + loc.x, y: boat.deckBaseY + loc.y, z: 0 }, handled: false,
    object: { getDefinition: () => ({ getName: () => definition.name }) },
  };
  return PluginManager.emitItemOnObject(event);
}

/** The click on Disembark at the dock's gangplank. */
function disembark(player) {
  const dock = require(`${SAILING_DIRECTORY}/SailingContent.Sailing`).dockById(DOCK);
  PluginManager.emitObjectInteraction({
    player, objectId: 1, clickType: 1, location: dock.gangplank, handled: false, object: {},
    definition: { getName: () => "Gangplank", getInteractions: () => ["Disembark"] },
  });
}

/** Disembark on the gangplank of the dock the boat is put at, whatever comes of it after a few ticks. */
function clickAshore(at, player) {
  const { mooring } = require(`${SAILING_DIRECTORY}/SailingContent.Sailing`).dockById(DOCK);
  [at.boat.fineX, at.boat.fineY] = [mooring.fineX, mooring.fineY];
  disembark(player);
  TaskManager.process();
  TaskManager.process();
}

/**
 * A dock beside the shoal, until the test ends: Disembark lands there after `wait` ticks more, as with a castaway aboard,
 * unless the boat has drifted `off`. `landed` has the ticks somebody came ashore on.
 */
function dockAtShoal(t) {
  const port = { wait: 0, off: false, landed: [], disembark };
  const api = PluginManager.createApi("Sailing");
  api.onCustomEvent("sailing:coming-ashore", (event) => { event.wait = port.wait; });
  t.after(() => { port.wait = 0; });
  t.mock.method(Sailing, "boatNearDock", () => !port.off);
  for (const way of ["disembark", "disembarkGuest"]) {
    t.mock.method(Sailing, way, () => {
      port.landed.push(World.processCycle);
      return null;
    });
  }
  return port;
}

/** A button of a hotspot's row on the side panel: 1 lowers a net, 2 raises it. */
function clickPanel(player, hotspot, button) {
  return PluginManager.emitInterfaceActionClick({
    player, groupId: 937, childId: 25, slot: (3 + hotspot) * 4 + button, itemId: -1, buttonId: (937 << 16) | 25, action: 1, handled: false,
  });
}

/** Puts another player aboard, as Board-friend does. */
function boardGuest(at, guest) {
  const { boat, captain } = at;
  const [x, y] = [boat.fineX, boat.fineY];
  const deck = BoatManager.getDeck(boat);
  guest.setLocation(captain.getLocation().clone());
  deck.enter(guest);
  PluginManager.emitCustomEvent("sailing:guest-boarded", { player: guest, boat, owner: captain, owned: at.owned });
  [boat.fineX, boat.fineY] = [x, y];
  return guest;
}

/** Math.random answers from `values` while `run` runs, then the last of them for ever. */
function withRandom(values, run) {
  const real = Math.random;
  const left = [...values];
  Math.random = () => (left.length > 1 ? left.shift() : left[0]);
  try {
    return run();
  } finally {
    Math.random = real;
  }
}

/** A world whose action speed for `skill` is the `rate` of what this gives, until the test ends. */
function worldSpeed(t, skill) {
  const world = { rate: 1 };
  const read = PluginManager.getPluginConfig.bind(PluginManager);
  t.mock.method(PluginManager, "getPluginConfig", (key, fallback) => (key === `${skill}:tickRateMultiplier` ? world.rate : read(key, fallback)));
  return world;
}

const plain = (chat) => chat.map((line) => line.replace(/<[^>]*>/g, ""));

module.exports = {
  start, sailor, atShoal, crewmates, assign, build, clickLoc, onFeet, useOnLoc, clickAshore, dockAtShoal, clickPanel, boardGuest, withRandom, worldSpeed, plain, prompts,
  BoatManager, PluginManager, Sailing, TaskManager, World, Location, CacheDefinitions, OPTIONS, shoals, nets, DOCK,
};
