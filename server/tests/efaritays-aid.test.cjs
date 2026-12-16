// Run after `yarn build`: node --test tests/efaritays-aid.test.cjs
//
// Efaritay's aid's charges (issue 8081; Wiki, Efaritay's aid): 200, one per successful hit on a
// vampyre, a warning at 10, "Your ring crumbles to dust." at none; Check and an inventory Break.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
const EfaritaysAid = require("../plugins/items/EfaritaysAid.plugin");

let core;
let actions;
let onHitResolved;
const ATTRIBUTE = EfaritaysAid.CHARGES_ATTRIBUTE;

before(() => {
  core = PluginManager.getCoreApi();
  EfaritaysAid.register({
    core,
    persistAttribute() {},
    onCombatHitResolved: (fn) => { onHitResolved = fn; },
    onItemAction: (name, handlers) => { if (name === "Efaritay's aid") actions = handlers; },
  });
});

function makePlayer({ ring = true, charges } = {}) {
  const worn = new Array(14).fill(null);
  if (ring) worn[core.Equipment.RING_SLOT] = new core.Item(core.ItemIdentifiers.EFARITAYS_AID, 1);
  const inventory = new Map();
  const attrs = new Map(charges === undefined ? [] : [[ATTRIBUTE, charges]]);
  const messages = [];
  const player = {
    worn, inventory, attrs, messages,
    isPlayer: () => true,
    getAsPlayer: () => player,
    getEquipment: () => ({ getItems: () => worn, set: (slot, item) => { worn[slot] = item.getId() > 0 ? item : null; }, refreshItems() {} }),
    getInventory: () => ({ get: (slot) => inventory.get(slot) ?? null, deleteAtSlot: (slot) => inventory.delete(slot) }),
    getAttribute: (key) => attrs.get(key),
    setAttribute: (key, value) => attrs.set(key, value),
    sendMessage: (message) => messages.push(message),
  };
  return player;
}

function npc(vampyre = true) {
  return {
    isNpc: () => true,
    getAsNpc() { return this; },
    getCurrentDefinition: () => ({ hasAttribute: (value) => vampyre && value === "vampyre" }),
  };
}

function hit({ accurate = true, type = core.CombatType.MELEE } = {}) {
  return { isAccurate: () => accurate, getCombatType: () => type };
}

function swing(player, options = {}, target = npc()) {
  onHitResolved({ attacker: player, target, hit: hit(options) });
}

test("an accurate melee or ranged hit on a vampyre uses one of 200 charges", () => {
  const player = makePlayer();
  swing(player);
  assert.equal(player.attrs.get(ATTRIBUTE), 199);
  swing(player, { type: core.CombatType.RANGED });
  assert.equal(player.attrs.get(ATTRIBUTE), 198);
});

test("a miss, a spell, a monster that is not a vampyre, or no ring uses nothing", () => {
  const player = makePlayer();
  swing(player, { accurate: false });
  swing(player, { type: core.CombatType.MAGIC });
  swing(player, {}, npc(false));
  assert.equal(player.attrs.get(ATTRIBUTE), undefined);
  const bare = makePlayer({ ring: false });
  swing(bare);
  assert.equal(bare.attrs.get(ATTRIBUTE), undefined);
});

test("the Wiki's red warning at 10 charges, then the ring crumbles and the next one starts at 200", () => {
  const player = makePlayer({ charges: 11 });
  swing(player);
  assert.deepEqual(player.messages, ["<col=ff0000>Your ring has 10 charges left.</col>"]);
  player.attrs.set(ATTRIBUTE, 1);
  swing(player);
  assert.equal(player.worn[core.Equipment.RING_SLOT], null, "the worn ring is gone");
  assert.equal(player.attrs.get(ATTRIBUTE), 200);
  assert.equal(player.messages.at(-1), "<col=ff0000>Your ring crumbles to dust.</col>");
});

test("Check shows the player's charges", () => {
  const player = makePlayer({ charges: 37 });
  const ring = new core.Item(core.ItemIdentifiers.EFARITAYS_AID, 1);
  actions.Check({ player, item: ring });
  assert.equal(player.messages.at(-1), "Your efaritay's aid has 37 charges left.");
  actions.Check({ player: makePlayer(), item: ring });
});

test("Break destroys a carried ring and resets the charges; the worn ring has no Break", () => {
  const player = makePlayer({ ring: false, charges: 12 });
  const ring = new core.Item(core.ItemIdentifiers.EFARITAYS_AID, 1);
  player.inventory.set(2, ring);
  assert.equal(actions.Break({ player, item: ring, slot: 2, interfaceId: core.Equipment.INVENTORY_INTERFACE_ID }), false);
  assert.equal(player.inventory.has(2), true);
  actions.Break({ player, item: ring, slot: 2, interfaceId: 149 });
  assert.equal(player.inventory.has(2), false);
  assert.equal(player.attrs.get(ATTRIBUTE), 200);
  assert.equal(player.messages.at(-1), "You break the ring. Your next ring will start with 200 charges.");
});
