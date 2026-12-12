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
class Statement { constructor(index, itemId, text) { this.text = text; this.itemId = itemId; } }
class Chain { constructor() { this.entries = []; } add(entry) { this.entries.push(entry); return this; } }
const core = {
  ...PluginManager.getCoreApi(),
  ItemStatementDialogue: Statement,
  EndDialogue: class {},
  DialogueChainBuilder: Chain,
};
Nest.register({
  core,
  persistAttribute() {},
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
  assert.equal(player.messages.at(-1), "There's already something in the nest.");
  assert.equal(player.slots[0].getId(), STEEL_DAGGER);
  const WHIP = 4151;
  const rich = createPlayer(WHIP);
  use(rich, WHIP);
  assert.match(shown.at(-1), /quite valuable/);
  assert.equal(rich.slots[0].getId(), WHIP);
});
