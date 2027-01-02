// Run after `yarn build`: node --test tests/impetuous-impulses-storage.test.cjs
// Elnock's Equipment Storage (docs/impetuous-impulses.md), against rsprox capture 20261111T231757.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NpcDefinition } = require("../dist/game/definition/NpcDefinition");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const Storage = require("../plugins/minigames/impetuousimpulses/Storage.ImpetuousImpulses");

const S = Storage._test;
const MAIN = S.MAIN;
const SIDE = S.SIDE;
const ELNOCK = 5734;
let core;
let I;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  Storage(PM.createApi("ImpetuousImpulsesStorageTest"));
});

function player({ inventory = [], weapon = null } = {}) {
  const p = new Player(null);
  p.getSession = () => ({ sendClientPacket: () => true, write: () => true, getChannel: () => null });
  p.setRegistered(true);
  p.setUsername("elnockstorage");
  for (const [id, amount] of inventory) p.getInventory().add(new core.Item(id, amount), false);
  if (weapon) p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(weapon, 1));
  const sent = { messages: [], subs: [], varbits: [], sounds: [], scripts: [], events: [], prompts: [] };
  const sender = p.getPacketSender();
  const wrap = (name, record) => {
    const original = sender[name].bind(sender);
    sender[name] = (...args) => { record(...args); return original(...args); };
  };
  wrap("mountSubInterface", (uid, id, type) => sent.subs.push([id, type]));
  wrap("sendVarbit", (id, value) => sent.varbits.push([id, value]));
  wrap("sendSound", (id) => sent.sounds.push(id));
  wrap("sendInterfaceScript", (id, args) => sent.scripts.push([id, args]));
  wrap("sendInterfaceFlagsRange", (uid, from, to, flags) => sent.events.push([uid >>> 16, uid & 0xffff, from, to, flags]));
  wrap("sendEnterAmountPrompt", (title) => sent.prompts.push(title));
  p.sendMessage = (message) => sent.messages.push(message);
  return { p, sent };
}

function npcOp(p, option) {
  const definition = NpcDefinition.forId(ELNOCK);
  const clickType = definition.getActions().indexOf(option) + 1;
  assert.ok(clickType > 0, `Elnock has ${option}`);
  return PM.emitNpcInteraction({ player: p, npc: { getId: () => ELNOCK }, npcId: ELNOCK, definition, action: option, clickType, handled: false });
}

function click(p, group, child, action = 1) {
  return PM.emitInterfaceActionClick({ player: p, buttonId: (group << 16) | child, groupId: group, childId: child, action, handled: false });
}

const varbit = (p, id) => p.getPacketSender().getVarbit(id);
const inv = (p, id) => p.getInventory().getAmount(id);

test("login restores the saved storage quantity before Exchange opens", () => {
  for (const [child, mode] of [[11, 2], [8, 0], [9, 1], [10, 3]]) {
    const { p } = player();
    npcOp(p, "Exchange");
    click(p, MAIN, child);
    const { p: loaded, sent } = player();
    PlayerSave.fromPlayer(p).applyToPlayer(loaded);
    const quantities = [];
    loaded.getSession = () => ({
      sendClientPacket(frame) {
        if (frame[0] === 42 && frame.readUInt16BE(1) === S.QUANTITY_VARBIT) quantities.push(frame.readInt32BE(3));
        return true;
      },
      write: () => true,
    });
    PM.emitPlayerLogin({ player: loaded, username: loaded.getUsername(), isNewAccount: false });
    assert.deepEqual(quantities, mode ? [mode] : []);
    assert.equal(varbit(loaded, S.QUANTITY_VARBIT), mode);
    assert.deepEqual(sent.subs, []);
    assert.equal(varbit(loaded, S.BUSY_VARBIT), 0);
    // The tackle box also writes this varbit. Exchange must still restore its own selection.
    loaded.getPacketSender().sendVarbit(S.QUANTITY_VARBIT, (mode + 1) % 4);
    npcOp(loaded, "Exchange");
    assert.equal(varbit(loaded, S.QUANTITY_VARBIT), mode);
  }
});

