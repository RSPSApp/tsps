// Run after `yarn build`: node --test tests/ferries.test.cjs
const assert = require("node:assert/strict");
const { test, before, beforeEach } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Location } = require("../dist/game/model/Location");
const { Item } = require("../dist/game/model/Item");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { Player } = require("../dist/game/entity/impl/player/Player");
const Ferries = require("../plugins/world/Ferries.plugin");
const BarnabyFerry = require("../plugins/world/BarnabyFerry.plugin");
const freeToAct = require("./free-to-act.cjs");

const { Common, Voyages, Routes } = Ferries._test;
const npcId = (name) => CacheDefinitions.getNpcId(name);

let tasks = [];
let quests = { complete: new Set(), started: new Set() };
const starts = [];
const arrivals = [];
const prompts = [];
const hooks = { npc: [], object: [], events: new Map(), conditions: [], variants: [], logout: [], shutdown: [] };

class Task {
  constructor(delay, key) {
    this.delay = delay;
    this.key = key;
    this.running = true;
    this.elapsed = 0;
  }

  stop() {
    this.running = false;
  }
}

class CountdownTask extends Task {
  constructor(key, ticks, action) {
    super(ticks, key);
    this.action = action;
  }

  execute() {
    this.stop();
    this.action();
  }
}

class TemplatedInstanceArea {
  setChunk() {}

  tile() {
    return new Location(3064, 3208, 1);
  }

  enter(player) {
    player.area = this;
  }

  leave(player, logout) {
    player.area = null;
    this.postLeave(player, logout);
  }

  postLeave() {}
}

const api = {
  core: {
    CacheDefinitions, Location, ItemDefinition, Equipment, ItemIdentifiers, Task, CountdownTask, TemplatedInstanceArea,
    ChatType: { SPAM: "spam" },
    TaskManager: { submit: (task) => tasks.push(task), cancelTasks: (key) => tasks.forEach((task) => task.key === key && task.stop()) },
    StatementDialogue: class {
      constructor(index, text) { this.text = text; }
      static send(player, text) { player.sent.boxes.push(text); }
    },
    DialogueChainBuilder: class { add(entry) { this.entry = entry; return this; } },
    TeleportHandler: { checkReqs: () => true, destinationAllowed: () => true, teleport: () => assert.fail("a ferry must not cast a teleport") },
    TeleportType: { NORMAL: "NORMAL" },
    WeaponInterfaceManager: { sendCategoryText: (player) => player.sent.tabs.push(["category", 0, 593]) },
  },
  // Named hooks (Andras's Travel) are tested in andras-boat.test.cjs.
  sendMultiChatboxPrompt: (player, title, ...pairs) => prompts.push({ player, title, pairs }),
  onNpcInteraction: (handler) => { if (typeof handler === "function") hooks.npc.push(handler); },
  onNpcDialogueVariant: (handler) => hooks.variants.push(handler),
  onPlayerLogin() {},
  persistAttribute() {},
  onObjectInteraction: (handler) => hooks.object.push(handler),
  onObjectRoute: () => {},
  onNpcDialogueCondition: (handler) => hooks.conditions.push(handler),
  onCustomEvent: (name, handler) => hooks.events.set(name, [...(hooks.events.get(name) ?? []), handler]),
  onPlayerLogout: (handler) => hooks.logout.push(handler),
  onServerShutdown: (handler) => hooks.shutdown.push(handler),
  emitCustomEvent: (name, request) => {
    if (name === "ferries:arrived") arrivals.push(request);
    if (name === "quest:is-complete") request.complete = quests.complete.has(request.key);
    if (name === "quest:is-started") request.started = quests.started.has(request.key);
    if (name === "npc-dialogue:start") {
      starts.push(request);
      request.handled = true;
    }
    for (const handler of hooks.events.get(name) ?? []) handler(request);
  },
};

function tick(count = 1) {
  for (let i = 0; i < count; i++) {
    for (const task of [...tasks]) {
      if (!task.running) continue;
      if (++task.elapsed >= task.delay) {
        task.elapsed = 0;
        task.execute();
      }
    }
  }
  tasks = tasks.filter((task) => task.running);
}

function createPlayer({ at = new Location(3046, 3236, 0), items = [], worn = [], coins = 0 } = {}) {
  const inventory = Array.from({ length: 28 }, () => new Item(-1, 0));
  items.forEach((id, index) => { inventory[index] = new Item(id, 1); });
  if (coins) inventory[27] = new Item(ItemIdentifiers.COINS, coins);
  const equipment = Array.from({ length: 14 }, () => new Item(-1, 0));
  for (const id of worn) equipment[ItemDefinition.forId(id).getEquipmentType().getSlot()] = new Item(id, 1);
  const sent = { messages: [], spam: [], boxes: [], interfaces: [], scripts: [], anims: [], subs: [], closed: [], songs: [], jingles: [], shown: [], varbits: new Map(), configs: new Map(), sounds: [], removals: 0, tabs: [] };
  let location = at;
  let blocked = false;
  let registered = true;
  const sender = {
    sendTypedMessage: (type, text) => { sent.spam.push(text); return sender; },
    sendSong: (id) => { sent.songs.push(id); return sender; },
    sendSoundEffect: (id) => { sent.sounds.push(id); return sender; },
    sendConfig: (id, value) => { sent.configs.set(id, value); return sender; },
    sendJingle: (id, length, options) => { sent.jingles.push(id); sent.silenceFirst = options?.silenceFirst; return sender; },
    sendInterface: (id) => { sent.interfaces.push(id); return sender; },
    sendClientScript: (id, ...args) => { sent.scripts.push([id, ...args]); return sender; },
    sendInterfaceScript: (id, args) => { sent.scripts.push([id, ...args]); return sender; },
    sendInterfaceAnimation: (uid, seq) => { sent.anims.push([uid, seq]); return sender; },
    sendInterfaceDisplayState: (uid, hide) => { if (!hide) sent.shown.push(uid); return sender; },
    sendSubInterface: (uid, id, type, options) => { sent.subs.push({ uid, id, options }); return sender; },
    getSubInterfaceAt: (uid) => sent.fadeMount?.uid === uid ? sent.fadeMount : undefined,
    mountSubInterface: (uid, id, type, options) => {
      const mount = { uid, id, type };
      if (uid === ((161 << 16) | 1)) sent.fadeMount = mount;
      sent.subs.push({ uid, id, options });
      return mount;
    },
    closeSubInterfaceMount: (mount) => {
      if (sent.fadeMount !== mount) return false;
      sent.fadeMount = null;
      sent.closed.push(mount.uid);
      return true;
    },
    closeSubInterface: (uid) => {
      sent.closed.push(uid);
      if (uid === ((161 << 16) | 1)) sent.fadeMount = null;
      return sender;
    },
    sendInterfaceRemoval: () => { sent.removals++; return sender; },
    sendTabInterface: (tab, group) => { sent.tabs.push(["mount", tab, group]); return sender; },
    sendGameframeTabSetup: (group) => { sent.tabs.push(["setup", null, group]); return sender; },
    sendVarbit: (id, value) => { sent.varbits.set(id, value); return sender; },
  };
  const container = (slots) => ({
    get: (slot) => slots[slot],
    getItems: () => slots,
    getValidItems: () => slots.filter((item) => item && item.getId() > 0 && item.getAmount() > 0),
    getAmount: (id) => slots.reduce((sum, item) => sum + (item.getId() === id ? item.getAmount() : 0), 0),
    deleteNumber: (id, amount) => { const item = slots.find((slot) => slot.getId() === id); item.setAmount(item.getAmount() - amount); },
    refreshItems: () => {},
  });
  const movement = { reset: () => movement, setBlockMovement: (value) => { blocked = value; return movement; } };
  return freeToAct({
    sent,
    area: null,
    get blocked() { return blocked; },
    getLocation: () => location,
    moveTo: (target) => { location = target; },
    getInventory: () => container(inventory),
    getEquipment: () => container(equipment),
    getPacketSender: () => sender,
    getMovementQueue: () => movement,
    getForceMovementGeneration: () => 0,
    getDialogueManager: () => ({ reset() {}, startDialogues(chain) { sent.boxes.push(chain.entry.text); } }),
    getSpellbook: () => ({ getInterfaceId: () => 218 }),
    setUntargetable() {},
    isRegistered: () => registered,
    setRegistered: (value) => { registered = value; },
    sendMessage: (text) => sent.messages.push(text),
    setPositionToFace: (target) => { sent.faced = [target.getX(), target.getY(), target.getZ()]; },
  });
}

function npc(name, x = 0, y = 0) {
  const id = npcId(name);
  const definition = CacheDefinitions.getNpc(id);
  return { id, location: new Location(x, y, 0), definition };
}

/** A click on an NPC option by label: the transformed definition carries the label and name. */
function click(player, name, label, { gameval = null, at = [0, 0] } = {}) {
  const base = gameval ? npcId(gameval) : -1;
  const actions = [null, null, label, null, null];
  const event = {
    player,
    npc: { getId: () => base, getLocation: () => new Location(at[0], at[1], 0) },
    npcId: base,
    clickType: 3,
    definition: { getName: () => name, getActions: () => actions, getId: () => base },
    handled: false,
  };
  for (const handler of hooks.npc) handler(event);
  return event;
}

