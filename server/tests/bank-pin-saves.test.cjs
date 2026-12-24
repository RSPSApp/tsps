// Run after `yarn build`: node --test tests/bank-pin-saves.test.cjs
//
// The Bank PIN with real plugins, clicks, bank, Grand Exchange and saves. fixtures/bank-pin-saves-before-default-change.json
// holds saves written while the defaults were 7 days and "Always lock" (each account's PIN is 1739): their settings stay as
// they were. Live's question about a first PIN still coming: rsprox 240/911360 t31-34, 240/911362 t957-959, 241/900125 t3263-3415.
const assert = require("node:assert/strict");
const { test, before, after, beforeEach } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const OLD_SAVES = require("./fixtures/bank-pin-saves-before-default-change.json");

const HOME = [3222, 3218, 0];
const BANK = 12, SETTINGS = 14, KEYPAD = 213, EXCHANGE = 465, DEPOSIT_BOX = 192;
const PIN = 1739;
const LOCK_AFTER = "Lock after 5 minutes offline", ALWAYS_LOCK = "Always lock";
const PENDING_AT = OLD_SAVES.firstPinComing.attributes["bank-pin:pending-at"];
let Common, Settings, codec, now;

before(async () => {
  await h.setup([[3222, 3218]]);
  Common = require("../plugins/interface/bankpin/Common.BankPin");
  Settings = require("../plugins/interface/bankpin/Settings.BankPin");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  codec = new JsonPlayerPersistence();
  Common.setClock(() => now);
});
after(() => h.teardown());
beforeEach(() => { now = PENDING_AT - 7 * Common.MS_PER_DAY; });

const PlayerSave = () => require("../dist/game/entity/impl/player/persistence/PlayerSave").PlayerSave;
/** The save's JSON, as its file holds it. */
const saved = (f) => JSON.parse(JSON.stringify(PlayerSave().fromPlayer(f.player), codec.replacer.bind(codec)));

/** A login from `save`, or of a new account. */
function login(t, save = null) {
  const f = h.actor(t, { at: HOME, done: [] });
  f.player.setUsername("pinsave");
  if (save) codec.hydratePlayerSave(JSON.parse(JSON.stringify(save), codec.reviver.bind(codec))).applyToPlayer(f.player);
  else PlayerSave().applyAttributeDefaults(f.player);
  f.player.setLocation(new h.core.Location(...HOME));
  f.player.needsPlacement = false;
  h.PM.emitPlayerLogin({ player: f.player, username: "pinsave" });
  h.tick(f);
  return f;
}
function logout(f) {
  h.PM.emitPlayerLogout({ player: f.player, username: "pinsave" });
  return saved(f);
}

async function press(f, uid) {
  const groupId = uid >> 16, childId = uid & 0xffff;
  await f.connection.dispatch([{ type: "widget_action", widgetId: uid, groupId, childId, buttonNum: 1, opId: 1, slot: -1, itemId: -1 }]);
  f.connection.processTurnPackets();
}
function enter(f, pin) {
  assert.equal(f.player.getInterfaceId(), KEYPAD);
  const action = f.player.getEnteredAmountAction();
  f.player.setEnteredAmountAction(null);
  action.execute(pin);
  h.tick(f);
}
const u = () => Common.ids.uids.settings;
const text = (f, uid) => f.calls.findLast(({ name, args }) => name === "sendString" && args[1] === uid)?.args[0];
function settings(f) {
  Settings.show(f.player);
  return [text(f, u().status), text(f, u().delay), text(f, u().logout)];
}
const sounds = (f) => f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === 1040).length;
const said = (f, line) => f.messages.filter((message) => message.text === line).length;
const openBank = (f) => f.player.getBank(0).open();
function openExchange(f) {
  require("../plugins/interface/GrandExchange.plugin")._test.openGrandExchange({ player: f.player });
}
async function setFirstPin(f) {
  Settings.show(f.player);
  await press(f, u().setPin);
  await press(f, u().yes);
  enter(f, PIN);
  enter(f, PIN);
}
async function pickDelay(f, times, pin = null) {
  Settings.show(f.player);
  for (let i = 0; i < times; i++) {
    await press(f, pin === null ? u().noPinDelay : u().hasPinDelay);
    if (pin !== null) enter(f, pin);
  }
}

