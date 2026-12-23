"use strict";
// What the player SDK's shop, bank and Grand Exchange actions may click and what they may report: the item asked for and no other,
// success only when the client was shown the change, and a bounded number of clicks decided before the first one.
// A stand-in client (its own ticks, inventory, shop, bank and exchange) answers the clicks as the server does, one tick later.
// Run after `yarn build`: node --test tests/player-sdk-transactions.test.cjs
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { PlayerActions } = require("../plugins/player-sdk/runtime/PlayerActions.PlayerSdk");
const Messages = require("../plugins/player-sdk/client/write/Messages.PlayerSdk");

const COINS = 995, BONES = 526, NOTED_BONES = 527, DRAGON_BONES = 536, LOGS = 1511, NOTED_LOGS = 1512, OAK_LOGS = 1521, AXE = 1351;
const OTHER_BONES = 30000; // another item called Bones: the name alone does not say which
const NAMES = { [COINS]: "Coins", [BONES]: "Bones", [NOTED_BONES]: "Bones", [DRAGON_BONES]: "Dragon bones", [LOGS]: "Logs", [NOTED_LOGS]: "Logs",
  [OAK_LOGS]: "Oak logs", [AXE]: "Bronze axe", [OTHER_BONES]: "Bones" };
const NOTES = { [BONES]: NOTED_BONES, [LOGS]: NOTED_LOGS };
const UNNOTED = Object.fromEntries(Object.entries(NOTES).map(([id, note]) => [note, Number(id)]));
const core = {
  ItemDefinition: { forId: (id) => ({ getName: () => NAMES[id] ?? null, isNoted: () => UNNOTED[id] !== undefined, unNote: () => UNNOTED[id] ?? id,
    getNoteId: () => NOTES[id] ?? UNNOTED[id] ?? -1, isTradeable: () => id !== OTHER_BONES }) },
  CacheDefinitions: { getBaseCounts: () => ({ items: 2000 }), hasItem: (id) => NAMES[id] !== undefined, getItem: () => null },
  Bank: { MAIN_INTERFACE_ID: 12, NOTE_CHILD: 24 },
};

/** `slots`: [id, amount] by inventory slot (null: empty). `on`: what each click does, run on the next tick. */
function client({ slots = [], on = {}, read = {} } = {}) {
  const c = { now: 0, slots: slots.map((s) => s && [...s]), clicks: [], later: [], chat: [] };
  const inventory = () => c.slots.map((s, slot) => s && s[1] > 0 ? { slot, id: s[0], name: NAMES[s[0]], count: s[1], amount: s[1] } : null).filter(Boolean);
  const matches = (pattern) => (item) => (typeof pattern === "string" ? item.name.toLowerCase().includes(pattern.toLowerCase()) : pattern.test(item.name));
  const step = () => { c.now++; for (const job of c.later.splice(0)) if (job.at <= c.now) job.run(); else c.later.push(job); };
  c.after = (ticks, run) => c.later.push({ at: c.now + ticks, run });
  const click = (name) => (...args) => { c.clicks.push([name, ...args]); c.after(1, () => on[name]?.(c, ...args)); };
  c.sdk = { core, data: { cache: { interface: () => null, component: () => 1 } }, client: {
    read: {
      tick: () => c.now, getInventory: inventory, getInventoryItem: (slot) => inventory().find((i) => i.slot === slot) ?? null,
      findInventoryItem: (p) => inventory().find(matches(p)) ?? null, countInventoryItems: (p) => inventory().filter(matches(p)).reduce((n, i) => n + i.count, 0),
      isInterfaceOpen: () => false, getVarbit: () => 0, getChat: () => c.chat, ...read,
    },
    write: Object.fromEntries(["shopSell", "shopBuy", "bankWithdraw", "bankDeposit", "bankDepositInventory", "countDialog", "textDialog", "send", "clickComponent", "clickComponentWithOption"].map((n) => [n, click(n)])),
    actions: {
      waitForTicks: async (n) => { for (let i = 0; i < n; i++) step(); },
      waitForCondition: async (predicate, ticks) => {
        for (let i = 0; ; i++) { const value = await predicate(c.sdk); if (value) return value; if (i >= ticks) throw new Error("timeout"); step(); }
      },
    },
  } };
  c.actions = new PlayerActions(c.sdk);
  // An action calls its fellows through sdk.client.actions.
  for (const name of ["openGE", "cancelGEOffer", "collectGE", "collectGEOffer", "placeGEOffer"]) c.sdk.client.actions[name] = (...args) => c.actions[name](...args);
  c.amount = (id) => c.slots.reduce((n, s) => n + (s?.[0] === id ? s[1] : 0), 0);
  return c;
}
const sent = (c, name) => c.clicks.filter(([n]) => n === name).map(([, ...args]) => args);

