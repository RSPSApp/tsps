// From server after yarn build: node --test tests/bonds-queue.test.cjs
// Real plugins, cache and ClientConnection; every click is the client's own bytes.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

const TRADEABLE = 13190, UNTRADEABLE = 13192, COINS = 995, LOBSTER = 379;
const MAIN = 861, POUCH = 863, CONVERT = 862, KEYPAD = 213, BUSY = 12393, PIN = 1739;
const DAY = 24 * 60 * 60 * 1000, FULL = 0x7fffffff;
let Common;
before(async () => {
  await h.setup([[3222, 3218]]);
  Common = require("../plugins/interface/bankpin/Common.BankPin");
});
after(() => h.teardown());

const u8 = (v) => (v & 255).toString(16).padStart(2, "0"), be = (v) => u8(v >> 8) + u8(v), int = (v) => (v >>> 0).toString(16).padStart(8, "0");
const le = (v) => u8(v) + u8(v >> 8), leAdd = (v) => u8(v + 128) + u8(v >> 8), beAdd = (v) => u8(v >> 8) + u8(v + 128);
const OPS = { 1: 23, 2: 25, 3: 31, 4: 63, 10: 84 };
const button = (group, child, slot = 0xffff, item = 0xffff, op = 1) => u8(OPS[op]) + int((group << 16) | child) + be(slot) + be(item);
const option = (slot, item, name) => button(149, 0, slot, item, { Redeem: 2, Convert: 3, Deposit: 4 }[name]);
const drag = (from, to) => `f2${be(from)}${be(to)}`;
const amount = (n) => `c0${int(n)}`;
const choose = (n) => `3e${u8(n >> 8)}${u8(n + 128)}${int((219 << 16) | 1)}`;
const walk = (x, y) => `10${beAdd(y)}00${beAdd(x)}${leAdd(0)}`, object = (id, x, y) => `60${leAdd(x)}${le(y)}00${beAdd(id)}`;
const CLOSE = "37", ALL_SETTINGS = button(116, 32), KEPT_ON_DEATH = button(387, 5), EQUIPMENT_STATS = button(387, 1);
const ACCOUNT = button(109, 37), SETTINGS = button(116, 33), VIEW = button(MAIN, 8), BACK = button(POUCH, 2);
const IN = button(POUCH, 12), OUT = button(POUCH, 11), X = button(POUCH, 19), CONVERT_BUTTON = button(POUCH, 23);

/** Queues the clicks for one turn, then plays it. */
async function click(f, ...hex) {
  for (const one of hex) await f.connection.dispatch(decodeClientPackets(Buffer.from(one, "hex")));
  h.tick(f);
}

function actor(t, { pack = [], pouch = [0, 0], pin = false } = {}) {
  const f = h.actor(t, { at: [3222, 3218, 0], done: [] });
  f.sender = f.player.getPacketSender();
  f.pack = f.player.getInventory();
  pack.forEach((item, slot) => { if (item) f.pack.setItem(slot, new h.core.Item(...[].concat(item))); });
  f.player.setAttribute("bonds:pouch-tradeable", pouch[0]);
  f.player.setAttribute("bonds:pouch-untradeable", pouch[1]);
  if (pin) Common.set(f.player, "hash", Common.hash(f.player, String(PIN)));
  h.tick(f); // placed: the worn items tab drops the clicks of the first tick
  return f;
}
const ids = (f, length = 4) => f.pack.getItems().slice(0, length).map((item) => item.getId());
const days = (f) => Math.max(0, Math.round(((f.player.getAttribute("bond-membership-expiry") ?? 0) - Date.now()) / DAY));
/** What must not get lost: [tradeable, untradeable] in the pack, the same in the pouch, membership days, coins in pack and bank. */
const wealth = (f) => [
  f.pack.getAmount(TRADEABLE), f.pack.getAmount(UNTRADEABLE),
  f.player.getAttribute("bonds:pouch-tradeable"), f.player.getAttribute("bonds:pouch-untradeable"),
  days(f), f.pack.getAmount(COINS) + f.player.getBank(0).getAmount(COINS),
];
const said = (f) => f.messages.map(({ text }) => text);
const fee = () => Math.floor(h.core.ItemDefinition.forId(TRADEABLE).getGrandExchangeValue() / 10);
const give = (giver, target, slot) => h.PM.emitItemOnPlayer({ player: giver.player, target: target.player, targetIndex: target.player.getIndex(),
  interfaceId: 3214, item: giver.pack.getItems()[slot], itemId: giver.pack.getItems()[slot].getId(), slot, handled: false });

