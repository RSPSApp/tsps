// Desert Treasure II, the Leviathan's lair (Scar.DesertTreasureII.js) against rsprox 1703:
// the pathfinder's spawn and clockwise walk (161087-162422), the brain holds (153849), the
// island rowboat (153488, 162740), the kill-count varp (162716) and Persten rowing out (163925-164083).
const test = require("node:test");
const assert = require("node:assert/strict");

const createScar = require("../plugins/quests/dt2/Scar.DesertTreasureII");

const BASE_X = 8192, BASE_Y = 1600; // the lair's copy of source 2056,6336

function harness() {
  let cycle = 1000;
  const tasks = [];
  const configs = new Map(), varbits = new Map();
  const messages = [], dialogues = [], animations = [], registered = [], replaced = [], added = [];

  class Location {
    constructor(x, y, z = 0) { this.x = x; this.y = y; this.z = z; }
    getX() { return this.x; }
    getY() { return this.y; }
    getZ() { return this.z; }
  }
  class Animation { constructor(id) { this.id = id; } getId() { return this.id; } }
  class Task {
    constructor(delay) { this.delay = delay; this.remaining = delay; this.running = true; }
    stop() { this.running = false; }
  }
  class CountdownTask extends Task {
    constructor(_owner, delay, action) { super(delay); this.action = action; }
    execute() { this.stop(); this.action(); }
  }
  class GameObject {
    constructor(id, location, type, face, area) { Object.assign(this, { id, location, type, face, area }); }
    getId() { return this.id; }
    getType() { return this.type; }
    getFace() { return this.face; }
    getPrivateArea() { return this.area; }
    getLocation() { return this.location; }
  }
  class DialogueChainBuilder {
    constructor() { this.dialogues = []; }
    add(dialogue) { this.dialogues.push(dialogue); return this; }
  }
  class StatementDialogue {
    constructor(index, text) { this.text = text; }
    static send(_player, text, canContinue) { dialogues.push({ text, canContinue, sent: true }); }
  }
  class ItemStatementDialogue { constructor(index, itemId, text) { Object.assign(this, { itemId, text }); } }
  class ActionDialogue { constructor(index, action) { this.action = action; } }

  const core = {
    Location, Animation, Task, CountdownTask, GameObject, DialogueChainBuilder, StatementDialogue,
    ItemStatementDialogue, ActionDialogue, PlayerDialogue: StatementDialogue,
    PrivateArea: class {}, TemplatedInstanceArea: class {}, Boundary: class {}, MultiChatboxPrompt: class {},
    ForceMovement: class {}, ForceMovementTask: class extends Task { constructor() { super(2); } execute() { this.stop(); } },
    TaskManager: { submit: (task) => tasks.push(task) },
    ChatType: { SPAM: 105 },
    ItemIdentifiers: {},
    NPC: {
      WALK_THROUGH_ENTITIES_FLAG: "movement:walk-through-entities",
      create: (id, location) => ({
        id, location, flags: new Set(), face: null, anims: [],
        getId() { return this.id; }, getLocation() { return this.location; },
        setOwner() {}, setOwnerOnly() {}, setScriptedMovement() {}, isRegistered: () => true,
        setFlag(flag) { this.flags.add(flag); }, setPositionToFace(tile) { this.face = tile; },
        performAnimation(animation) { this.anims.push(animation.getId()); },
        getMovementQueue() { const npc = this; return { reset() {}, addSteps(tile) { npc.location = tile; } }; },
      }),
    },
    World: {
      getProcessCycle: () => cycle,
      getAddNPCQueue: () => added,
      getRemoveNPCQueue: () => [],
    },
    ObjectManager: {
      objectsAt: (location) => registered.filter((object) => object.location.x === location.x && object.location.y === location.y),
      register: (object) => registered.push(object),
      replaceInPlace: (outgoing, incoming) => {
        registered.splice(registered.indexOf(outgoing), 1, incoming);
        replaced.push([outgoing.getId(), incoming.getId()]);
      },
    },
  };
  const api = { core, sendMultiChatboxPrompt: () => {} };
  const scar = createScar(api, {});

  const sender = new Proxy({}, {
    get: (_target, prop) => prop === "sendConfig" ? (id, value) => (configs.set(id, value), sender)
      : prop === "sendVarbit" ? (id, value) => (varbits.set(id, value), sender)
        : prop === "sendTypedMessage" ? (_type, text) => (messages.push(text), sender)
          : () => sender,
  });
  const player = {
    location: new Location(0, 0),
    attributes: new Map(),
    getAttribute(key) { return this.attributes.get(key); }, setAttribute(key, value) { this.attributes.set(key, value); },
    getPacketSender: () => sender,
    getLocation() { return this.location; },
    moveTo(location) { this.location = location; },
    sendMessage: (text) => messages.push(text),
    performAnimation: (animation) => animations.push(animation.getId()),
    setUntargetable() {},
    getMovementQueue() { return { reset() { return this; }, setBlockMovement() { return this; } }; },
    getDialogueManager: () => ({
      reset() {},
      startDialogues(builder) {
        for (const dialogue of builder.dialogues) {
          if (dialogue.action) dialogue.action.execute();
          else dialogues.push({ text: dialogue.text, itemId: dialogue.itemId });
        }
      },
    }),
  };
  const area = {
    entities: [],
    tile: (x, y, z = 0) => new Location(BASE_X + x, BASE_Y + y, z),
    getBaseX: () => BASE_X, getBaseY: () => BASE_Y,
    add(entity) { this.entities.push(entity); }, remove(entity) { this.entities = this.entities.filter((e) => e !== entity); },
    isDestroyed: () => false,
    getTemplateObject: () => null,
  };
  const source = (x, y) => [BASE_X + x - 2056, BASE_Y + y - 6336];
  function tick(count = 1) {
    for (let i = 0; i < count; i++) {
      cycle++;
      for (const task of [...tasks]) {
        if (!task.running) { tasks.splice(tasks.indexOf(task), 1); continue; }
        if (--task.remaining > 0) continue;
        task.remaining = task.delay;
        task.execute();
        if (!task.running) tasks.splice(tasks.indexOf(task), 1);
      }
    }
  }
  return { scar, player, area, source, tick, configs, varbits, messages, dialogues, animations, registered, replaced,
    setCycle: (value) => { cycle = value; }, getCycle: () => cycle };
}

