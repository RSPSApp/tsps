// Run after `yarn build`: node --test tests/fremennik-isles-tax-bag.test.cjs
// The Fremennik Isles' tax bag: each payment, a bag that is lost, banked or moved, and both visits to the King, played with
// client bytes. Ticks are of rsprox.com 41540016e140460593ad99f3313e1091 (normal world 473, revision 243).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

const KEY = "quest.the_fremennik_isles.";
const WINDOW_TAX = 11, WINDOW_PAID = 12, BEARD_PAID = 13;
const SPOT = [2417, 3817, 0], BESIDE = [2416, 3817, 0];
const TASK = 3312, PAYMENT_SOUND = 3406, ITEM_BOX = 193, MESSAGE_BOX = 229;
const FLOSI = 1, KEEPA = 2, VANLIGGA = 4, SKULI = 8, RAUM = 16, HRING = 32, WINDOWS = FLOSI | VANLIGGA | SKULI | RAUM;
const PAY = "But rules are rules. Pay up!", COMMA_PAY = "But, rules are rules. Pay up!", OWN_COINS = "I suppose I could pay the tax for you.";
const SETTINGS_WINDOW = 134, ALL_SETTINGS = "1700740020ffffffff";
const ODD = ["Something odd has happened to your taxbag.", "Please clear some space in your inventory for your replacement tax bag.",
  "Then try collecting tax again."];
const NEW_BAG = "Something odd has happened to your tax bag.", NO_BANKING = "A magical force prevents you from banking this item!";
let I, N, BAGS;

before(async () => {
  h.tick = h.worldTick;
  h.key = "the_fremennik_isles";
  await h.setup([SPOT, [3222, 3218, 0]], { definitions: true });
  I = h.core.ItemIdentifiers;
  N = h.core.NpcIdentifiers;
  BAGS = [I.EMPTY_TAX_BAG, I.LIGHT_TAX_BAG, I.NORMAL_TAX_BAG, I.HEFTY_TAX_BAG, I.BULGING_TAXBAG];
});
after(h.teardown);

/** A tax collector at `stage`; `pack` is { slot: item id or [id, amount] } and `full` puts logs in every other slot. */
function collector(t, stage, { pack = {}, full = false, ...saved } = {}) {
  const attributes = Object.fromEntries(Object.entries(saved).map(([key, value]) => [KEY + key, value]));
  const f = h.actor(t, { at: SPOT, stage, attributes });
  f.sender = f.player.getPacketSender();
  f.pack = f.player.getInventory();
  if (full) for (let slot = 0; slot < 28; slot++) put(f, slot, I.LOGS);
  for (const [slot, item] of Object.entries(pack)) put(f, Number(slot), ...[item].flat());
  return f;
}
const put = (f, slot, id, amount = 1) => f.pack.setItem(slot, new h.core.Item(id, id < 0 ? 0 : amount));
const bytes = (f, hex) => f.connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
const saved = (f, key) => Number(f.player.getAttribute(KEY + key)) || 0;
const bags = (f) => f.pack.getItems().flatMap((item, slot) => item.getAmount() > 0 && BAGS.includes(item.getId()) ? [[slot, item.getId()]] : []);
const sounds = (f) => f.calls.filter((call) => call.name === "sendSoundEffect" && call.args[0] === PAYMENT_SOUND).length;
const banked = (f) => Array.from({ length: 9 }, (_, tab) => f.player.getBank(tab).getItems()).flat()
  .filter((item) => item?.getAmount() > 0 && BAGS.includes(item.getId())).map((item) => item.getId());
const has = (f, text) => f.messages.some((message) => message.text === text);

async function open(f, id) {
  const npc = h.spawn(f, id, BESIDE);
  npc.setScriptedMovement(true);
  await h.talk(f, npc);
  assert.ok(h.shown(f), "the talk opens");
}
/** Goes on with the open talk until `until` holds (default: it is over), typing `amount` and choosing `option`. */
async function goOn(f, { amount, option, until = () => false } = {}) {
  for (let i = 0; i < 80; i++) {
    if (until()) return;
    const line = h.shown(f);
    if (f.player.getEnteredAmountAction()) {
      await bytes(f, "c0" + amount.toString(16).padStart(8, "0"));
      h.tick(f);
    } else if (!line) return;
    else if (line.who === "menu") await h.choose(f, option);
    else await h.continueLine(f);
  }
  assert.fail("the talk goes on for ever: " + JSON.stringify(f.said.slice(-3)));
}
async function pays(f, id, amount, option = PAY) {
  const from = f.said.length;
  await open(f, id);
  await goOn(f, { amount, option });
  return f.said.slice(from);
}
const receipt = (f) => () => f.sender.getChatboxGroupId() === ITEM_BOX;