test("Deposit, Redeem and a gift take the bond that was clicked, not the first one", async (t) => {
  const f = actor(t, { pack: [TRADEABLE, TRADEABLE, TRADEABLE, UNTRADEABLE] }), friend = actor(t);
  await click(f, option(1, TRADEABLE, "Deposit"));
  assert.deepEqual(ids(f), [TRADEABLE, -1, TRADEABLE, UNTRADEABLE]);
  give(f, friend, 2);
  assert.deepEqual(ids(f), [TRADEABLE, -1, -1, UNTRADEABLE]);
  assert.equal(friend.pack.getAmount(UNTRADEABLE), 1);
  await click(f, option(0, TRADEABLE, "Redeem"));
  await click(f, choose(1));
  assert.deepEqual(ids(f), [-1, -1, -1, UNTRADEABLE]);
  assert.deepEqual(wealth(f), [0, 1, 1, 0, 14, 0]);
});

test("Convert on the bond opens the pouch with the count dialog, and the answer converts that bond", async (t) => {
  // rsprox 3054 (revision 231, a normal world) t65-73. Which bond goes first is ours: it held one.
  const f = actor(t, { pack: [UNTRADEABLE, UNTRADEABLE, [COINS, 2 * fee()]] });
  await click(f, option(1, UNTRADEABLE, "Convert"));
  assert.ok(f.player.getInterfaceId() === POUCH && f.sender.getOpenSubInterfaces().some(({ groupId }) => groupId === CONVERT));
  assert.deepEqual([wealth(f), f.sender.getVarbit(15340)], [[0, 2, 0, 0, 0, 2 * fee()], 1]);
  await click(f, drag(1, 6));
  await click(f, amount(1));
  assert.deepEqual([ids(f, 7), wealth(f)], [[UNTRADEABLE, -1, COINS, -1, -1, -1, TRADEABLE], [1, 1, 0, 0, 0, fee()]]);
  assert.ok(said(f).includes("One Old School Bond has been converted. It can now be traded to another player."));
  assert.equal(f.player.getInterfaceId(), POUCH);
  assert.ok(!f.sender.getOpenSubInterfaces().some(({ groupId }) => groupId === CONVERT));
});

test("several bonds converted at once are answered with live's line", async (t) => {
  // rsprox.com c3e724855b63454b9477ec92b5ecc275 (revision 241, a normal world) t115-127: four bonds, one answer, the pouch stays.
  const f = actor(t, { pack: [[COINS, 4 * fee()], UNTRADEABLE, UNTRADEABLE, UNTRADEABLE, UNTRADEABLE] });
  await click(f, ACCOUNT);
  await click(f, VIEW);
  await click(f, CONVERT_BUTTON);
  const earlier = said(f).length;
  await click(f, amount(4));
  assert.deepEqual(said(f).slice(earlier), ["4 Old School Bonds have been converted. They can now be traded to other players."]);
  assert.deepEqual(wealth(f), [4, 0, 0, 0, 0, 0]);
  assert.equal(f.player.getInterfaceId(), POUCH);
});

test("a bond dragged while its question is open is still the one redeemed", async (t) => {
  const f = actor(t, { pack: [TRADEABLE, UNTRADEABLE] });
  await click(f, option(0, TRADEABLE, "Redeem"));
  await click(f, drag(0, 5));
  await click(f, choose(1), choose(1));
  assert.deepEqual(wealth(f), [0, 1, 0, 0, 14, 0]);
});

