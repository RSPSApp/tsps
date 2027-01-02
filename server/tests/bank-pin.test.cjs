// From server/: node --test tests/bank-pin.test.cjs (after yarn build).
//
// The Bank PIN against the OSRS Wiki (Bank_PIN) and the rsprox recordings in
// plugins/interface/data/bank-pin.json: the settings screen for each state, setting, changing,
// deleting and cancelling a PIN, the keypad's answer, the bank's lock, wrong entries and their
// lockouts, the logout behaviour, and the PIN never stored as digits.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { after, before, beforeEach, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const core = PluginManager.getCoreApi();

let Common, Keypad, Settings, tasks, time, bankOpen, secretDir, closedHandlers = {};
/** The synchronous "interface:closed" dispatch the real PacketSender makes on removal. */
function dispatchClosed(player, interfaceId) {
  for (const fn of closedHandlers["interface:closed"] ?? []) fn({ player, interfaceId });
}
const DAY = 24 * 60 * 60 * 1000;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  Common = require('../plugins/interface/bankpin/Common.BankPin');
  Keypad = require('../plugins/interface/bankpin/Keypad.BankPin');
  Settings = require('../plugins/interface/bankpin/Settings.BankPin');
  const api = new Proxy({
    core: {
      ...core,
      TaskManager: { submit: (task) => { task.setRunning(true); tasks.push(task); } },
      Bank: { isOpen: (player) => bankOpen.has(player) },
    },
    onCustomEvent: (name, fn) => { (closedHandlers[name] ??= []).push(fn); },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  Common.init(api);
  Keypad.attach(api);
  Common.setClock(() => time);
  secretDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bank-pin-'));
  Common.setHostSecretFile(path.join(secretDir, 'bank-pin-host.key'));
});

after(() => fs.rmSync(secretDir, { recursive: true, force: true }));

beforeEach(() => {
  tasks = [];
  time = 1_000_000;
  bankOpen = new Set();
});

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    const due = tasks;
    tasks = [];
    for (const task of due) if (task.tick()) tasks.push(task);
  }
}

function fakePlayer(name = 'pintest') {
  const player = {
    attributes: {}, messages: [], strings: {}, hidden: {}, sounds: [], interface: -1, amount: null, banksOpened: 0, settled: 0,
    settleFacingOnInteractingNpc: () => { player.settled++; },
    getUsername: () => name,
    getInterfaceId: () => player.interface,
    getAttribute: (k) => player.attributes[k],
    setAttribute: (k, v) => { player.attributes[k] = v; },
    sendMessage: (m) => player.messages.push(m),
    setEnteredAmountAction: (action) => { player.amount = action; },
    getCurrentBankTab: () => 0,
    getBank: () => ({ open: () => { player.banksOpened++; bankOpen.add(player); } }),
    getPacketSender: () => (player.sender ??= {
      // As the real PacketSender: closing emits "interface:closed" synchronously (main, then chatbox).
      sendInterfaceRemoval: () => {
        const mainId = player.interface;
        const chatboxId = player.chatbox;
        player.interface = -1;
        if (chatboxId != null && chatboxId >= 0) { player.chatbox = -1; player.chatboxOwner = undefined; }
        if (mainId >= 0) dispatchClosed(player, mainId);
        if (chatboxId != null && chatboxId >= 0) dispatchClosed(player, chatboxId);
        return player.sender;
      },
      getChatboxGroupId: () => player.chatbox ?? -1,
      getChatboxOwner: () => player.chatboxOwner,
      withChatboxOwner: (owner, present) => {
        const previous = player.presentingOwner;
        player.presentingOwner = owner;
        try { return present(); } finally { player.presentingOwner = previous; }
      },
      sendInterface: (id) => { player.interface = id; return player.sender; },
      sendString: (text, uid) => { player.strings[uid] = text; return player.sender; },
      sendInterfaceDisplayState: (uid, hide) => { player.hidden[uid] = hide; return player.sender; },
      sendSoundEffect: (id) => { player.sounds.push(id); return player.sender; },
      sendVarbit: (id, value) => { (player.varbits ??= {})[id] = value; return player.sender; },
      sendTypedMessage: (type, text) => { (player.typedMessages ??= []).push([type, text]); return player.sender; },
      sendChatboxInterface: (id) => { player.chatbox = id; player.chatboxOwner = player.presentingOwner; return player.sender; },
      sendClientScript: () => player.sender,
      sendInterfaceFlagsRange: () => player.sender,
    }),
  };
  return player;
}

const u = () => Common.ids.uids;
/** Answers the open keypad, as the client's script does (one amount for the four digits). */
function enter(player, pin) {
  const action = player.amount;
  assert.ok(action, 'a keypad is waiting');
  player.amount = null;
  action.execute(Number(pin));
}
const click = (player, uid) => {
  const event = { player, groupId: uid >> 16, childId: uid & 0xffff, handled: false };
  Settings.onClick(event);
  return event;
};
const shown = (player, uid) => player.hidden[uid] === false;

/** A player with an active PIN. */
function withPin(pin = '1234') {
  const player = fakePlayer();
  Common.set(player, 'settings', 1); // as any login leaves it
  Common.set(player, 'hash', Common.hash(player, pin));
  return player;
}

test('the interfaces and components resolve from the cache', () => {
  assert.deepEqual(Common.ids.groups, { settings: 14, keypad: 213 });
  assert.equal(u().settings.logoutToggle, (14 << 16) | 25, 'the recorded logout button');
  assert.equal(u().keypad.title, (213 << 16) | 2);
});

test('the Banker\'s "check my PIN settings": no PIN shows Set a PIN and the delay', () => {
  const player = fakePlayer();
  const action = { player, action: 'open_interface', target: 'Bank PIN', handled: false };
  Settings.onAction(action);
  assert.deepEqual([action.handled, action.end], [true, true]);
  tick();
  assert.equal(player.interface, 14);
  assert.equal(player.strings[u().settings.status], 'No PIN set');
  assert.equal(player.strings[u().settings.delay], '3 days');
  assert.equal(player.strings[u().settings.logout], 'Lock after 5 minutes offline');
  assert.equal(player.strings[u().settings.message], Common.data.texts.message);
  assert.equal(shown(player, u().settings.noPin), true);
  assert.equal(shown(player, u().settings.hasPin), false);
  assert.equal(Settings.onAction({ player, action: 'open_interface', target: 'Bank', handled: false }), undefined);
});