test("each of the nine recorded payments sounds once and changes only the slot of a bag that gets heavier", async (t) => {
  const f = collector(t, WINDOW_TAX, { pack: { 17: I.EMPTY_TAX_BAG } });
  const window = [[N.KEEPA_KETTILON, 5000, PAY], [N.VANLIGGA_GASTFRIHET, 5000, COMMA_PAY], [N.SKULI_MYRKA, 6000, COMMA_PAY], [N.HRING_HRING, 8000, PAY]];
  const beards = [N.HRING_HRING, N.RAUM_URDA_STEIN, N.SKULI_MYRKA, N.KEEPA_KETTILON, N.FLOSI_DALKSSON].map((id) => [id, 1000, PAY]);
  const weights = [1, 1, 1, 2, 3, 3, 3, 3, 3]; // light from t4962, normal from t5112, hefty from t5255
  const writes = [true, false, false, true, true, false, false, false, false];
  for (const [n, [id, amount, option]] of [...window, ...beards].entries()) {
    if (n === window.length) h.quest().setStage(f.player, WINDOW_PAID);
    const before = f.pack.get(17), total = saved(f, "tax");
    await open(f, id);
    await goOn(f, { amount, option, until: receipt(f) });
    assert.equal(saved(f, "tax"), total + amount, `payment ${n + 1}`);
    assert.deepEqual(bags(f), [[17, BAGS[weights[n]]]], `payment ${n + 1}`);
    assert.equal(f.pack.get(17) !== before, writes[n], `payment ${n + 1}: the slot is written only for another weight`);
    assert.equal(sounds(f), n + 1);
    assert.equal(f.player.getDialogueManager().getCurrent().getItemId(), BAGS[weights[n]]);
    await goOn(f);
    assert.equal(f.sender.getVarbit(TASK), (total + amount) / 1000);
  }
  assert.equal(sounds(f), 9);
});

test("a payment without a bag makes one in both rounds, and two bags become one", async (t) => {
  for (const [stage, tax, amount, weight] of [[WINDOW_TAX, 0, 5000, 1], [WINDOW_PAID, 24000, 1000, 3]]) {
    const f = collector(t, stage, { tax });
    await pays(f, N.KEEPA_KETTILON, amount);
    assert.equal(saved(f, "tax"), tax + amount);
    assert.deepEqual(bags(f).map(([, id]) => id), [BAGS[weight]]);
    assert.equal(f.messages.filter((message) => message.text === NEW_BAG).length, 1, "said with the new bag (Wiki, Empty tax bag)");
  }
  const f = collector(t, WINDOW_TAX, { pack: { 3: I.EMPTY_TAX_BAG, 9: I.LIGHT_TAX_BAG } });
  await pays(f, N.KEEPA_KETTILON, 5000);
  assert.deepEqual(bags(f), [[3, I.LIGHT_TAX_BAG]]);
  assert.ok(!has(f, NEW_BAG));
});

test("without a bag and without room for one the player is told so, and nothing is paid", async (t) => {
  for (const [stage, amount] of [[WINDOW_TAX, 5000], [WINDOW_PAID, 1000]]) {
    const f = collector(t, stage, { full: true });
    await pays(f, N.KEEPA_KETTILON, amount);
    assert.deepEqual(f.messages.map((message) => message.text).filter((text) => ODD.includes(text)), ODD);
    assert.equal(saved(f, "tax") + saved(f, "window-taxes") + saved(f, "beard-taxes") + sounds(f), 0);
    assert.equal(f.sender.getChatboxGroupId(), -1, "the chatbox is free again");
    put(f, 20, -1);
    await pays(f, N.KEEPA_KETTILON, amount);
    assert.equal(saved(f, "tax"), amount, "once there is room the same merchant pays");
    assert.deepEqual(bags(f), [[20, I.LIGHT_TAX_BAG]]);
  }
});

test("a bag moved to another slot during the talk still takes the payment", async (t) => {
  const f = collector(t, WINDOW_TAX, { pack: { 0: I.EMPTY_TAX_BAG, 5: I.LOGS } });
  await open(f, N.KEEPA_KETTILON);
  await goOn(f, { amount: 5000, until: () => h.shown(f)?.who === "menu" });
  const bag = f.pack.get(0);
  f.pack.setItem(0, f.pack.get(5));
  f.pack.setItem(5, bag);
  await goOn(f, { option: PAY });
  assert.equal(saved(f, "tax"), 5000);
  assert.deepEqual(bags(f), [[5, I.LIGHT_TAX_BAG]]);
});