test("a redemption whose clicked bond went into the pouch takes another one, and only as many as asked", async (t) => {
  const f = actor(t, { pack: [TRADEABLE, UNTRADEABLE] });
  await click(f, option(0, TRADEABLE, "Redeem"));
  const clicked = f.pack.getItems()[0];
  f.pack.deleteAtSlot(0, 1);
  f.player.setAttribute("bonds:pouch-tradeable", 1);
  assert.equal(f.pack.getItems()[0] === clicked && clicked.getId() === TRADEABLE, false);
  await click(f, choose(2));
  assert.deepEqual(wealth(f), [0, 0, 0, 0, 29, 0]);
});

for (const [name, open] of Object.entries({ "All Settings": ALL_SETTINGS, "Items Kept on Death": KEPT_ON_DEATH })) {
  test(`a bond is redeemed over ${name}`, async (t) => {
    const f = actor(t, { pack: [TRADEABLE] });
    await click(f, open);
    assert.ok(f.player.getInterfaceId() > 0);
    await click(f, option(0, TRADEABLE, "Redeem"));
    await click(f, choose(1));
    assert.deepEqual(wealth(f), [0, 0, 0, 0, 14, 0]);
  });
}

test("Open Bond Pouch goes back to the window looked at last, and is busy while it is open", async (t) => {
  // rsprox.com 6298958ffe9e4a2f8feb9f0efce9b73f (revision 242, a normal world) t6-59.
  const f = actor(t);
  await click(f, SETTINGS);
  assert.deepEqual([f.player.getInterfaceId(), f.sender.getVarbit(BUSY), f.sender.getVarbit(15340)], [MAIN, 1, 0]);
  await click(f, VIEW);
  assert.deepEqual([f.player.getInterfaceId(), f.sender.getVarbit(BUSY), f.sender.getVarbit(15340)], [POUCH, 1, 1]);
  await click(f, CLOSE);
  assert.deepEqual([f.player.getInterfaceId(), f.sender.getVarbit(BUSY)], [-1, 0]);
  await click(f, SETTINGS);
  assert.equal(f.player.getInterfaceId(), POUCH);
  await click(f, BACK);
  assert.deepEqual([f.player.getInterfaceId(), f.sender.getVarbit(BUSY), f.sender.getVarbit(15340)], [MAIN, 1, 0]);
  await click(f, CLOSE);
  await click(f, ACCOUNT);
  assert.equal(f.player.getInterfaceId(), MAIN);
});