test('setting a PIN: entered twice, pending for 7 days, then active; a mismatch sets nothing', () => {
  const player = fakePlayer();
  Settings.show(player);
  click(player, u().settings.setPin);
  assert.equal(player.strings[u().settings.question], 'Do you really wish to set a PIN on your bank account?');
  assert.deepEqual([shown(player, u().settings.root), shown(player, u().settings.warning)], [false, true]);
  click(player, u().settings.yes);
  assert.equal(player.interface, 213);
  assert.equal(player.strings[u().keypad.title], 'Set new PIN');
  assert.equal(player.strings[u().keypad.instruction], 'Please choose a new FOUR DIGIT PIN using the buttons below.');
  enter(player, '0042');
  tick();
  assert.equal(player.strings[u().keypad.title], 'Confirm new PIN');
  assert.equal(player.strings[u().keypad.instruction], 'Now please enter that number again.');
  assert.deepEqual(player.sounds, [1040], 'sound 1040 as the confirm keypad opens');
  enter(player, '0042');
  assert.deepEqual(player.sounds, [1040, 1040], 'and as the second entry matches');
  assert.equal(Common.hasPin(player), false, 'not yet');
  assert.equal(Common.pendingPin(player), true);
  assert.equal(player.strings[u().settings.status], 'PIN coming soon');
  assert.equal(shown(player, u().settings.pending), true);
  assert.equal(player.attributes['bank-pin:pending-hash'].includes('0042'), false, 'never the digits');
  assert.equal(player.strings[u().settings.message], 'You have requested that a PIN be set on your bank account. This will take effect in 7 days, 0 hours, 0 minutes.<br><br>If you wish to cancel this PIN, please use the button on the left.', 'as recorded, with the recovery delay at 3 days');
  time += 3 * DAY + 60 * 60 * 1000;
  Settings.show(player);
  assert.match(player.strings[u().settings.message], /in 3 days, 23 hours, 0 minutes\./);
  time += 4 * DAY;
  Common.settle(player);
  assert.equal(Common.hasPin(player), true);
  assert.equal(player.messages.at(-1), 'Your Bank PIN is now active.');

  const other = fakePlayer();
  Settings.show(other);
  click(other, u().settings.setPin);
  click(other, u().settings.yes);
  enter(other, '1112');
  tick();
  enter(other, '2221');
  assert.equal(Common.pendingPin(other), false);
  assert.deepEqual(other.sounds, [1040], 'only the confirm keypad');
  assert.equal(other.strings[u().settings.message], 'Those numbers did not match. Your PIN has not been set.');
});

test('bank-pin:setup enters a new PIN twice and makes it active at once; exit or mismatch cancels it', () => {
  const player = fakePlayer();
  let done = 0, cancelled = 0;
  const request = { player, handled: false, done: (pin) => { assert.equal(pin, '0042'); done++; }, cancelled: () => cancelled++ };
  Settings.setup(request);
  assert.equal(request.handled, true);
  assert.equal(player.strings[u().keypad.title], 'Set new PIN');
  assert.equal(player.strings[u().keypad.instruction], 'Please choose a new FOUR DIGIT PIN using the buttons below.');
  enter(player, '0042');
  tick();
  assert.equal(player.strings[u().keypad.title], 'Confirm new PIN');
  assert.equal(player.strings[u().keypad.instruction], 'Now please enter that number again.');
  assert.deepEqual(player.sounds, [1040], 'sound 1040 as the confirm keypad opens');
  enter(player, '0042');
  assert.equal(done, 1);
  assert.equal(cancelled, 0);
  assert.equal(Common.hasPin(player), true, 'active immediately, not pending');
  assert.equal(Common.pendingPin(player), false);
  assert.equal(Common.get(player, 'hash'), Common.hash(player, '0042'));
  assert.equal(Common.isUnlocked(player), true);

  const mismatch = fakePlayer();
  let mismatchCancelled = 0;
  Settings.setup({ player: mismatch, handled: false, done: () => assert.fail('must not set'), cancelled: () => mismatchCancelled++ });
  enter(mismatch, '1112');
  tick();
  enter(mismatch, '2221');
  assert.equal(mismatchCancelled, 1);
  assert.equal(Common.hasPin(mismatch), false);
  assert.equal(mismatch.messages.at(-1), 'Those numbers did not match. Your PIN has not been set.');

  const exited = fakePlayer();
  let exitCancelled = 0;
  Settings.setup({ player: exited, handled: false, cancelled: () => exitCancelled++ });
  enter(exited, String(Keypad.EXIT_ANSWER));
  assert.equal(exitCancelled, 1);
  assert.equal(Common.hasPin(exited), false);
});

test('a new PIN is not four of the same digit or four in sequence; a PIN set before stays', () => {
  for (const pin of ['0000', '7777', '0123', '6789', '9876', '3210']) {
    assert.equal(Common.isSimple(pin), true, pin);
    const player = fakePlayer();
    Settings.show(player);
    click(player, u().settings.setPin);
    click(player, u().settings.yes);
    enter(player, pin);
    tick();
    assert.equal(player.amount, null, 'not asked for again');
    assert.equal(Common.pendingPin(player), false);
    assert.equal(player.strings[u().settings.message], Common.data.messages.simple);

    let cancelled = 0;
    const mode = fakePlayer();
    Settings.setup({ player: mode, handled: false, done: () => assert.fail('must not set'), cancelled: () => cancelled++ });
    enter(mode, pin);
    assert.deepEqual([cancelled, Common.hasPin(mode), mode.messages.at(-1)], [1, false, Common.data.messages.simple]);
  }
  for (const pin of ['0246', '1224', '1232', '8901', '1357']) assert.equal(Common.isSimple(pin), false, pin);
  const player = withPin('1234');
  Settings.show(player);
  click(player, u().settings.changePin);
  enter(player, '1234');
  tick();
  enter(player, '4321');
  assert.equal(Common.pendingPin(player), false);
  assert.equal(Common.get(player, 'hash'), Common.hash(player, '1234'));
});