// --- Shops (S4, S6) -----------------------------------------------------------------------------------------------------------

/** A shop that buys what is in the clicked slot, one by one up to `takes`. */
const shop = (slots, { takes = Infinity, sell, items = [{ slot: 0, id: LOGS, name: "Logs", count: 5000, price: 1 }] } = {}) => {
  let room = takes;
  return client({ slots, read: { getShop: () => ({ name: "Store", items }) }, on: {
    shopSell: sell ?? ((c, slot, amount) => {
      const [id] = c.slots[slot] ?? [];
      for (let i = 0; i < amount && room > 0; i++) {
        const at = c.slots[slot]?.[0] === id ? slot : c.slots.findIndex((s) => s?.[0] === id);
        if (at < 0) break;
        if (--c.slots[at][1] === 0) c.slots[at] = null;
        room--;
      }
    }),
    shopBuy: (c, slot, amount) => c.slots.push([items[slot].id, amount]),
  } });
};

for (const [what, target] of [["an exact name", "Logs"], ["a pattern", /^Logs$/i], ["a slot object", { slot: 1, id: LOGS, name: "Logs" }], ["an id", LOGS]]) {
  test(`sellToShop sells only the item asked for, by ${what}, with Oak logs in the slot before it`, async () => {
    const c = shop([[OAK_LOGS, 1], [LOGS, 1], [LOGS, 1], [OAK_LOGS, 1]]);
    const result = await c.actions.sellToShop(target, 2);
    assert.deepEqual([result.success, result.sold, c.amount(LOGS), c.amount(OAK_LOGS)], [true, 2, 0, 2], JSON.stringify(result));
    assert.ok(sent(c, "shopSell").every(([slot]) => slot === 1 || slot === 2), "only the slots holding Logs are clicked");
  });
}

test("sellToShop keeps to its item when it runs out mid-sale, and counts nothing else", async () => {
  const c = shop([[LOGS, 1], [OAK_LOGS, 1], [NOTED_LOGS, 7]]);
  const result = await c.actions.sellToShop("Logs", 5);
  assert.deepEqual([result.sold, c.amount(LOGS), c.amount(OAK_LOGS), c.amount(NOTED_LOGS)], [1, 0, 1, 7]);
});

test("sellToShop follows a stack that moved between clicks", async () => {
  let moved = false;
  const c = shop([[OAK_LOGS, 1], [NOTED_LOGS, 20]], { sell: (c, slot, amount) => {
    if (c.slots[slot]?.[0] !== NOTED_LOGS) return;
    c.slots[slot][1] -= amount;
    if (!moved) { moved = true; c.slots = [c.slots[1], c.slots[0]]; }
  } });
  const result = await c.actions.sellToShop({ slot: 1, id: NOTED_LOGS, name: "Logs" }, 11);
  assert.deepEqual([result.sold, c.amount(NOTED_LOGS), c.amount(OAK_LOGS)], [11, 9, 1]);
  assert.deepEqual(sent(c, "shopSell"), [[1, 10], [0, 1]]);
});

test("sellToShop sells nothing when only a similar name is carried, and reports a shop that will not buy", async () => {
  const c = shop([[OAK_LOGS, 3]]);
  const none = await c.actions.sellToShop("Logs", 1);
  assert.deepEqual([none.success, none.reason, sent(c, "shopSell").length], [false, "no_item", 0]);
  const refused = shop([[LOGS, 1], [OAK_LOGS, 1]], { takes: 0 });
  refused.after(1, () => { refused.slots[1] = null; }); // something else leaves the bag meanwhile
  assert.equal((await refused.actions.sellToShop("Logs", 1)).reason, "not_sold");
});