/** Ice plateau teleport: a tablet that asks before it goes to the Wilderness. */
const TABLET = 24963;
const WINDOWS = { [MAIN]: [ACCOUNT], [POUCH]: [ACCOUNT, VIEW] };
const busy = (f) => [f.sender.getVarbit(BUSY), f.sender.isBusyModal()];
/** A standard spell's button: op 1 casts it, op 10 configures it. */
const spell = (name, op) => {
  const { widgetId } = h.core.CacheDefinitions.getSpellByName(name);
  return button(widgetId >>> 16, widgetId & 0xffff, 0xffff, 0xffff, op);
};
function magic(f) {
  f.player.getSkillManager().setMaxLevel(h.core.Skill.MAGIC, 99).setCurrentLevel(h.core.Skill.MAGIC, 99, false);
  f.pack.adds(h.core.ItemIdentifiers.LAW_RUNE, 9);
  f.pack.adds(h.core.ItemIdentifiers.AIR_RUNE, 99);
  f.pack.adds(h.core.ItemIdentifiers.FIRE_RUNE, 99);
}
async function stopCalledOff(t) {
  const exit = t.mock.method(process, "exit", () => {}), log = t.mock.method(console, "error", () => {}), reasons = [];
  await require("../dist/Server").Server.gracefulShutdown("test", "exit", {
    afterPersist() { throw new Error("called off"); }, onCancelled: (reason) => reasons.push(reason) });
  log.mock.restore();
  assert.deepEqual([reasons, exit.mock.callCount()], [["called off"], 0]);
  exit.mock.restore();
}
/** The player logs out, and what was saved logs in. */
function relogin(t, f) {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  const codec = new JsonPlayerPersistence();
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  const text = JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec)), next = actor(t);
  codec.hydratePlayerSave(JSON.parse(text, codec.reviver.bind(codec))).applyToPlayer(next.player);
  h.PM.emitPlayerLogin({ player: next.player, username: next.player.getUsername() });
  h.ticks(next, 2);
  return next;
}
const WAYS_OUT = {
  Escape: (f) => click(f, CLOSE),
  "a walk": (f) => click(f, walk(3225, 3218)),
  "All Settings": (f) => click(f, ALL_SETTINGS),
  "a teleport": (f) => {
    const { TeleportHandler, TeleportType, Location } = h.core;
    TeleportHandler.teleport(f.player, new Location(3213, 3424, 0), TeleportType.NORMAL, false);
    h.ticks(f, 12);
    assert.ok(f.player.getLocation().getY() > 3400);
  },
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); h.ticks(f, 12); },
  "logout and login": (f, t) => relogin(t, f),
  "a stop called off, then Escape": async (f, t) => {
    await stopCalledOff(t);
    h.tick(f);
    assert.equal(f.sender.getVarbit(BUSY), f.player.getInterfaceId() > 0 ? 1 : 0);
    await click(f, CLOSE);
  },
};
for (const [id, presses] of Object.entries(WINDOWS)) {
  for (const [name, leave] of Object.entries(WAYS_OUT)) {
    test(`busy ends with window ${id} after ${name}`, async (t) => {
      const f = actor(t);
      for (const press of presses) await click(f, press);
      assert.deepEqual([f.player.getInterfaceId(), ...busy(f)], [Number(id), 1, false]);
      const after = (await leave(f, t)) ?? f;
      assert.notEqual(after.player.getInterfaceId(), Number(id));
      assert.deepEqual(busy(after), [0, false]);
    });
  }

  test(`a player chops on behind window ${id}`, async (t) => {
    t.mock.method(Math, "random", () => 0.3);
    const f = actor(t, { pack: [h.core.ItemIdentifiers.RUNE_AXE] }), { Skill } = h.core;
    f.player.getSkillManager().setMaxLevel(Skill.WOODCUTTING, 99).setCurrentLevel(Skill.WOODCUTTING, 99, false);
    const tree = new h.core.GameObject(h.core.CacheDefinitions.getLocId("oaktree"), new h.core.Location(3223, 3218, 0), 10, 0, null);
    h.core.ObjectManager.register(tree, true);
    t.after(() => h.core.ObjectManager.deregister(tree, true));
    await click(f, object(tree.getId(), 3223, 3218));
    const xp = () => f.player.getSkillManager().getExperience(Skill.WOODCUTTING), before = xp();
    for (const press of presses) await click(f, press);
    for (let i = 0; i < 20 && xp() === before; i++) h.tick(f);
    assert.ok(xp() > before, "a log came");
    assert.deepEqual([f.player.getInterfaceId(), ...busy(f)], [Number(id), 1, false]);
  });

  test(`with window ${id} open a spell's Configure is answered, and a teleport item is refused and kept`, async (t) => {
    const emit = h.PM.emitCustomEvent.bind(h.PM);
    t.mock.method(h.PM, "emitCustomEvent", (name, event) => (name === "diary:is-complete" ? void (event.complete = true) : emit(name, event)));
    const f = actor(t, { pack: [TABLET] }), toExchange = h.core.CacheDefinitions.getVarbitId("varrock_ge_teleport");
    for (const press of presses) await click(f, press);
    // No teleport starts under a main window: the tablet asks once the window is gone.
    await click(f, button(149, 0, 0, TABLET, 2));
    assert.equal(said(f).at(-1), "You cannot do that right now.");
    assert.deepEqual([h.MultiChatboxPrompt.getPending(f.player) ?? null, ids(f)[0]], [null, TABLET]);

    await click(f, spell("Varrock Teleport", 10));
    h.ticks(f, 2);
    assert.equal(h.MultiChatboxPrompt.getPending(f.player)?.title, "Spellbook/portal default: Varrock");
    assert.equal(f.player.getInterfaceId(), Number(id));
    await click(f, choose(1));
    assert.equal(f.sender.getVarbit(toExchange), 1);
    assert.equal(f.player.getInterfaceId(), -1, "an answer closes the window");
    assert.deepEqual(busy(f), [0, false]);

    await click(f, button(149, 0, 0, TABLET, 2));
    assert.equal(h.MultiChatboxPrompt.getPending(f.player)?.title, "Teleport into the DEEP wilderness?");
    await click(f, choose(1));
    h.ticks(f, 3);
    assert.equal(f.pack.getAmount(TABLET), 0);
  });
}

