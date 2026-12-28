const assert = require("node:assert/strict");
const {test} = require("node:test");
const {Server} = require("../dist/Server");
Server.installProductionPathResolver();
require("../dist/game/cache/CachePipeline").CachePipeline.initialize();
const core = require("../dist/plugins/PluginManager").PluginManager.getCoreApi();
const {Inventory} = require("../dist/game/model/container/impl/Inventory");
const C = require("../plugins/skills/hunter/Context.Hunter");
const Birdhouses = require("../plugins/skills/hunter/Birdhouses.Hunter");
const I = core.ItemIdentifiers;

function fixture() {
  const dropped = [], messages = [], attributes = new Map(), area = null;
  let location = new core.Location(3677, 3882, 0);
  const sender = new Proxy({}, {get: () => () => {}});
  const player = {
    getAttribute: key => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender, sendMessage: message => messages.push(message),
    getEquipment: () => ({getItems: () => []}),
    getSkillManager: () => ({getCurrentLevel: () => 99, getMaxLevel: () => 99, addExperiences() {}, stopSkillable() {}}),
    getCombat: () => ({getTarget: () => null, getAttacker: () => null}),
    isRegistered: () => true, getHitpoints: () => 99, busy: () => false, performAnimation() {},
    getLocation: () => location, moveTo: to => { location = to; }, getPrivateArea: () => area, getUsername: () => "BirdhouseTest",
  };
  const inventory = new Inventory(player);
  player.getInventory = () => inventory;
  C.H.core = {...core, ItemOnGroundManager: {registerLocation: (_, item) => dropped.push([item.getId(), item.getAmount()])}};
  C.H.api = {emitCustomEvent() {}};
  C.H.data = require("../plugins/skills/hunter/Data.Hunter").build(core);
  C.H.tick = 0; C.H.actions.clear(); C.H.players.clear();
  Birdhouses.initialize();
  const id = [...Birdhouses.bases.keys()][0];
  const at = location, object = {getId: () => id, getLocation: () => at, getPrivateArea: () => area};
  return {player, inventory, object, dropped, messages};
}

/** A ready oak house and a full bag: oak logs, hammer, chisel and 25 other items, no spare clockwork. */
function fullBagReset(f, logs = I.OAK_LOGS, walkAfter = Infinity) {
  f.player.getAttribute(Birdhouses.ATTRIBUTE) ?? f.player.setAttribute(Birdhouses.ATTRIBUTE, {});
  f.player.getAttribute(Birdhouses.ATTRIBUTE)[f.object.getId()] = {tier: 1, seeds: 10, filled: Date.now() - Birdhouses.DURATION};
  f.inventory.setItem(0, new core.Item(logs));
  f.inventory.setItem(1, new core.Item(I.HAMMER));
  f.inventory.setItem(2, new core.Item(I.CHISEL));
  f.inventory.setItem(3, new core.Item(I.FEATHER, 100));
  for (let slot = 4; slot < 28; slot++) f.inventory.setItem(slot, new core.Item(I.BRONZE_BAR));
  const random = Math.random;
  Math.random = () => 0.99; // no nests
  try {
    Birdhouses.reset({player: f.player, object: f.object});
    for (let i = 0; i < 6; i++) {
      if (i === walkAfter) f.player.moveTo(new core.Location(3680, 3882, 0));
      C.H.tick++; C.processActions();
    }
  } finally { Math.random = random; }
}

test("reset with a full bag reuses the emptied house's clockwork", () => {
  const f = fixture();
  fullBagReset(f);
  const house = f.player.getAttribute(Birdhouses.ATTRIBUTE)[f.object.getId()];
  assert.deepEqual(house && {tier: house.tier, seeds: house.seeds}, {tier: 1, seeds: 0});
  assert.equal(f.inventory.getAmount(I.OAK_LOGS), 0);
  assert.equal(f.inventory.getAmount(I.CLOCKWORK), 0);
  assert.equal(f.inventory.getAmount(I.OAK_BIRD_HOUSE), 0);
  assert.ok(!f.dropped.some(([id]) => id === I.CLOCKWORK), "the clockwork must not be dropped");
  assert.ok(!f.messages.includes("You need a clockwork to make a birdhouse."));
});