const at = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  ObjectDefinition.init();
  Ferries.register(api);
  // The monks' item rule is the Entrana plugin's ("entrana:check-items"); only that hook is wired here.
  require("../plugins/npcs/Entrana.plugin").register(new Proxy({
    ...api,
    onNpcDialogueVariant() {}, onNpcDialogueCondition() {}, onPlayerLogin() {}, onPlayerLogout() {},
    onCustomEvent: (name, handler) => { if (name === "entrana:check-items") api.onCustomEvent(name, handler); },
  }, { get: (target, key) => target[key] ?? (() => {}) }));
  BarnabyFerry.register({ ...api, onNpcInteraction() {}, onNpcDialogueVariant() {}, onNpcDialogueCondition() {}, onCustomEvent() {} });
});

beforeEach(() => {
  tasks = [];
  starts.length = 0;
  arrivals.length = 0;
  quests = { complete: new Set(), started: new Set() };
});

test("Take-boat to Entrana: the captured search line, ship_journey route 1, the deck fourteen ticks later", () => {
  const player = createPlayer();
  click(player, "Monk of Entrana", "Take-boat", { gameval: "shipmonk" });
  assert.deepEqual(player.sent.messages, ["After a quick search, the monk smiles at you and allows you to board."]);
  assert.deepEqual(player.sent.interfaces, [299]);
  // toplevel_mainmodal_open first: ship_journey's brown fills the screen (rev241/242 captures).
  const journey = [[2524, 0x2a1e06, 0], [1131, 1]];
  assert.deepEqual(player.sent.scripts, journey);
  assert.deepEqual(player.sent.songs, [147]);
  assert.deepEqual(player.sent.jingles, [172]);
  assert.ok(player.area, "at sea on the ship instance");
  assert.ok(player.blocked);
  assert.equal(click(player, "Monk of Entrana", "Take-boat", { gameval: "shipmonk" }).handled, true);
  assert.deepEqual(player.sent.scripts, journey, "a second click while sailing does nothing");
  tick(13);
  assert.deepEqual(at(player), [3064, 3208, 1]);
  tick(1);
  assert.deepEqual(at(player), [2834, 3331, 1]);
  assert.deepEqual(player.sent.boxes, ["The ship arrives at Entrana."]);
  assert.deepEqual(player.sent.scripts, [...journey, [2524, -1, -1]], "landing clears the background for the next modal");
  assert.equal(player.blocked, false);
  assert.equal(player.area, null);
});

test("landing re-mounts each side tab on its slot, re-sends its setup and announces it", (t) => {
  const mounted = [];
  const previous = hooks.events.get("gameframe:tab-mounted");
  hooks.events.set("gameframe:tab-mounted", [(event) => {
    mounted.push(event.group);
    event.player.sent.tabs.push(["mounted", null, event.group]);
  }]);
  t.after(() => previous
    ? hooks.events.set("gameframe:tab-mounted", previous)
    : hooks.events.delete("gameframe:tab-mounted"));
  const player = createPlayer();
  click(player, "Monk of Entrana", "Take-boat", { gameval: "shipmonk" });
  tick(14);
  for (const [slot, group] of [[79, 149], [80, 387], [77, 320], [78, 629], [86, 182], [87, 116], [88, 216], [89, 239]]) {
    const mountAt = player.sent.tabs.findIndex(([kind, tab, mountedGroup]) => kind === "mount" && tab === slot && mountedGroup === group);
    const setupAt = player.sent.tabs.findIndex(([kind, , setupGroup]) => kind === "setup" && setupGroup === group);
    const mountedAt = player.sent.tabs.findIndex(([kind, , mountedGroup]) => kind === "mounted" && mountedGroup === group);
    assert.ok(mountAt >= 0, `group ${group} is mounted again on slot ${slot}`);
    assert.ok(setupAt > mountAt, `group ${group} gets its login setup after the mount`);
    assert.equal(mountedAt, setupAt + 1, `group ${group} is announced straight after its setup`);
  }
  assert.deepEqual(mounted, [320, 629, 149, 387, 182, 116, 216, 239],
    "one tab-mounted event per re-mounted content tab");
  const combatAt = player.sent.tabs.findIndex(([kind, tab, group]) => kind === "mount" && tab === 0 && group === 593);
  assert.deepEqual(player.sent.tabs[combatAt + 1], ["category", 0, 593],
    "the combat tab's category text follows its re-mount (rsprox 239/04283 t113)");
});

test("a back-to-back trip keeps its own fade when the previous trip's delayed close fires", () => {
  const player = createPlayer({ at: new Location(3661, 3849, 0) });
  const overlay = (161 << 16) | 1;
  assert.equal(Voyages.travel(player, "lithkren"), true);
  tick(5);
  assert.equal(player.blocked, false, "the first trip unlocked the controls");

  assert.equal(Voyages.travel(player, "lithkren-back"), true, "the return trip starts immediately");
  const closedBefore = player.sent.closed.filter((uid) => uid === overlay).length;
  tick(2);
  assert.equal(player.sent.closed.filter((uid) => uid === overlay).length, closedBefore,
    "the first trip's delayed close must not remove the return trip's fade");

  tick(5);
  assert.equal(player.sent.closed.filter((uid) => uid === overlay).length, closedBefore + 1,
    "the return trip closes its own fade at +7");
});

test("the monks turn back weapons or armour, worn or carried, with the transcript's own refusal", () => {
  const sword = ItemIdentifiers.BRONZE_SHORTSWORD;
  const armed = createPlayer({ items: [sword] });
  click(armed, "Monk of Entrana", "Take-boat", { gameval: "shipmonk1_b" });
  assert.equal(armed.sent.interfaces.length, 0, "no boat");
  const steps = [
    { type: "condition", text: "If the player has a forbidden item dedicated to Saradomin:", steps: [{ npc: "saradomin" }] },
    { type: "condition", text: "If the player has a forbidden item:", steps: [{ npc: "NO WEAPONS OR ARMOUR" }] },
  ];
  assert.deepEqual(starts.at(-1).select(steps), [{ npc: "NO WEAPONS OR ARMOUR" }]);

  const answer = (player, text) => hooks.conditions.map((handler) => handler({ player, definition: { getName: () => "Monk of Entrana" }, text })).find((value) => value != null);
  assert.equal(answer(armed, "If the player has a forbidden item:"), true);
  assert.equal(answer(armed, "If the player does not have any forbidden items:"), false);
  const clean = createPlayer({ items: [ItemIdentifiers.LOBSTER, ItemIdentifiers.LAW_RUNE] });
  assert.equal(answer(clean, "If the player does not have any forbidden items:"), true);
  assert.equal(answer(clean, "If the player has not taken the boat to entrana during their current login session:"), true);
  const worn = createPlayer({ worn: [ItemIdentifiers.BRONZE_FULL_HELM] });
  assert.equal(answer(worn, "If the player has a forbidden item:"), true);
});

test("ice gloves, worn or carried, board for Entrana (Wiki, Heroes' Quest: \"keep the gloves\")", () => {
  for (const setup of [{ worn: [ItemIdentifiers.ICE_GLOVES] }, { items: [ItemIdentifiers.ICE_GLOVES] }]) {
    const player = createPlayer(setup);
    click(player, "Monk of Entrana", "Take-boat", { gameval: "shipmonk1_b" });
    assert.ok(player.sent.interfaces.length > 0, `the boat for ${JSON.stringify(setup)}`);
  }
});

test("a Saradomin weapon is turned back too, and answers the transcript's Saradomin condition", () => {
  const player = createPlayer({ items: [ItemIdentifiers.SARADOMIN_SWORD] });
  click(player, "Monk of Entrana", "Take-boat", { gameval: "shipmonk1_b" });
  assert.equal(player.sent.interfaces.length, 0, "no boat");
  const answer = (text) => hooks.conditions.map((handler) => handler({ player, definition: { getName: () => "Monk of Entrana" }, text })).find((value) => value != null);
  assert.equal(answer("If the player has a forbidden item dedicated to Saradomin:"), true);
});

test("a thrown dart, an impling jar, and supply crates are turned back, each answering its own condition", () => {
  const named = (name) => [...CacheDefinitions.getObjNames()].find(([id]) => CacheDefinitions.getItem(id).name?.toLowerCase() === name.toLowerCase() && CacheDefinitions.getItem(id).noteTemplate < 0)?.[0];
  for (const [name, condition] of [
    ["Rune dart", "If the player has a forbidden item:"],
    ["Dragon impling jar", "If the player has an impling jar which may contain something dangerous:"],
    ["Extra supply crate", "If the player has a supply crate:"],
    ["Supply crate", "If the player has a supply crate:"],
  ]) {
    const player = createPlayer({ items: [named(name)] });
    click(player, "Monk of Entrana", "Take-boat", { gameval: "shipmonk1_b" });
    assert.equal(player.sent.interfaces.length, 0, `no boat with a ${name}`);
    const answer = (text) => hooks.conditions.map((handler) => handler({ player, definition: { getName: () => "Monk of Entrana" }, text })).find((value) => value != null);
    assert.equal(answer(condition), true, `${name}: ${condition}`);
    if (name !== "Rune dart") assert.equal(answer("If the player has a forbidden item:"), false, `${name} is no weapon`);
  }
});