test("a bond window opened while a teleport is under way leaves no busy behind", async (t) => {
  const f = actor(t);
  magic(f);
  await click(f, spell("Varrock Teleport", 1));
  await click(f, ACCOUNT);
  h.ticks(f, 12);
  await click(f, CLOSE);
  assert.ok(f.player.getLocation().getY() > 3400);
  assert.deepEqual(busy(f), [0, false]);
});

test("busy that something else took, or had, outlives the bond window", async (t) => {
  const taken = actor(t);
  await click(taken, ACCOUNT);
  taken.sender.sendVarbit(BUSY, 1);
  await click(taken, CLOSE);
  assert.equal(taken.sender.getVarbit(BUSY), 1);
  const had = actor(t);
  had.sender.sendVarbit(BUSY, 1);
  const writes = had.sender.getBusyWrites();
  await click(had, ACCOUNT);
  await click(had, CLOSE);
  assert.deepEqual([had.sender.getVarbit(BUSY), had.sender.getBusyWrites()], [1, writes]);
});

test("the upper half of the pouch panel opens the pouch too", async (t) => {
  // bond_pouch_top: rsprox.com fdbd1556e91044a0bea7861b9ac28088 t76, 3c192eb5ee4a467e9e35094cca7be01e t33.
  const f = actor(t, { pouch: [1, 0] });
  await click(f, ACCOUNT);
  await click(f, button(MAIN, 4));
  assert.equal(f.player.getInterfaceId(), POUCH);
});

test("Open Bond Pouch is refused with live's line over the Grand Exchange, which stays", async (t) => {
  // rsprox.com 462c4b27737d454a9931ec754ad71435 (revision 243, a normal world) t33-38.
  for (const press of [ACCOUNT, SETTINGS]) {
    const f = actor(t, { pin: true });
    f.sender.sendInterface(465);
    await click(f, press);
    assert.equal(f.player.getInterfaceId(), 465);
    assert.equal(said(f).filter((text) => text === "Please finish what you are doing first.").length, 1);
    await click(f, CLOSE);
    await click(f, press);
    assert.equal(f.player.getInterfaceId(), KEYPAD);
    await click(f, amount(PIN));
    h.ticks(f, 2);
    assert.equal(f.player.getInterfaceId(), MAIN);
  }
});

test("both Open Bond Pouch buttons ask for the PIN, once", async (t) => {
  // The Account tab: rsprox 2246 (revision 228, a normal world) t489. The Settings tab: rsprox 1375.
  for (const press of [ACCOUNT, SETTINGS]) {
    const f = actor(t, { pin: true });
    await click(f, press);
    assert.equal(f.player.getInterfaceId(), KEYPAD);
    await click(f, CLOSE);
    await click(f, press);
    assert.equal(f.player.getInterfaceId(), KEYPAD);
    await click(f, amount(PIN));
    h.ticks(f, 2);
    assert.equal(f.player.getInterfaceId(), MAIN);
    await click(f, CLOSE);
    await click(f, press);
    assert.equal(f.player.getInterfaceId(), MAIN);
  }
});

test("a second press of Open Bond Pouch is refused over the keypad, which still takes the PIN", async (t) => {
  // rsprox 1375 (revision 223, a normal world) t679-684.
  const f = actor(t, { pin: true });
  await click(f, SETTINGS, SETTINGS);
  assert.equal(f.player.getInterfaceId(), KEYPAD);
  assert.equal(said(f).filter((text) => text === "Please finish what you are doing first.").length, 1);
  await click(f, amount(PIN));
  h.ticks(f, 2);
  assert.equal(f.player.getInterfaceId(), MAIN);
});

