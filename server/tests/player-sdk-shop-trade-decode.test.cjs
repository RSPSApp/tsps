"use strict";

// The shop and trade screens are read from the SHOP_OPEN and TRADE_OPEN / TRADE_UPDATE packets the client was sent.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const Widgets = require(path.join(__dirname, "../plugins/player-sdk/client/mirror/ClientWidgets.PlayerSdk.js"));
const Protocol = require(path.join(__dirname, "../dist/net/protocol/ClientProtocol.js"));

const fresh = () => ({ widgets: Widgets.newWidgets(), client: { varps: {}, varbits: {} }, hidden: new Map(), widgetItems: new Map() });

test("a shop packet decodes to name, currency and priced stock; closing clears it", () => {
  const state = fresh();
  Widgets.apply(state, Protocol.encodeShopOpen("7", "General store", 995, true, 1, 1, [
    { slot: 0, itemId: 2347, quantity: 5, defaultQuantity: 5, priceEach: 1, sellPrice: 0 },
    { slot: 1, itemId: 590, quantity: 2, priceEach: 4, sellPrice: 1 },
  ]));
  assert.equal(state.widgets.shop.name, "General store");
  assert.equal(state.widgets.shop.currency, 995);
  assert.deepEqual(state.widgets.shop.items.map((item) => [item.slot, item.id, item.count, item.price]), [[0, 2347, 5, 1], [1, 590, 2, 4]]);
  Widgets.apply(state, Protocol.encodeShopClose());
  assert.equal(state.widgets.shop, null);
});

test("trade packets decode to the stage, both parties and their offers; closing clears them", () => {
  const state = fresh();
  const self = { playerId: 1, name: "Me", accepted: false, confirmAccepted: false, offers: [{ slot: 0, itemId: 995, quantity: 100 }] };
  const other = { playerId: 2, name: "You", accepted: true, confirmAccepted: false, offers: [] };
  Widgets.apply(state, Protocol.encodeTradeOpen("s1", "offer", self, other));
  assert.equal(state.widgets.trade.stage, "offer");
  assert.equal(state.widgets.trade.other.name, "You");
  assert.equal(state.widgets.trade.other.accepted, true);
  assert.deepEqual(state.widgets.trade.self.offers, [{ slot: 0, id: 995, amount: 100 }]);
  Widgets.apply(state, Protocol.encodeTradeUpdate("s1", "confirm", self, other));
  assert.equal(state.widgets.trade.stage, "confirm");
  Widgets.apply(state, Protocol.encodeTradeClose("done"));
  assert.equal(state.widgets.trade, null);
});