test("reset gives the clockwork back when the rebuild cannot finish", () => {
  const f = fixture();
  fullBagReset(f, I.BRONZE_BAR); // no logs: the rebuild stops and the bag is still full
  assert.equal(f.player.getAttribute(Birdhouses.ATTRIBUTE)[f.object.getId()], undefined);
  assert.ok(f.messages.includes("You need logs to make a birdhouse."));
  assert.deepEqual(f.dropped.filter(([id]) => id === I.CLOCKWORK), [[I.CLOCKWORK, 1]]);
});

test("walking off before the rebuild gives the held clockwork back", () => {
  const f = fixture();
  fullBagReset(f, I.OAK_LOGS, 1); // emptied on tick 1, then walks away before the logs are checked
  assert.equal(f.player.getAttribute(Birdhouses.ATTRIBUTE)[f.object.getId()], undefined);
  assert.equal(f.inventory.getAmount(I.OAK_LOGS), 1);
  assert.deepEqual(f.dropped.filter(([id]) => id === I.CLOCKWORK), [[I.CLOCKWORK, 1]]);
});

// rsprox_transcripts/227/00545.txt, 00549.txt, 00550.txt: a tool on logs plays birdhouse_make and synth 2605 on the
// click's tick, and the birdhouse and its Crafting XP come the next tick with no chat line. The inventory craft sent
// "You craft a birdhouse." and no sound.
test("making a birdhouse in the inventory plays the make sound and says nothing", () => {
  const f = fixture();
  const sounds = [];
  const sender = new Proxy({}, {get: (_, key) => key === "sendSound" ? (id) => { sounds.push(id); return sender; } : () => sender});
  f.player.getPacketSender = () => sender;
  f.inventory.setItem(0, new core.Item(I.LOGS));
  f.inventory.setItem(1, new core.Item(I.HAMMER));
  f.inventory.setItem(2, new core.Item(I.CHISEL));
  f.inventory.setItem(3, new core.Item(I.CLOCKWORK));
  Birdhouses.craft({player: f.player, usedItemId: I.CHISEL, usedWithItemId: I.LOGS, handled: false});
  assert.deepEqual(sounds, [2605], "the make sound on the click");
  for (let i = 0; i < 3; i++) { C.H.tick++; C.processActions(); }
  assert.equal(f.inventory.getAmount(I.BIRD_HOUSE), 1);
  assert.deepEqual(f.messages, [], "no chat line");
});

test("league events: a filled house emptied, then the rebuilt oak one set up (rsprox 1851 tick 18056, 1835 tick 7139)", () => {
  const f = fixture();
  const events = [];
  C.H.api = {emitCustomEvent: (name, event) => events.push([name, event])};
  fullBagReset(f);
  assert.deepEqual(events.map(([name]) => name).filter((name) => name.startsWith("birdhouse:")), ["birdhouse:emptied", "birdhouse:placed"]);
  assert.equal(events.find(([name]) => name === "birdhouse:placed")[1].itemId, I.OAK_BIRD_HOUSE);
  assert.equal(events.find(([name]) => name === "birdhouse:emptied")[1].player, f.player);
});