test("a window opened over the receipt closes with the last Continue, and one over a line does not cost the payment", async (t) => {
  const f = collector(t, WINDOW_TAX, { pack: { 0: I.EMPTY_TAX_BAG } });
  await open(f, N.KEEPA_KETTILON);
  await goOn(f, { amount: 5000, option: PAY, until: receipt(f) });
  await bytes(f, ALL_SETTINGS);
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), SETTINGS_WINDOW, "All Settings is open over the receipt");
  await h.continueLine(f);
  assert.equal(f.sender.getChatboxGroupId(), -1);
  assert.notEqual(f.player.getInterfaceId(), SETTINGS_WINDOW, "closed, as by every talk's last Continue");

  const g = collector(t, WINDOW_TAX, { pack: { 0: I.EMPTY_TAX_BAG } });
  await open(g, N.KEEPA_KETTILON);
  await bytes(g, ALL_SETTINGS);
  h.tick(g);
  await goOn(g, { amount: 5000, option: PAY });
  assert.equal(saved(g, "tax"), 5000);
});

test("the player can pay for Vanligga with their last 5,000 coins, which make room for a bag, but not with 4,999", async (t) => {
  for (const coins of [5000, 4999]) {
    const f = collector(t, WINDOW_TAX, { full: coins === 5000, pack: coins === 5000 ? { 7: [I.COINS, coins] } : { 7: [I.COINS, coins], 0: I.EMPTY_TAX_BAG } });
    const said = (await pays(f, N.VANLIGGA_GASTFRIHET, 5000, OWN_COINS)).map((line) => line.text);
    const enough = coins === 5000;
    assert.equal(said.includes("Thank you, thank you! I owe you one."), enough, JSON.stringify(said.slice(-3)));
    assert.equal(has(f, "You'll have to bring some money if you want to pay the tax."), !enough);
    assert.equal(saved(f, "tax"), enough ? 5000 : 0);
    assert.equal(f.pack.getAmount(I.COINS), enough ? 0 : coins);
    assert.deepEqual(bags(f), enough ? [[7, I.LIGHT_TAX_BAG]] : [[0, I.EMPTY_TAX_BAG]]);
  }
});

test("with a full pack and no bag, paying for Vanligga puts the bag in the bank and she can be paid for again (Wiki, Bulging taxbag)", async (t) => {
  const f = collector(t, WINDOW_TAX, { full: true, pack: { 7: [I.COINS, 41000] } });
  const weights = [1, 1, 1, 2, 3, 3, 4]; // bulging from 33,000
  for (const [n, weight] of weights.entries()) {
    const said = (await pays(f, N.VANLIGGA_GASTFRIHET, 5000, OWN_COINS)).map((line) => line.text);
    assert.ok(said.includes("Thank you, thank you! I owe you one."), `payment ${n + 1}: ${JSON.stringify(said.slice(-3))}`);
    assert.equal(saved(f, "tax"), 5000 * (n + 1));
    assert.equal(f.sender.getVarbit(TASK), 5 * (n + 1));
    assert.equal(f.pack.getAmount(I.COINS), 41000 - 5000 * (n + 1));
    assert.deepEqual([bags(f), banked(f)], [[], [BAGS[weight]]], `payment ${n + 1}`);
    assert.equal(saved(f, "window-taxes") + saved(f, "vanligga"), 0, "she doesn't count as having paid");
  }
  assert.ok(!has(f, ODD[0]));
  await pays(f, N.VANLIGGA_GASTFRIHET, 5000, OWN_COINS);
  assert.deepEqual([f.pack.getAmount(I.COINS), saved(f, "tax"), has(f, ODD[0])], [6000, 35000, true], "no more once it is bulging");
  await open(f, N.KING_GJUKI_SORVOTT_IV);
  await goOn(f);
  assert.ok(f.said.some((line) => line.text === "I've left it in the bank."));
});

test("with a full pack and a bank without room, paying for Vanligga takes nothing", async (t) => {
  const f = collector(t, WINDOW_TAX, { full: true, pack: { 7: [I.COINS, 6000] } });
  t.mock.method(h.core.Bank.prototype, "getAddableAmount", () => 0);
  await pays(f, N.VANLIGGA_GASTFRIHET, 5000, OWN_COINS);
  assert.deepEqual(f.messages.map((message) => message.text).filter((text) => ODD.includes(text)), ODD);
  assert.deepEqual([f.pack.getAmount(I.COINS), saved(f, "tax"), saved(f, "window-taxes"), banked(f)], [6000, 0, 0, []]);
});

