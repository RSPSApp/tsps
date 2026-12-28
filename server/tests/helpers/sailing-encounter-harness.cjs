// Ocean encounters met from a real skiff's deck (sailing-ocean-man, sailing-giant-clam, sailing-castaway): the boat, dialogues, tasks and items are the
// server's; the player walks a tile a tick and NPCs step at once. `tick()` runs a tick as the world does: tasks, the
// encounters, the player's turn (a click, then a step).
const assert = require("node:assert/strict");
const { Server } = require("../../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../../dist/game/cache/CachePipeline");
const { BoatMoveMode } = require("../../dist/game/content/sailing/Boat");
const { BoatManager } = require("../../dist/game/content/sailing/BoatManager");
const { Sailing } = require("../../dist/game/content/sailing/Sailing");
const { Item } = require("../../dist/game/model/Item");
const { Location } = require("../../dist/game/model/Location");
const { Skill } = require("../../dist/game/model/Skill");
const { DialogueManager } = require("../../dist/game/model/dialogues/DialogueManager");
const { TaskManager } = require("../../dist/game/task/TaskManager");
const { World } = require("../../dist/game/World");
const { PluginManager } = require("../../dist/plugins/PluginManager");
const encounters = require("../../plugins/skills/sailing/ClueTurtle.Sailing");
const { boatType } = require("../../plugins/skills/sailing/SailingContent.Sailing");
const { runs: trialRuns } = require("../../plugins/skills/sailing/barracudatrials/Common.BarracudaTrials");

const INDEX = 7;
const NORTH = 1024;
const TILE = 100;

/** A repeatable stand-in for Math.random. */
function seeded(seed = 1) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function clearTasks() {
  while (TaskManager.pendingTasks.shift() != null);
  TaskManager.activeTasks.length = 0;
}