test("splitClicks: 50 clicks pass, 51 do not, and the list is never built past the limit", () => {
  assert.equal(Messages.splitClicks(2500).length, 50);
  assert.throws(() => Messages.splitClicks(2501), /51 clicks/);
  assert.deepEqual(Messages.splitClicks(67), [50, 10, 5, 1, 1]);
  assert.deepEqual(Messages.splitClicks(0), []);
  assert.throws(() => Messages.splitClicks(7, [5], 50), /cannot be made/);
  for (const bad of [NaN, -1, 1.5, "5", undefined]) assert.throws(() => Messages.splitClicks(bad), /whole number/, String(bad));
});

test("splitClicks answers a huge or endless amount at once (run in a child process that is stopped if it does not)", () => {
  const { spawnSync } = require("node:child_process");
  const file = require.resolve("../plugins/player-sdk/client/write/Messages.PlayerSdk");
  const code = `const { splitClicks } = require(${JSON.stringify(file)}); let n = 0; for (const a of [Infinity, Number.MAX_SAFE_INTEGER, 2147483647]) try { splitClicks(a); } catch { n++; } process.stdout.write(String(n));`;
  const run = spawnSync(process.execPath, ["--max-old-space-size=64", "-e", code], { timeout: 5000, encoding: "utf8" });
  assert.equal(run.stdout, "3", `stopped: ${run.error?.code ?? run.signal ?? run.status}`);
});

for (const [name, reason, amount] of [["over the limit", "too_many_clicks", 2501], ["not a number", "bad_amount", NaN], ["zero", "bad_amount", 0]]) {
  test(`both shop actions refuse an amount ${name} before the first click`, async () => {
    for (const action of ["sellToShop", "buyFromShop"]) {
      const c = shop([[NOTED_LOGS, 9999], [LOGS, 1]]);
      const result = await c.actions[action](action === "sellToShop" ? NOTED_LOGS : "Logs", amount);
      assert.deepEqual([result.success, result.reason, c.clicks.length], [false, reason, 0], action);
    }
  });
}

test("buyFromShop counts the item it bought, not a similar name", async () => {
  const c = shop([[OAK_LOGS, 1]]);
  c.after(1, () => c.slots.push([OAK_LOGS, 3]));
  const result = await c.actions.buyFromShop("Logs", 6);
  assert.deepEqual([result.success, result.bought], [true, 6]);
});

// --- The bank (S5) ------------------------------------------------------------------------------------------------------------

const bank = (slots, on, { held = 100, varbit = 0 } = {}) => client({ slots, on, read: {
  isBankOpen: () => true, getVarbit: () => varbit,
  getBankItems: () => [{ slot: 0, id: LOGS, name: "Logs", count: held }], findBankItem: () => ({ slot: 0, id: LOGS, name: "Logs", count: held }),
} });

test("withdrawItem: what was already carried and an unrelated slot change are not a withdrawal", async () => {
  const c = bank([[LOGS, 1]], { bankWithdraw: (c) => c.slots.push([AXE, 1]) });
  const result = await c.actions.withdrawItem("Logs", 5);
  assert.deepEqual([result.success, result.reason], [false, "not_withdrawn"]);
});

test("withdrawItem waits for a late stack, reports a short one, and a full bag as nothing", async () => {
  const late = bank([[LOGS, 1]], { bankWithdraw: (c) => c.after(1, () => c.slots.push([LOGS, 5])) });
  const whole = await late.actions.withdrawItem("Logs", 5);
  assert.deepEqual([whole.success, whole.withdrawn, whole.requested], [true, 5, 5]);
  const short = bank([[LOGS, 1]], { bankWithdraw: (c) => c.slots.push([LOGS, 1], [LOGS, 1]) });
  const two = await short.actions.withdrawItem("Logs", 5);
  assert.deepEqual([two.success, two.withdrawn, two.requested], [true, 2, 5]);
  const full = bank(Array.from({ length: 28 }, () => [AXE, 1]), {});
  assert.equal((await full.actions.withdrawItem("Logs", "all")).success, false);
});