test("login and Exchange fall back to mode zero for a malformed saved quantity", (t) => {
  const { p } = player();
  p.setAttribute(S.STORAGE_ATTRIBUTE.jars, 7); // Exchange also restores the low bits of varp 2894.
  p.setAttribute(S.QUANTITY_ATTRIBUTE, { toString: null });
  let saved;
  p.saveLast = () => { saved = PlayerSave.fromPlayer(p); };
  p.onLogout();
  assert.deepEqual(saved.attributes[S.QUANTITY_ATTRIBUTE], { toString: null });

  const { p: loaded } = player();
  saved.applyToPlayer(loaded);
  const sender = loaded.getPacketSender();
  const errors = t.mock.method(console, "error");
  sender.sendConfig(2894, 2055); // All, with unrelated low bits set.
  PM.emitPlayerLogin({ player: loaded, username: loaded.getUsername(), isNewAccount: false });
  assert.equal(errors.mock.callCount(), 0);
  assert.equal(sender.getVarp(2894), 7);

  sender.sendConfig(2894, 2055);
  assert.equal(npcOp(loaded, "Exchange"), true);
  assert.equal(errors.mock.callCount(), 0);
  assert.equal(sender.getVarp(2894), 7);
});

test("Exchange opens the storage as captured: script 917, both modals, quantity events, busy", () => {
  const { p, sent } = player();
  assert.equal(npcOp(p, "Exchange"), true);
  assert.deepEqual(sent.scripts[0], [917, [-1, -1]]);
  assert.deepEqual(sent.subs, [[MAIN, 0], [SIDE, 0]]);
  assert.deepEqual(sent.events.map(([group, child, from, to, flags]) => [group, child, from, to, flags]),
    [8, 9, 10, 11].map((child) => [MAIN, child, -1, -1, 1 << 1]));
  assert.equal(varbit(p, S.BUSY_VARBIT), 1);
  assert.equal(p.getInterfaceId(), MAIN);
  S.closed({ player: p, interfaceId: MAIN });
  assert.equal(varbit(p, S.BUSY_VARBIT), 0);
});

test("with nothing stored each Remove and Withdraw-all say so (captured lines)", () => {
  const { p, sent } = player();
  npcOp(p, "Exchange");
  click(p, MAIN, 3);
  click(p, MAIN, 4);
  click(p, MAIN, 5);
  click(p, MAIN, 6);
  assert.deepEqual(sent.messages, [
    "You haven't got any nets stored in here.",
    "You haven't got any repellent stored in here.",
    "You haven't got any impling jars stored in here.",
    "You have no items that can be withdrawn.",
  ]);
});

test("storing the wielded net empties the weapon slot; Remove puts it in the inventory", () => {
  const { p, sent } = player({ weapon: I.INSECT_NET });
  npcOp(p, "Exchange");
  assert.equal(click(p, SIDE, 1), true);
  assert.equal(p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId(), -1);
  assert.equal(varbit(p, S.STORED_VARBIT.net), S.NET_VALUE.BUTTERFLY);
  assert.deepEqual(sent.sounds, [2238]);
  assert.deepEqual(sent.messages, []);

  click(p, MAIN, 3);
  assert.equal(varbit(p, S.STORED_VARBIT.net), S.NET_VALUE.NONE);
  assert.equal(inv(p, I.INSECT_NET), 1);

  click(p, SIDE, 4);
  assert.equal(varbit(p, S.STORED_VARBIT.net), S.NET_VALUE.BUTTERFLY, "Store-all moves it back in");
  assert.equal(inv(p, I.INSECT_NET), 0);
  assert.deepEqual(sent.messages, []);
});

test("a magic net is stored as 2 and taken before a plain one; only one net fits", () => {
  const { p } = player({ inventory: [[I.INSECT_NET, 1], [I.MAGIC_INSECT_NET, 1]] });
  npcOp(p, "Exchange");
  click(p, SIDE, 1);
  assert.equal(varbit(p, S.STORED_VARBIT.net), S.NET_VALUE.MAGIC);
  assert.equal(inv(p, I.MAGIC_INSECT_NET), 0);
  click(p, SIDE, 1);
  assert.equal(inv(p, I.INSECT_NET), 1, "the slot is full");
  click(p, MAIN, 3);
  assert.equal(inv(p, I.MAGIC_INSECT_NET), 1);
  assert.equal(varbit(p, S.STORED_VARBIT.net), S.NET_VALUE.NONE);
});