test("an item rule that refuses without naming a reason still refuses", () => {
  const refuse = (request) => { request.handled = true; request.allowed = false; request.reason = null; };
  const rule = hooks.events.get("entrana:check-items");
  hooks.events.set("entrana:check-items", [refuse]);
  try {
    const player = createPlayer({ items: [ItemIdentifiers.LOBSTER] });
    click(player, "Monk of Entrana", "Take-boat", { gameval: "shipmonk1_b" });
    assert.equal(player.sent.interfaces.length, 0, "no boat");
  } finally {
    hooks.events.set("entrana:check-items", rule);
  }
});

test("with no Entrana item rule answering, the monks refuse everyone, as the balloon does", () => {
  const rule = hooks.events.get("entrana:check-items");
  hooks.events.delete("entrana:check-items");
  try {
    const player = createPlayer({ items: [ItemIdentifiers.LOBSTER] });
    click(player, "Monk of Entrana", "Take-boat", { gameval: "shipmonk1_b" });
    assert.equal(player.sent.interfaces.length, 0, "no boat");
  } finally {
    hooks.events.set("entrana:check-items", rule);
  }
});

test("the transcript's travel steps sail; Jarvald's paid trip takes 1,000 coins first", () => {
  const player = createPlayer({ at: new Location(3041, 3202, 0) });
  const step = (stepId, extra = {}) => {
    const event = { player, startedOn: player.getLocation(), stepId, handled: false, npcId: -1, ...extra };
    for (const handler of hooks.events.get("npc-dialogue:action")) handler(event);
    return event;
  };
  const event = step("XkS9kZ");
  assert.equal(event.handled, true);
  assert.equal(event.end, true, "the transcript stops; the voyage says the ship arrives");
  assert.deepEqual(player.sent.scripts, [[2524, 0x2a1e06, 0], [1131, 10]]);
  tick(11);
  assert.deepEqual(at(player), [2663, 2676, 1]);

  const paying = createPlayer({ at: new Location(2621, 3683, 0), coins: 1500 });
  const paid = { player: paying, startedOn: paying.getLocation(), stepId: "uqNLqh", handled: false };
  for (const handler of hooks.events.get("npc-dialogue:action")) handler(paid);
  assert.equal(paying.getInventory().getAmount(ItemIdentifiers.COINS), 500);
  tick(7);
  assert.deepEqual(at(paying), [2545, 3761, 0]);
});

test("the Sailor's longship needs the Fremennik Trials, then sails under misc_shipjourney as captured", () => {
  const player = createPlayer({ at: new Location(2629, 3693, 0) });
  click(player, "Sailor", "Miscellania");
  assert.equal(starts.at(-1).variant, "before-the-fremennik-trials");
  assert.equal(player.sent.interfaces.length, 0);

  quests.complete.add("fremennik_trials");
  click(player, "Sailor", "Miscellania");
  assert.deepEqual(player.sent.spam, ["You board the longship..."]);
  assert.deepEqual(player.sent.interfaces, [CacheDefinitions.getInterfaceId("misc_shipjourney")]);
  assert.deepEqual(player.sent.anims, [[CacheDefinitions.getComponentId("misc_shipjourney:misc_shipmodel"), CacheDefinitions.getSeqId("misc_shipjourney_to_misc")]]);
  assert.deepEqual(player.sent.scripts, [[2524, 4404769, 0]]);
  assert.deepEqual(player.sent.jingles, [171]);
  tick(7);
  assert.deepEqual(at(player), [2581, 3845, 0]);
  assert.deepEqual(player.sent.spam, ["You board the longship...", "The ship arrives at Miscellania."]);
  assert.equal(player.sent.boxes.length, 0, "no message box");

  quests.started.add("the_fremennik_isles");
  const ferry = createPlayer({ at: new Location(2644, 3709, 0) });
  click(ferry, "Mord Gunnars", "Jatizso");
  assert.deepEqual(ferry.sent.spam, ["Leaving Rellekka for Jatizso."]);
  assert.equal(ferry.sent.songs.length, 0, "the Gunnars' ships have no song or jingle");
  tick(10);
  assert.deepEqual(at(ferry), [2420, 3782, 0]);
});

test("Captain Bentley's galleon sails from Pirates' Cove; from Lunar Isle he fades back", () => {
  const player = createPlayer({ at: new Location(2222, 3797, 2) });
  click(player, "Captain Bentley", "Travel", { at: [2222, 3796] });
  assert.deepEqual(player.sent.interfaces, [CacheDefinitions.getInterfaceId("quest_lunar_galleon")]);
  assert.deepEqual(player.sent.anims, [[CacheDefinitions.getComponentId("quest_lunar_galleon:lunar_galleon"), CacheDefinitions.getSeqId("quest_lunar_set_sail_right")]]);
  assert.equal(player.area, null, "no instanced ship: the player waits on deck");
  tick(10);
  assert.deepEqual(at(player), [2222, 3797, 2]);
  tick(1);
  assert.deepEqual(at(player), [2130, 3899, 2]);

  click(player, "Captain Bentley", "Travel", { at: [2138, 3899] });
  tick(3);
  assert.deepEqual(at(player), [2224, 3796, 2]);
});

test("Torfinn's fade: spam on boarding, the minimap off from the first tick, Ungael on the third", () => {
  const minimap = CacheDefinitions.getVarbitId("minimap_state");
  const player = createPlayer({ at: new Location(2640, 3697, 0) });
  click(player, "Torfinn", "Ungael");
  assert.deepEqual(player.sent.spam, ["You board the boat and travel to Ungael."]);
  assert.deepEqual(player.sent.subs.at(-1).options.postScripts[0].args, [0, 255, 0, 0, 50]);
  tick(1);
  assert.equal(player.sent.varbits.get(minimap), 2);
  tick(2);
  assert.deepEqual(at(player), [2277, 4034, 0]);
  assert.equal(player.blocked, true);
  tick(2);
  assert.equal(player.sent.varbits.get(minimap), 0);
  assert.deepEqual(player.sent.subs.at(-1).options.postScripts[0].args, [0, 0, 0, 255, 50]);
  assert.equal(player.blocked, false);
  tick(2);
  assert.ok(player.sent.closed.includes((161 << 16) | 1));
});

/** A real Player whose packets are recorded; `varbits` answers what the client was last sent. */
function realPlayer(at, varbits = new Map()) {
  const player = new Player(null);
  const sent = { spam: [], subs: [], varbits: new Map(), closed: [] };
  const sender = new Proxy({
    sendTypedMessage: (type, text) => (sent.spam.push(text), sender),
    sendSubInterface: (uid, id, type, options) => (sent.subs.push({ uid, id, options }), sender),
    closeSubInterface: (uid) => (sent.closed.push(uid), sender),
    sendVarbit: (id, value) => (sent.varbits.set(id, value), sender),
    getVarbit: (id) => varbits.get(id) ?? 0,
    getVarp: () => 0,
  }, { get: (target, key) => target[key] ?? (() => sender) });
  player.getPacketSender = () => sender;
  player.setUsername("ungaelboat");
  player.setRegistered(true);
  player.setLocation(at);
  return { player, sent };
}

/** Op1 on the Rellekka boat as the client sends it: the base multiloc, the variant the player sees. */
function clickBoat(player) {
  const BOAT = CacheDefinitions.getLocId("fremennik_boat_ungael");
  const event = { player, objectId: BOAT, clickType: 1, definition: ObjectDefinition.forPlayer(BOAT, player), location: { x: 2638, y: 3696, z: 0 }, handled: false };
  for (const handler of hooks.object) handler(event);
  return event;
}

test("the Rellekka boat's Travel sails to Ungael as Torfinn's boat does; without it there is no option", () => {
  const frem = CacheDefinitions.getVarbitId("ds2_frem");
  // Recorded (229/2334) after Dragon Slayer II: the boat shows Travel and sails as Torfinn's does.
  const after = realPlayer(new Location(2639, 3697, 0), new Map([[frem, 30]]));
  const event = clickBoat(after.player);
  assert.equal(event.definition.getInteractions()[0], "Travel");
  assert.equal(event.handled, true);
  assert.deepEqual(after.sent.spam, ["You board the boat and travel to Ungael."]);
  // A second click while sailing doesn't start another voyage.
  clickBoat(after.player);
  assert.deepEqual(after.sent.spam, ["You board the boat and travel to Ungael."]);
  assert.equal(after.player.getMovementQueue().isMovementBlocked(), true);
  tick(3);
  assert.deepEqual(at(after.player), [2277, 4034, 0]);
  tick(4);
  assert.equal(after.player.getMovementQueue().isMovementBlocked(), false);

  // Before the quest gets there (ds2_frem under 20) the boat has no option, so nothing sails.
  const before = realPlayer(new Location(2639, 3697, 0), new Map([[frem, 19]]));
  const early = clickBoat(before.player);
  assert.equal(early.definition.getInteractions()?.[0], undefined);
  assert.equal(early.handled, false);
  assert.deepEqual(before.sent.spam, []);
  assert.deepEqual(at(before.player), [2639, 3697, 0]);
});

/** Travel on an island amenity rowboat (a multiloc), as the client sends it. */
function clickRowboat(player, gameval, location) {
  const id = CacheDefinitions.getLocId(gameval);
  const event = { player, objectId: id, clickType: 1, definition: ObjectDefinition.forPlayer(id, player), location, handled: false };
  for (const handler of hooks.object) handler(event);
  return event;
}