// Live (rsprox.net 4269 t38-42, 4287 t31-34): a banker click that brings up the keypad stops following the
// banker a tick after the keypad opens, not after the PIN is answered. A lockout refuses the keypad.
test('the keypad turns the player to the banker\'s tile when it opens, once, and not when refused', () => {
  const player = withPin('1234');
  Settings.canBank({ player, allow: null, source: 'open' });
  assert.equal(player.interface, 213);
  assert.equal(player.settled, 1, 'settled as the keypad opened');
  enter(player, '1234');
  tick();
  assert.equal(player.settled, 1, 'the bank opening after the PIN is not a second turn');

  const wrong = withPin('1234');
  Settings.canBank({ player: wrong, allow: null, source: 'open' });
  enter(wrong, '9999');
  assert.equal(wrong.settled, 1);

  const locked = withPin('1234');
  Common.set(locked, 'lockedUntil', time + 60_000);
  Settings.canBank({ player: locked, allow: null, source: 'open' });
  assert.equal(locked.interface, -1, 'no keypad during a lockout');
  assert.equal(locked.settled, 0);

  const servant = withPin('1234');
  Settings.canBank({ player: servant, allow: null, source: 'servant' });
  assert.equal(servant.settled, 0, 'a refused request leaves the turn alone');
});

test('0000 is a PIN: the keypad takes 0', () => {
  const player = withPin('0000');
  Settings.canBank({ player, allow: null, source: 'open' });
  assert.equal(player.amount.acceptsZero, true);
  enter(player, '0000');
  assert.equal(player.messages.at(-1), 'You have correctly entered your PIN.');
});

test('the bank: locked asks for the PIN, then opens; unlocked until logout; no PIN, no ask', () => {
  const player = withPin('1234');
  const event = { player, allow: null, source: 'open' };
  Settings.canBank(event);
  assert.equal(event.allow, false);
  assert.equal(player.interface, 213);
  enter(player, '1234');
  assert.equal(player.messages.at(-1), 'You have correctly entered your PIN.');
  // As live (rsprox-3949-rev236 tick 359): synth 2274 plays with the correct-entry line.
  assert.ok(player.sounds.includes(2274), 'synth 2274 plays on the correct PIN');
  tick();
  assert.equal(player.banksOpened, 1);
  bankOpen.clear();
  const again = { player, allow: null, source: 'open' };
  Settings.canBank(again);
  assert.equal(again.allow, null, 'unlocked this session');
  Settings.logout({ player });
  const after = { player, allow: null, source: 'open' };
  Settings.canBank(after);
  assert.equal(after.allow, false, 'locked again after logout');

  const free = fakePlayer();
  const none = { player: free, allow: null, source: 'open' };
  Settings.canBank(none);
  assert.equal(none.allow, null);
  const tabs = withPin();
  bankOpen.add(tabs);
  const switching = { player: tabs, allow: null, source: 'open' };
  Settings.canBank(switching);
  assert.equal(switching.allow, null, 'tab switches in an open bank pass');
});

test('wrong entries: a lockout after two, three and four, kept over logout; a right one clears it', () => {
  const player = withPin('1234');
  const wrong = () => {
    Settings.canBank({ player, allow: null, source: 'open' });
    if (player.amount) enter(player, '9999');
  };
  wrong();
  assert.equal(Common.get(player, 'failures'), 1);
  assert.equal(Keypad.lockedSeconds(player), 0);
  // As live (rsprox-2973 tick 22): anticracker set, red mesbox (229) with synth 2277, no plain game message.
  assert.equal(player.varbits[1011], 1, 'bankpin_anticracker set');
  assert.ok(player.sounds.includes(2277), 'synth 2277 plays');
  assert.equal(player.strings[(229 << 16) | 3], '<col=7f0000>That number was incorrect.<br>Please try again.', 'the message box text');
  assert.ok(player.typedMessages.some(([, text]) => text === '<col=7f0000>That number was incorrect. Please try again.'), 'the mesbox chat line');
  assert.ok(!player.messages.includes(Common.data.messages.wrong), 'not a plain game message');
  wrong();
  assert.equal(Keypad.lockedSeconds(player), 10);
  Settings.canBank({ player, allow: null, source: 'open' });
  assert.equal(player.amount, null, 'no keypad while locked out');
  time += 10_000;
  wrong();
  assert.equal(Keypad.lockedSeconds(player), 15);
  time += 15_000;
  Settings.logout({ player });
  Settings.login({ player });
  wrong();
  assert.equal(Keypad.lockedSeconds(player), 600, 'the fourth: 10 minutes, the count kept over logout');
  time += 600_000;
  Settings.canBank({ player, allow: null, source: 'open' });
  enter(player, '1234');
  assert.equal(Common.get(player, 'failures'), 0);
});

test('the anticracker count: 1, then 2 with the countdown box and no Continue, 0 on the right PIN and the keypad reopens (rsprox-2973)', () => {
  const player = withPin('1234');
  const open = () => Settings.canBank({ player, allow: null, source: 'open' });
  open();
  enter(player, '9999');
  assert.equal(player.varbits[1011], 1, 'first wrong entry sends count 1 (tick 22)');
  assert.equal(player.strings[(229 << 16) | 4], 'Click here to continue', 'the first box has a Continue');
  open();
  enter(player, '9999');
  assert.equal(player.varbits[1011], 2, 'second wrong entry sends count 2 (tick 31)');
  assert.match(player.strings[(229 << 16) | 3], /please wait before continuing\.\.\. 9<\/col>/, 'the countdown box at 9');
  assert.equal(player.strings[(229 << 16) | 4], '', 'no Continue during the lockout');
  assert.ok(!player.messages.some((m) => m.startsWith('You have entered your PIN incorrectly')), 'no plain lockout line');
  time += 10_000;
  tick(30);
  assert.ok(player.amount, 'the keypad reopens by itself when the countdown ends (tick 51)');
  enter(player, '1234');
  assert.equal(player.varbits[1011], 0, 'a right PIN sends count 0 (tick 56)');
  assert.equal(Common.get(player, 'failures'), 0);
});

test('the anticracker count resets on activatePin and the kept count is sent at login', () => {
  const player = withPin('1234');
  Common.set(player, 'failures', 2);
  player.varbits = {};
  Settings.activatePin(player, '5678');
  assert.equal(player.varbits[1011], 0, 'activatePin sends count 0');
  assert.equal(Common.get(player, 'failures'), 0);
  Common.set(player, 'failures', 3);
  player.varbits = {};
  Settings.login({ player });
  assert.equal(player.varbits[1011], 3, 'login sends the kept count (rsprox-782)');
});

