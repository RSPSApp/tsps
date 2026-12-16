// Run after `yarn build`: node --test tests/aldarin-nest.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const ItemDefinitionLoader = require("../plugins/items/ItemDefinitionLoader.plugin");
const Nest = require("../plugins/world/AldarinNest.plugin");

const STEEL_DAGGER = 1207;
const OCHRE_SNELM = 3331;
const BRONZE_DAGGER = 1205;
const hooks = {};
const shown = [];
const answers = [];
const events = [];
class Statement { constructor(index, itemId, text) { this.text = text; this.itemId = itemId; } }
class Chain { constructor() { this.entries = []; } add(entry) { this.entries.push(entry); return this; } }
const core = {
  ...PluginManager.getCoreApi(),
  ItemStatementDialogue: Statement,
  StatementDialogue: class { constructor(index, text) { this.text = text; } },
  EndDialogue: class {},
  DialogueChainBuilder: Chain,
  OptionDialogue: class { constructor(index, action) { answers.push(action); } setTitle() { return this; } },
};
Nest.register({
  core,
  persistAttribute() {},
  emitCustomEvent: (name, payload) => events.push([name, payload]),
  onItemOnObject: (handler) => { hooks.use = handler; },
  onObjectInteraction: (name, actions) => { hooks.search = actions.Search; },
  onPlayerLogin: (handler) => { hooks.login = handler; },
});

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  ItemDefinitionLoader.register({ log() {}, registerContentEndpoint() {}, onPlayerLogin() {} });
});

function createPlayer(itemId) {
  const slots = [{ getId: () => itemId }];
  const attributes = new Map();
  const varbits = [];
  const messages = [];
  const inventory = {
    getItems: () => slots,
    getFreeSlots: () => 27,
    getSlotForItemId: (id) => slots.findIndex((item) => item?.getId() === id),
    deleteAtSlot: (slot) => { slots[slot] = null; },
    adds: (id) => { slots[0] = { getId: () => id }; },
  };
  return {
    slots, varbits, messages,
    getInventory: () => inventory,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => ({ sendVarbit: (id, value) => varbits.push([id, value]) }),
    getDialogueManager: () => ({ startDialogues: (chain) => shown.push(chain.entries[0].text) }),
    sendMessage: (text) => messages.push(text),
  };
}

// The function form of onItemOnObject is only "handled" if the event says so.
const use = (player, itemId) => {
  const event = { player, objectId: 55400, itemId, itemSlot: 0 };
  hooks.use(event);
  return event.handled;
};
const search = (player) => hooks.search({ player, objectId: 55400 });

test("a steel dagger left over a logout comes back as an ochre snelm (#7791)", () => {
  const player = createPlayer(STEEL_DAGGER);
  assert.equal(use(player, STEEL_DAGGER), true);
  assert.equal(player.slots[0], null);
  assert.deepEqual(player.varbits.at(-1), [11348, 1]);
  hooks.login({ player });
  search(player);
  assert.equal(player.slots[0].getId(), OCHRE_SNELM);
  assert.deepEqual(player.varbits.at(-1), [11348, 0]);
  assert.match(shown.at(-1), /replaced with something else/);
});

test("an item with no swap, or taken back before logging out, returns unchanged", () => {
  for (const [itemId, relog] of [[BRONZE_DAGGER, true], [STEEL_DAGGER, false]]) {
    const player = createPlayer(itemId);
    use(player, itemId);
    if (relog) hooks.login({ player });
    search(player);
    assert.equal(player.slots[0].getId(), itemId);
    assert.equal(shown.at(-1), "You retrieve your item from the nest.");
  }
});

test("a second item and an expensive one are refused", () => {
  const player = createPlayer(BRONZE_DAGGER);
  use(player, BRONZE_DAGGER);
  player.slots[0] = { getId: () => STEEL_DAGGER };
  use(player, STEEL_DAGGER);
  assert.equal(shown.at(-1), "There's already something in the nest.");
  assert.equal(player.slots[0].getId(), STEEL_DAGGER);
  const WHIP = 4151;
  const rich = createPlayer(WHIP);
  use(rich, WHIP);
  assert.match(shown.at(-1), /quite valuable/);
  assert.equal(rich.slots[0].getId(), WHIP);
});

test("dragon claws moved while the confirm is open are still placed on Yes", () => {
  const CLAWS = 13652;
  const player = createPlayer(CLAWS);
  player.getPacketSender = () => ({ sendVarbit: (id, value) => player.varbits.push([id, value]), sendInterfaceRemoval() {} });
  use(player, CLAWS);
  player.slots[3] = player.slots[0];
  player.slots[0] = null;
  answers.at(-1).executeOption(1);
  assert.equal(player.getAttribute("aldarin-nest:item"), CLAWS);
  assert.equal(player.slots[3], null);
});

test("an adamant scimitar left over a logout comes back as a cake and says so (league deed)", () => {
  const player = createPlayer(1331);
  events.length = 0;
  use(player, 1331);
  hooks.login({ player });
  search(player);
  assert.equal(player.slots[0].getId(), 1891);
  assert.deepEqual(events.map(([name, e]) => [name, e.itemId, e.swapped]), [["aldarin-nest:retrieved", 1891, true]]);
});

test("an item taken back before logging out is not a swap", () => {
  const player = createPlayer(1331);
  events.length = 0;
  use(player, 1331);
  search(player);
  assert.equal(events[0][1].swapped, false);
});