test("jars follow the selected quantity, count banknotes and stop at 1,000", () => {
  const { p, sent } = player({ inventory: [[I.IMPLING_JAR, 8], [I.IMPLING_JAR_2, 995]] });
  npcOp(p, "Exchange");
  click(p, MAIN, 9);
  assert.equal(varbit(p, S.QUANTITY_VARBIT), 1, "5 selected");
  click(p, SIDE, 3);
  assert.equal(varbit(p, S.STORED_VARBIT.jars), 5);
  assert.equal(inv(p, I.IMPLING_JAR), 3);
  click(p, SIDE, 3, 2);
  assert.equal(varbit(p, S.STORED_VARBIT.jars), 6, "op 2 is Store-1 while 5 is selected");
  click(p, SIDE, 3, 4);
  assert.equal(varbit(p, S.STORED_VARBIT.jars), 1000, "Store-All fills to the cap, notes included");
  assert.equal(inv(p, I.IMPLING_JAR) + inv(p, I.IMPLING_JAR_2), 3);

  click(p, MAIN, 11);
  click(p, MAIN, 5);
  assert.equal(inv(p, I.IMPLING_JAR), 27, "All fills the 27 free slots (the 3 noted jars hold one)");
  assert.equal(varbit(p, S.STORED_VARBIT.jars), 973);
  const left = varbit(p, S.STORED_VARBIT.jars);
  click(p, MAIN, 5);
  assert.equal(sent.messages.at(-1), S.MESSAGE.NO_SPACE);
  assert.equal(varbit(p, S.STORED_VARBIT.jars), left);
});

test("X asks for an amount; the counts and the quantity survive a save", () => {
  const { p, sent } = player({ inventory: [[I.IMPLING_JAR, 10], [I.IMP_REPELLENT, 1]] });
  npcOp(p, "Exchange");
  click(p, MAIN, 10);
  click(p, SIDE, 3);
  assert.deepEqual(sent.prompts, ["Enter amount:"]);
  p.getEnteredAmountAction().execute(7);
  click(p, SIDE, 2);
  assert.equal(inv(p, I.IMP_REPELLENT), 0);
  const saved = PlayerSave.fromPlayer(p).attributes;
  assert.equal(saved[S.STORAGE_ATTRIBUTE.jars], 7);
  assert.equal(saved[S.STORAGE_ATTRIBUTE.repellent], 1);
  assert.equal(saved[S.QUANTITY_ATTRIBUTE], 3, "X stays selected");
  const { p: loaded } = player();
  PlayerSave.fromPlayer(p).applyToPlayer(loaded);
  npcOp(loaded, "Exchange");
  assert.equal(varbit(loaded, S.STORED_VARBIT.jars), 7, "a relog's Exchange sends the saved count");
  assert.equal(varbit(loaded, S.QUANTITY_VARBIT), 3);
});

test("Quick-withdraw takes everything out without opening the storage", () => {
  const { p, sent } = player();
  p.setAttribute(S.STORAGE_ATTRIBUTE.net, S.NET_VALUE.BUTTERFLY);
  p.setAttribute(S.STORAGE_ATTRIBUTE.repellent, 1);
  p.setAttribute(S.STORAGE_ATTRIBUTE.jars, 4);
  assert.equal(npcOp(p, "Quick-withdraw"), true);
  assert.deepEqual(sent.subs, []);
  assert.deepEqual([inv(p, I.INSECT_NET), inv(p, I.IMP_REPELLENT), inv(p, I.IMPLING_JAR)], [1, 1, 4]);
  assert.deepEqual(KINDS(p), [0, 0, 0]);
  npcOp(p, "Quick-withdraw");
  assert.equal(sent.messages.at(-1), "You have no items that can be withdrawn.");
});

function KINDS(p) {
  return ["net", "repellent", "jars"].map((kind) => S.count(p, kind));
}

test("storage clicks do nothing unless the storage is open", () => {
  const { p } = player({ inventory: [[I.IMPLING_JAR, 2]] });
  assert.equal(click(p, SIDE, 3), false);
  assert.equal(inv(p, I.IMPLING_JAR), 2);
});

test("Examine names the net the panel shows: a butterfly net unless a magic one is there", () => {
  const { p, sent } = player({ inventory: [[I.INSECT_NET, 1]] });
  npcOp(p, "Exchange");
  click(p, SIDE, 1, 10);
  click(p, MAIN, 3, 10);
  const butterfly = core.ItemDefinition.forId(I.INSECT_NET).getExamine();
  assert.deepEqual(sent.messages, [butterfly, butterfly]);
});