test('a wrong settings PIN leaves the box up: the settings are not redrawn that tick', () => {
  const player = withPin('1234');
  Settings.show(player);
  click(player, u().settings.changePin);
  enter(player, '0001');
  assert.equal(player.strings[(229 << 16) | 3], Common.data.messages.wrong, 'the wrong-entry box is shown');
  assert.notEqual(player.interface, Common.ids.groups.settings, 'settings not redrawn over the box');
});

test('a completed PIN entry is not a cancel: setup runs through to done with no cancelled call', () => {
  const player = fakePlayer();
  Common.set(player, 'settings', 1);
  let donePin = null;
  let cancels = 0;
  Settings.setup({ player, handled: false, done: (pin) => { donePin = pin; }, cancelled: () => { cancels++; } });
  enter(player, '2468');
  assert.equal(cancels, 0, 'the first entry does not report cancelled');
  tick();
  enter(player, '2468');
  assert.equal(donePin, '2468', 'setup completes');
  assert.equal(cancels, 0, 'never cancelled');
  assert.equal(Common.get(player, 'failures'), 0);
});

test('walking away from the lockout countdown box stops it: no redraw, no reopen', () => {
  const player = withPin('1234');
  const open = () => Settings.canBank({ player, allow: null, source: 'open' });
  open();
  enter(player, '9999');
  open();
  enter(player, '9999');
  assert.match(player.strings[(229 << 16) | 3], /continuing\.\.\. 9<\/col>/, 'countdown box up');
  const atWalkAway = player.strings[(229 << 16) | 3];
  // Walk away: the chatbox (and with it the box) closes, as a walk or teleport does.
  player.getPacketSender().sendInterfaceRemoval();
  tick(2);
  time += 10_000;
  tick(30);
  assert.equal(player.strings[(229 << 16) | 3], atWalkAway, 'the countdown never redraws over other interfaces');
  assert.equal(player.amount, null, 'the keypad does not reopen after walking away');
});

/** A lockout countdown at 9, as the anticracker test leaves it. */
function startLockout(player) {
  const open = () => Settings.canBank({ player, allow: null, source: 'open' });
  open();
  enter(player, '9999');
  open();
  enter(player, '9999');
  assert.match(player.strings[(229 << 16) | 3], /continuing\.\.\. 9<\/col>/, 'countdown box up');
  return player.strings[(229 << 16) | 3];
}

test('walking away from the countdown on the redraw tick phase still stops it', () => {
  const player = withPin('1234');
  const atStart = startLockout(player);
  tick(1);
  player.getPacketSender().sendInterfaceRemoval();
  time += 10_000;
  tick(30);
  assert.equal(player.strings[(229 << 16) | 3], atStart, 'no redraw on the tick after walking away');
  assert.equal(player.amount, null, 'the keypad does not reopen at the new tile');
});

test('teleporting away from the countdown on the redraw tick phase still stops it', () => {
  const player = withPin('1234');
  const atStart = startLockout(player);
  tick(1);
  player.getPacketSender().sendInterfaceRemoval();
  time += 10_000;
  tick(30);
  assert.equal(player.strings[(229 << 16) | 3], atStart, 'no redraw at the destination');
  assert.equal(player.amount, null, 'the keypad does not reopen at the destination');
});

test('dying during the countdown stops it: no keypad after respawn', () => {
  const player = withPin('1234');
  const atStart = startLockout(player);
  tick(1);
  player.getPacketSender().sendInterfaceRemoval();
  time += 10_000;
  tick(30);
  assert.equal(player.strings[(229 << 16) | 3], atStart, 'no redraw after death');
  assert.equal(player.amount, null, 'the keypad does not reopen after respawn');
});

test('talking to an NPC during the countdown stops it without drawing over the dialogue', () => {
  const player = withPin('1234');
  const atStart = startLockout(player);
  tick(1);
  player.chatbox = 231;
  player.chatboxOwner = { npcTalk: true };
  time += 10_000;
  tick(30);
  assert.equal(player.strings[(229 << 16) | 3], atStart, 'the countdown never draws over the NPC dialogue');
  assert.equal(player.amount, null, 'the keypad does not reopen');
});

test('change and delete need the current PIN and wait for the recovery delay; delete asks yes or no', () => {
  const player = withPin('1234');
  Settings.show(player);
  assert.equal(shown(player, u().settings.hasPin), true);
  click(player, u().settings.changePin);
  enter(player, '1234');
  tick();
  enter(player, '5687');
  tick();
  enter(player, '5687');
  assert.equal(player.messages.at(-1), 'Your new PIN will be active in 3 days.');
  assert.match(player.strings[u().settings.message], /your PIN be changed\. This will take effect in 3 days, 0 hours, 0 minutes\./);
  time += 3 * DAY - 1;
  Common.settle(player);
  assert.equal(Common.get(player, 'hash'), Common.hash(player, '1234'), 'the current PIN until then');
  time += 1;
  Common.settle(player);
  assert.equal(Common.get(player, 'hash'), Common.hash(player, '5687'));

  Settings.show(player);
  click(player, u().settings.deletePin);
  enter(player, '5687');
  tick();
  assert.equal(shown(player, u().settings.warning), true);
  assert.equal(player.strings[u().settings.question], 'Do you really wish to delete your PIN?');
  click(player, u().settings.no);
  assert.equal(Common.hasPin(player), true);
  assert.equal(Common.pendingDelete(player), false);
  click(player, u().settings.deletePin);
  enter(player, '5687');
  tick();
  click(player, u().settings.yes);
  assert.deepEqual([Common.hasPin(player), Common.pendingDelete(player)], [true, true]);
  assert.equal(player.messages.at(-1), 'Your PIN will be deleted in 3 days.');
  assert.equal(shown(player, u().settings.pending), true, 'it can be cancelled');
  time += 3 * DAY;
  Common.settle(player);
  assert.equal(Common.hasPin(player), false);
  assert.equal(player.messages.at(-1), 'Your Bank PIN has now been deleted.');

  const wrong = withPin('1234');
  Settings.show(wrong);
  click(wrong, u().settings.changePin);
  enter(wrong, '0001');
  assert.equal(Common.get(wrong, 'hash'), Common.hash(wrong, '1234'), 'unchanged');
});

