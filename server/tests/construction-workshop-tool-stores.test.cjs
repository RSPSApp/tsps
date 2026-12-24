// Run after `yarn build`: node --test tests/construction-workshop-tool-stores.test.cjs
//
// Workshop tool stores (docs/construction.md, "Workshop and kitchen"), from rsprox captures 2603
// and 2600 (rev 229) and the Wiki's Tool space: tool stores 4 and 5 have six tools each, so they
// page three at a time with "More..." (which loops); their menus, item orders, labels, captured
// take lines, duplicate refusal and full-inventory refusal are the captures' (the saw and hammer
// take lines follow the captured pattern, as 2603 only records their already-carried refusals).
// Tool store 5 gives an empty watering can (5331). Real engine: every plugin loaded, a real Player
// and a real seeded house with a workshop, clicks through the real dispatcher.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

let core, I, House, Instance;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  I = core.ItemIdentifiers;
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
});
after(() => PM.emitServerShutdown({}));

// Every captured page of each rack loc: [label, item id, take line].
const STORES = {
  6786: {
    title: "Select a tool",
    pages: [[
      ["Saw", 8794, "You take a saw."],
      ["Hammer", 2347, "You take a hammer."],
      ["Chisel", 1755, "You take a chisel."],
      ["Shears", 1735, "You take a pair of shears."],
    ]],
  },
  6787: {
    title: "Select a tool",
    pages: [[
      ["Bucket", 1925, "You take a bucket."],
      ["Spade", 952, "You take a spade."],
      ["Tinderbox", 590, "You take a tinderbox."],
      ["Knife", 946, "You take a knife."],
    ]],
  },
  6788: {
    title: "Select a tool",
    pages: [[
      ["Apron", 1757, "You take an apron."],
      ["Glassblowing pipe", 1785, "You take a glassblowing pipe."],
      ["Needle", 1733, "You take a needle."],
    ]],
  },
  6789: {
    title: "Select a mould",
    pages: [
      [
        ["Amulet", 1595, "You take an amulet mould."],
        ["Necklace", 1597, "You take a necklace mould."],
        ["Ring", 1592, "You take a ring mould."],
      ],
      [
        ["Holy symbol", 1599, "You take a holy symbol mould."],
        ["Tiara", 5523, "You take a tiara mould."],
        ["Bracelet", 11065, "You take a bracelet mould."],
      ],
    ],
  },
  6790: {
    title: "Select a tool",
    pages: [
      [
        ["Rake", 5341, "You take a rake."],
        ["Spade", 952, "You take a spade."],
        ["Trowel", 5325, "You take a trowel."],
      ],
      [
        ["Seed dibber", 5343, "You take a seed dibber."],
        ["Watering can", 5331, "You take a watering can."],
        ["Secateurs", 5329, "You take a pair of secateurs."],
      ],
    ],
  },
};