test("built island rowboats row both ways; Ynysdail's needs Song of the Elves; unbuilt ones have no Travel", () => {
  const ynysdail = CacheDefinitions.getVarbitId("amenity_rowboat_ynysdail");
  const gwenith = { x: 2217, y: 3425, z: 0 };
  const island = { x: 2228, y: 3467, z: 0 };

  const refused = realPlayer(new Location(2218, 3424, 0), new Map([[ynysdail, 1]]));
  const messages = [];
  refused.player.sendMessage = (text) => messages.push(text);
  const blocked = clickRowboat(refused.player, "amenity_rowboat_ynysdail_in", gwenith);
  assert.equal(blocked.definition.getInteractions()[0], "Travel");
  assert.equal(blocked.handled, true);
  assert.deepEqual(messages, ["You need to complete Song of the Elves to use this rowboat."]);
  tick(5);
  assert.deepEqual(at(refused.player), [2218, 3424, 0]);

  quests.complete.add("song_of_the_elves");
  const out = realPlayer(new Location(2218, 3424, 0), new Map([[ynysdail, 1]]));
  assert.equal(clickRowboat(out.player, "amenity_rowboat_ynysdail_in", gwenith).handled, true);
  tick(3);
  assert.deepEqual(at(out.player), [2227, 3469, 0]);
  tick(4);
  assert.equal(out.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(clickRowboat(out.player, "amenity_rowboat_ynysdail_out", island).handled, true);
  tick(3);
  assert.deepEqual(at(out.player), [2218, 3424, 0]);
  tick(4);

  // Rowboats with no quest gate: Corsair Cove to Anglers' Retreat.
  const anglers = CacheDefinitions.getVarbitId("amenity_rowboat_anglers");
  const corsair = realPlayer(new Location(2543, 2844, 0), new Map([[anglers, 1]]));
  assert.equal(clickRowboat(corsair.player, "amenity_rowboat_anglers_in", { x: 2542, y: 2842, z: 0 }).handled, true);
  tick(3);
  assert.deepEqual(at(corsair.player), [2471, 2724, 0]);
  tick(4);

  // Unbuilt: the island shows the space (Build, Inspect), the mainland nothing, and neither sails.
  const unbuilt = realPlayer(new Location(2227, 3469, 0));
  const space = clickRowboat(unbuilt.player, "amenity_rowboat_ynysdail_out", island);
  assert.equal(space.definition.getName(), "Rowboat space");
  assert.equal(space.handled, false);
  assert.equal(clickRowboat(unbuilt.player, "amenity_rowboat_ynysdail_in", gwenith).handled, false);
  tick(5);
  assert.deepEqual(at(unbuilt.player), [2227, 3469, 0]);
});

test("the Custodia lake rowboat crosses both ways with no requirement", () => {
  const west = realPlayer(new Location(1256, 3395, 0));
  assert.equal(clickRowboat(west.player, "custodia_rowboat_west", { x: 1257, y: 3394, z: 0 }).handled, true);
  tick(3);
  assert.deepEqual(at(west.player), [1282, 3385, 0]);
  tick(4);
  assert.equal(clickRowboat(west.player, "custodia_rowboat_south", { x: 1281, y: 3386, z: 0 }).handled, true);
  tick(3);
  assert.deepEqual(at(west.player), [1256, 3395, 0]);
  tick(4);
});

test("the Great Conch's rowboats ask for one of the other two coasts, past Troubled Tortugans' stage 3", () => {
  const tt = CacheDefinitions.getVarbitId("tt");
  prompts.length = 0;
  const early = realPlayer(new Location(3191, 2370, 0), new Map([[tt, 3]]));
  const messages = [];
  early.player.sendMessage = (text) => messages.push(text);
  assert.equal(clickRowboat(early.player, "conch_rowboat_south", { x: 3191, y: 2371, z: 0 }).handled, true);
  assert.deepEqual(messages, ["You need to make more progress in Troubled Tortugans to use this rowboat."]);
  assert.equal(prompts.length, 0);

  const later = realPlayer(new Location(3191, 2370, 0), new Map([[tt, 10]]));
  clickRowboat(later.player, "conch_rowboat_south", { x: 3191, y: 2371, z: 0 });
  assert.equal(prompts.length, 1);
  const labels = prompts[0].pairs.filter((_, i) => i % 2 === 0);
  assert.deepEqual(labels, ["Northern Coast.", "Eastern Coast."]);
  prompts[0].pairs[3]();
  tick(3);
  assert.deepEqual(at(later.player), [3264, 2463, 0]);
  tick(4);

  // From the east coast, the menu offers the Summer Shore and the north.
  clickRowboat(later.player, "conch_rowboat_east", { x: 3264, y: 2461, z: 0 });
  assert.deepEqual(prompts[1].pairs.filter((_, i) => i % 2 === 0), ["The Summer Shore.", "Northern Coast."]);
  prompts[1].pairs[3]();
  tick(3);
  assert.deepEqual(at(later.player), [3197, 2531, 0]);
  tick(4);
});

test("every loc trigger names a cache loc and existing routes", () => {
  for (const entry of Common.data.locs) {
    for (const gameval of entry.from ?? []) assert.ok(CacheDefinitions.getLocId(gameval) != null, gameval);
    const routes = entry.menu ? entry.menu.map(([, route]) => route) : [entry.route];
    for (const route of routes) assert.ok(Common.data.routes[route], `${entry.from}: ${route}`);
    if (entry.gate) assert.ok(Common.data.gates[entry.gate]?.message, `${entry.gate} has a refusal message`);
  }
});

test("Veos's ship fades with the sea's song and says where it sails as the player lands", () => {
  const player = createPlayer({ at: new Location(1826, 3691, 0) });
  click(player, "Cabin Boy Herbert", "Port Sarim");
  assert.equal(player.sent.silenceFirst, true);
  assert.deepEqual(player.sent.jingles, [171]);
  tick(2);
  assert.equal(player.sent.messages.length, 0);
  tick(1);
  assert.deepEqual(at(player), [3055, 3242, 1]);
  assert.deepEqual(player.sent.messages, ["You board the ship and sail to Port Sarim."]);
  assert.deepEqual(arrivals.map((event) => event.route), ["kourend-sarim"]);

  // Veos's menu has no travel step: his closing line sails to the port picked.
  const talker = createPlayer({ at: new Location(3054, 3245, 0) });
  const definition = { getName: () => "Veos" };
  for (const handler of hooks.events.get("npc-dialogue:choice")) handler({ player: talker, startedOn: talker.getLocation(), definition, option: "I'd like to travel to Land's End, please." });
  const line = { player: talker, startedOn: talker.getLocation(), definition, text: "As you wish, I hope you don't get seasick, it is a long voyage." };
  for (const handler of hooks.events.get("npc-dialogue:line")) handler(line);
  line.after();
  tick(3);
  assert.deepEqual(at(talker), [1504, 3395, 1]);
  assert.deepEqual(arrivals.map((event) => event.route), ["kourend-sarim", "kourend-landsend"]);
  // Asked for beside him: from further away the line's trip doesn't go.
  const veos = { start: new Location(3054, 3246, 0), getLocation: () => new Location(3054, 3246, 0), isRegistered: () => true, getSize: () => 1 };
  const away = Object.assign(createPlayer({ at: new Location(3054, 3252, 0) }), { busy: () => false });
  for (const handler of hooks.events.get("npc-dialogue:choice")) handler({ player: away, startedOn: veos.start, definition, option: "I'd like to travel to Land's End, please." });
  const asked = { player: away, npc: veos, startedOn: veos.start, definition, text: line.text };
  for (const handler of hooks.events.get("npc-dialogue:line")) handler(asked);
  asked.after();
  tick(3);
  assert.deepEqual(at(away), [3054, 3252, 0]);
  assert.deepEqual(away.sent.messages, ["I can't reach that!"]);
  const owned = { player: talker, definition, text: line.text, after: () => {} };
  const previous = owned.after;
  for (const handler of hooks.events.get("npc-dialogue:line")) handler(owned);
  assert.equal(owned.after, previous, "a quest that already sails after the line keeps it");
});

test("Jeb rows across under seaslug_boat_travel and lands on the platform with its message box", () => {
  const player = createPlayer({ at: new Location(2718, 3304, 0) });
  click(player, "Jeb", "Travel", { at: [2719, 3304] });
  tick(2);
  assert.deepEqual(at(player), [2782, 3273, 0]);
  assert.deepEqual(player.sent.interfaces, [CacheDefinitions.getInterfaceId("seaslug_boat_travel")]);
  assert.deepEqual(player.sent.shown, [CacheDefinitions.getComponentId("seaslug_boat_travel:seaslug_witchhaven_to_fishingpier_layer")]);
  assert.deepEqual(player.sent.jingles, [172]);
  tick(6);
  assert.deepEqual(player.sent.boxes, ["You arrive at the fishing platform."]);
  assert.equal(player.blocked, false);
});

test("Holgart's Sea Slug legs row under their own layers, play the silence song and land on the captured ticks", () => {
  // Capture 20261110T112750 (rev 242): the platform -> Witchaven leg fades at 427, lands at 429 with
  // song 147 and jingle 172 under layer 11, and shows its message box at 438 (eleven ticks on).
  const player = createPlayer({ at: new Location(2782, 3274, 0) });
  const request = { player, from: player.getLocation(), route: "sea-slug-witchaven", handled: false };
  for (const handler of hooks.events.get("ferries:travel")) handler(request);
  assert.equal(request.handled, true);
  tick(2);
  assert.deepEqual(at(player), [2722, 3305, 0]);
  assert.deepEqual(player.sent.songs, [147]);
  assert.deepEqual(player.sent.jingles, [172]);
  assert.deepEqual(player.sent.shown, [CacheDefinitions.getComponentId("seaslug_boat_travel:seaslug_fishpier_to_witchhaven_layer")]);
  tick(8);
  assert.deepEqual(player.sent.boxes, [], "not yet at tick 10");
  tick(1);
  assert.deepEqual(player.sent.boxes, ["The boat arrives at Witchaven."]);
  assert.equal(player.blocked, false);

  // The island legs (ticks 172 and 220): layers 12 and 13.
  for (const [route, layer, to] of [
    ["sea-slug-island", "seaslug_fishpier_to_isle_layer", [2800, 3320, 0]],
    ["sea-slug-island-return", "seaslug_isle_to_fishpier_layer", [2782, 3273, 0]],
    ["sea-slug-platform", "seaslug_witchhaven_to_fishingpier_layer", [2782, 3273, 0]],
  ]) {
    const rower = createPlayer({ at: new Location(2782, 3274, 0) });
    for (const handler of hooks.events.get("ferries:travel")) handler({ player: rower, from: rower.getLocation(), route });
    tick(2);
    assert.deepEqual(at(rower), to, route);
    assert.deepEqual(rower.sent.shown, [CacheDefinitions.getComponentId(`seaslug_boat_travel:${layer}`)], route);
    tick(10);
  }
});

test("a logout at sea lands the player at the destination; a shutdown lands everyone", () => {
  const player = createPlayer();
  click(player, "Squire", "Travel", { gameval: "pest_squire_ship_portsarim" });
  tick(4);
  for (const handler of hooks.logout) handler({ player });
  assert.deepEqual(at(player), [2663, 2676, 1]);
  assert.equal(player.blocked, false);
  assert.equal(Common.travelling(player), false);

  const rower = createPlayer({ at: new Location(3361, 3446, 0) });
  click(rower, "Barge guard", "Quick-Travel");
  for (const handler of hooks.shutdown) handler({});
  assert.deepEqual(at(rower), [3724, 3808, 0]);
});

test("quest plugins hand crossings over with ferries:travel", () => {
  const player = createPlayer({ at: new Location(2620, 3693, 0) });
  const request = { player, from: player.getLocation(), route: "pirates-cove", handled: false };
  api.emitCustomEvent("ferries:travel", request);
  assert.equal(request.handled, true);
  tick(3);
  assert.deepEqual(at(player), [2213, 3794, 0]);
  const nowhere = { player: createPlayer(), route: "pirates-cove" };
  api.emitCustomEvent("ferries:travel", nowhere);
  assert.equal(nowhere.handled, false, "it needs an NPC or a tile");
  const unknown = { player: createPlayer(), route: "atlantis", handled: false };
  api.emitCustomEvent("ferries:travel", unknown);
  assert.equal(unknown.handled, false, "the quest falls back to its own move");
});

test("Barnaby's three destinations fade, sail and arrive without casting a teleport or charging twice", () => {
  // rsprox 224/01440.txt ticks 15777-15780: Brimhaven lands on the ship's deck.
  const destinations = [[2683, 3263, 1], [2775, 3233, 1], [2915, 3221, 1]];
  for (const [index, port] of BarnabyFerry._test.PORTS.entries()) {
    const player = createPlayer({ coins: 100 });
    const sail = () => BarnabyFerry._test.sail(player, port, BarnabyFerry._test.fareFor(player));
    sail();
    sail();
    assert.equal(player.getInventory().getAmount(ItemIdentifiers.COINS), 70, "only the accepted voyage charges");
    assert.deepEqual(player.sent.messages, ["You pay Captain Barnaby 30 coins."]);
    assert.equal(player.blocked, true);
    assert.equal(player.sent.subs.length, 1);
    assert.equal(player.sent.subs[0].id, 174, "fade overlay, not a spellbook animation");
    assert.deepEqual(player.sent.subs[0].options.postScripts, [{ scriptId: 948, args: [0, 255, 0, 0, 50] }]);
    tick(2);
    assert.deepEqual(at(player), [3046, 3236, 0], "the crossing takes time");
    tick(1);
    assert.deepEqual(at(player), destinations[index]);
    assert.equal(player.sent.messages.at(-1), `You board the ship and sail to ${port.name}.`, "the boarding line comes with the move");
    assert.equal(player.blocked, true, "arrival remains held until fade-in");
    tick(1);
    assert.deepEqual(player.sent.subs[1].options.postScripts, [{ scriptId: 948, args: [0, 0, 0, 255, 50] }]);
    assert.equal(player.blocked, false);
    assert.equal(Common.travelling(player), false);
    tick(3);
    assert.deepEqual(player.sent.closed, [(161 << 16) | 1]);
  }
});

test("logging out on Barnaby's discounted crossing lands the player and releases the travel hold", () => {
  const player = createPlayer({ coins: 100, worn: [ItemIdentifiers.KARAMJA_GLOVES_1] });
  const port = BarnabyFerry._test.PORTS[1];
  BarnabyFerry._test.sail(player, port, BarnabyFerry._test.fareFor(player));
  assert.equal(player.getInventory().getAmount(ItemIdentifiers.COINS), 85);
  tick(1);
  for (const handler of hooks.logout) handler({ player });
  player.setRegistered(false);
  assert.deepEqual(at(player), [2775, 3233, 1]);
  assert.equal(player.blocked, false);
  assert.equal(Common.travelling(player), false);
  tick(10);
  assert.equal(player.sent.subs.length, 1, "logged-out players receive no later fade callbacks");
  assert.equal(player.getInventory().getAmount(ItemIdentifiers.COINS), 85);
});

test("Achilka's riverboat: fade, minimap and busy off on +1, Kastori with the captured message on +3, back on +5", () => {
  const minimap = CacheDefinitions.getVarbitId("minimap_state");
  const busy = CacheDefinitions.getVarbitId("busy");
  const player = createPlayer({ at: new Location(1257, 3122, 0) });
  const event = click(player, "Achilka", "Kastori", { gameval: "tlati_riverboat_owner_west" });
  assert.equal(event.handled, true);
  assert.deepEqual(player.sent.subs.at(-1).options.postScripts[0].args, [0, 255, 0, 0, 50]);
  tick(1);
  assert.equal(player.sent.varbits.get(minimap), 2);
  assert.equal(player.sent.varbits.get(busy), 1);
  tick(2);
  assert.deepEqual(at(player), [1390, 3074, 0]);
  assert.deepEqual(player.sent.spam, ["Achilka takes you along the river to Kastori."]);
  tick(2);
  assert.equal(player.sent.varbits.get(minimap), 0);
  assert.equal(player.sent.varbits.get(busy), 0);
  assert.deepEqual(player.sent.subs.at(-1).options.postScripts[0].args, [0, 0, 0, 255, 50]);
  assert.equal(player.blocked, false);
  tick(2);
  assert.ok(player.sent.closed.includes((161 << 16) | 1));
});

test("every Achilka offers the other two stops; her transcript rides and hides the stop she stands at", () => {
  const stops = { tlati_riverboat_owner_south: "Kastori", tlati_riverboat_owner_west: "Tal Teklan", tlati_riverboat_owner_north: "Gloomthorn Trail" };
  for (const [gameval, stop] of Object.entries(stops)) {
    const definition = CacheDefinitions.getNpc(npcId(gameval));
    assert.equal(definition.name, "Achilka");
    const others = Object.values(stops).filter((other) => other !== stop).sort();
    assert.deepEqual(definition.actions.filter((action) => action && action !== "Talk-to").sort(), others, gameval);
    for (const option of others) {
      tasks = [];
      const player = createPlayer();
      assert.equal(click(player, "Achilka", option, { gameval }).handled, true, `${gameval} ${option}`);
    }
  }
  const player = createPlayer();
  const step = { player, startedOn: player.getLocation(), stepId: "WjyUrt", handled: false };
  for (const handler of hooks.events.get("npc-dialogue:action")) handler(step);
  assert.equal(step.handled, true);
  tick(7);
  assert.deepEqual(at(player), [1400, 3246, 0]);
  const west = npcId("tlati_riverboat_owner_west");
  const ask = (name, text) => hooks.conditions.map((handler) => handler({
    player, npcId: west, text, definition: { getName: () => name },
  })).find((answer) => answer != null);
  assert.equal(ask("Achilka", "If not already at Tal Teklan:"), false);
  assert.equal(ask("Achilka", "If not already at Kastori:"), true);
  assert.equal(ask("Hans", "If not already at Kastori:"), undefined);
});

test("Antonia's Travel takes 20 coins and sails between the Sunset Coast and Aldarin (Wiki: Antonia)", () => {
  const minimap = CacheDefinitions.getVarbitId("minimap_state");
  for (const [gameval, from, to] of [
    ["sunset_coast_to_aldarin_sailor", [1494, 2984, 0], [1443, 2977, 0]],
    ["aldarin_to_sunset_coast_sailor", [1443, 2978, 0], [1494, 2985, 0]],
  ]) {
    tasks = [];
    assert.equal(CacheDefinitions.getNpc(npcId(gameval)).actions[2], "Travel", gameval);
    const spawns = JSON.parse(require("node:fs").readFileSync(path.resolve(__dirname, "../data/definitions/npc-spawns.json"), "utf8"));
    assert.ok(spawns.some((spawn) => spawn.id === npcId(gameval) && Math.hypot(spawn.x - from[0], spawn.y - from[1]) <= 2), `${gameval} stands at her dock`);
    const player = createPlayer({ at: new Location(...from), coins: 25 });
    const event = click(player, "Antonia", "Travel", { gameval, at: from });
    assert.equal(event.handled, true, gameval);
    assert.equal(player.getInventory().getAmount(ItemIdentifiers.COINS), 5, "the fare is 20 coins");
    assert.deepEqual(player.sent.subs.at(-1).options.postScripts[0].args, [0, 255, 0, 0, 50], "fades out");
    tick(1);
    assert.equal(player.sent.varbits.get(minimap), 2);
    tick(2);
    assert.deepEqual(at(player), to, gameval);
    tick(4);
    assert.equal(player.sent.varbits.get(minimap), 0);
    assert.equal(player.blocked, false);
    assert.equal(arrivals.at(-1).route, gameval.startsWith("sunset") ? "antonia-aldarin" : "antonia-sunset-coast");
  }
});

test("Antonia's Travel without 20 coins takes nothing and plays her own line from her dock's variant", () => {
  const player = createPlayer({ at: new Location(1443, 2978, 0), coins: 19 });
  const event = click(player, "Antonia", "Travel", { gameval: "aldarin_to_sunset_coast_sailor", at: [1442, 2977] });
  assert.equal(event.handled, true);
  assert.equal(player.getInventory().getAmount(ItemIdentifiers.COINS), 19);
  tick(7);
  assert.deepEqual(at(player), [1443, 2978, 0], "no trip");
  assert.equal(starts.at(-1).variant, "standard-dialogue-aldarin");
  const steps = [
    { type: "condition", text: "If the player has at least 20 coins:", steps: [{ type: "action" }] },
    { type: "condition", text: "If the player does not have at least 20 coins:", steps: [{ npc: "Come back when you've got 20 coins for me." }] },
  ];
  assert.deepEqual(starts.at(-1).select(steps), [{ npc: "Come back when you've got 20 coins for me." }]);
});

test("Antonia's Talk-to: her dock's variant, the coin and ring of charos(a) conditions, and the transcript's trips", () => {
  const variant = (gameval) => hooks.variants.map((handler) => handler({
    player: createPlayer(), npcId: npcId(gameval), definition: { getName: () => "Antonia" },
  })).find((answer) => answer != null);
  assert.equal(variant("sunset_coast_to_aldarin_sailor"), "standard-dialogue-sunset-coast");
  assert.equal(variant("aldarin_to_sunset_coast_sailor"), "standard-dialogue-aldarin");

  const ask = (player, text) => hooks.conditions.map((handler) => handler({
    player, npcId: npcId("sunset_coast_to_aldarin_sailor"), text, definition: { getName: () => "Antonia" },
  })).find((answer) => answer != null);
  const poor = createPlayer({ coins: 19 });
  const paying = createPlayer({ coins: 20 });
  assert.equal(ask(poor, "If the player has at least 20 coins:"), false);
  assert.equal(ask(poor, "If the player does not have at least 20 coins:"), true);
  assert.equal(ask(paying, "If the player has at least 20 coins:"), true);
  assert.equal(ask(paying, "If the player does not have at least 20 coins:"), false);
  assert.equal(ask(paying, "If the Ring of Charos(a) is equipped:"), false, "no [Charm] without the ring");
  assert.equal(ask(createPlayer({ worn: [ItemIdentifiers.RING_OF_CHAROS] }), "If the Ring of Charos(a) is equipped:"), false, "the uncharged ring");
  assert.equal(ask(createPlayer({ worn: [ItemIdentifiers.RING_OF_CHAROS_A_] }), "If the Ring of Charos(a) is equipped:"), true);

  const step = (player, stepId) => {
    const event = { player, startedOn: player.getLocation(), stepId, handled: false, npcId: -1 };
    for (const handler of hooks.events.get("npc-dialogue:action")) handler(event);
    return event;
  };
  // "Yes please." with the fare: 20 coins, then Aldarin.
  assert.equal(step(paying, "OeCJGu").handled, true);
  assert.equal(paying.getInventory().getAmount(ItemIdentifiers.COINS), 0);
  tick(7);
  assert.deepEqual(at(paying), [1443, 2977, 0]);
  // [Charm] "How about I pay you nothing at all...": free, back to the Sunset Coast.
  tasks = [];
  const charmed = createPlayer({ at: new Location(1443, 2978, 0), worn: [ItemIdentifiers.RING_OF_CHAROS_A_] });
  assert.equal(step(charmed, "XvYnfE").handled, true);
  tick(7);
  assert.deepEqual(at(charmed), [1494, 2985, 0]);
});

test("every route's gamevals resolve in the cache", () => {
  for (const [name, route] of Object.entries(Common.data.routes)) {
    if (route.seq) assert.ok(CacheDefinitions.getSeqId(route.seq) != null, `${name}: ${route.seq}`);
    if (route.layer) assert.ok(CacheDefinitions.getComponentId(route.layer) != null, `${name}: ${route.layer}`);
  }
  for (const entry of Common.data.ops) {
    for (const gameval of entry.from ?? []) assert.ok(npcId(gameval) != null, gameval);
    assert.ok(Common.data.routes[entry.route], entry.route);
  }
  assert.equal(Ferries.members, true);
});

test("a departure receipt preserves the origin and is not emitted for refused trips", () => {
  const departures = [];
  api.onCustomEvent("ferries:departed", (event) => departures.push(event));
  const player = createPlayer();
  player.moveTo(new Location(2773, 3229, 0));
  assert.equal(Voyages.travel(player, "atlantis"), false);
  assert.equal(departures.length, 0);
  assert.equal(Voyages.travel(player, "barnaby-ardougne"), true);
  assert.equal(Voyages.travel(player, "barnaby-ardougne"), false);
  assert.equal(departures.length, 1);
  assert.equal(departures[0].route, "barnaby-ardougne");
  tick(3);
  assert.deepEqual(at(player), [2683, 3263, 1]);
  assert.deepEqual([departures[0].from.getX(), departures[0].from.getY(), departures[0].from.getZ()], [2773, 3229, 0]);
});

test('Veos native travel menus work without quests and throughout Client of Kourend', async t => {
  const { PluginManager: PM } = require('../dist/plugins/PluginManager');
  const { PlayerSession } = require('../dist/net/PlayerSession');
  const { ClientConnection } = require('../dist/net/NetworkBuilder');
  const { MultiChatboxPrompt } = require('../dist/game/model/menu/MultiChatboxPrompt');
  const core = PM.getCoreApi();
  let members = true;
  t.mock.method(core.WorldDefinition, 'isMembersWorld', () => members);
  require('../plugins/npcs/NpcDialogues.plugin').register(PM.createApi('NativeVeosDialogue'));
  Ferries.register(PM.createApi('NativeVeosFerries'));
  let index = 2000;
  function actor(npcId, tile) {
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true,
      close() {}, onData() {}, onError() {}, onClose() {} };
    const p = new Player(new PlayerSession(channel), new Location(...tile));
    p.setIndex(index++); p.setRegistered(true); p.setUsername('veosnative' + index);
    const connection = new ClientConnection(channel); connection.player = p;
    const npc = core.NPC.create(npcId, new Location(tile[0], tile[1] + 1, tile[2]));
    npc.setRegistered(true);
    t.after(() => { Voyages.landNow({ player: p }); p.closeInterruptibleInterfaces(); p.setRegistered(false); core.TaskManager.cancelTasks(p); });
    const send = async packet => { await connection.dispatch([packet]); connection.processTurnPackets(); };
    const next = () => send({ type: 'dialogue_continue', widgetId: (p.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 });
    async function choose(text) {
      for (let n = 0; !MultiChatboxPrompt.getPending(p) && n < 60; n++) {
        assert.ok(p.getDialogueManager().getCurrent(), `dialogue ended before ${text}`); await next();
      }
      const prompt = MultiChatboxPrompt.getPending(p);
      assert.ok(prompt?.options.includes(text), `${text}: ${JSON.stringify(prompt)}`);
      await send({ type: 'dialogue_continue', widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: prompt.options.indexOf(text) + 1 });
    }
    async function finish() {
      for (let n = 0; p.getDialogueManager().getCurrent() && n < 60; n++) await next();
    }
    async function arrive(route) {
      await finish();
      assert.equal(Common.travelling(p), true, 'the native final line starts the shared ferry fade');
      for (let n = 0; n < 9; n++) core.TaskManager.process();
      assert.deepEqual(at(p), Common.route(route).to);
      assert.equal(Common.travelling(p), false);
    }
    return { p, npc, choose, arrive, next, finish };
  }
  for (const [variant, option, route, tile, id] of [
    ['standard-dialogue-at-port-piscarilius', 'Travel to Port Sarim.', 'kourend-sarim', [1825, 3691, 0], core.NpcIdentifiers.VEOS_7],
    ['standard-dialogue-at-port-sarim-subsequent-dialogue', "I'd like to travel to Port Piscarilius, please.", 'kourend-piscarilius', [3054, 3245, 0], core.NpcIdentifiers.VEOS],
  ]) {
    const f = actor(id, tile), request = { player: f.p, npc: f.npc, npcId: id, variant: { page: 'Veos', variant }, exact: true };
    PM.emitCustomEvent('npc-dialogue:start', request); assert.equal(request.handled, true);
    await f.choose('Can you take me somewhere?'); await f.choose(option); await f.arrive(route);
  }
  members = false;
  const free = actor(core.NpcIdentifiers.VEOS, [3054, 3245, 0]);
  PM.emitCustomEvent('npc-dialogue:start', { player: free.p, npc: free.npc, npcId: free.npc.getId(),
    variant: { page: 'Veos', variant: 'standard-dialogue-at-port-sarim-subsequent-dialogue' }, exact: true });
  await free.choose('Can you take me somewhere?'); await free.finish();
  assert.equal(Common.travelling(free.p), false);
  assert.deepEqual(at(free.p), [3054, 3245, 0], 'the members-only route is refused on a free world');
  members = true;
  require('../plugins/quests/Quests.plugin').register(PM.createApi('Quests'));
  const quests = require('../plugins/quests/QuestRuntime').getRegisteredQuests();
  const client = quests.find(q => q.key === 'client_of_kourend'), xmarks = quests.find(q => q.key === 'x_marks_the_spot');
  for (const stage of [0, 1, 2, 3, 4, 5]) {
    for (const [id, tile, option, route] of [
      [core.NpcIdentifiers.VEOS_7, [1825, 3691, 0], 'Travel to Port Sarim.', 'kourend-sarim'],
      [core.NpcIdentifiers.VEOS, [3054, 3245, 0], "I'd like to travel to Port Piscarilius, please.", 'kourend-piscarilius'],
    ]) {
      const f = actor(id, tile);
      xmarks.setStage(f.p, 6); client.setStage(f.p, stage);
      f.p.getInventory().adds(ItemIdentifiers.COINS, 123);
      assert.equal(PM.emitNpcInteraction({ player: f.p, npc: f.npc, npcId: f.npc.getId(), action: 'Talk-to', clickType: 1, handled: false }), true);
      await f.choose('Can you take me somewhere?'); await f.choose(option); await f.arrive(route);
      assert.equal(client.getStage(f.p), stage, 'ordinary travel does not advance the quest');
      assert.equal(f.p.getInventory().getAmount(ItemIdentifiers.COINS), 123, 'Veos charges no fare');
    }
  }
  for (const option of ["Travel to Land's End.", 'Stay where you are.']) {
    const f = actor(core.NpcIdentifiers.VEOS_7, [1825, 3691, 0]);
    xmarks.setStage(f.p, 6); client.setStage(f.p, 1);
    PM.emitNpcInteraction({ player: f.p, npc: f.npc, npcId: f.npc.getId(), action: 'Talk-to', clickType: 1, handled: false });
    await f.choose('Can you take me somewhere?'); await f.choose(option);
    if (option === "Travel to Land's End.") await f.arrive('kourend-landsend');
    else { await f.finish(); assert.equal(Common.travelling(f.p), false); assert.deepEqual(at(f.p), [1825, 3691, 0]); }
  }
  const rejected = actor(core.NpcIdentifiers.VEOS, [3054, 3245, 0]);
  xmarks.setStage(rejected.p, 6); client.setStage(rejected.p, 1);
  const emit = PM.emitCustomEvent;
  t.mock.method(PM, 'emitCustomEvent', (name, event) => {
    if (name === 'ferries:travel' && event.player === rejected.p) { event.handled = false; return; }
    return emit.call(PM, name, event);
  });
  PM.emitNpcInteraction({ player: rejected.p, npc: rejected.npc, npcId: rejected.npc.getId(), action: 'Talk-to', clickType: 1, handled: false });
  await rejected.choose('Can you take me somewhere?'); await rejected.choose("I'd like to travel to Port Piscarilius, please."); await rejected.finish();
  assert.equal(Common.travelling(rejected.p), false);
  assert.equal(rejected.p.getPacketSender().getVarbit(4897), 0, 'a rejected handoff cannot mark Kourend visited');
  assert.deepEqual(at(rejected.p), [3054, 3245, 0]);
});

test("Entrana boarding credit follows only an accepted outward voyage", () => {
  Common.init(api);
  const boarded = [];
  hooks.events.set("entrana:boarded", [(event) => boarded.push(event.player)]);
  const outward = createPlayer({ at: new Location(3045, 3235, 0) });
  click(outward, "Monk of Entrana", "Take-boat", { gameval: "shipmonk" });
  assert.deepEqual(boarded, [outward]);
  const back = createPlayer({ at: new Location(2829, 3335, 0) });
  click(back, "Monk of Entrana", "Take-boat", { gameval: "shipmonk2" });
  assert.deepEqual(boarded, [outward]);
  const armed = createPlayer({ at: new Location(3045, 3235, 0), items: [ItemIdentifiers.BRONZE_SHORTSWORD] });
  click(armed, "Monk of Entrana", "Take-boat", { gameval: "shipmonk" });
  assert.deepEqual(boarded, [outward]);
});


test("Larry's Weiss voyage holds the player, shows the sailing overlay and lands on the captured coast", () => {
  const player = createPlayer({ at: new Location(2707, 3735, 0) });
  assert.equal(Voyages.travel(player, "larry-weiss"), true);
  assert.equal(player.blocked, true);
  assert.deepEqual(player.sent.sounds, [717, 2841]);
  assert.deepEqual(player.sent.boxes, []);
  tick(1);
  assert.deepEqual(player.sent.boxes, ["You navigate Larry's boat to the coast near Weiss..."]);
  assert.deepEqual(player.sent.songs, [203]);
  tick(1);
  assert.equal(player.sent.subs.at(-1).id, CacheDefinitions.getInterfaceId("my2arm_boatride"));
  assert.equal(player.sent.configs.get(CacheDefinitions.getVarpId("journey_number")), -1);
  tick(8);
  assert.notEqual(player.getLocation().getX(), 2849);
  tick(1);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], [2849, 3968, 0]);
  assert.equal(player.sent.configs.get(CacheDefinitions.getVarpId("journey_number")), 0);
  assert.equal(player.blocked, false);
  tick(1);
  assert.equal(player.sent.boxes.length, 2);
});