/** Stands in for the Bank PIN guard: a player marked locked is asked first; `unlock` runs the resume. */
const pinRequests = [];
before(() => {
  PM.createApi("ImpetuousImpulsesStoragePinTest").onCustomEvent("bank-pin:guard", (request) => {
    if (!request.player.pinLockedForTest) return;
    request.locked = true;
    pinRequests.push(request);
  });
});

test("a locked Bank PIN asks before Exchange and Quick-withdraw, and resumes only next to Elnock", () => {
  const { Location } = require("../dist/game/model/Location");
  const { p, sent } = player();
  p.pinLockedForTest = true;
  p.setAttribute(S.STORAGE_ATTRIBUTE.jars, 4);
  pinRequests.length = 0;
  npcOp(p, "Exchange");
  npcOp(p, "Quick-withdraw");
  assert.deepEqual(sent.subs, [], "the storage stays shut");
  assert.equal(inv(p, I.IMPLING_JAR), 0, "nothing comes out");
  assert.deepEqual(pinRequests.map((r) => r.feature), [S.PIN_FEATURE, S.PIN_FEATURE]);

  p.pinLockedForTest = false;
  const far = { getId: () => ELNOCK, getLocation: () => new Location(2591, 4320, 0) };
  p.setLocation(new Location(2591, 4300, 0));
  // Resumes rerun the option with the event they were asked from; re-ask with a far Elnock.
  pinRequests.length = 0;
  p.pinLockedForTest = true;
  PM.emitNpcInteraction({ player: p, npc: far, npcId: ELNOCK, definition: NpcDefinition.forId(ELNOCK), action: "Quick-withdraw", clickType: 5, handled: false });
  p.pinLockedForTest = false;
  pinRequests[0].resume();
  assert.equal(inv(p, I.IMPLING_JAR), 0, "walked away: the resume does nothing");

  p.setLocation(new Location(2591, 4319, 0));
  pinRequests[0].resume();
  assert.equal(inv(p, I.IMPLING_JAR), 0, "a stale PIN answer cannot be replayed");
  p.pinLockedForTest = true;
  PM.emitNpcInteraction({ player: p, npc: far, npcId: ELNOCK, definition: NpcDefinition.forId(ELNOCK), action: "Quick-withdraw", clickType: 5, handled: false });
  p.pinLockedForTest = false;
  pinRequests[1].resume();
  assert.equal(inv(p, I.IMPLING_JAR), 4, "still next to him: the resume withdraws");
});

test("Store-X only counts for the storage opening it came from", () => {
  const { p } = player({ inventory: [[I.IMPLING_JAR, 10]] });
  npcOp(p, "Exchange");
  click(p, MAIN, 10);
  click(p, SIDE, 3);
  const replaced = p.getEnteredAmountAction();
  p.setInterfaceId(683); // another modal (a tackle box's View) replaces the storage
  replaced.execute(4);
  assert.equal(varbit(p, S.STORED_VARBIT.jars), 0, "no deposit under another modal");

  npcOp(p, "Exchange");
  click(p, SIDE, 3);
  const stale = p.getEnteredAmountAction();
  S.closed({ player: p, interfaceId: MAIN });
  npcOp(p, "Exchange");
  stale.execute(4);
  assert.equal(varbit(p, S.STORED_VARBIT.jars), 0, "a prompt from a closed opening does nothing after a reopen");
  click(p, SIDE, 3);
  p.getEnteredAmountAction().execute(4);
  assert.equal(varbit(p, S.STORED_VARBIT.jars), 4, "the current opening's prompt stores");
});

test("Banknotes takes every stored jar out as one banknote stack", () => {
  const note = core.ItemDefinition.forId(I.IMPLING_JAR).getNoteId();
  const { p, sent } = player({ inventory: [[note, 3]] });
  p.setAttribute(S.STORAGE_ATTRIBUTE.jars, 600);
  npcOp(p, "Exchange");
  click(p, MAIN, 5, 9);
  assert.equal(inv(p, note), 603);
  assert.equal(inv(p, I.IMPLING_JAR), 0);
  assert.equal(varbit(p, S.STORED_VARBIT.jars), 0);
  click(p, MAIN, 5, 9);
  assert.equal(sent.messages.at(-1), S.MESSAGE.NO_JARS);

  const { p: full, sent: fullSent } = player({ inventory: [[I.COINS, 1], ...Array.from({ length: 27 }, () => [I.IMPLING_JAR, 1])] });
  full.setAttribute(S.STORAGE_ATTRIBUTE.jars, 5);
  npcOp(full, "Exchange");
  click(full, MAIN, 5, 9);
  assert.equal(fullSent.messages.at(-1), S.MESSAGE.NO_SPACE);
  assert.equal(varbit(full, S.STORED_VARBIT.jars), 5);
});