test("emptying a ready house sends the summary as ChatType.SPAM and omits the nest clause at 0 nests (rev 241-242 rsprox.com)", () => {
  const runEmpty = (tier, randomValues) => {
    const f = fixture();
    const typed = [];
    const sender = new Proxy({}, {
      get: (_, key) => key === "sendTypedMessage"
        ? (type, text) => { typed.push([type, text]); return sender; }
        : () => sender,
    });
    f.player.getPacketSender = () => sender;
    f.player.setAttribute(Birdhouses.ATTRIBUTE, {
      [f.object.getId()]: {tier, seeds: 10, filled: Date.now() - Birdhouses.DURATION},
    });
    const origRandom = Math.random;
    let idx = 0;
    Math.random = () => randomValues[Math.min(idx++, randomValues.length - 1)];
    try {
      Birdhouses.empty({player: f.player, object: f.object});
      C.H.tick++; C.processActions();
    } finally {
      Math.random = origRandom;
    }
    return {messages: f.messages, typed};
  };

  // 0 nests (fbeb42e0 t8467, 835c79e4 t4181): omits "0 nests, " completely and uses ChatType.SPAM.
  const zero = runEmpty(0, [0.99]);
  assert.deepEqual(zero.messages, [], "summary is spam chat, not a plain gamemessage");
  assert.deepEqual(zero.typed, [
    [core.ChatType.SPAM, "You dismantle and discard the trap, retrieving 10 dead birds, 60 feathers and 112 Hunter XP."],
  ]);

  // 1 nest (fbeb42e0 t8650): "retrieving a nest, 10 dead birds, ..." as ChatType.SPAM.
  // Draw order in loot(): feather roll (0.99 -> 60), seed-nest roll (0.0 -> hit), 5 nest-table rolls (0.99 -> miss).
  const one = runEmpty(0, [0.99, 0.0, 0.99]);
  assert.deepEqual(one.messages, []);
  assert.deepEqual(one.typed, [
    [core.ChatType.SPAM, "You dismantle and discard the trap, retrieving a nest, 10 dead birds, 60 feathers and 112 Hunter XP."],
  ]);

  // 2 nests on Mahogany tier (0b5d4661 t6307): "retrieving 2 nests, 10 dead birds, ..." as ChatType.SPAM.
  // Draw order: feather roll (0.0 -> 30), seed-nest (0.0 -> hit), nest-table #1 (0.0 -> hit, 5 clue rolls all miss at 0.99, nest draw 0.5 -> empty nest), remaining 4 nest-table rolls miss (0.99).
  const two = runEmpty(5, [0.0, 0.0, 0.0, 0.99, 0.99, 0.99, 0.99, 0.99, 0.5, 0.99]);
  assert.deepEqual(two.messages, []);
  assert.deepEqual(two.typed, [
    [core.ChatType.SPAM, "You dismantle and discard the trap, retrieving 2 nests, 10 dead birds, 30 feathers and 480 Hunter XP."],
  ]);
});