for (const [name, status, delay, lock] of [
  ["pin", "You have a PIN", "7 days", ALWAYS_LOCK],
  ["pinPickedSeven", "You have a PIN", "7 days", ALWAYS_LOCK],
  ["pinPicked", "You have a PIN", "3 days", LOCK_AFTER],
  ["firstPinComing", "PIN coming soon", "7 days", ALWAYS_LOCK],
  ["noPin", "No PIN set", "3 days", LOCK_AFTER],
]) test(`a save from before the new defaults (${name}) reads ${delay} and ${lock}, now and after two more saves`, (t) => {
  let save = OLD_SAVES[name];
  for (let i = 0; i < 3; i++) {
    const f = login(t, save);
    assert.deepEqual(settings(f), [status, delay, lock]);
    save = logout(f);
  }
});

test("a PIN from an old save that takes effect at that login still reads as it did", (t) => {
  now = PENDING_AT;
  assert.deepEqual(settings(login(t, OLD_SAVES.firstPinComing)), ["You have a PIN", "7 days", ALWAYS_LOCK]);
});

test("a new account reads the new defaults, keeps them when it sets a PIN, and any pick survives a save", async (t) => {
  let f = login(t);
  assert.deepEqual(settings(f), ["No PIN set", "3 days", LOCK_AFTER]);
  await setFirstPin(f);
  f = login(t, logout(f));
  assert.deepEqual(settings(f), ["PIN coming soon", "3 days", LOCK_AFTER], "not taken for an old save");
  now += 7 * Common.MS_PER_DAY;
  f = login(t, logout(f));
  assert.deepEqual(settings(f), ["You have a PIN", "3 days", LOCK_AFTER]);

  await pickDelay(f, 1, PIN);
  await press(f, u().logoutToggle);
  enter(f, PIN);
  f = login(t, logout(f));
  assert.deepEqual(settings(f), ["You have a PIN", "7 days", ALWAYS_LOCK]);
  await pickDelay(f, 1, PIN);
  f = login(t, logout(f));
  assert.deepEqual(settings(f), ["You have a PIN", "3 days", ALWAYS_LOCK]);

  const early = login(t);
  await pickDelay(early, 1);
  assert.deepEqual(settings(login(t, logout(early))), ["No PIN set", "7 days", LOCK_AFTER]);
});

test("setting a PIN: the question first; No and closing it set nothing, Yes opens the keypad", async (t) => {
  const f = login(t);
  Settings.show(f.player);
  await press(f, u().setPin);
  assert.equal(f.player.getInterfaceId(), SETTINGS);
  assert.deepEqual([text(f, u().question), text(f, u().yes), text(f, u().no)], [
    "Do you really wish to set a PIN on your bank account?",
    "Yes, I really want a Bank PIN. I will never forget it!",
    "No, I might forget it!",
  ]);
  await press(f, u().no);
  assert.deepEqual([f.player.getInterfaceId(), text(f, u().status), Common.pendingPin(f.player)], [SETTINGS, "No PIN set", false]);
  await press(f, u().yes);
  assert.equal(f.player.getInterfaceId(), SETTINGS, "answered already");
  await press(f, u().setPin);
  f.player.getPacketSender().sendInterfaceRemoval();
  Settings.show(f.player);
  await press(f, u().yes);
  assert.equal(f.player.getInterfaceId(), SETTINGS, "closing it drops the question");
  await press(f, u().setPin);
  await press(f, u().yes);
  assert.equal(f.player.getInterfaceId(), KEYPAD, "in the same tick");
});