test("a replacement busy write survives closing storage", () => {
  for (const packed of [false, true]) {
    const { p } = player();
    npcOp(p, "Exchange");
    const sender = p.getPacketSender();
    if (packed) sender.sendConfig(3077, sender.getVarp(3077));
    else sender.sendVarbit(S.BUSY_VARBIT, 1);
    sender.sendInterfaceRemoval();
    assert.equal(varbit(p, S.BUSY_VARBIT), 1);
  }
});

test("Store-X cannot take a replacement jar or answer twice", () => {
  const { p } = player({ inventory: [[I.IMPLING_JAR, 2]] });
  npcOp(p, "Exchange");
  click(p, MAIN, 10);
  click(p, SIDE, 3);
  const stale = p.getEnteredAmountAction();
  p.getInventory().setItem(0, new core.Item(I.IMPLING_JAR, 1));
  stale.execute(1);
  assert.equal(inv(p, I.IMPLING_JAR), 2);
  click(p, SIDE, 3);
  const action = p.getEnteredAmountAction();
  action.execute(1);
  action.execute(1);
  assert.equal(inv(p, I.IMPLING_JAR), 1);
});

test("a called-off stop retires storage and its prompt without touching the next opening", () => {
  const { p } = player({ inventory: [[I.IMPLING_JAR, 2]] });
  npcOp(p, "Exchange");
  click(p, MAIN, 10);
  click(p, SIDE, 3);
  const action = p.getEnteredAmountAction();
  PM.emitServerShutdown({ stopCalledOff: true });
  assert.equal(p.getInterfaceId(), -1);
  assert.equal(varbit(p, S.BUSY_VARBIT), 0);
  npcOp(p, "Exchange");
  action.execute(2);
  assert.equal(inv(p, I.IMPLING_JAR), 2);
});

test("real Bank PIN resumes Quick-withdraw once unless the player moved or a window took over", () => {
  const Common = require("../plugins/interface/bankpin/Common.BankPin");
  require("../plugins/interface/BankPin.plugin").register(PM.createApi("ElnockPin"));
  for (const interrupt of ["none", "move", "window", "shutdown", "logout"]) {
    const { p } = player();
    p.setLocation(new core.Location(2591, 4319));
    const npc = { getId: () => ELNOCK, getLocation: () => new core.Location(2591, 4320) };
    p.setAttribute(S.STORAGE_ATTRIBUTE.jars, 4);
    Common.set(p, "settings", 1);
    Common.set(p, "hash", Common.hash(p, "1739"));
    PM.emitNpcInteraction({ player: p, npc, npcId: ELNOCK, definition: NpcDefinition.forId(ELNOCK),
      action: "Quick-withdraw", clickType: 5, handled: false });
    assert.equal(p.getInterfaceId(), Common.ids.groups.keypad);
    for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
    const answer = p.getEnteredAmountAction();
    if (interrupt === "move") p.moveTo(p.getLocation().clone());
    if (interrupt === "window") p.getPacketSender().sendInterface(540);
    if (interrupt === "shutdown") PM.emitServerShutdown({ stopCalledOff: true });
    if (interrupt === "logout") { p.saveLast = () => {}; p.onLogout(); }
    answer.execute(1739);
    core.TaskManager.process();
    assert.equal(inv(p, I.IMPLING_JAR), interrupt === "none" ? 4 : 0, interrupt);
    if (interrupt === "window") assert.equal(p.getInterfaceId(), 540);
  }
});

