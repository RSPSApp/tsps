// Run after `yarn build`: node --test tests/volcanic-ore-pack.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const core = PluginManager.getCoreApi();
const { Inventory } = require("../dist/game/model/container/impl/Inventory");
const Common = require("../plugins/minigames/volcanicmine/Common.VolcanicMine");
const OrePack = require("../plugins/minigames/volcanicmine/OrePack.VolcanicMine");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  Common.init({ core });
});

function inventory(items = {}) {
  const store = new Map(Object.entries(items).map(([id, amount]) => [Number(id), amount]));
  return {
    store,
    contains: (id) => (store.get(id) ?? 0) > 0,
    getFreeSlots: () => 28 - [...store.values()].filter((amount) => amount > 0).length,
    getAmount: (id) => store.get(id) ?? 0,
    delete: (id, amount) => store.set(id, (store.get(id) ?? 0) - amount),
    adds: (id, amount) => store.set(id, (store.get(id) ?? 0) + amount),
    refreshItems: () => {},
  };
}

function player(items) {
  const messages = [];
  const inv = inventory(items);
  return {
    messages,
    getInventory: () => inv,
    sendMessage: (line) => messages.push(line),
    getDialogueManager: () => ({ startDialogues: () => {} }),
  };
}

test("the pack fills the Wiki's 3,300-point budget within the loot table maximums", () => {
  const cheapest = OrePack.rollPack(() => 0);
  assert.equal(cheapest.ores.get("IRON_ORE"), OrePack.MAX_AMOUNT.IRON_ORE, "the loot table caps iron at 71");
  assert.ok(OrePack.packValue(cheapest.ores) <= OrePack.BUDGET);
  assert.equal(cheapest.pickaxe, true, "the first roll is inside 1/100");
  const noPickaxe = OrePack.rollPack(() => 0.5);
  assert.equal(noPickaxe.pickaxe, false);
  assert.ok([...noPickaxe.ores.values()].reduce((sum, amount) => sum + amount, 0) > 0);
  assert.ok(OrePack.packValue(noPickaxe.ores) <= OrePack.BUDGET);
});

test("a seeded sequence never exceeds the 3,300-point cap or a loot table maximum", () => {
  let seed = 123456789;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  for (let pack = 0; pack < 10000; pack++) {
    const rolled = OrePack.rollPack(random);
    const value = OrePack.packValue(rolled.ores);
    assert.ok(value <= OrePack.BUDGET, `pack ${pack} is worth ${value}`);
    for (const [name, amount] of rolled.ores) {
      assert.ok(amount <= OrePack.MAX_AMOUNT[name], `pack ${pack} has ${amount} ${name}`);
    }
  }
});

test("opening the pack swaps it for noted ores and the broken pickaxe", () => {
  const p = player({ [OrePack.PACK_ID]: 1 });
  const inv = p.getInventory();
  assert.equal(OrePack.openOrePack({ player: p, itemId: OrePack.PACK_ID }), true);
  const ores = [...inv.store.entries()].filter(([id]) => id !== OrePack.PACK_ID && id !== 27695);
  assert.ok(ores.reduce((sum, [, amount]) => sum + amount, 0) > 0);
  assert.equal(inv.contains(OrePack.PACK_ID), false);
  // Recording 227/910574: a pack opens without a line, and the pickaxe has its own.
  assert.equal(p.messages.some((line) => /open the pack/.test(line)), false);
  for (const [id] of ores) {
    const definition = core.ItemDefinition.forId(id);
    assert.equal(definition.isNoted(), true, `${definition.getName()} is added noted`);
  }
});

test("a full inventory keeps the pack and asks for space", () => {
  const full = { [OrePack.PACK_ID]: 1 };
  for (let id = 1; id <= 27; id++) full[id] = 1;
  const p = player(full);
  const inv = p.getInventory();
  assert.equal(inv.getFreeSlots(), 0);
  assert.equal(OrePack.openOrePack({ player: p, itemId: OrePack.PACK_ID }), true);
  assert.equal(inv.contains(OrePack.PACK_ID), true, "the pack stays");
  assert.equal(inv.store.size, 28, "nothing is added");
  assert.ok(p.messages.some((line) => /free inventory space/.test(line)));
  assert.match(p.messages.at(-1), /^You will need another (\d+ free inventory spaces|free inventory space) before you can open the pack\.$/);
});