test('"I don\'t know it." deletes the PIN after the delay, unless cancelled', () => {
  const player = withPin('1234');
  Settings.canBank({ player, allow: null, source: 'open' });
  assert.equal(player.hidden[u().keypad.forgotten], false, 'offered');
  enter(player, String(Keypad.FORGOTTEN_ANSWER));
  assert.equal(player.amount, null);
  assert.equal(Common.pendingDelete(player), true);
  Settings.show(player);
  assert.equal(player.strings[u().settings.status], 'PIN being deleted');
  click(player, u().settings.cancelPending);
  enter(player, '1234');
  tick();
  assert.equal(Common.pendingDelete(player), false, 'cancelled, with the PIN');
  Settings.deleteAfterDelay(player);
  time += 7 * DAY;
  Common.settle(player);
  assert.equal(Common.hasPin(player), false);
  assert.equal(player.messages.at(-1), 'Your Bank PIN has now been deleted.');
});

test('a deletion takes a change still waiting with it', () => {
  const player = withPin('1234');
  Common.set(player, 'delay', 7);
  Settings.deleteAfterDelay(player);
  Common.set(player, 'pendingHash', Common.hash(player, '5687'));
  Common.set(player, 'pendingAt', time + 8 * DAY);
  time += 9 * DAY;
  Common.settle(player);
  assert.deepEqual([Common.hasPin(player), Common.pendingPin(player)], [false, false]);
});

test('the recovery delay and the logout behaviour toggle; stay unlocked within 5 minutes offline', () => {
  const player = withPin('1234');
  Settings.show(player);
  click(player, u().settings.hasPinDelay);
  enter(player, '1234');
  tick();
  assert.equal(player.strings[u().settings.delay], '7 days');
  assert.equal(player.strings[u().settings.logout], 'Lock after 5 minutes offline', 'the default');
  Common.unlock(player);
  Settings.logout({ player });
  time += 4 * 60 * 1000;
  Settings.login({ player });
  assert.equal(Common.isUnlocked(player), true, 'back within 5 minutes');
  Settings.logout({ player });
  time += 6 * 60 * 1000;
  Settings.login({ player });
  assert.equal(Common.isUnlocked(player), false);
  Settings.show(player); // The previous session's settings closed at logout.
  click(player, u().settings.logoutToggle);
  enter(player, '1234');
  tick();
  assert.equal(player.strings[u().settings.message], 'On login, your PIN will always be locked.', 'as recorded');
  assert.equal(player.strings[u().settings.logout], 'Always lock');
  click(player, u().settings.logoutToggle);
  enter(player, '1234');
  tick();
  assert.equal(player.strings[u().settings.logout], 'Lock after 5 minutes offline');
});

test("agent:advance-time brings a pending PIN forward (for testing)", () => {
  const player = fakePlayer();
  Common.set(player, "pendingHash", Common.hash(player, "4321"));
  Common.set(player, "pendingAt", time + 7 * DAY);
  const event = { player, ms: 7 * DAY, handledBy: [] };
  Settings.advanceTime(event);
  assert.equal(Common.hasPin(player), true);
  assert.deepEqual(event.handledBy, ["BankPin"]);
  const idle = { player: fakePlayer(), ms: DAY, handledBy: [] };
  Settings.advanceTime(idle);
  assert.deepEqual(idle.handledBy, [], "nothing timed, not listed");
});

test('Seed Vault bank-policy query bypasses the PIN listener without unlocking it', () => {
  const player = withPin('1234');
  assert.equal(Common.hasPin(player), true);
  assert.equal(Common.isUnlocked(player), false);
  const saved = { ...player.attributes };
  const vault = { player, allow: null, source: 'seed-vault' };
  Settings.canBank(vault);
  assert.equal(vault.allow, null, 'the PIN listener leaves the Vault query unanswered');
  assert.deepEqual(player.attributes, saved, 'the PIN state is unchanged');
  assert.equal(player.interface, -1, 'no keypad is opened');
  assert.equal(player.amount, null);
  assert.deepEqual(player.messages, []);
  assert.equal(Common.isUnlocked(player), false);
  const other = { player, allow: null, source: 'servant' };
  Settings.canBank(other);
  assert.equal(other.allow, false, 'a different remote bank query is still refused');
  assert.equal(player.messages.at(-1), 'You need to enter your Bank PIN at a bank first.');
  assert.equal(player.interface, -1);
});

test("deposit boxes need no PIN; any other check while locked is refused; the keypad's Exit does nothing", () => {
  const player = withPin("1234");
  const deposit = { player, allow: null, source: "deposit-box" };
  Settings.canBank(deposit);
  assert.equal(deposit.allow, null);
  const servant = { player, allow: null };
  Settings.canBank(servant);
  assert.equal(servant.allow, false);
  assert.equal(player.interface, -1, "no keypad for a remote check");
  assert.equal(player.messages.at(-1), "You need to enter your Bank PIN at a bank first.");
  Settings.canBank({ player, allow: null, source: "open" });
  enter(player, String(Keypad.EXIT_ANSWER));
  assert.equal(Common.get(player, "failures") || 0, 0, "not a wrong entry");
  assert.equal(Common.isUnlocked(player), false);
});

test("the offline window starts only from a session that entered the PIN", () => {
  const player = withPin("1234");
  Settings.show(player);
  Settings.canBank({ player, allow: null, source: "open" });
  player.interface = 14;
  Common.set(player, "stayUnlocked", true);
  Settings.logout({ player });
  time += 60 * 1000;
  Settings.login({ player });
  assert.equal(Common.isUnlocked(player), false, "a password-only session cannot unlock itself");
});

test("the offline window never unlocks a login from another address", () => {
  const player = withPin("1234");
  let host = "203.0.113.5";
  player.getHostAddress = () => host;
  Common.set(player, "stayUnlocked", true);
  Common.unlock(player);
  Settings.logout({ player });
  assert.notEqual(Common.get(player, "logoutHost"), "", "where the session logged out from is kept");
  assert.ok(!String(Common.get(player, "logoutHost")).includes(host), "as a hash, not the address");
  host = "198.51.100.7";
  time += 60 * 1000;
  Settings.login({ player });
  assert.equal(Common.isUnlocked(player), false, "another address: locked at once");
  // The same address within the window still stays unlocked.
  host = "203.0.113.5";
  Common.unlock(player);
  Settings.logout({ player });
  time += 60 * 1000;
  Settings.login({ player });
  assert.equal(Common.isUnlocked(player), true);
});