test("withdrawItem as notes counts the notes; all asks for what the bank holds", async () => {
  const c = bank([[LOGS, 2]], { bankWithdraw: (c) => c.slots.push([NOTED_LOGS, 100]) }, { varbit: 1 });
  const result = await c.actions.withdrawItem("Logs", "all", { asNote: true });
  assert.deepEqual([result.success, result.withdrawn, result.requested], [true, 100, 100]);
});

test("depositItem and depositAll report what left the inventory, and a refusal as one", async () => {
  const c = bank([[LOGS, 1], [LOGS, 1], [AXE, 1]], { bankDeposit: (c) => { c.slots[0] = null; c.slots[1] = null; }, bankDepositInventory: (c) => { c.slots = []; } });
  const two = await c.actions.depositItem("Logs");
  assert.deepEqual([two.success, two.deposited], [true, 2]);
  assert.deepEqual([(await c.actions.depositAll()).success, c.slots.length], [true, 0]);
  assert.equal((await c.actions.depositAll()).success, true, "nothing to deposit is done");
  const no = bank([[LOGS, 1], [AXE, 1]], { bankDeposit: (c) => { c.slots[1] = null; } });
  assert.deepEqual([(await no.actions.depositItem("Logs")).reason, (await no.actions.depositAll()).reason], ["not_deposited", "not_deposited"]);
});

// A name is the whole name everywhere an item is picked to move: Oak logs stand first in each place, and Logs are asked for.
const OAK_FIRST = [{ slot: 0, id: OAK_LOGS, name: "Oak logs", count: 100, price: 1 }, { slot: 1, id: LOGS, name: "Logs", count: 100, price: 1 }];
const oakBank = (slots, on, items = OAK_FIRST) => client({ slots, on, read: { isBankOpen: () => true, getBankItems: () => items,
  findBankItem: (p) => items.find((i) => (typeof p === "string" ? i.name.toLowerCase().includes(p.toLowerCase()) : p.test(i.name))) ?? null } });

test("withdrawItem takes the item of that whole name, not a similar one before it; a pattern is as written", async () => {
  const c = oakBank([], { bankWithdraw: (c, slot, amount) => c.slots.push([OAK_FIRST[slot].id, amount]) });
  assert.deepEqual([(await c.actions.withdrawItem("logs", 5)).withdrawn, c.amount(LOGS), c.amount(OAK_LOGS)], [5, 5, 0]);
  await c.actions.withdrawItem(/logs/i, 1);
  assert.equal(c.amount(OAK_LOGS), 1);
  const none = oakBank([], {}, OAK_FIRST.slice(0, 1));
  assert.deepEqual([(await none.actions.withdrawItem("Logs", 5)).reason, none.clicks.length], ["not_in_bank", 0]);
});

test("depositItem puts away the item of that whole name, and nothing when only a similar one is carried", async () => {
  const c = oakBank([[OAK_LOGS, 1], [LOGS, 1]], { bankDeposit: (c, slot) => { c.slots[slot] = null; } });
  assert.deepEqual([(await c.actions.depositItem("Logs")).deposited, c.amount(LOGS), c.amount(OAK_LOGS)], [1, 0, 1]);
  assert.deepEqual([(await c.actions.depositItem("Logs")).reason, c.amount(OAK_LOGS)], ["no_item", 1]);
});

test("buyFromShop buys the item of that whole name, and nothing when only a similar one is stocked", async () => {
  const c = shop([], { items: OAK_FIRST });
  assert.deepEqual([(await c.actions.buyFromShop("Logs", 1)).bought, c.amount(LOGS), c.amount(OAK_LOGS)], [1, 1, 0]);
  const none = shop([], { items: OAK_FIRST.slice(0, 1) });
  assert.deepEqual([(await none.actions.buyFromShop("Logs", 1)).reason, none.clicks.length], ["not_stocked", 0]);
});