test("the bank asks about a first PIN still coming once a login: Yes opens it in the same tick", async (t) => {
  now += (3 * 60 + 14) * 60_000;
  let f = login(t, OLD_SAVES.firstPinComing);
  openBank(f);
  assert.equal(f.player.getInterfaceId(), SETTINGS);
  assert.deepEqual([text(f, u().question), text(f, u().yes), text(f, u().no)], [
    "A PIN will be set in 6 days, 20 hours, 46 minutes.",
    "Yes, I asked for this. I want this PIN.",
    "No, I didn't ask for this. Cancel it.",
  ]);
  // Closed without an answer: nothing changes, and it is asked again.
  f.player.getPacketSender().sendInterfaceRemoval();
  assert.equal(Common.get(f.player, "pendingAt"), PENDING_AT);
  openBank(f);
  assert.equal(f.player.getInterfaceId(), SETTINGS);
  const { tick } = f;
  assert.equal(sounds(f), 0);
  await press(f, u().yes);
  assert.equal(sounds(f), 1, "live's sound with the answer");
  assert.deepEqual([f.player.getInterfaceId(), f.tick, said(f, "Your PIN is still pending.")], [BANK, tick, 1]);
  assert.equal(Common.get(f.player, "pendingAt"), PENDING_AT);
  f.player.getPacketSender().sendInterfaceRemoval();
  openBank(f);
  assert.equal(f.player.getInterfaceId(), BANK, "not again this session");
  f.player.getPacketSender().sendInterfaceRemoval();
  openExchange(f);
  assert.equal(f.player.getInterfaceId(), EXCHANGE, "nor at the Grand Exchange");
  f = login(t, logout(f));
  openBank(f);
  assert.equal(f.player.getInterfaceId(), SETTINGS, "again after a relog");
});

test("No cancels the PIN: the bank stays closed that time and opens without a question after", async (t) => {
  let f = login(t, OLD_SAVES.firstPinComing);
  openBank(f);
  await press(f, u().no);
  assert.deepEqual([f.player.getInterfaceId(), text(f, u().status)], [SETTINGS, "No PIN set"]);
  assert.equal(sounds(f), 0);
  assert.equal(said(f, "The pending change to your PIN has been cancelled."), 1);
  f = login(t, logout(f));
  assert.equal(Common.pendingPin(f.player), false);
  openBank(f);
  assert.equal(f.player.getInterfaceId(), BANK);
});

test("a PIN set this session is not asked about until the next login", async (t) => {
  let f = login(t);
  await setFirstPin(f);
  openBank(f);
  assert.equal(f.player.getInterfaceId(), BANK, "recorded: rsprox 241/900121 t2687-2694");
  f.player.getPacketSender().sendInterfaceRemoval();
  f = login(t, logout(f));
  openBank(f);
  assert.equal(f.player.getInterfaceId(), SETTINGS);
});

test("the Grand Exchange asks the same; other guarded things and deposit boxes don't", async (t) => {
  const f = login(t, OLD_SAVES.firstPinComing);
  let opened = 0;
  const other = { player: f.player, feature: "stash", resume: () => opened++ };
  h.PM.emitCustomEvent("bank-pin:guard", other);
  assert.equal(other.locked, undefined);
  h.PM.emitCustomEvent("bank:open-deposit-box", { player: f.player });
  assert.equal(f.player.getInterfaceId(), DEPOSIT_BOX);
  f.player.getPacketSender().sendInterfaceRemoval();
  openExchange(f);
  assert.equal(f.player.getInterfaceId(), SETTINGS);
  await press(f, u().yes);
  assert.deepEqual([f.player.getInterfaceId(), said(f, "Your PIN is still pending.")], [EXCHANGE, 1]);
  f.player.getPacketSender().sendInterfaceRemoval();
  openBank(f);
  assert.equal(f.player.getInterfaceId(), BANK);
});