test("with a full pack and no bag, an Ultimate Ironman pays nothing for Vanligga: there is no bank for the bag", async (t) => {
  const f = collector(t, WINDOW_TAX, { full: true, pack: { 7: [I.COINS, 6000] } });
  f.player.setAttribute("ironman:mode", "ultimate");
  assert.equal(h.core.Bank.takesDeliveries(f.player), false);
  await pays(f, N.VANLIGGA_GASTFRIHET, 5000, OWN_COINS);
  assert.deepEqual(f.messages.map((message) => message.text).filter((text) => ODD.includes(text)), ODD);
  assert.deepEqual([f.pack.getAmount(I.COINS), saved(f, "tax"), saved(f, "window-taxes"), banked(f)], [6000, 0, 0, []]);
});

test("a bag in the bank stays there when a payment makes another, and the quest goes on with the one carried", async (t) => {
  const f = collector(t, WINDOW_TAX, { full: true, pack: { 7: [I.COINS, 11000] } });
  await pays(f, N.VANLIGGA_GASTFRIHET, 5000, OWN_COINS);
  put(f, 20, -1);
  await pays(f, N.VANLIGGA_GASTFRIHET, 5000, OWN_COINS);
  assert.deepEqual([bags(f), banked(f), saved(f, "tax")], [[[20, I.LIGHT_TAX_BAG]], [I.LIGHT_TAX_BAG], 10000]);
  assert.deepEqual([saved(f, "window-taxes"), saved(f, "vanligga"), f.pack.getAmount(I.COINS)], [VANLIGGA, 2, 1000], "now she has paid");
  f.player.setAttribute(KEY + "window-taxes", WINDOWS);
  await open(f, N.KING_GJUKI_SORVOTT_IV);
  await goOn(f);
  assert.equal(h.stage(f), WINDOW_PAID);
});

test("no tax bag can be banked, and one banked before comes out (Wiki, Empty tax bag)", async (t) => {
  const { Bank } = h.core;
  for (const id of BAGS) {
    const f = collector(t, WINDOW_TAX, { pack: { 2: I.LOGS, 4: id } });
    f.player.getBank(0).open();
    Bank.deposit(f.player, id, 4, 1, false);
    assert.deepEqual([bags(f), banked(f), has(f, NO_BANKING)], [[[4, id]], [], true]);
    f.messages.length = 0;
    put(f, 6, id);
    Bank.depositItems(f.player, f.pack, false);
    assert.deepEqual([bags(f), banked(f), f.pack.getAmount(I.LOGS)], [[[4, id], [6, id]], [], 0]);
    assert.equal(f.messages.filter((message) => message.text === NO_BANKING).length, 1);
    put(f, 4, -1);
    put(f, 6, -1);
    f.player.getBank(0).add(new h.core.Item(id, 1), false);
    Bank.withdraw(f.player, id, f.player.getBank(0).getSlotForItemId(id), 1, 0);
    assert.deepEqual([bags(f).map(([, bag]) => bag), banked(f)], [[id], []]);
  }
});

test("the King tells a banked bag from a lost one in both rounds and gives it back with what was paid", async (t) => {
  const rounds = [[WINDOW_TAX, { "window-taxes": KEEPA | VANLIGGA, tax: 10000 }, 10000, 1],
    [WINDOW_TAX, { "window-taxes": WINDOWS, tax: 24000 }, 24000, 2],
    [WINDOW_TAX, { "window-taxes": KEEPA | SKULI, tax: 0 }, 11000, 1], // the total an earlier replacement put back to nothing
    [WINDOW_PAID, { "window-taxes": WINDOWS, "beard-taxes": HRING | RAUM, tax: 26000 }, 26000, 3]];
  for (const [stage, state, total, weight] of rounds) {
    const banked = collector(t, stage, state);
    banked.player.getBank(2).add(new h.core.Item(BAGS[weight], 1), false);
    await open(banked, N.KING_GJUKI_SORVOTT_IV);
    await goOn(banked);
    assert.ok(banked.said.some((line) => line.text === "I've left it in the bank."));
    assert.deepEqual(bags(banked), []);
    assert.equal(saved(banked, "tax"), state.tax);

    const f = collector(t, stage, { ...state, full: true });
    await open(f, N.KING_GJUKI_SORVOTT_IV);
    assert.match(h.shown(f).text, /^Please come back after you have cleared some space/);
    assert.equal(f.sender.getChatboxGroupId(), ITEM_BOX);
    await goOn(f);
    assert.deepEqual(bags(f), []);
    put(f, 20, -1);
    await open(f, N.KING_GJUKI_SORVOTT_IV);
    assert.match(h.shown(f).text, /^Something odd has happenend to your tax bag/, "also when the bag takes the last slot");
    await goOn(f);
    assert.deepEqual(bags(f), [[20, BAGS[weight]]]);
    assert.equal(saved(f, "tax"), total);
    assert.equal(f.sender.getVarbit(TASK), total / 1000);
    assert.equal(h.stage(f), stage);
  }
});