test("Open Bond Pouch is refused over an NPC's line, which stays", async (t) => {
  // rsprox.com 9bf40cfad3da4f30ad507d01e4f0ab4e (revision 242, a normal world) t8-23, a Grand Exchange Clerk's line.
  const { DialogueChainBuilder, NpcDialogue, EndDialogue, NpcIdentifiers } = h.core;
  const f = actor(t), chain = new DialogueChainBuilder();
  chain.add(new NpcDialogue(0, NpcIdentifiers.GRAND_EXCHANGE_CLERK, "Welcome to the Grand Exchange."), new EndDialogue(1));
  f.player.getDialogueManager().startDialogues(chain);
  await click(f, SETTINGS);
  assert.ok(f.sender.isChatboxInterface(231));
  assert.equal(f.player.getInterfaceId(), -1);
  assert.ok(said(f).includes("Please finish what you are doing first."));
  await click(f, `3e${u8(0xffff >> 8)}${u8(0xffff + 128)}${int((231 << 16) | 5)}`);
  await click(f, SETTINGS);
  assert.equal(f.player.getInterfaceId(), MAIN);
});

test("taking a bond out of an empty pouch answers with live's line", async (t) => {
  // rsprox.com 7d43e690ce02486f82458849f7787ba0 (a normal world) t56-57.
  const f = actor(t, { pouch: [1, 0] });
  await click(f, ACCOUNT, VIEW, OUT);
  assert.ok(!said(f).some((text) => text.startsWith("There are no")));
  await click(f, OUT);
  assert.equal(said(f).at(-1), "There are no tradeable bonds in your bond pouch.");
  assert.deepEqual(wealth(f), [1, 0, 0, 0, 0, 0]);
});

test("All Settings, Items Kept on Death and Equipment Stats give way to Open Bond Pouch", async (t) => {
  for (const open of [ALL_SETTINGS, KEPT_ON_DEATH, EQUIPMENT_STATS]) {
    const f = actor(t);
    await click(f, open);
    assert.ok(f.player.getInterfaceId() > 0);
    await click(f, ACCOUNT);
    assert.equal(f.player.getInterfaceId(), MAIN);
  }
});

const CHANGES = {
  "nothing else": () => {},
  "a friend's gift": (f, t) => give(actor(t, { pack: [TRADEABLE] }), f, 0),
  "a drag": (f) => click(f, drag(0, 9)),
  "coins gained": (f) => f.pack.adds(COINS, 5),
  "busy sent": (f) => f.sender.sendVarbit(BUSY, 0).sendVarbit(BUSY, 1),
  "a movement hold": (f) => f.player.getMovementQueue().setBlockMovement(true).setBlockMovement(false),
};
for (const [name, change] of Object.entries(CHANGES)) {
  test(`amounts asked in the pouch are answered after ${name}`, async (t) => {
    const f = actor(t, { pack: [UNTRADEABLE, UNTRADEABLE, UNTRADEABLE, [COINS, 3 * fee()]], pouch: [0, 2] });
    await click(f, ACCOUNT);
    await click(f, VIEW);
    await click(f, X);
    const extra = name === "a friend's gift" ? 1 : 0, coins = name === "coins gained" ? 5 : 0;
    await click(f, button(POUCH, 15));
    await change(f, t);
    await click(f, amount(1));
    assert.deepEqual(wealth(f).slice(0, 4), [0, 2 + extra, 0, 3], "one into the pouch");
    await click(f, CONVERT_BUTTON);
    assert.ok(f.sender.getOpenSubInterfaces().some(({ groupId }) => groupId === CONVERT));
    if (name !== "a friend's gift") await change(f, t);
    await click(f, amount(2), amount(2));
    assert.deepEqual(wealth(f), [2, extra, 0, 3, 0, 3 * fee() + coins * 2 - 2 * fee()], "two converted, paid once");
  });
}