test("the group storage moves the item of that whole name", async () => {
  const c = client({ read: { isInterfaceOpen: () => true, getWidgetItems: () => OAK_FIRST } });
  c.sdk.data.cache.interface = () => 724;
  c.sdk.data.cache.inv = () => 1;
  assert.equal((await c.actions.withdrawFromGroupStorage("Logs", 1)).item.id, LOGS);
  assert.equal((await c.actions.depositToGroupStorage("Logs")).item.id, LOGS);
  assert.equal((await c.actions.withdrawFromGroupStorage("Log", 1)).reason, "no_item");
});

// --- The Grand Exchange (S1, S3) ----------------------------------------------------------------------------------------------

const ge = (child) => (465 << 16) | child;
/** An exchange with the clicks the server handles: a slot's Buy or Sell, an item offered, the search, quantity, price, Confirm, Abort, Collect. */
function exchange(slots, { offers = [], usableSlots = 8, setup = null, over = {} } = {}) {
  const g = { isOpen: true, usableSlots, offers: offers.map((o) => ({ finished: false, collectable: [], traded: 0, ...o })), setup, viewing: null, typing: null };
  const at = (slot) => g.offers.find((o) => o.slot === slot);
  const start = (type, slot, itemId) => { g.setup = { slot, type, itemId, item: NAMES[itemId] ?? null, quantity: 1, price: itemId > 0 ? 100 : null }; };
  const on = {
    send: (c, m) => { if (c.slots[m.slot]?.[0] === m.itemId) start("sell", g.setup?.slot ?? [0, 1, 2, 3, 4, 5, 6, 7].find((i) => !at(i)), UNNOTED[m.itemId] ?? m.itemId); },
    textDialog: (c, text) => { if (g.setup?.type === "buy") start("buy", g.setup.slot, Number(text)); },
    countDialog: (c, n) => { if (g.setup && g.typing) g.setup[g.typing] = n; g.typing = null; },
    clickComponentWithOption: (c, uid, op, sub) => {
      const child = uid & 0xffff;
      if (child >= 7 && child <= 14 && (sub === 3 || sub === 4)) start(sub === 3 ? "buy" : "sell", child - 7, -1);
      if (child === 34) g.typing = sub === 7 ? "quantity" : "price";
      if (child === 23) { const o = at(g.viewing); if (o && !o.finished) Object.assign(o, { finished: true, collectable: [{ slot: 0, itemId: o.type === "sell" ? o.itemId : COINS, quantity: o.quantity }] }); }
      if (child === 24) { const o = at(g.viewing); if (o) { o.collectable = o.collectable.filter((p) => p.slot !== sub - 2); if (!o.collectable.length) g.offers = g.offers.filter((x) => x !== o); } }
      if (child === 6) g.offers = g.offers.filter((o) => !o.finished);
    },
    clickComponent: (c, uid) => {
      const child = uid & 0xffff;
      if (child === 4) g.setup = null;
      if (child >= 7 && child <= 14) g.viewing = child - 7;
      if (child === 30 && g.setup) { g.offers.push({ finished: false, collectable: [], traded: 0, ...g.setup }); g.setup = null; }
    },
  };
  for (const [name, handler] of Object.entries(over)) { const plain = on[name]; on[name] = (c, ...args) => handler(() => plain(c, ...args), g, c, ...args); }
  const c = client({ slots, on, read: { getGEState: () => structuredClone(g) } });
  c.ge = g;
  return c;
}
const confirms = (c) => sent(c, "clickComponent").filter(([uid]) => uid === ge(30)).length;

for (const slots of [[[DRAGON_BONES, 1], [BONES, 1]], [[BONES, 1], [DRAGON_BONES, 1]]]) {
  test(`placeGEOffer sells Bones, not Dragon bones (${slots.map(([id]) => NAMES[id]).join(", ")})`, async () => {
    const c = exchange(slots);
    const result = await c.actions.placeGEOffer({ type: "sell", item: "Bones", quantity: 1, price: 90 });
    assert.equal(result.success, true, JSON.stringify(result));
    assert.deepEqual([result.offer.itemId, result.offer.quantity, result.offer.price, result.offer.type], [BONES, 1, 90, "sell"]);
    const [[message]] = sent(c, "send");
    assert.deepEqual([message.itemId, message.slot], [BONES, slots.findIndex(([id]) => id === BONES)]);
  });
}