test("Exchange and Quick-withdraw go on after a PIN that takes three ticks to type", () => {
  const Common = require("../plugins/interface/bankpin/Common.BankPin");
  for (const option of ["Exchange", "Quick-withdraw"]) {
    const { p } = player();
    p.setLocation(new core.Location(2591, 4319));
    const npc = { getId: () => ELNOCK, getLocation: () => new core.Location(2591, 4320) };
    p.setAttribute(S.STORAGE_ATTRIBUTE.jars, 4);
    Common.set(p, "settings", 1);
    Common.set(p, "hash", Common.hash(p, "1739"));
    PM.emitNpcInteraction({ player: p, npc, npcId: ELNOCK, definition: NpcDefinition.forId(ELNOCK),
      action: option, clickType: NpcDefinition.forId(ELNOCK).getActions().indexOf(option) + 1, handled: false });
    assert.equal(p.getInterfaceId(), Common.ids.groups.keypad);
    for (let tick = 0; tick < 3; tick++) core.TaskManager.process(); // Busy rises under the keypad on the first of them.
    p.getEnteredAmountAction().execute(1739);
    core.TaskManager.process();
    if (option === "Exchange") assert.equal(p.getInterfaceId(), MAIN);
    else assert.equal(inv(p, I.IMPLING_JAR), 4);
  }
});

test("Exchange and Quick-withdraw go on from a keypad that Play redrew or a lockout reopened", t => {
  const Common = require("../plugins/interface/bankpin/Common.BankPin");
  let now = Date.now();
  Common.setClock(() => now);
  t.after(() => Common.setClock(() => Date.now()));
  for (const option of ["Exchange", "Quick-withdraw"]) for (const again of ["play", "lockout"]) {
    const { p } = player();
    p.setLocation(new core.Location(2591, 4319));
    const npc = { getId: () => ELNOCK, getLocation: () => new core.Location(2591, 4320) };
    p.setAttribute(S.STORAGE_ATTRIBUTE.jars, 4);
    Common.set(p, "settings", 1);
    Common.set(p, "hash", Common.hash(p, "1739"));
    PM.emitNpcInteraction({ player: p, npc, npcId: ELNOCK, definition: NpcDefinition.forId(ELNOCK),
      action: option, clickType: NpcDefinition.forId(ELNOCK).getActions().indexOf(option) + 1, handled: false });
    core.TaskManager.process();
    if (again === "play") PM.emitCustomEvent("gameframe:ready", { player: p });
    else {
      Common.set(p, "failures", 1);
      p.getEnteredAmountAction().execute(9988);
      assert.equal(p.getInterfaceId(), -1);
      for (let tick = 0; tick < 30; tick++) { now += 600; core.TaskManager.process(); }
    }
    assert.equal(p.getInterfaceId(), Common.ids.groups.keypad, again);
    p.getEnteredAmountAction().execute(1739);
    core.TaskManager.process();
    if (option === "Exchange") assert.equal(p.getInterfaceId(), MAIN, again);
    else assert.equal(inv(p, I.IMPLING_JAR), 4, again);
  }
});

function storagePrompt(withdraw = false, bot = false) {
  const { p } = player({ inventory: [[I.IMPLING_JAR, 2]] });
  if (bot) p.setPlayerBot(true);
  p.setAttribute(S.STORAGE_ATTRIBUTE.jars, 2);
  npcOp(p, "Exchange");
  click(p, MAIN, 10);
  click(p, withdraw ? MAIN : SIDE, withdraw ? 5 : 3);
  assert.ok(p.getEnteredAmountAction());
  return p;
}

function connectionFor(p) {
  const { ClientConnection } = require("../dist/net/NetworkBuilder");
  const connection = new ClientConnection({ send: () => true, onData() {}, onError() {}, onClose() {}, isOpen: () => true });
  connection.player = p;
  return connection;
}

async function dispatch(p, ...packets) {
  const connection = connectionFor(p);
  for (const packet of packets) {
    await connection.dispatch([packet]);
    connection.processTurnPackets();
  }
}

const answer = { type: "dialogue_amount", amount: 1 };
for (const child of [16, 74]) {
  test(`Store-X retires after closure or replacement at 161:${child}`, async () => {
    for (const replace of [false, true]) {
      const p = storagePrompt();
      const sender = p.getPacketSender();
      const target = (161 << 16) | child;
      if (replace) sender.sendSubInterface(target, 683, 0);
      else sender.closeSubInterface(target);
      await dispatch(p, answer);
      assert.equal(inv(p, I.IMPLING_JAR), 2);
      assert.equal(p.getInterfaceId(), -1);
      assert.equal(varbit(p, S.BUSY_VARBIT), 0);
      assert.equal(sender.isSubInterfaceOpen(MAIN) || sender.isSubInterfaceOpen(SIDE), false);
      if (replace) assert.equal(sender.getSubInterfaceAt(target).groupId, 683);
    }
  });
}