let nextIndex = 6750;
function newPlayer(t, name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`${name}${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const seen = { typed: [] };
  const sender = player.getPacketSender();
  const sendTyped = sender.sendTypedMessage.bind(sender);
  sender.sendTypedMessage = (type, message, ...rest) => {
    seen.typed.push([type, message]);
    return sendTyped(type, message, ...rest);
  };
  t.after(() => {
    try { House.releaseHouse(player, true); } finally { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); }
  });
  return { player, seen };
}

function ownerInWorkshop(t, piece = "TOOL_STORE_5") {
  const { player, seen } = newPlayer(t, "toolstore");
  const save = Instance.createDefaultHouseSave();
  Object.assign(save, { owned: true, location: 1, style: 0, locked: false });
  save.rooms[1][4][6] = { roomKey: "WORKSHOP", rotation: 0, furniture: { TOOLS: piece } };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, false), true);
  const house = House.houseFor(player);
  assert.ok(house instanceof Instance.PlayerHouseInstance);
  const objectFor = (locId) => {
    const object = house.furnitureObjects.find((drawn) => drawn.getId() === locId);
    assert.ok(object, `workshop draws tool store ${locId}`);
    return object;
  };
  return { player, seen, house, objectFor };
}

function search(player, object) {
  const at = object.getLocation();
  const event = { player, object, objectId: object.getId(), clickType: 1, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  assert.equal(PM.emitObjectInteraction(event), true);
  assert.equal(event.option, "Search");
  return MultiChatboxPrompt.getPending(player);
}

function pick(player, label, { animate = true } = {}) {
  const pending = MultiChatboxPrompt.getPending(player);
  assert.ok(pending, `a menu is open to pick ${label}`);
  const slot = pending.options.indexOf(label) + 1;
  assert.ok(slot > 0, `${label} is in ${pending.options.join(", ")}`);
  const event = { player, groupId: 219, childId: 1, slot, action: slot, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, handled: false };
  assert.equal(PM.emitInterfaceActionClick(event), true);
  assert.equal(event.handled, true);
  if (label !== "More..." && animate) assert.equal(player.getAnimation()?.getId(), 3697, "the pick plays human_use_toolrack");
}

function menuAt(player, object, store, pageIndex) {
  const menu = search(player, object);
  assert.deepEqual(menu, { title: store.title, options: pageLabels(store, 0) });
  for (let page = 0; page < pageIndex; page++) pick(player, "More...");
  if (pageIndex) {
    assert.deepEqual(MultiChatboxPrompt.getPending(player), { title: store.title, options: pageLabels(store, pageIndex) });
  }
}

function pageLabels(store, pageIndex) {
  const labels = store.pages[pageIndex].map(([label]) => label);
  if (store.pages.length > 1) labels.push("More...");
  return labels;
}

const amount = (player, id) => player.getInventory().getAmount(id);

for (const [locId, store] of Object.entries(STORES)) {
  test(`tool store ${locId} opens its captured menus and gives each tool with its captured line`, (t) => {
    const { player, seen, objectFor } = ownerInWorkshop(t);
    const object = objectFor(Number(locId));
    const menu = search(player, object);
    assert.deepEqual(menu, { title: store.title, options: pageLabels(store, 0) });
    if (store.pages.length > 1) {
      pick(player, "More...");
      assert.deepEqual(MultiChatboxPrompt.getPending(player), { title: store.title, options: pageLabels(store, 1) });
      pick(player, "More...");
      assert.deepEqual(MultiChatboxPrompt.getPending(player), { title: store.title, options: pageLabels(store, 0) }, "More... loops to the first page");
      pick(player, "More...");
      assert.deepEqual(MultiChatboxPrompt.getPending(player), { title: store.title, options: pageLabels(store, 1) });
    }
    for (let pageIndex = 0; pageIndex < store.pages.length; pageIndex++) {
      for (const [label, itemId, line] of store.pages[pageIndex]) {
        menuAt(player, object, store, pageIndex);
        pick(player, label);
        assert.equal(amount(player, itemId), 1, `got item ${itemId}`);
        assert.deepEqual(seen.typed.at(-1), [core.ChatType.SPAM, line]);
        assert.equal(MultiChatboxPrompt.getPending(player), null, "the pick closes the menu");
      }
    }
  });
}

test("a tool already carried is refused with the game message and nothing is added", (t) => {
  const { player, seen, objectFor } = ownerInWorkshop(t);
  for (const [locId, store] of Object.entries(STORES)) {
    const object = objectFor(Number(locId));
    for (let pageIndex = 0; pageIndex < store.pages.length; pageIndex++) {
      for (const [label, itemId] of store.pages[pageIndex]) {
        player.getInventory().adds(itemId, 1);
        menuAt(player, object, store, pageIndex);
        pick(player, label);
        assert.deepEqual(seen.typed.at(-1), [core.ChatType.GAME, "You already have one on you."]);
        assert.equal(amount(player, itemId), 1, `item ${itemId} is not duplicated`);
        assert.equal(MultiChatboxPrompt.getPending(player), null);
        player.getInventory().delete(itemId, 1);
      }
    }
  }
});

test("a full inventory is refused with the captured game message and gives no tool", (t) => {
  const { player, seen, objectFor } = ownerInWorkshop(t);
  while (player.getInventory().getFreeSlots() > 0) player.getInventory().adds(I.BONES, 1);
  for (const [locId, store] of Object.entries(STORES)) {
    const object = objectFor(Number(locId));
    const [label, itemId] = store.pages[0][0];
    menuAt(player, object, store, 0);
    pick(player, label);
    assert.deepEqual(seen.typed.at(-1), [core.ChatType.GAME, "You don't have any free inventory space."]);
    assert.equal(amount(player, itemId), 0);
    assert.equal(MultiChatboxPrompt.getPending(player), null);
  }
});

test("a tool store 4 house save draws loc 6789 and opens the mould menu", (t) => {
  const { player, house, objectFor } = ownerInWorkshop(t, "TOOL_STORE_4");
  assert.equal(house.furnitureObjects.some((drawn) => drawn.getId() === 6790), false, "no tool store 5 is drawn");
  assert.deepEqual(search(player, objectFor(6789)), {
    title: "Select a mould",
    options: ["Amulet", "Necklace", "Ring", "More..."],
  });
});

test("a visitor can use the owner's tool store in the owner's house", (t) => {
  const owner = ownerInWorkshop(t);
  const guest = newPlayer(t, "toolguest");
  assert.equal(House.canVisitHouse(guest.player, owner.house), true);
  House.visitHouse(guest.player, owner.player.getUsername(), 1);
  assert.equal(House.houseFor(guest.player), owner.house);
  const object = owner.objectFor(6789);
  assert.deepEqual(search(guest.player, object), {
    title: "Select a mould",
    options: ["Amulet", "Necklace", "Ring", "More..."],
  });
  pick(guest.player, "Amulet");
  assert.equal(amount(guest.player, 1595), 1);
  assert.deepEqual(guest.seen.typed.at(-1), [core.ChatType.SPAM, "You take an amulet mould."]);
});

test("Search outside a house does not open a tool store menu", (t) => {
  const { objectFor } = ownerInWorkshop(t);
  const outsider = newPlayer(t, "tooloutsider");
  const object = objectFor(6789);
  const at = object.getLocation();
  const event = { player: outsider.player, object, objectId: object.getId(), clickType: 1, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  assert.equal(PM.emitObjectInteraction(event), false);
  assert.equal(event.handled, false);
  assert.equal(MultiChatboxPrompt.getPending(outsider.player), null);
});

test("a stale tool menu pick after leaving the house gives nothing", (t) => {
  const { player, seen, objectFor } = ownerInWorkshop(t);
  const object = objectFor(6789);
  assert.ok(search(player, object));
  t.mock.method(player, "getPrivateArea", () => null);
  pick(player, "Amulet", { animate: false });
  assert.equal(amount(player, 1595), 0);
  assert.equal(player.getAnimation()?.getId() ?? null, null, "no reach outside the house");
  assert.deepEqual(seen.typed, []);
});