test("Larry's voyage lands safely on logout before boarding and cannot start later", () => {
  const player = createPlayer({ at: new Location(2707, 3735, 0) });
  Voyages.travel(player, "larry-weiss");
  Voyages.landNow({ player });
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2849, 3968]);
  assert.equal(player.blocked, false);
  tick(15);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2849, 3968]);
  assert.equal(Common.travelling(player), false);
});

test("an interrupted Larry departure cannot board a later voyage", () => {
  const player = createPlayer({ at: new Location(2707, 3735, 0) });
  assert.equal(Voyages.travel(player, "larry-weiss"), true);
  Voyages.landNow({ player });
  assert.equal(Voyages.travel(player, "barnaby-ardougne"), true);
  tick(2);
  assert.equal(player.sent.subs.some(({ id }) => id === CacheDefinitions.getInterfaceId("my2arm_boatride")), false);
  assert.equal(Common.travelling(player), true);
  Voyages.landNow({ player });
});

test("logging out on Larry's ship clears its journey varp", () => {
  const player = createPlayer({ at: new Location(2707, 3735, 0) });
  Voyages.travel(player, "larry-weiss");
  tick(2);
  Voyages.landNow({ player });
  assert.equal(player.sent.configs.get(CacheDefinitions.getVarpId("journey_number")), 0);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [2849, 3968]);
  assert.equal(player.blocked, false);
});