for (const bot of [false, true]) {
  test(`replacing storage with Trade releases both panels (bot=${bot})`, async () => {
    const p = storagePrompt(false, bot);
    const sender = p.getPacketSender();
    sender.sendInterface(540);
    await dispatch(p, answer);
    core.TaskManager.process();
    assert.equal(p.getInterfaceId(), 540);
    assert.equal(sender.isSubInterfaceOpen(SIDE), false);
    assert.equal(sender.isSubInterfaceOpen(MAIN), false);
    if (!bot) assert.equal(sender.isSubInterfaceOpen(540), true);
    assert.equal(inv(p, I.IMPLING_JAR), 2);
    assert.equal(varbit(p, S.BUSY_VARBIT), 0);
  });
}

function widget(groupId, childId) {
  return { type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, slot: 0, buttonNum: 1 };
}

for (const [name, group, child, target, delta] of [["Store", SIDE, 3, 74, -1], ["Withdraw", MAIN, 5, 16, 1]]) {
  for (const reopen of [true, false]) {
    test(`queued ${name} on ${reopen ? "reopened" : "unchanged"} Exchange`, async () => {
      const { p } = player({ inventory: [[I.IMPLING_JAR, 2]] });
      p.setAttribute(S.STORAGE_ATTRIBUTE.jars, 2);
      npcOp(p, "Exchange");
      const mount = () => p.getPacketSender().getSubInterfaceAt((161 << 16) | target);
      const original = mount();
      assert.equal(original.groupId, group);
      const connection = connectionFor(p);
      await connection.dispatch([widget(group, child)]);
      if (reopen) npcOp(p, "Exchange");
      assert.equal(mount() === original, !reopen);
      connection.processTurnPackets();
      core.TaskManager.process();
      assert.equal(inv(p, I.IMPLING_JAR), reopen ? 2 : 2 + delta);
      assert.equal(S.stored(p, "jars"), reopen ? 2 : 2 - delta);
    });
  }
}

test("queued Store without a mount leaves a later Store-X prompt intact", async () => {
  const { p } = player({ inventory: [[I.IMPLING_JAR, 2]] });
  const connection = connectionFor(p);
  await connection.dispatch([widget(SIDE, 3)]);
  npcOp(p, "Exchange");
  click(p, MAIN, 10);
  click(p, SIDE, 3);
  const prompt = p.getEnteredAmountAction();
  assert.ok(prompt);
  connection.processTurnPackets();
  assert.equal(p.getEnteredAmountAction(), prompt);
});

for (const [name, packet] of [["prayer", widget(541, 9)], ["quick prayer", widget(541, 4)],
  ["emote button", widget(216, 2)], ["emote packet", { type: "emote", index: 0, loop: false }]]) {
  for (const withdraw of [false, true]) {
    test(`${name} cancels ${withdraw ? "Withdraw" : "Store"}-X before the reply`, async () => {
      const p = storagePrompt(withdraw);
      await dispatch(p, packet, answer);
      assert.equal(inv(p, I.IMPLING_JAR), 2);
      assert.equal(S.stored(p, "jars"), 2);
      assert.ok(!p.getEnteredAmountAction());
    });
  }
}

test("Inventory leaves Store-X usable and a replacement prompt keeps its answer", async () => {
  const p = storagePrompt();
  await dispatch(p, widget(161, 62), answer);
  assert.equal(inv(p, I.IMPLING_JAR), 1);
  click(p, SIDE, 3);
  let received;
  p.setEnteredAmountAction({ execute(amount) { received = amount; } });
  p.getPacketSender().sendEnterAmountPrompt("Replacement");
  await dispatch(p, widget(541, 9), answer);
  assert.equal(received, 1);
  assert.equal(inv(p, I.IMPLING_JAR), 1);
});

for (const kind of ["net", "repellent", "jars"]) {
  test(`storage rejects malformed saved ${kind}`, () => {
    const { p } = player();
    const max = kind === "net" ? S.NET_VALUE.MAGIC : S.CAPACITY[kind];
    for (const saved of [JSON.parse('{"toString":null}'), [1], true, -1, 1.5, Infinity, max + 1, "1e99"]) {
      p.setAttribute(S.STORAGE_ATTRIBUTE[kind], saved);
      S.open({ player: p });
      assert.equal(S.stored(p, kind), 0);
    }
    p.setAttribute(S.STORAGE_ATTRIBUTE[kind], String(max));
    assert.equal(S.stored(p, kind), max);
  });
}