test("placeGEOffer refuses an item not held by that name, and a name two items share; an id says which", async () => {
  const none = exchange([[DRAGON_BONES, 5]]);
  assert.equal((await none.actions.placeGEOffer({ type: "sell", item: "Bones" })).reason, "no_item");
  const two = exchange([[OTHER_BONES, 1], [BONES, 1]]);
  assert.equal((await two.actions.placeGEOffer({ type: "sell", item: "Bones" })).reason, "ambiguous_item");
  assert.deepEqual([none.clicks.length, two.clicks.length], [0, 0]);
  assert.equal((await two.actions.placeGEOffer({ type: "sell", item: BONES })).offer.itemId, BONES);
});

test("placeGEOffer sells a noted stack as its item, asked for by name or by either id", async () => {
  for (const item of ["Bones", BONES, NOTED_BONES]) {
    const c = exchange([[DRAGON_BONES, 1], [NOTED_BONES, 40]]);
    const result = await c.actions.placeGEOffer({ type: "sell", item, quantity: 40, price: 90 });
    assert.deepEqual([result.offer?.itemId, result.offer?.quantity], [BONES, 40], `${item}: ${JSON.stringify(result)}`);
    assert.equal(sent(c, "send")[0][0].itemId, NOTED_BONES);
  }
});

test("placeGEOffer never confirms a setup that is not the one asked for", async () => {
  const cases = {
    "another item": { send: (plain, g) => { plain(); g.setup.itemId = DRAGON_BONES; } },
    "the quantity never arrived": { countDialog: (plain, g) => { if (g.typing !== "quantity") plain(); } },
    "the price never arrived": { countDialog: (plain, g) => { if (g.typing !== "price") plain(); } },
  };
  for (const [what, over] of Object.entries(cases)) {
    const c = exchange([[BONES, 9]], { over });
    const result = await c.actions.placeGEOffer({ type: "sell", item: "Bones", quantity: 9, price: 90 });
    assert.deepEqual([result.success, confirms(c)], [false, 0], what);
  }
});

test("placeGEOffer does not take a setup left on the screen for its own", async () => {
  const stale = { slot: 2, type: "buy", itemId: DRAGON_BONES, item: "Dragon bones", quantity: 1, price: 100 };
  const c = exchange([], { setup: { ...stale } });
  const bought = await c.actions.placeGEOffer({ type: "buy", item: "Bones", quantity: 3, price: 50 });
  assert.deepEqual([bought.offer?.itemId, bought.offer?.quantity, bought.offer?.slot], [BONES, 3, 0], JSON.stringify(bought));
  const deaf = exchange([], { setup: { ...stale }, over: { clickComponentWithOption() {}, textDialog() {} } });
  assert.deepEqual([(await deaf.actions.placeGEOffer({ type: "buy", item: "Bones" })).reason, confirms(deaf)], ["not_set_up", 0]);
});

test("placeGEOffer sells in the slot asked for, never over an offer that is there", async () => {
  const c = exchange([[BONES, 1]], { offers: [{ slot: 0, type: "buy", itemId: LOGS, quantity: 1, price: 1 }] });
  assert.equal((await c.actions.placeGEOffer({ type: "sell", item: "Bones", slot: 0 })).reason, "slot_in_use");
  assert.equal((await c.actions.placeGEOffer({ type: "sell", item: "Bones", slot: 5 })).offer?.slot, 5);
});

test("placeGEOffer: a refused confirmation is not_placed, one the client was not shown is unconfirmed, a different offer is not a success", async () => {
  const confirmed = (does) => ({ clickComponent: (plain, g, c, uid) => (uid === ge(30) ? does(g) : plain()) });
  const place = (over) => exchange([[BONES, 1]], { over }).actions.placeGEOffer({ type: "sell", item: "Bones", price: 90 });
  assert.equal((await place(confirmed(() => {}))).reason, "not_placed");
  const lost = await place(confirmed((g) => { g.setup = null; }));
  assert.deepEqual([lost.reason, lost.reconcile, lost.slot], ["unconfirmed", true, 0]);
  const other = await place(confirmed((g) => { g.setup = null; g.offers.push({ slot: 0, type: "sell", itemId: LOGS, quantity: 1, price: 90, finished: false, collectable: [] }); }));
  assert.equal(other.success, false);
});