test("Larry's iceberg voyage shows the captured ship interface before landing", () => {
  const player = createPlayer({ at: new Location(2707, 3735, 0) });
  assert.equal(Voyages.travel(player, "larry-iceberg"), true);
  tick(2);
  assert.equal(player.sent.interfaces.at(-1), CacheDefinitions.getInterfaceId("peng_ship_journey"));
  tick(6);
  assert.notEqual(player.getLocation().getX(), 2660);
  tick(1);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], [2660, 3989, 1]);
  assert.equal(player.blocked, false);
});

test("Jardric's rowboat after Dragon Slayer II: Travel from Fossil Island lands at Lithkren facing north", () => {
  // rsprox 231/711 tick 5876: the message (spam) and fade on the click, the minimap off a tick
  // later, the move to 3583,3973 on the third (face_angle 1024), the fade in on the fifth.
  const minimap = CacheDefinitions.getVarbitId("minimap_state");
  quests.complete.add("dragon_slayer_ii");
  const player = createPlayer({ at: new Location(3661, 3849, 0) });
  const event = click(player, "Jardric", "Travel", { gameval: "jardric_boat", at: [3662, 3848] });
  assert.equal(event.handled, true);
  assert.deepEqual(player.sent.spam, ["You board the boat and travel to Lithkren."]);
  assert.deepEqual(player.sent.subs.at(-1).options.postScripts[0].args, [0, 255, 0, 0, 50]);
  tick(1);
  assert.equal(player.sent.varbits.get(minimap), 2);
  tick(1);
  assert.deepEqual(at(player), [3661, 3849, 0]);
  tick(1);
  assert.deepEqual(at(player), [3583, 3973, 0]);
  assert.deepEqual(player.sent.faced, [3583, 3974, 0]);
  tick(2);
  assert.equal(player.sent.varbits.get(minimap), 0);
  assert.deepEqual(player.sent.subs.at(-1).options.postScripts[0].args, [0, 0, 0, 255, 50]);
  assert.equal(player.blocked, false);
  tick(2);
  assert.ok(player.sent.closed.includes((161 << 16) | 1));
  assert.deepEqual(arrivals.map((arrival) => arrival.route), ["lithkren"]);
});