test("an answer typed for Move-X does not pay for conversions", async (t) => {
  const f = actor(t, { pack: [UNTRADEABLE, UNTRADEABLE, [COINS, 2 * fee()]] });
  await click(f, ACCOUNT);
  await click(f, VIEW);
  await click(f, X);
  await click(f, button(POUCH, 15));
  const before = wealth(f), aborted = t.mock.method(f.player.getSession(), "sendClientPacket");
  // Convert and the answer to the older prompt come in the same turn.
  await click(f, CONVERT_BUTTON, amount(2));
  assert.deepEqual(wealth(f), before);
  assert.ok(f.player.getEnteredAmountAction(), "the count dialog still waits");
  assert.ok(aborted.mock.callCount() > 0);
  await click(f, amount(1));
  assert.deepEqual(wealth(f), [1, 1, 0, 0, 0, fee()]);
});

test("a PIN typed again once the Convert dialog is up does not pay for conversions", async (t) => {
  for (const [press, ...then] of [[option(0, UNTRADEABLE, "Convert")], [ACCOUNT, VIEW, CONVERT_BUTTON]]) {
    const f = actor(t, { pack: [UNTRADEABLE, UNTRADEABLE, UNTRADEABLE, [COINS, 3 * fee()]], pin: true });
    await click(f, press);
    await click(f, amount(PIN));
    h.ticks(f, 2);
    for (const one of then) await click(f, one);
    await click(f, amount(PIN));
    assert.deepEqual(wealth(f), [0, 3, 0, 0, 0, 3 * fee()]);
    await click(f, amount(1)); // The dialog is still there, and takes its own answer.
    assert.deepEqual(wealth(f), [1, 2, 0, 0, 0, 2 * fee()]);
  }
});

const NONE_LEFT = "You don't have any untradeable bonds in your inventory to convert.";
const asksHowMany = (f) => f.sender.getOpenSubInterfaces().some(({ groupId }) => groupId === CONVERT);

test("Convert in the pouch with no untradeable bond in the inventory answers with live's line and asks nothing", async (t) => {
  const f = actor(t, { pack: [TRADEABLE, [COINS, fee()]], pouch: [0, 1] });
  await click(f, ACCOUNT);
  await click(f, VIEW);
  const earlier = said(f).length;
  await click(f, CONVERT_BUTTON);
  assert.deepEqual(said(f).slice(earlier), [NONE_LEFT]);
  assert.deepEqual([f.player.getInterfaceId(), asksHowMany(f)], [POUCH, false]);
  await click(f, amount(1));
  assert.deepEqual(wealth(f), [1, 0, 0, 1, 0, fee()]);
});

test("Convert pressed again in the turn that converts the last bond asks nothing", async (t) => {
  const f = actor(t, { pack: [UNTRADEABLE, [COINS, 2 * fee()]] });
  await click(f, ACCOUNT);
  await click(f, VIEW);
  await click(f, CONVERT_BUTTON);
  await click(f, amount(1), CONVERT_BUTTON);
  assert.deepEqual(said(f).slice(-2), ["One Old School Bond has been converted. It can now be traded to another player.", NONE_LEFT]);
  assert.deepEqual([f.player.getInterfaceId(), asksHowMany(f)], [POUCH, false]);
  assert.deepEqual(wealth(f), [1, 0, 0, 0, 0, fee()]);
});

test("a Convert click that comes after the pouch was closed opens nothing", async (t) => {
  const f = actor(t, { pack: [UNTRADEABLE, [COINS, fee()]] });
  await click(f, ACCOUNT, VIEW);
  await click(f, CLOSE, CONVERT_BUTTON);
  await click(f, amount(1));
  assert.equal(f.player.getInterfaceId(), -1);
  assert.deepEqual(wealth(f), [0, 1, 0, 0, 0, fee()]);
});

test("an answer to another feature's prompt is left alone", async (t) => {
  const f = actor(t);
  let answered = 0;
  f.player.setEnteredAmountAction({ execute: (n) => { answered = n; } });
  await click(f, amount(7));
  assert.equal(answered, 7);
});