test("the host key needs the server's secret, so a save file cannot be tried against every address", () => {
  const player = withPin("1234");
  const host = "203.0.113.5";
  player.getHostAddress = () => host;
  Common.set(player, "stayUnlocked", true);
  Common.unlock(player);
  Settings.logout({ player });
  const saved = Common.get(player, "logoutHost");
  const secretFile = path.join(secretDir, 'bank-pin-host.key');
  const secret = fs.readFileSync(secretFile, 'utf8').trim();
  assert.match(secret, /^[0-9a-f]{64}$/, "a random secret is made once, outside the save");
  // What a save file alone allows: the name and a guessed address.
  const unsalted = crypto.createHash('sha256').update(`bank-pin-host:pintest:${host}`).digest('hex');
  assert.notEqual(saved, unsalted, "the name and address alone do not give the key");
  assert.equal(saved, crypto.createHmac('sha256', secret).update(`bank-pin-host:pintest:${host}`).digest('hex'));
  // A restart reads the same secret back, so the window still works across it.
  Common.setHostSecretFile(secretFile);
  time += 60 * 1000;
  Settings.login({ player });
  assert.equal(Common.isUnlocked(player), true);
  // A key saved before the secret (name-salted SHA-256) no longer matches: the PIN is asked once.
  Settings.logout({ player });
  Common.set(player, "logoutHost", unsalted);
  time += 60 * 1000;
  Settings.login({ player });
  assert.equal(Common.isUnlocked(player), false);
});

// writeFileSync's mode only applies when it creates the file, so an invalid key is replaced by a new
// owner-only file renamed over it: the new secret is never written into the old file under its old mode.
test("an invalid host key file is replaced by a new owner-only (0600) file, never rewritten in place", (t) => {
  const secretFile = path.join(secretDir, 'bank-pin-host-rewrite.key');
  fs.writeFileSync(secretFile, 'not a secret\n', { mode: 0o644 });
  const writes = [];
  const renames = [];
  const writeFileSync = fs.writeFileSync;
  const renameSync = fs.renameSync;
  t.mock.method(fs, 'writeFileSync', (file, data, options) => { writes.push([file, options]); return writeFileSync(file, data, options); });
  t.mock.method(fs, 'renameSync', (from, to) => { renames.push([from, to]); return renameSync(from, to); });
  Common.setHostSecretFile(secretFile);
  const player = withPin("1234");
  player.getHostAddress = () => "203.0.113.5";
  Common.hostKey(player);
  assert.match(fs.readFileSync(secretFile, 'utf8').trim(), /^[0-9a-f]{64}$/, "the invalid secret is replaced");
  assert.equal(writes.length, 1);
  const [temp, options] = writes[0];
  assert.notEqual(temp, secretFile, "the old file is not written in place");
  assert.equal(options.mode, 0o600);
  assert.equal(options.flag, 'wx', "the secret goes into a file made new, so its mode applies");
  assert.deepEqual(renames, [[temp, secretFile]]);
  assert.equal(fs.existsSync(temp), false);
  // Windows keeps no POSIX mode bits to read back.
  if (process.platform !== 'win32') assert.equal(fs.statSync(secretFile).mode & 0o777, 0o600);
  // A valid file is read as it is: no rewrite.
  writes.length = 0;
  renames.length = 0;
  Common.setHostSecretFile(secretFile);
  Common.hostKey(player);
  assert.deepEqual(writes, []);
  assert.deepEqual(renames, []);
  Common.setHostSecretFile(path.join(secretDir, 'bank-pin-host.key'));
});

test("a host key secret that cannot be moved into place warns it was not saved and leaves no temp file", (t) => {
  const secretFile = path.join(secretDir, 'bank-pin-host-unsaved.key');
  t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' }); });
  const warnings = [];
  t.mock.method(console, 'warn', (line) => warnings.push(line));
  Common.setHostSecretFile(secretFile);
  const player = withPin("1234");
  player.getHostAddress = () => "203.0.113.5";
  const key = Common.hostKey(player);
  assert.match(key, /^[0-9a-f]{64}$/, "a secret for this run still gives a key");
  assert.equal(fs.existsSync(secretFile), false);
  assert.deepEqual(fs.readdirSync(secretDir).filter((name) => name.startsWith('bank-pin-host-unsaved.key.')), []);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /could not save the host key secret/);
  Common.setHostSecretFile(path.join(secretDir, 'bank-pin-host.key'));
});

test("settings buttons act only with the screen open, from the layer shown, and with the PIN", () => {
  const player = withPin("1234");
  click(player, u().settings.hasPinDelay);
  assert.equal(Common.delayDays(player), 3, "screen not open: nothing");
  Settings.show(player);
  click(player, u().settings.setPin);
  assert.equal(player.interface, 14, "Set a PIN is not on the has-a-PIN layer");
  assert.equal(Common.pendingPin(player), false);
  click(player, u().settings.hasPinDelay);
  assert.equal(player.interface, 213, "the PIN first");
  enter(player, "9999");
  assert.equal(Common.delayDays(player), 3, "wrong PIN: unchanged");
});