const done = (extra = {}) => ({ slot: 1, type: "buy", itemId: BONES, item: "Bones", quantity: 10, price: 100, finished: true, traded: 10,
  collectable: [{ slot: 0, itemId: BONES, item: "Bones", quantity: 10 }, { slot: 1, itemId: COINS, item: "Coins", quantity: 50 }], ...extra });

test("collectGEOffer: success only when every part was taken, and a retry takes only what is left", async () => {
  let room = false;
  const c = exchange([], { offers: [done()], over: { clickComponentWithOption: (plain, g, c, uid, op, sub) => { if (uid !== ge(24) || sub === 3 || room) plain(); } } });
  const part = await c.actions.collectGEOffer(1);
  assert.deepEqual([part.success, part.reason, part.collected.map((p) => p.itemId), part.remaining.map((p) => p.itemId)], [false, "partial", [COINS], [BONES]], JSON.stringify(part));
  room = true;
  c.clicks.length = 0;
  const rest = await c.actions.collectGEOffer(1);
  assert.deepEqual([rest.success, rest.collected.map((p) => p.itemId)], [true, [BONES]]);
  assert.deepEqual(sent(c, "clickComponentWithOption").filter(([uid]) => uid === ge(24)).map(([, , sub]) => sub), [2]);
});

test("collectGEOffer: a full bag and a change in another slot are not a collection; a late one is", async () => {
  const c = exchange([], { offers: [done(), { slot: 4, type: "sell", itemId: LOGS, quantity: 1, price: 1 }], over: { clickComponentWithOption: (plain, g) => { g.offers = g.offers.filter((o) => o.slot !== 4); } } });
  const refused = await c.actions.collectGEOffer(1);
  assert.deepEqual([refused.success, refused.reason, refused.collected], [false, "not_collected", []]);
  const late = exchange([], { offers: [done()], over: { clickComponentWithOption: (plain, g, c) => { c.after(1, plain); } } });
  assert.equal((await late.actions.collectGEOffer(1)).success, true);
});

test("collectGE: everything, nothing, and only some of it are three answers", async () => {
  const c = exchange([], { offers: [done(), done({ slot: 3 }), { slot: 5, type: "buy", itemId: LOGS, quantity: 1, price: 1 }] });
  const all = await c.actions.collectGE({ toBank: true });
  assert.deepEqual([all.success, all.collected.length, c.ge.offers.map((o) => o.slot)], [true, 4, [5]]);
  assert.deepEqual([(await c.actions.collectGE()).success, (await c.actions.collectGE()).collected], [true, []], "nothing to collect");
  const some = exchange([], { offers: [done(), done({ slot: 3 })], over: { clickComponentWithOption: (plain, g) => { g.offers = g.offers.filter((o) => o.slot !== 1); } } });
  const partial = await some.actions.collectGE();
  assert.deepEqual([partial.success, partial.reason, partial.remaining.map((p) => p.offerSlot)], [false, "partial", [3, 3]]);
  const refused = exchange([], { offers: [done()], over: { clickComponentWithOption() {} } });
  assert.equal((await refused.actions.collectGE({ toBank: true })).reason, "not_collected");
});

test("cancelGEOffer says whether the offer came back or had filled first", async () => {
  const offer = { slot: 0, type: "sell", itemId: BONES, item: "Bones", quantity: 5, price: 100 };
  assert.equal((await exchange([], { offers: [offer] }).actions.cancelGEOffer(0)).outcome, "refunded");
  const raced = exchange([], { offers: [offer], over: { clickComponentWithOption: (plain, g) => { Object.assign(g.offers[0], { finished: true, traded: 5, collectable: [{ slot: 0, itemId: COINS, quantity: 490 }] }); } } });
  const filled = await raced.actions.cancelGEOffer(0);
  assert.deepEqual([filled.success, filled.outcome], [true, "filled"]);
  assert.equal((await exchange([]).actions.cancelGEOffer(0)).reason, "not_found");
});
