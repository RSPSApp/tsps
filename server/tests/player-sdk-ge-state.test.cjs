"use strict";
// sdk.client.read.getGEState is what the client was sent: the interface mounts, the offers' varps and the collection inventories
// that come with the exchange's own packets, never the exchange plugin's maps.
// Run after `yarn build`: node --test tests/player-sdk-ge-state.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const Protocol = require("../dist/net/protocol/ClientProtocol");
const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
const { track } = require("../plugins/player-sdk/client/mirror/ClientView.PlayerSdk");

const GE = 465, COLLECT = 402, MAIN = (161 << 16) | 16, BONES = 526, COINS = 995;
const NAMES = { [BONES]: "Bones", [COINS]: "Coins" };
const SELECTED_SLOT = 4439, SELL = 4397, QUANTITY = 4396, PRICE = 5753, SELECTED_ITEM = 1151;

/** A client of a member's world: a session whose frames the mirror taps, and a sender that has sent nothing. */
function client({ members = true } = {}) {
  const asked = [];
  const session = { sendClientPacket: () => true };
  const player = { getSession: () => session, getPacketSender: () => ({}) };
  const World = { getProcessCycle: () => 1 };
  const sdk = Object.create(PlayerSDK.prototype);
  Object.defineProperties(sdk, {
    core: { value: { World, ItemDefinition: { forId: (id) => ({ getName: () => NAMES[id] }) }, CacheDefinitions: { getVarbit: () => null } } },
    data: { value: { cache: { membersWorld: () => members } } },
    // The server's side of the exchange, in case anything still asks it.
    emit: { value: (name, event) => { asked.push(name); event.state = { isOpen: true, offers: [{ slot: 0, itemId: 1 }] }; } },
  });
  sdk.player = () => player;
  const state = track(player, World);
  const send = (frame) => session.sendClientPacket(frame);
  const market = (slot, o) => { const b = 7900 + slot * 7; return { [b + 6]: o?.itemId ?? -1, [b]: o?.price ?? 0, [b + 1]: o?.quantity ?? 0, [b + 2]: o?.traded ?? 0, [b + 3]: o?.coins ?? 0, [b + 4]: o?.sell ? 1 : 0, [b + 5]: o ? (o.finished ? 5 : 2) : 0 }; };
  const all = (offers) => Object.assign({}, ...Array.from({ length: 8 }, (_, slot) => market(slot, offers[slot])));
  const setVars = (bits, varps = {}) => send(Protocol.encodeWidgetRunScript(5730, [], varps, bits));
  return { sdk, state, send, market, all, setVars, asked, read: () => sdk.getGEState(),
    open: (offers = {}, group = GE) => send(Protocol.encodeWidgetOpenSub(MAIN, group, 0, { varps: { [SELECTED_ITEM]: -1, ...all(offers) }, varbits: { [SELL]: 0, [QUANTITY]: 1, [SELECTED_SLOT]: 0 } })),
    close: () => send(Protocol.encodeWidgetCloseSub(MAIN)) };
}

test("before the exchange was opened the client knows no offers, and says so", () => {
  const c = client();
  assert.deepEqual(c.read(), { isOpen: false, collectionBoxOpen: false, searching: false, setup: null, offersKnown: false, offers: [], usableSlots: 8 });
  assert.equal(client({ members: false }).read().usableSlots, 3);
  assert.deepEqual(c.asked, [], "the exchange plugin was not asked");
});

test("opening it shows the offers it was opened with, and a script's varps and inventories change them", () => {
  const c = client();
  c.open({ 2: { itemId: BONES, price: 90, quantity: 10, sell: true } });
  let state = c.read();
  assert.deepEqual([state.isOpen, state.offersKnown, state.setup], [true, true, null]);
  assert.deepEqual(state.offers, [{ slot: 2, type: "sell", itemId: BONES, item: "Bones", quantity: 10, price: 90, finished: false, traded: 0, collectable: [] }]);
  // It fills: script 786 carries the slot's varps and its collection inventory (522 is slot 4's; 520 is slot 2's).
  c.send(Protocol.encodeWidgetRunScript(786, [], c.market(2, { itemId: BONES, price: 90, quantity: 10, sell: true, finished: true, traded: 10, coins: 900 }), undefined,
    { 520: { capacity: 2, slots: [{ slot: 0, itemId: COINS, quantity: 890 }] } }));
  state = c.read();
  assert.deepEqual([state.offers[0].finished, state.offers[0].traded, state.offers[0].collectable], [true, 10, [{ slot: 0, itemId: COINS, item: "Coins", quantity: 890 }]]);
  // Collected: the slot is empty again.
  c.send(Protocol.encodeWidgetRunScript(786, [], c.market(2), undefined, { 520: { capacity: 2, slots: [] } }));
  assert.deepEqual(c.read().offers, []);
  assert.deepEqual(c.asked, []);
});