function createHarness() {
  CachePipeline.initialize();
  clearTasks();
  const real = { getPlayers: World.getPlayers, instanceAboard: Sailing.instanceAboard, activeBoat: Sailing.activeBoat, ownedOf: Sailing.ownedOf };
  const h = { now: 0, level: 77, slots: 28, questDone: true, npcs: [], log: [], handlers: {}, events: [] };
  const skiff = boatType("skiff");
  const boat = BoatManager.spawn(INDEX, { ...skiff, stats: { baseSpeed: 320, speedCap: 384, speedBoostDuration: 30 } },
    { fineX: TILE * 128 + 64, fineY: TILE * 128 + 64, level: 0, angle: NORTH });
  boat.helmPlayerId = INDEX;
  boat.moveMode = BoatMoveMode.Full;
  h.boat = boat;

  /** Somebody on the deck, by default at the helm. */
  h.sailor = (deckX = 4, deckY = 5) => {
    let at = new Location(boat.deckBaseX + deckX, boat.deckBaseY + deckY, 1);
    const note = (what, value) => h.log.push([h.now, what, value]);
    const sender = new Proxy({}, {
      get: (_target, key) => (...args) => {
        if (key === "sendSoundEffect") note("sound", args[0]);
        if (key === "sendVarbit") note("varbit", args);
        if (key === "sendInterfaceRemoval") note("closes the box", 0);
        if (key === "closeChatForPlayerAction") note("closes the chat", 0);
        return key === "isChatboxInterface" ? true : sender;
      },
    });
    const who = {
      registered: true, aboard: true, hitpoints: 99, route: [], items: [], messages: [], attributes: {},
      /** What the inventory holds, by slot: items with getId() and getAmount(). */
      bag: [],
      getAttribute: (key) => who.attributes[key],
      setAttribute: (key, value) => { who.attributes[key] = value; },
      getIndex: () => INDEX,
      getUsername: () => "Sailor",
      getDisplayName: () => "Sailor",
      isPlayer: () => true,
      isRegistered: () => who.registered,
      getHitpoints: () => who.hitpoints,
      getArea: () => (who.aboard ? BoatManager.getDeck(boat) : null),
      getPrivateArea: () => null,
      getLocation: () => at,
      getSize: () => 1,
      step() { if (who.route.length) at = who.route.shift(); },
      walkTo(x, y) {
        who.route = [];
        let [cx, cy] = [at.getX(), at.getY()];
        while (cx !== x || cy !== y) {
          cx += Math.sign(x - cx);
          cy += Math.sign(y - cy);
          who.route.push(new Location(cx, cy, 1));
        }
      },
      getMovementQueue: () => ({ reset: () => { who.route = []; }, isMovings: () => who.route.length > 0, size: () => who.route.length }),
      setPositionToFace: (tile) => { who.facing = [tile.getX(), tile.getY()]; },
      sendMessage: (text) => who.messages.push(text),
      performAnimation: (animation) => note("player", animation.getId()),
      getSkillManager: () => ({
        getCurrentLevel: (skill) => (skill === Skill.SAILING ? h.level : 1),
        addExperiences: (skill, amount) => { assert.equal(skill, Skill.SAILING); note("experience", amount); },
      }),
      getInventory: () => ({
        getFreeSlots: () => h.slots,
        canTake: () => h.slots > 0,
        getItems: () => who.bag,
        deleteAtSlot: (slot, amount) => {
          const left = who.bag[slot].getAmount() - amount;
          who.bag[slot] = left > 0 ? new Item(who.bag[slot].getId(), left) : undefined;
          note("takes", slot);
        },
        forceAdd: (_player, item) => { who.items.push([item.getId(), item.getAmount()]); note("item", item.getId()); },
      }),
      getPacketSender: () => sender,
      getLocalPlayers: () => [],
    };
    const dialogues = new DialogueManager(who);
    who.getDialogueManager = () => dialogues;
    /** The line in the chatbox: its text, after "npc: " for an NPC's. */
    who.line = () => {
      const entry = dialogues.getCurrent();
      return entry?.getText && `${entry.getNpcId ? "npc: " : ""}${entry.getText()}`;
    };
    who.continue = () => dialogues.advance();
    return who;
  };
  const player = h.sailor();
  h.player = player;
  World.getPlayers = () => ({ get: (index) => (index === INDEX ? player : undefined), forEach: (run) => run(player) });
  Sailing.instanceAboard = (who) => (who === player && player.aboard ? boat : undefined);
  Sailing.activeBoat = () => undefined;
  Sailing.ownedOf = (of) => (of === boat ? {} : undefined);

  const realCore = PluginManager.getCoreApi();
  const core = { ...realCore,
    Sailing,
    PathFinder: { calculateWalkRoute: (who, x, y) => who.walkTo(x, y) },
    PluginManager: { emitCustomEvent: (name, request) => { if (name === "quest:is-complete") request.complete = h.questDone; } },
    BoatManager: Object.assign(Object.create(BoatManager), {
      all: () => [boat],
      isSailable: () => true,
    }),
    World: { getPlayers: () => World.getPlayers(), getRemoveNPCQueue: () => ({ push: (npc) => { npc.gone = h.now; } }) },
  };
  encounters.register({
    core,
    spawnNpc: (definition) => {
      let at = new Location(definition.x, definition.y, definition.z);
      const index = h.npcs.length + 1;
      const npc = {
        id: definition.id, steps: [], crawling: false, born: h.now,
        getId: () => definition.id,
        getSize: () => 1,
        getLocation: () => at,
        isRegistered: () => npc.gone === undefined,
        setCrawling: (crawling) => { npc.crawling = crawling; },
        setScriptedMovement() {}, setFlag() {},
        isPlayer: () => false, isNpc: () => true, getAsNpc: () => npc, getIndex: () => index, getArea: () => null, setArea() {}, walkTo() {}, setSpawnPosition: (tile) => { npc.home = [tile.getX(), tile.getY()]; },
        performAnimation: (animation) => h.log.push([h.now, "npc", animation.getId()]),
        getMovementQueue: () => ({ reset() {}, size: () => 0, walkStep: (dx, dy) => { npc.steps.push(h.now); at = new Location(at.getX() + dx, at.getY() + dy, 0); } }),
      };
      h.npcs.push(npc);
      return npc;
    },
    emitCustomEvent: (name, payload) => { h.events.push([h.now, name, payload]); },
    removeNpc: (npc) => { npc.gone = h.now; },
    onServerStartup() {}, onPlayerLogout() {}, onPlayerLogin: (run) => { h.handlers.login = run; },
    onItemOnNpc: (run) => { h.handlers.item = run; },
    onCustomEvent: (name, run) => { (h.handlers.events ??= {})[name] ??= []; h.handlers.events[name].push(run); }, persistAttribute() {},
    registerCommand: (name, run) => { h.handlers[name] = run; },
    onNpcRoute: (run) => { h.handlers.route = run; },
    onAnyNpcInteraction: (actions) => { h.handlers.any = actions; },
    onNpcInteraction: (name, actions) => { h.handlers[name] = actions; },
  });

  h.tick = (action) => {
    TaskManager.process();
    encounters.onTick(() => 0.999); // no encounter of its own
    action?.();
    player.step();
    h.now++;
  };
  /** Runs ticks up to `last`, doing `actions[tick]` in the player's turn. */
  h.play = (last, actions = {}) => { while (h.now <= last) h.tick(actions[h.now]); };
  h.at = (what) => h.log.filter(([, kind]) => kind === what).map(([tick, , value]) => [tick, value]);
  /** A sea tile `ahead` tiles past the front of the deck, where the player ends up for something ahead. */
  h.ahead = (ahead) => {
    const bow = boat.deckTileToWorld(boat.deckBaseX + 4, boat.deckBaseY + 2);
    return { x: bow.x, y: bow.y + ahead, z: 0 };
  };
  /** Sails for one encounter interval with the list's roll at `share` (0 to 1). */
  h.sail = (share, random = 0.5) => {
    encounters.timers.delete(player);
    const values = [0, share];
    for (let i = 0; i < 120; i++) encounters.onTick(() => values.shift() ?? random);
  };
  h.inTrial = (on) => (on ? trialRuns.set(player, {}) : trialRuns.delete(player));
  h.dispose = () => {
    trialRuns.delete(player);
    Object.assign(World, { getPlayers: real.getPlayers });
    Object.assign(Sailing, { instanceAboard: real.instanceAboard, activeBoat: real.activeBoat, ownedOf: real.ownedOf });
    BoatManager.dispose(boat);
    clearTasks();
  };
  return h;
}

module.exports = { createHarness, seeded };