for (const reply of ["yes", "no"]) test(`a PIN that takes effect while the question is up stays, and is asked for (${reply})`, async (t) => {
  for (const [open, reached] of [[openBank, BANK], [openExchange, EXCHANGE]]) {
    now = PENDING_AT - 60_000;
    const f = login(t, OLD_SAVES.firstPinComing);
    open(f);
    now = PENDING_AT;
    await press(f, u()[reply]);
    assert.equal(Common.hasPin(f.player), true);
    assert.equal(said(f, "Your PIN is still pending."), 0);
    assert.notEqual(f.player.getInterfaceId(), reached);
    if (reply === "no") continue;
    enter(f, PIN);
    h.tick(f);
    assert.equal(f.player.getInterfaceId(), reached);
  }
});

// Odovacar's 100 coins (Tarn's Lair): taken as the bank or the box opens, not when a PIN's keypad or question comes first.
const COINS = 995, COLLECTION_BOX = 402, FEE_LINE = "You pay 100 coins to use the travelling bank.";
const coins = (f) => f.player.getInventory().getAmount(COINS);
function byOdovacar(t, save) {
  const f = login(t, save);
  f.odovacar = h.spawn(f, 8133, [HOME[0] + 1, HOME[1], 0]);
  f.player.getInventory().add(new h.core.Item(COINS, 150), false);
  return f;
}
const { bankOp, collectOp } = require("../plugins/npcs/Odovacar.plugin")._test;
const talk = (target) => (f) => h.PM.emitCustomEvent("npc-dialogue:action",
  { player: f.player, npc: f.odovacar, definition: h.core.NpcDefinition.forId(8133), action: "open_interface", target, handled: false });
const WAYS = {
  "Bank": [(f) => bankOp({ player: f.player, npc: f.odovacar }), BANK],
  "Collect": [(f) => collectOp({ player: f.player, npc: f.odovacar }), COLLECTION_BOX],
  "the talk's bank step": [talk("Bank"), BANK],
  "the talk's collect step": [talk("Grand Exchange collection box"), COLLECTION_BOX],
};
for (const [way, [ask, opened]] of Object.entries(WAYS)) test(`Odovacar is paid once, as it opens: ${way}`, async (t) => {
  const paid = (f, times) => assert.deepEqual([coins(f), said(f, FEE_LINE)], [150 - 100 * times, times]);
  let f = byOdovacar(t, OLD_SAVES.noPin);
  ask(f);
  assert.equal(f.player.getInterfaceId(), opened);
  paid(f, 1);

  // A first PIN coming: closed, then No, then Yes.
  f = byOdovacar(t, OLD_SAVES.firstPinComing);
  ask(f);
  assert.equal(f.player.getInterfaceId(), SETTINGS);
  f.player.getPacketSender().sendInterfaceRemoval();
  paid(f, 0);
  h.tick(f); h.tick(f); h.tick(f);
  ask(f);
  await press(f, u().yes);
  assert.equal(f.player.getInterfaceId(), opened);
  paid(f, 1);
  f = byOdovacar(t, OLD_SAVES.firstPinComing);
  ask(f);
  await press(f, u().no);
  paid(f, 0);

  // The keypad: a wrong PIN, then the right one.
  f = byOdovacar(t, OLD_SAVES.pin);
  ask(f);
  enter(f, 2468);
  paid(f, 0);
  h.tick(f); h.tick(f); h.tick(f);
  ask(f);
  enter(f, PIN);
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), opened);
  paid(f, 1);

  // Closed, then another bank far from him: that one is free.
  f = byOdovacar(t, OLD_SAVES.pin);
  ask(f);
  f.player.getPacketSender().sendInterfaceRemoval();
  Common.unlock(f.player);
  f.player.setLocation(new h.core.Location(3165, 3490, 0));
  openBank(f);
  assert.equal(f.player.getInterfaceId(), BANK);
  paid(f, 0);

  // The coins gone by the time the PIN is entered.
  f = byOdovacar(t, OLD_SAVES.pin);
  ask(f);
  f.player.getInventory().delete(COINS, 100);
  enter(f, PIN);
  h.tick(f);
  assert.notEqual(f.player.getInterfaceId(), opened);
  assert.deepEqual([coins(f), said(f, FEE_LINE)], [50, 0]);
});