test("the collector's appointment shows its boxes, and the bag comes once its box is continued (t4824-4908)", async (t) => {
  const f = collector(t, 10);
  await open(f, N.KING_GJUKI_SORVOTT_IV);
  for (const text of ["The King ignores your protests.", "You hear Thorkel muttering to himself under his breath."]) {
    await goOn(f, { until: () => h.shown(f)?.text === text });
    assert.equal(h.shown(f)?.text, text);
    assert.equal(f.sender.getChatboxGroupId(), MESSAGE_BOX, text);
  }
  await goOn(f, { until: receipt(f) });
  assert.match(h.shown(f).text, /^Thorkel Silkbeard hands you an empty money bag/);
  assert.equal(h.stage(f), WINDOW_TAX);
  assert.deepEqual(bags(f), []);
  await h.continueLine(f);
  assert.deepEqual(bags(f), [[0, I.EMPTY_TAX_BAG]]);
  assert.match(h.shown(f).text, /^Thank you for helping our fine city/);
});

test("the King takes each round at the line live does, after the Chancellor's look into the bag (t5141-5178, 5494-5506)", async (t) => {
  for (const [stage, next, state, weight, line, left] of [
    [WINDOW_TAX, WINDOW_PAID, { "window-taxes": WINDOWS, tax: 24000 }, 2, "What about moustaches?", 1],
    [WINDOW_PAID, BEARD_PAID, { "beard-taxes": 63 - VANLIGGA, tax: 29000 }, 3, "Yes, I don't think your citizens would have coped with another round of tax.", 0],
  ]) {
    const f = collector(t, stage, { ...state, pack: { 4: BAGS[weight] } });
    await open(f, N.KING_GJUKI_SORVOTT_IV);
    await goOn(f, { until: receipt(f) });
    assert.match(h.shown(f).text, /^Chancellor Silkbeard checks the bag/);
    assert.equal(f.player.getDialogueManager().getCurrent().getItemId(), BAGS[weight]);
    while (h.shown(f).text !== line) {
      assert.equal(h.stage(f), stage);
      assert.equal(bags(f).length, 1);
      await h.continueLine(f);
      assert.ok(h.shown(f), "the talk reaches the line");
    }
    assert.equal(h.stage(f), next);
    assert.equal(bags(f).length, left);
    await goOn(f);
    assert.equal(h.stage(f), next);
  }
});

test("Vanligga and Skuli hear the recorded comma, Flosi what he owes, and the heads move as recorded", async (t) => {
  const f = collector(t, WINDOW_TAX, { pack: { 0: I.EMPTY_TAX_BAG } });
  for (const [id, amount] of [[N.VANLIGGA_GASTFRIHET, 5000], [N.SKULI_MYRKA, 6000]]) {
    const said = (await pays(f, id, amount, COMMA_PAY)).map((line) => line.text);
    assert.ok(said.includes(COMMA_PAY));
    assert.ok(!said.includes(PAY));
  }
  const g = collector(t, WINDOW_PAID, { tax: 24000, pack: { 0: I.NORMAL_TAX_BAG } });
  const said = (await pays(g, N.FLOSI_DALKSSON, 1000)).map((line) => line.text);
  const at = said.indexOf("This time the King has decided to tax facial hair!");
  assert.deepEqual(said.slice(at, at + 3), ["This time the King has decided to tax facial hair!", "According to my books, you owe 1000gp!",
    "Please no. I have a wife and seven kids to support."]);

  const heads = [["More taxes? How depressing.", 562], [/^I'm afraid the King has instituted a new Window Tax/, 591], [/^Why should I pay Window Tax/, 612],
    ["*sigh* It seems a lot of money for some windows.", 610]]; // t4931-4947
  const k = collector(t, WINDOW_TAX, { pack: { 0: I.EMPTY_TAX_BAG } });
  await open(k, N.KEEPA_KETTILON);
  for (const [text, head] of heads) {
    await goOn(k, { amount: 5000, until: () => typeof text === "string" ? h.shown(k)?.text === text : text.test(h.shown(k)?.text) });
    assert.equal(k.player.getDialogueManager().getCurrent().expression, head, String(text));
  }
});