/** A real inventory: stack rules matter for the slot count below. */
function realPlayer(items) {
  const messages = [];
  const sender = new Proxy({}, { get: () => () => sender });
  const player = {
    messages,
    sendMessage: (line) => messages.push(line),
    getPacketSender: () => sender,
    getInterfaceId: () => -1,
  };
  const inventory = new Inventory(player);
  player.getInventory = () => inventory;
  items.forEach(([id, amount], slot) => inventory.setItem(slot, new core.Item(id, amount)));
  return player;
}

test("a held broken pickaxe still needs a slot; a full inventory refuses instead of losing it", () => {
  const held = [
    [OrePack.PACK_ID, 1],
    [27695, 1], // broken dragon pickaxe: never stacks
    [443, 1], [454, 1], [445, 1], [448, 1], [450, 1], [452, 1], // noted silver, coal, gold, mithril, adamantite, runite
  ];
  for (let id = 1; id <= 20; id++) held.push([id, 1]);
  const p = realPlayer(held);
  const inv = p.getInventory();
  assert.equal(inv.getFreeSlots(), 0);
  const random = Math.random;
  Math.random = () => 0; // iron 71, coal 10, silver 10, then the 1/100 pickaxe
  try {
    assert.equal(OrePack.openOrePack({ player: p, itemId: OrePack.PACK_ID }), true);
  } finally {
    Math.random = random;
  }
  assert.equal(inv.contains(OrePack.PACK_ID), true, "the pack stays when the pickaxe would not fit");
  assert.equal(inv.getAmount(27695), 1, "the held pickaxe is not replaced");
  assert.ok(p.messages.some((line) => /free inventory space/.test(line)));
  assert.equal(p.messages.includes("You find something unexpected in the ore pack... it's a broken pickaxe!"), false);
});

test("attachOrePack registers the pack's Open action", () => {
  let name, actions;
  OrePack.attachOrePack({ onItemAction: (item, handlers) => { name = item; actions = handlers; } });
  assert.equal(name, "Ore pack");
  assert.equal(typeof actions.Open, "function");
  const p = player({ [OrePack.PACK_ID]: 1 });
  assert.equal(actions.Open({ player: p, itemId: OrePack.PACK_ID }), true);
  assert.equal(p.getInventory().contains(OrePack.PACK_ID), false);
});

test("the Volcanic Mine plugin registers the pack's Open action", () => {
  let open = null;
  const api = new Proxy({
    core,
    onItemAction(name, actions) { if (name === "Ore pack") open = actions.Open; },
  }, { get: (object, key) => object[key] ?? (() => {}) });
  require("../plugins/minigames/VolcanicMine.plugin").register(api);
  assert.equal(typeof open, "function", "the plugin wires the ore pack, not only the module");
});

test("a pack that is not the Volcanic Mine pack is left to another handler", () => {
  const p = player();
  assert.equal(OrePack.openOrePack({ player: p, itemId: 27019 }), false);
});

// Raging Echoes' ore-pack pickaxe comes repaired (Wiki: Raging_Echoes_League, Combo boss drops).
test("a Raging Echoes character's pack pickaxe comes repaired; anyone else's is broken", (t) => {
  const Combo = require("../plugins/modes/league/ComboDrops.LeagueMode");
  const handlers = [];
  require("../plugins/modes/league/Common.LeagueMode").init({ core, getPluginConfig: (key, fallback) => fallback });
  Combo({ core, onCustomEvent: (name, handler) => { if (name === "drops:rolled") handlers.push(handler); } });
  let open = null;
  OrePack.attachOrePack({
    onItemAction: (name, actions) => { open = actions.Open; },
    emitCustomEvent: (name, event) => { if (name === "drops:rolled") handlers.forEach((handler) => handler(event)); },
  });
  t.mock.method(Math, "random", () => 0); // the 1/100 pickaxe hits
  for (const [type, got, not] of [[5, 11920, 27695], [6, 27695, 11920], [null, 27695, 11920]]) {
    const p = player({ [OrePack.PACK_ID]: 1 });
    const attribute = p.getAttribute?.bind(p);
    p.getAttribute = (key) => (key === "league:type" ? type : attribute?.(key));
    p.getProfile = () => (type === null ? "main" : "league");
    open({ player: p, itemId: OrePack.PACK_ID });
    assert.equal(p.getInventory().contains(got), true, `league ${type}`);
    assert.equal(p.getInventory().contains(not), false, `league ${type}`);
  }
});