test("scroll-box clue drops deliver the empty nest to inventory and count it once in the summary (rev 241-242 rsprox.com)", () => {
  const runClueEmpty = ({tier, questComplete, randomValues, fillBag = false}) => {
    const f = fixture();
    const typed = [];
    const sender = new Proxy({}, {
      get: (_, key) => key === "sendTypedMessage"
        ? (type, text) => { typed.push([type, text]); return sender; }
        : () => sender,
    });
    f.player.getPacketSender = () => sender;
    C.H.api = {
      emitCustomEvent(name, payload) {
        if (name === "quest:is-complete" && payload.key === "x_marks_the_spot") payload.complete = questComplete;
        if (name === "treasure-trails:can-receive") payload.allowed = true;
        if (name === "treasure-trails:clue-item" && questComplete) {
          payload.itemId = I[Object.keys(I).find(key => I[key] === payload.itemId && key.startsWith("CLUE_NEST_")).replace("CLUE_NEST", "SCROLL_BOX")];
        }
      },
    };
    if (fillBag) {
      for (let slot = 0; slot < 28; slot++) f.inventory.setItem(slot, new core.Item(I.BRONZE_BAR));
    }
    f.player.setAttribute(Birdhouses.ATTRIBUTE, {
      [f.object.getId()]: {tier, seeds: 10, filled: Date.now() - Birdhouses.DURATION},
    });
    const origRandom = Math.random;
    let idx = 0;
    Math.random = () => randomValues[Math.min(idx++, randomValues.length - 1)];
    try {
      Birdhouses.empty({player: f.player, object: f.object});
      C.H.tick++; C.processActions();
    } finally {
      Math.random = origRandom;
    }
    return {inventory: f.inventory, dropped: f.dropped, messages: f.messages, typed};
  };

  const tenMeat = Array.from({length: 10}, () => [I.RAW_BIRD_MEAT, 1]);

  // Scroll box + 0 other nests (b5d86f7d t5609, Maple tier): empty nest enters inventory and counts as "a nest, ".
  // Draw order: feather (0.0 -> 30), seed-nest (0.99 -> miss), nest #1 (0.0 -> hit, elite clue roll 0.0 -> hit), nests #2-5 (0.99 -> miss).
  const oneBox = runClueEmpty({tier: 4, questComplete: true, randomValues: [0.0, 0.99, 0.0, 0.0, 0.99]});
  assert.equal(oneBox.inventory.getAmount(I.SCROLL_BOX_ELITE_), 1);
  assert.equal(oneBox.inventory.getAmount(I.BIRD_NEST_6), 1, "empty nest enters inventory when space exists");
  assert.deepEqual(oneBox.dropped, tenMeat, "only raw bird meat drops to the floor");
  assert.deepEqual(oneBox.messages, []);
  assert.deepEqual(oneBox.typed, [
    [core.ChatType.SPAM, "You dismantle and discard the trap, retrieving a nest, 10 dead birds, 30 feathers and 369 Hunter XP."],
  ]);

  // Scroll box + 1 other nest (f25e2442 t588, Teak tier): seed nest + scroll box + empty nest -> "2 nests, ".
  // Draw order: feather (0.99 -> 60), seed-nest (0.0 -> hit), nest #1 (0.0 -> hit, elite clue roll 0.0 -> hit), nests #2-5 (0.99 -> miss).
  const twoNests = runClueEmpty({tier: 3, questComplete: true, randomValues: [0.99, 0.0, 0.0, 0.0, 0.99]});
  assert.equal(twoNests.inventory.getAmount(I.BIRD_NEST_4), 1);
  assert.equal(twoNests.inventory.getAmount(I.SCROLL_BOX_ELITE_), 1);
  assert.equal(twoNests.inventory.getAmount(I.BIRD_NEST_6), 1);
  assert.deepEqual(twoNests.dropped, tenMeat);
  assert.deepEqual(twoNests.typed, [
    [core.ChatType.SPAM, "You dismantle and discard the trap, retrieving 2 nests, 10 dead birds, 60 feathers and 280 Hunter XP."],
  ]);

  // Full inventory fallback: scroll box and empty nest drop to the floor, summary still counts the nest.
  const fullBag = runClueEmpty({tier: 4, questComplete: true, randomValues: [0.0, 0.99, 0.0, 0.0, 0.99], fillBag: true});
  assert.equal(fullBag.inventory.getAmount(I.SCROLL_BOX_ELITE_), 0);
  assert.equal(fullBag.inventory.getAmount(I.BIRD_NEST_6), 0);
  assert.deepEqual(fullBag.dropped.filter(([id]) => id === I.SCROLL_BOX_ELITE_), [[I.SCROLL_BOX_ELITE_, 1]]);
  assert.deepEqual(fullBag.dropped.filter(([id]) => id === I.BIRD_NEST_6), [[I.BIRD_NEST_6, 1]]);
  assert.deepEqual(fullBag.typed, [
    [core.ChatType.SPAM, "You dismantle and discard the trap, retrieving a nest, 10 dead birds, 30 feathers and 369 Hunter XP."],
  ]);

  // Pre-X Marks the Spot: clue nest enters inventory with no extra empty nest and still counts as "a nest, ".
  const clueNest = runClueEmpty({tier: 4, questComplete: false, randomValues: [0.0, 0.99, 0.0, 0.0, 0.99]});
  assert.equal(clueNest.inventory.getAmount(I.CLUE_NEST_ELITE_), 1);
  assert.equal(clueNest.inventory.getAmount(I.BIRD_NEST_6), 0);
  assert.deepEqual(clueNest.dropped, tenMeat);
  assert.deepEqual(clueNest.typed, [
    [core.ChatType.SPAM, "You dismantle and discard the trap, retrieving a nest, 10 dead birds, 30 feathers and 369 Hunter XP."],
  ]);
});

test("the Imcando hammer makes a birdhouse, used on the logs or carried (Wiki: Imcando hammer)", () => {
  for (const [used, hammer] of [[I.IMCANDO_HAMMER, I.IMCANDO_HAMMER], [I.CHISEL, I.IMCANDO_HAMMER_OFF_HAND_]]) {
    const f = fixture();
    f.inventory.setItem(0, new core.Item(I.LOGS));
    f.inventory.setItem(1, new core.Item(hammer));
    f.inventory.setItem(2, new core.Item(I.CHISEL));
    f.inventory.setItem(3, new core.Item(I.CLOCKWORK));
    Birdhouses.craft({player: f.player, usedItemId: used, usedWithItemId: I.LOGS, handled: false});
    for (let i = 0; i < 3; i++) { C.H.tick++; C.processActions(); }
    assert.equal(f.inventory.getAmount(I.BIRD_HOUSE), 1, `${used} on the logs`);
  }
});