for (const late of [0, 1, 3]) {
  test(`behind a PIN typed ${late} ticks after the keypad, every bond action goes on`, async (t) => {
    const start = async (pack, press) => {
      const f = actor(t, { pack, pin: true });
      await click(f, press);
      assert.equal(f.player.getInterfaceId(), KEYPAD);
      h.ticks(f, late);
      await click(f, drag(0, 7));
      await click(f, amount(PIN));
      h.ticks(f, 2);
      return f;
    };
    for (const press of [ACCOUNT, SETTINGS]) assert.equal((await start([TRADEABLE], press)).player.getInterfaceId(), MAIN);

    const redeemed = await start([TRADEABLE, TRADEABLE], option(0, TRADEABLE, "Redeem"));
    await click(redeemed, choose(1));
    assert.deepEqual(wealth(redeemed), [1, 0, 0, 0, 14, 0]);

    const converted = await start([UNTRADEABLE, UNTRADEABLE, [COINS, 2 * fee()]], option(0, UNTRADEABLE, "Convert"));
    assert.equal(converted.player.getInterfaceId(), POUCH);
    assert.deepEqual(wealth(converted), [0, 2, 0, 0, 0, 2 * fee()]);
    await click(converted, amount(1));
    assert.deepEqual(wealth(converted), [1, 1, 0, 0, 0, fee()]);

    const pouch = await start([UNTRADEABLE, UNTRADEABLE, [COINS, 2 * fee()]], ACCOUNT);
    await click(pouch, VIEW);
    await click(pouch, CONVERT_BUTTON);
    assert.equal(pouch.player.getInterfaceId(), POUCH);
    assert.deepEqual(wealth(pouch), [0, 2, 0, 0, 0, 2 * fee()]);
    await click(pouch, amount(2));
    assert.deepEqual(wealth(pouch), [2, 0, 0, 0, 0, 0]);
  });
}

test("two clicks in one turn move, redeem, convert and give one bond each", async (t) => {
  const f = actor(t, { pack: [UNTRADEABLE, UNTRADEABLE, [COINS, 2 * fee()]] }), friend = actor(t);
  await click(f, option(0, UNTRADEABLE, "Convert"), option(0, UNTRADEABLE, "Convert"));
  await click(f, amount(1), amount(1));
  assert.deepEqual(wealth(f), [1, 1, 0, 0, 0, fee()]);
  await click(f, option(1, UNTRADEABLE, "Deposit"), option(1, UNTRADEABLE, "Deposit"));
  assert.deepEqual(wealth(f), [1, 0, 0, 1, 0, fee()]);
  await click(f, ACCOUNT, VIEW, OUT.replace(int((POUCH << 16) | 11), int((POUCH << 16) | 14)), OUT.replace(int((POUCH << 16) | 11), int((POUCH << 16) | 14)));
  assert.deepEqual(wealth(f), [1, 1, 0, 0, 0, fee()]);
  give(f, friend, 0);
  assert.deepEqual([wealth(f), friend.pack.getAmount(UNTRADEABLE)], [[0, 1, 0, 0, 0, fee()], 1]);
});

test("a full pack, a full pouch and a stack of coins at the cap lose nothing", async (t) => {
  const lobsters = Array(26).fill(LOBSTER);
  const f = actor(t, { pack: [UNTRADEABLE, [COINS, FULL], ...lobsters], pouch: [40, 60] }), friend = actor(t, { pack: [TRADEABLE] });
  give(friend, f, 0);
  assert.equal(friend.pack.getAmount(TRADEABLE), 1);
  assert.ok(said(friend).some((text) => text.includes("does not have enough inventory space")));
  await click(f, option(0, UNTRADEABLE, "Deposit"));
  await click(f, ACCOUNT, VIEW, OUT);
  assert.deepEqual(wealth(f), [0, 1, 40, 60, 0, FULL]);
  assert.ok(said(f).some((text) => text.includes("bonds pouch is full")) && said(f).some((text) => text.includes("enough inventory space")));
  await click(f, CLOSE);
  await click(f, option(0, UNTRADEABLE, "Convert"));
  await click(f, amount(1));
  assert.deepEqual(wealth(f), [1, 0, 40, 60, 0, FULL - fee()]);
});