test("the enraged Leviathan's pathfinder spawns north-west and walks clockwise round the boss (1703:161087-162422)", () => {
  const h = harness();
  const npc = h.scar.spawnLeviathanPathfinder(h.player, h.area);
  assert.equal(npc.getId(), 12220, "Abyssal pathfinder, not the Scar's cerebral pathfinder");
  assert.deepEqual([npc.location.x, npc.location.y], h.source(2074, 6377), "live 8250,713 = 2074,6377");
  assert.deepEqual(npc.anims, [10296]);
  assert.ok(npc.face.x > npc.location.x && npc.face.y === h.source(2087, 6378)[1], "it faces east along its lane");
  const walked = [];
  const step = () => { h.tick(); h.scar.stepLeviathanPathfinder(h.area, npc); walked.push([npc.location.x, npc.location.y]); };
  step(); step();
  assert.deepEqual(walked.at(-1), h.source(2074, 6377), "still for the first two ticks");
  step();
  assert.deepEqual(walked.at(-1), h.source(2075, 6377), "the first step three ticks after the spawn (1703 [8572] -> [8575])");
  for (let i = 0; i < 11; i++) step();
  assert.deepEqual(walked.at(-1), h.source(2086, 6377), "one tile a tick east to 2086,6377");
  step();
  assert.deepEqual(walked.at(-1), h.source(2086, 6376), "then south (1703 [8587])");
  for (let i = 0; i < 11; i++) step();
  assert.deepEqual(walked.at(-1), h.source(2086, 6365));
  step();
  assert.deepEqual(walked.at(-1), h.source(2085, 6365), "then west along the south side (1703 [8599])");
});

test("the pathfinder's aura reaches two tiles round its centre", () => {
  const h = harness();
  const npc = h.scar.spawnLeviathanPathfinder(h.player, h.area);
  const at = (x, y) => { const [ix, iy] = h.source(x, y); return { getX: () => ix, getY: () => iy }; };
  assert.equal(h.scar.inLeviathanPathfinderAura(npc, at(2077, 6378)), true);
  assert.equal(h.scar.inLeviathanPathfinderAura(npc, at(2078, 6378)), false);
});

test("the brain holds fall away into wall 49224 and take one use (1703:153849)", () => {
  const h = harness();
  let fights = 0;
  h.scar.useBrainHolds(h.player, h.area, h.area.tile(15, 32), () => fights++);
  h.scar.useBrainHolds(h.player, h.area, h.area.tile(15, 32), () => fights++);
  assert.deepEqual(h.animations, [828]);
  h.tick();
  assert.equal(fights, 1);
  assert.deepEqual(h.messages, ["The brain holds fall away as you use them."]);
  const wall = h.registered.find((object) => object.getId() === 49224);
  assert.deepEqual([wall.location.x, wall.location.y], h.source(2070, 6368));
});

test("the island rowboat is the Escape boat before the kill and inert after (1703:153488, 162740)", () => {
  const h = harness();
  const boat = h.scar.setLairBoat(h.area, false);
  assert.equal(boat.getId(), 49215);
  assert.equal(boat.getFace(), 3);
  assert.deepEqual([boat.location.x, boat.location.y], h.source(2065, 6371));
  h.scar.setLairBoat(h.area, true);
  assert.deepEqual(h.replaced, [[49215, 49216]]);
});

test("the quest kill sends the Leviathan kill-count varp 3968 (1703:162716)", () => {
  const h = harness();
  h.scar.announceLeviathanKill(h.player);
  assert.equal(h.configs.get(3968), 1);
  assert.equal(h.player.getAttribute("leviathan:kills"), 1);
});

test("Persten rows out over the second hop: box and fade, Persten, then the box to continue (1703:163925-164083)", () => {
  const h = harness();
  let arrived = 0;
  h.scar.perstenRowsOut(h.player, () => arrived++);
  h.tick(1);
  assert.equal(h.dialogues.length, 0);
  h.tick(1);
  assert.deepEqual(h.dialogues.at(-1), { text: h.scar.PERSTEN_ROWS_OUT.text, canContinue: false, sent: true },
    "the second hop opens the box without a continue");
  h.tick(1);
  assert.equal(h.varbits.get(6719), 2, "the minimap goes a tick later");
  h.tick(2);
  assert.equal(arrived, 1, "Persten is there three ticks after the box");
  h.tick(1);
  assert.equal(h.dialogues.at(-1).text, h.scar.PERSTEN_ROWS_OUT.text, "the box again, to continue");
  assert.equal(h.varbits.get(6719), 0);
});