test("Jardric's Travel at Lithkren rows back to Fossil Island facing east", () => {
  // rsprox 231/711 tick 5863 (and 227/91, 227/1768): "You board the boat and travel to Fossil Island.", 3660,3849, angle 1536.
  quests.complete.add("dragon_slayer_ii");
  const player = createPlayer({ at: new Location(3583, 3974, 0) });
  click(player, "Jardric", "Travel", { gameval: "jardric_lithkren", at: [3581, 3975] });
  assert.deepEqual(player.sent.spam, ["You board the boat and travel to Fossil Island."]);
  tick(3);
  assert.deepEqual(at(player), [3660, 3849, 0]);
  assert.deepEqual(player.sent.faced, [3661, 3849, 0]);
});

test("Jardric's Talk-to offers the crossing after Dragon Slayer II, and Yes please. boards once", () => {
  const talk = (gameval) => hooks.variants.map((handler) => handler({
    player: createPlayer(), npc: { getId: () => npcId(gameval) }, npcId: npcId(gameval),
    definition: { getName: () => "Jardric" }, pages: [],
  })).find((value) => value != null);
  assert.equal(talk("jardric_boat"), undefined);
  assert.equal(talk("jardric_lithkren"), undefined);
  quests.complete.add("dragon_slayer_ii");
  assert.equal(talk("jardric_boat"), "standard-dialogue-after-dragon-slayer-ii-fossil-island");
  assert.equal(talk("jardric_lithkren"), "standard-dialogue-after-dragon-slayer-ii-lithkren");

  // The transcript's boarding message is the trip: the ferry sends it as spam and ends the talk,
  // so the line isn't said twice (231/711 shows it once, as spam).
  const player = createPlayer({ at: new Location(3661, 3849, 0) });
  const step = { player, startedOn: player.getLocation(), npcId: npcId("jardric_boat"), stepId: "OoijAs", kind: "message", handled: false };
  for (const handler of hooks.events.get("npc-dialogue:action")) handler(step);
  assert.equal(step.handled, true);
  assert.equal(step.end, true);
  assert.deepEqual(player.sent.spam, ["You board the boat and travel to Lithkren."]);
  tick(3);
  assert.deepEqual(at(player), [3583, 3973, 0]);
  const back = createPlayer({ at: new Location(3583, 3974, 0) });
  const home = { player: back, startedOn: back.getLocation(), npcId: npcId("jardric_lithkren"), stepId: "0P4s9G", kind: "message", handled: false };
  for (const handler of hooks.events.get("npc-dialogue:action")) handler(home);
  assert.deepEqual(back.sent.spam, ["You board the boat and travel to Fossil Island."]);
});