test("an aborted offer is finished with nothing traded", () => {
  const c = client();
  c.open({ 0: { itemId: BONES, price: 90, quantity: 10, finished: true } });
  assert.deepEqual([c.read().offers[0].finished, c.read().offers[0].traded], [true, 0]);
});

test("closed, the offers stay as last sent; a completion sent meanwhile is seen; the collection box is its own screen", () => {
  const c = client();
  c.open({ 0: { itemId: BONES, price: 90, quantity: 10 } });
  c.close();
  assert.deepEqual([c.read().isOpen, c.read().offers.length, c.read().offers[0].finished], [false, 1, false]);
  c.send(Protocol.encodeWidgetRunScript(786, [], c.market(0, { itemId: BONES, price: 90, quantity: 10, finished: true, traded: 10 }), undefined, { 518: { capacity: 2, slots: [{ slot: 0, itemId: BONES, quantity: 10 }] } }));
  assert.equal(c.read().offers[0].finished, true);
  c.open({ 0: { itemId: BONES, price: 90, quantity: 10, finished: true, traded: 10 } }, COLLECT);
  assert.deepEqual([c.read().isOpen, c.read().collectionBoxOpen, c.read().offers[0].collectable.length], [false, true, 1]);
  c.close();
  c.open({});
  assert.deepEqual([c.read().isOpen, c.read().collectionBoxOpen, c.read().offers], [true, false, []]);
  assert.equal(client().read().offersKnown, false, "a new login has been sent nothing yet");
});

test("the setup is the empty slot the client has selected; a selected offer is its details, not a setup", () => {
  const c = client();
  c.open({ 1: { itemId: BONES, price: 5, quantity: 1 } });
  c.setVars({ [SELECTED_SLOT]: 1, [SELL]: 0, [QUANTITY]: 1 }, { [SELECTED_ITEM]: -1, [PRICE]: 1 });
  assert.deepEqual(c.read().setup, { slot: 0, type: "buy", itemId: -1, item: null, quantity: 1, price: null });
  c.setVars({ [SELECTED_SLOT]: 1, [SELL]: 1, [QUANTITY]: 40 }, { [SELECTED_ITEM]: BONES, [PRICE]: 90 });
  assert.deepEqual(c.read().setup, { slot: 0, type: "sell", itemId: BONES, item: "Bones", quantity: 40, price: 90 });
  c.setVars({ [SELECTED_SLOT]: 2 }, { [SELECTED_ITEM]: -1 });
  assert.equal(c.read().setup, null);
  c.setVars({ [SELECTED_SLOT]: 0 });
  assert.equal(c.read().setup, null);
});

test("searching is the item search opened by its script and closed by the next", () => {
  const c = client();
  c.open({});
  c.send(Protocol.encodeWidgetRunScript(750, ["Grand Exchange Item Search", 1, -1, 0]));
  assert.equal(c.read().searching, true);
  c.send(Protocol.encodeRunClientScript(138));
  assert.equal(c.read().searching, false);
});

test("an inventory a script carries keeps the group that owns it", () => {
  const c = client();
  c.state.inventories.set(963, { inventoryId: 963, ownerGroupId: 937, items: [] });
  c.send(Protocol.encodeWidgetRunScript(-1, [], undefined, undefined, { 963: { capacity: 3, slots: [{ slot: 0, itemId: -1, quantity: 0 }, { slot: 1, itemId: BONES, quantity: 300 }] } }));
  assert.deepEqual(c.state.inventories.get(963), { inventoryId: 963, ownerGroupId: 937, items: [{ slot: 1, id: BONES, amount: 300 }] });
});