// Recording 227/910574 (2026-11-14): tick 6645 (two spaces missing), 6651 (one) and 7697 (the pickaxe pack).
test("the recorded lines: the space refusals and the broken pickaxe with its item box", () => {
  const random = Math.random;
  const open = (p) => {
    Math.random = () => 0; // iron 71, coal 10, silver 10, the pickaxe: four rewards, but the pack asks for all seven ores and the pickaxe
    try { OrePack.openOrePack({ player: p, itemId: OrePack.PACK_ID }); } finally { Math.random = random; }
  };
  const held = (spare) => ({ [OrePack.PACK_ID]: 1, ...Object.fromEntries(Array.from({ length: 27 - spare }, (_, i) => [i + 1, 1])) });
  const two = player(held(5)); // seven spaces needed, none of the ores held: 5 free
  open(two);
  assert.deepEqual(two.messages, ["You will need another 2 free inventory spaces before you can open the pack."]);
  const one = player(held(6)); // 6 free
  open(one);
  assert.deepEqual(one.messages, ["You will need another free inventory space before you can open the pack."]);
  const boxes = [];
  const p = player({ [OrePack.PACK_ID]: 1 });
  p.getDialogueManager = () => ({ startDialogues: (chain) => boxes.push(chain) });
  open(p);
  assert.deepEqual(p.messages, ["You find something unexpected in the ore pack... it's a broken pickaxe!"]);
  assert.equal(boxes.length, 1, "the item box that says '...broken pickaxe, cool!'");
  assert.equal(p.getInventory().getAmount(27695), 1);
});

// The space asked for is fixed by what the pack can hold, not by what it rolled (recording 227/910574 ticks 6645-6651).
test("the pack asks for seven free spaces whatever it rolled, less the ores already held", () => {
  const random = Math.random;
  const tryOpen = (p, roll) => {
    Math.random = () => roll;
    try { OrePack.openOrePack({ player: p, itemId: OrePack.PACK_ID }); } finally { Math.random = random; }
  };
  const filler = (free) => ({ [OrePack.PACK_ID]: 1, ...Object.fromEntries(Array.from({ length: 27 - free }, (_, i) => [i + 1, 1])) });
  // A pack of a few ores and no pickaxe (a roll that keeps picking the dearest ore would leave little): still seven.
  for (const roll of [0, 0.5, 0.99]) {
    const six = player(filler(6));
    tryOpen(six, roll);
    assert.deepEqual(six.messages, ["You will need another free inventory space before you can open the pack."], `roll ${roll}`);
    assert.equal(six.getInventory().contains(OrePack.PACK_ID), true, "the pack stays");
  }
  const seven = player(filler(7));
  tryOpen(seven, 0.5);
  assert.equal(seven.getInventory().contains(OrePack.PACK_ID), false, "seven free spaces opens it");
  // A held noted ore stacks, so it needs no space: two held ores leave five to find.
  const iron = Common.core.ItemDefinition.forId(Common.core.ItemIdentifiers.IRON_ORE).getNoteId();
  const coal = Common.core.ItemDefinition.forId(Common.core.ItemIdentifiers.COAL).getNoteId();
  const heldOres = player({ ...filler(7), [iron]: 4, [coal]: 2 }); // 5 free, two ores held: five needed
  assert.equal(heldOres.getInventory().getFreeSlots(), 5);
  tryOpen(heldOres, 0.5);
  assert.equal(heldOres.getInventory().contains(OrePack.PACK_ID), false, "opens with five free");
  const short = player({ ...filler(6), [iron]: 4, [coal]: 2 }); // 4 free: one short
  tryOpen(short, 0.5);
  assert.deepEqual(short.messages, ["You will need another free inventory space before you can open the pack."]);
});

test("boosted drops: the pack asks for chance rules as \"Ore pack (Volcanic Mine)\" and the pickaxe follows them", () => {
  const asked = [];
  OrePack.attachOrePack({
    onItemAction() {},
    emitCustomEvent: (name, event) => {
      if (name !== "drops:chance") return;
      asked.push(event.source);
      event.rules.push({ pattern: /^Dragon pickaxe/, multiplier: 5 });
    },
  });
  const random = Math.random;
  const p = player({ [OrePack.PACK_ID]: 1 });
  p.getDialogueManager = () => ({ startDialogues() {} });
  Math.random = () => 0.03; // past 1/100, inside 5/100
  try { OrePack.openOrePack({ player: p, itemId: OrePack.PACK_ID }); } finally { Math.random = random; }
  assert.deepEqual(asked, ["Ore pack (Volcanic Mine)"]);
  assert.equal(p.getInventory().getAmount(27695), 1);
});