// The other locks (Wiki: "Situations requiring a PIN"): "bank-pin:guard" and the point shops.
test('the guard: no PIN or an entered one passes; a locked PIN asks under the feature title, then resumes once', () => {
  const Guard = require('../plugins/interface/bankpin/Guard.BankPin');
  Guard.attach({ onCustomEvent() {}, onCanShop() {} }, { onForgotten: Settings.deleteAfterDelay });
  const free = fakePlayer();
  const open = { player: free, feature: 'grand-exchange', resume: () => assert.fail('no keypad, no resume') };
  Guard.guard(open);
  assert.equal(open.locked, undefined, 'no PIN: nothing asked');

  const player = withPin('2468');
  let resumed = 0;
  let request = { player, feature: 'grand-exchange', resume: () => resumed++ };
  Guard.guard(request);
  assert.equal(request.locked, true);
  assert.equal(player.interface, 213);
  assert.equal(player.strings[u().keypad.title], 'Grand Exchange', 'recorded (rsprox 3250)');
  assert.equal(shown(player, u().keypad.forgotten), true, '"I don\'t know it." is offered');
  enter(player, '1357');
  tick(2);
  assert.equal(resumed, 0, 'a wrong PIN opens nothing');
  Guard.guard(request = { player, feature: 'bond', resume: () => resumed++ });
  assert.equal(player.strings[u().keypad.title], 'Old School Bonds', 'recorded (rsprox 1375)');
  enter(player, '2468');
  assert.equal(player.messages.at(-1), 'You have correctly entered your PIN.');
  // As live (rsprox-689-rev229): the guarded feature's correct PIN plays synth 2274 too.
  assert.ok(player.sounds.includes(2274), 'synth 2274 plays on a guarded correct PIN');
  assert.equal(resumed, 1, 'on the same tick (rsprox-689-rev229 t40)');
  tick(3);
  assert.equal(resumed, 1, 'once');
  const next = { player, feature: 'stash', resume: () => assert.fail('already entered') };
  Guard.guard(next);
  assert.equal(next.locked, undefined, 'entered once for the session');
  const bank = { player, allow: null, source: 'open' };
  Settings.canBank(bank);
  assert.equal(bank.allow, null, 'the bank too');
});

test('Fossil Storage, Customise-boat, the costume room, a servant and the Leagues shop ask under their recorded titles', () => {
  const Guard = require('../plugins/interface/bankpin/Guard.BankPin');
  // rsprox.net 712 t650, 934 t354, 2808 t23, 303 t73; the Leagues title is from a league world's local recording.
  for (const [feature, title] of [['fossil-storage', 'Fossil Storage'], ['customise-boat', 'Shipyard'], ['poh-costume-room', 'Housing Security System'],
    ['servant', 'Bank of Gielinor']]) {
    const player = withPin('1111');
    Guard.guard({ player, feature, resume() {} });
    assert.equal(player.strings[u().keypad.title], title);
  }
  const player = withPin('1111'), event = { player, shopId: 1450, allow: null };
  Guard.canShop(event);
  assert.equal(event.allow, false);
  assert.equal(player.strings[u().keypad.title], 'Leagues Rewards Shop');
});

test('an unlisted feature shows the bank title; a locked-out player gets no keypad', () => {
  const Guard = require('../plugins/interface/bankpin/Guard.BankPin');
  const player = withPin('1111');
  Guard.guard({ player, feature: 'reward-cart' });
  assert.equal(player.strings[u().keypad.title], 'Bank of Gielinor');
  Common.set(player, 'lockedUntil', time + 10_000);
  player.interface = -1;
  const request = { player, feature: 'reward-cart' };
  Guard.guard(request);
  assert.equal(request.locked, true, 'still refused');
  assert.equal(player.interface, -1, 'no keypad while locked out');
});

test('the point shops the Wiki lists ask for a locked PIN; other shops do not', () => {
  const Guard = require('../plugins/interface/bankpin/Guard.BankPin');
  const player = withPin('4321');
  const general = { player, shopId: 1027, allow: null };
  Guard.canShop(general);
  assert.equal(general.allow, null);
  const lms = { player, shopId: 1449, allow: null };
  Guard.canShop(lms);
  assert.equal(lms.allow, false);
  assert.equal(player.interface, 213);
});

test('a bond asks for a locked PIN before its Redeem options', () => {
  const Guard = require('../plugins/interface/bankpin/Guard.BankPin');
  const Bonds = require('../plugins/items/Bonds.plugin');
  const actions = {};
  let prompts = 0;
  Bonds.register(new Proxy({
    core,
    onItemAction: (name, handlers) => { actions[name] = handlers; },
    emitCustomEvent: (name, request) => { if (name === 'bank-pin:guard') Guard.guard(request); },
    sendMultiChatboxPrompt: () => { prompts++; },
  }, { get: (target, key) => target[key] ?? (() => {}) }));
  const player = withPin('9999');
  player.getInventory = () => ({ getAmount: () => 1, getItems: () => [] });
  actions['Old school bond'].Redeem({ player });
  assert.equal(prompts, 0);
  assert.equal(player.strings[u().keypad.title], 'Old School Bonds');
  enter(player, '9999');
  tick();
  assert.equal(prompts, 1, 'the options after the PIN');
});

function farmingStorage(t, { pin = true } = {}) {
  const Guard = require('../plugins/interface/bankpin/Guard.BankPin');
  require('../plugins/skills/farming/Core.Farming').init({ core });
  const Patches = require('../plugins/skills/farming/Patches.Farming');
  const Guild = require('../plugins/skills/farming/Guild.Farming');
  const Services = require('../plugins/skills/farming/Services.Farming');
  require('../plugins/skills/farming/Data.Farming').initializeFarmingData();
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const owner = new Player(null);
  const sender = new Proxy({}, { get: () => () => sender });
  owner.getPacketSender = () => sender;
  const inventory = owner.getInventory();
  const player = pin ? withPin('2468') : fakePlayer();
  const mounted = new Set(), nativeSender = player.getPacketSender();
  Object.assign(nativeSender, {
    sendInterface(id) { player.interface = id; mounted.add(id); return this; },
    sendInterfaceRemoval() { player.interface = -1; mounted.clear(); return this; },
    sendSubInterface(_target, id) { mounted.add(id); return this; },
    sendVarbit() { return this; }, sendInterfaceFlagsRange() { return this; }, sendInterfaceScript() { return this; },
    sendTypedMessage() { return this; },
    isSubInterfaceOpen: id => mounted.has(id),
  });
  player.getPacketSender = () => nativeSender;
  player.getDialogueManager ??= () => ({ startDialogues() {} });
  player.getHitpoints = () => owner.getHitpoints();
  player.getStatus = () => core.PlayerStatus.NONE;
  player.isNeedsPlacement = () => false;
  player.isTeleportingReturn = () => false;
  player.getForceMovement = () => null;
  player.busy = () => false;
  player.setInterfaceId = id => { player.interface = id; return player; };
  let location = new core.Location(1240, 3720, 0);
  player.getLocation = () => location;
  player.getInventory = () => inventory;
  const target = { getLocation: () => new core.Location(1241, 3720, 0) };
  const menus = [], features = [];
  t.mock.method(Patches, 'choose', (_, entries) => menus.push(entries));
  t.mock.method(core.PluginManager, 'emitCustomEvent', (name, request) => {
    if (name === 'bank-pin:guard') { features.push(request.feature); Guard.guard(request); }
  });
  const vault = () => Guild.guildObject({ player, object: target, definition: { getName: () => 'Seed Vault' } });
  const leprechaun = action => Services.farmingNpc({ player, npc: target, clickType: 1,
    definition: { getName: () => 'Tool Leprechaun', getActions: () => [action] } });
  const spade = core.ItemIdentifiers.SPADE;
  const useTool = (itemId = spade) => Services.farmingItemOnNpc({ player, target, itemId, slot: 0,
    definition: { getName: () => 'Tool Leprechaun' } });
  return { player, inventory, Patches, Services, target, menus, features, vault, leprechaun, useTool, spade,
    leave: () => { location = new core.Location(3200, 3200, 0); } };
}