test("mid Dragon Slayer II, Jardric's Travel is the quest's until it lands the player on Lithkren", () => {
  // The multi-NPC shows Travel from varbit 6104 65 (the rowboat built), before the quest's own
  // arrival (Dallas's crossing): the ferry leaves that click alone.
  const player = createPlayer({ at: new Location(3661, 3849, 0) });
  const attributes = new Map();
  player.getAttribute = (key) => attributes.get(key);
  const early = click(player, "Jardric", "Travel", { gameval: "jardric_boat", at: [3662, 3848] });
  assert.equal(early.handled, false);
  assert.deepEqual(player.sent.spam, []);
  assert.deepEqual(starts, []);
  tick(3);
  assert.deepEqual(at(player), [3661, 3849, 0]);

  // Once the quest has landed them there, the rowboat runs both ways before the quest ends.
  attributes.set("dragon-slayer-ii:lithkren-arrived", true);
  const later = click(player, "Jardric", "Travel", { gameval: "jardric_boat", at: [3662, 3848] });
  assert.equal(later.handled, true);
  tick(3);
  assert.deepEqual(at(player), [3583, 3973, 0]);
});

test("the Sailor mid-Trials and Mord and Maria between the Trials and the Isles refuse in their own words (rsprox 1002313 t3630, t7989-t8014)", () => {
  quests.complete.delete("fremennik_trials");
  quests.started.delete("the_fremennik_isles");
  // The Trials started: the Sailor's "not a council member" lines from the quest page.
  quests.started.add("fremennik_trials");
  const sailor = createPlayer({ at: new Location(2629, 3693, 0) });
  click(sailor, "Sailor", "Miscellania");
  assert.deepEqual(starts.at(-1).variant, { page: "The Fremennik Trials", variant: "the-non-council-members-sailor-travelling-to-miscellania-during-the-trials" });
  assert.equal(sailor.sent.interfaces.length, 0);
  // The Trials done, the Isles not started: each Gunnar's own message box.
  quests.complete.add("fremennik_trials");
  const ferry = createPlayer({ at: new Location(2644, 3709, 0) });
  click(ferry, "Mord Gunnars", "Jatizso");
  assert.deepEqual(starts.at(-1).variant, { page: "Mord Gunnars", variant: "travelling-to-jatizso-before-the-fremennik-isles" });
  click(ferry, "Maria Gunnars", "Neitiznot");
  assert.deepEqual(starts.at(-1).variant, { page: "Maria Gunnars", variant: "travelling-to-neitiznot-before-the-fremennik-isles" });
  assert.equal(ferry.sent.interfaces.length, 0);
  // Before the Trials: the old refusal.
  quests.complete.delete("fremennik_trials");
  quests.started.delete("fremennik_trials");
  click(ferry, "Mord Gunnars", "Jatizso");
  assert.equal(starts.at(-1).variant, "before-the-fremennik-trials");
});

// rsprox 227/910597, by ticks from the click at 21746: +1 the box, +2 the ship, +11 the pier, +12 the box again with the
// fade back in, and no sound at any of them.
test("Larry's recorded Weiss return boards at +2, lands in Rellekka at +11 and shows its box again at +12", () => {
  const player = createPlayer({ at: new Location(2843, 3967, 0) });
  const line = "You navigate Larry's boat back to Rellekka...";
  const journey = CacheDefinitions.getVarpId("journey_number");
  assert.equal(Voyages.travel(player, "larry-rellekka"), true);
  assert.equal(player.blocked, true);
  assert.deepEqual(player.sent.boxes, []);
  tick(1);
  assert.deepEqual(player.sent.boxes, [line]);
  assert.deepEqual(player.sent.songs, [203]);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], [2843, 3967, 0]);
  tick(1);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], [3064, 3208, 1]);
  assert.equal(player.sent.subs.at(-1).id, CacheDefinitions.getInterfaceId("my2arm_boatride"));
  assert.equal(player.sent.configs.get(journey), -2);
  assert.equal(player.blocked, true);
  tick(8);
  assert.equal(Common.travelling(player), true, "still aboard on tick +10");
  assert.equal(player.sent.boxes.length, 1);
  tick(1);
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], [2706, 3735, 0]);
  assert.deepEqual(player.sent.boxes, [line], "the message is not repeated on the landing tick");
  assert.deepEqual(player.sent.subs.at(-1).id, CacheDefinitions.getInterfaceId("my2arm_boatride"), "nor is the fade back in");
  assert.equal(player.sent.configs.get(journey), 0);
  assert.equal(player.blocked, false);
  assert.equal(Common.travelling(player), false);
  tick(1);
  assert.deepEqual(player.sent.boxes, [line, line], "it comes a tick later");
  assert.deepEqual(player.sent.subs.at(-1).options.postScripts[0].args, [0, 0, 0, 255, 50], "with the fade back in");
  assert.deepEqual(player.sent.sounds, [], "the way back sends no departure sounds");
});

for (const beforeBoarding of [true, false]) {
  test(`Larry's return logs out safely ${beforeBoarding ? 'before' : 'after'} boarding`, () => {
    const player = createPlayer({ at: new Location(2843, 3967, 0) });
    assert.equal(Voyages.travel(player, "larry-rellekka"), true);
    if (!beforeBoarding) tick(2);
    Voyages.landNow({ player });
    tick(15);
    assert.deepEqual([player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], [2706, 3735, 0]);
    assert.equal(player.blocked, false);
    assert.equal(Common.travelling(player), false);
    if (!beforeBoarding) assert.equal(player.sent.configs.get(CacheDefinitions.getVarpId("journey_number")), 0);
  });
}

test("every talk step in ferries.json is a step of the dialogue data, and leads to a known route", () => {
  const { pages, ...rest } = require("../data/definitions/npc-dialogues.json");
  const ids = new Set();
  const collect = (node) => {
    if (!node || typeof node !== "object") return;
    if (typeof node.id === "string") ids.add(node.id);
    for (const child of Object.values(node)) collect(child);
  };
  collect(pages ?? rest);
  const { steps, routes, talk } = Common.data;
  assert.deepEqual(Object.keys(steps).filter((id) => !ids.has(id)), [], "steps a dialogue update renamed or dropped");
  const named = Object.values(steps).flatMap((step) => (typeof step === "string" ? [step] : step.byNpc ? Object.values(step.byNpc) : [step.route]));
  assert.deepEqual(named.filter((route) => !routes[route]), []);
  // The variants chosen by dock, too.
  const variants = new Set(Object.values(pages ?? rest).flatMap((page) => Object.keys(page?.variants ?? {})));
  assert.deepEqual(Object.values(talk).flat().map((entry) => entry.variant).filter((variant) => !variants.has(variant)), []);
});