// Native Seed Vault PIN integration lives in farming-seed-vault-interface.test.cjs.


for (const action of ['Exchange', 'Deposit-all']) test(`Tool Leprechaun ${action} waits for the PIN`, t => {
  const f = farmingStorage(t);
  f.inventory.add(new core.Item(f.spade), false);
  f.leprechaun(action);
  assert.equal(f.player.interface, 213);
  assert.equal(f.player.getAttribute(f.Patches.FARM_ATTRIBUTE), undefined);
  assert.equal(f.inventory.getAmount(f.spade), 1);
  assert.deepEqual(f.features, ['tool-leprechaun']);
  enter(f.player, '2468');
  tick();
  if (action === 'Deposit-all') {
    assert.equal(f.inventory.getAmount(f.spade), 0);
    assert.equal(f.Patches.farmFor(f.player).tools[f.spade], 1);
  } else assert.equal(f.player.interface, 125, 'the native equipment store opens after the PIN');
});

test('using a tool on the leprechaun cannot bypass the PIN', t => {
  const f = farmingStorage(t);
  f.inventory.add(new core.Item(f.spade), false);
  f.useTool();
  assert.equal(f.player.interface, 213);
  assert.equal(f.inventory.getAmount(f.spade), 1);
  enter(f.player, '2468');
  tick();
  assert.equal(f.inventory.getAmount(f.spade), 0);
  assert.equal(f.Patches.farmFor(f.player).tools[f.spade], 1);
});

for (const action of ['vault', 'leprechaun', 'useTool']) test(`PIN resume rechecks proximity for ${action}`, t => {
  const f = farmingStorage(t);
  f.inventory.add(new core.Item(f.spade), false);
  if (action === 'leprechaun') f.leprechaun('Deposit-all'); else f[action]();
  assert.equal(f.player.interface, 213);
  f.leave();
  enter(f.player, '2468');
  tick();
  assert.equal(f.menus.length, 0);
  assert.equal(f.inventory.getAmount(f.spade), 1);
  assert.equal(f.player.getAttribute(f.Patches.FARM_ATTRIBUTE), undefined);
});

test('a changed inventory slot is not deposited by a delayed PIN resume', t => {
  const f = farmingStorage(t);
  f.inventory.add(new core.Item(f.spade), false);
  f.useTool();
  assert.equal(f.player.interface, 213);
  f.inventory.deleteAtSlot(0, 1, false);
  f.inventory.add(new core.Item(core.ItemIdentifiers.RAKE), false);
  enter(f.player, '2468');
  tick();
  assert.equal(f.inventory.getAmount(core.ItemIdentifiers.RAKE), 1);
  assert.equal(f.player.getAttribute(f.Patches.FARM_ATTRIBUTE), undefined);
});

test('a farmer without a PIN can access Tool Leprechaun storage normally', t => {
  const f = farmingStorage(t, { pin: false });
  f.inventory.add(new core.Item(f.spade), false);
  f.leprechaun('Deposit-all');
  assert.equal(f.inventory.getAmount(f.spade), 0);
  assert.equal(f.Patches.farmFor(f.player).tools[f.spade], 1);
});

// Native Seed Vault PIN integration lives in farming-seed-vault-interface.test.cjs.


test('produce noting does not access stored tools or prompt for a PIN', t => {
  const f = farmingStorage(t), id = core.ItemIdentifiers.POTATO;
  const note = core.CacheDefinitions.getItem(id).note;
  f.inventory.add(new core.Item(id, 3), false);
  f.Services.farmingItemOnNpc({ player: f.player, target: f.target, itemId: id, slot: 0,
    definition: { getName: () => 'Tool Leprechaun' } });
  assert.deepEqual(f.features, []);
  assert.equal(f.inventory.getAmount(id), 0);
  assert.equal(f.inventory.getAmount(note), 3);
  assert.equal(Common.isUnlocked(f.player), false);
});

test('every ordinary watering-can state requires a PIN before a tool deposit', t => {
  const Data = require('../plugins/skills/farming/Data.Farming');
  for (const name of ['Watering can', ...Array.from({ length: 8 }, (_, i) => `Watering can(${i + 1})`)]) {
    const f = farmingStorage(t), id = Data.itemId(name);
    f.inventory.add(new core.Item(id), false);
    f.useTool(id);
    assert.equal(f.player.interface, 213, name);
    assert.equal(f.inventory.getAmount(id), 1, name);
    assert.equal(f.player.getAttribute(f.Patches.FARM_ATTRIBUTE), undefined, name);
    enter(f.player, '2468');
    tick();
    assert.equal(f.inventory.getAmount(id), 0, name);
    assert.equal(f.Patches.farmFor(f.player).tools[id], 1, name);
  }
});

test('the guard resumes `delay` ticks after the right PIN: at once without one', () => {
  const Guard = require('../plugins/interface/bankpin/Guard.BankPin');
  const now = withPin('1111');
  let resumed = 0;
  Guard.guard({ player: now, feature: 'grand-exchange', delay: 0, resume: () => resumed++ });
  enter(now, '1111');
  assert.equal(resumed, 1, 'the collection box opens with the correct-PIN line');
  const later = withPin('2222');
  Guard.guard({ player: later, feature: 'grand-exchange', delay: 2, resume: () => resumed++ });
  enter(later, '2222');
  tick();
  assert.equal(resumed, 1);
  tick();
  assert.equal(resumed, 2);
});
