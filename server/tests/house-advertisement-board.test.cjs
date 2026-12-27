// The house advertisement board: advertising, the listing rows, removal and entering from a row.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { GameObject } = require('../dist/game/entity/impl/object/GameObject');
const { ObjectDefinition } = require('../dist/game/definition/ObjectDefinition');
const { OptionDialogue } = require('../dist/game/model/dialogues/entries/impl/OptionDialogue');
const { StatementDialogue } = require('../dist/game/model/dialogues/entries/impl/StatementDialogue');

const ROW_SCRIPT = 3110;
const YANILLE = 6;
let core, House, api, boardId, boardGroup, advertisingVarbit, locationVarbit;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  ObjectDefinition.init();
  core = PluginManager.getCoreApi();
  api = PluginManager.createApi('HouseAdvertisementBoardTest');
  require('../plugins/skills/construction/Core.Construction').init(api);
  House = require('../plugins/skills/construction/House.Construction');
  House.attach(api);
  boardId = core.CacheDefinitions.getLocId('poh_board_yanille');
  boardGroup = core.CacheDefinitions.getInterfaceId('poh_board');
  advertisingVarbit = core.CacheDefinitions.getVarbitId('poh_board_advertising');
  locationVarbit = core.CacheDefinitions.getVarbitId('poh_board_last_loc');
});

function actor(t, username, { level = 99, location = YANILLE } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
    send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(username);
  player.setAttribute('bot-skip-persistence', true);
  player.getSkillManager().setMaxLevels(core.Skill.CONSTRUCTION, level, false)
    .setExperiences(core.Skill.CONSTRUCTION, core.SkillManager.getExperienceForLevel(level), false)
    .setCurrentLevel(core.Skill.CONSTRUCTION, level, false);
  const save = require('../plugins/skills/construction/Instance.Construction').createDefaultHouseSave();
  save.location = location;
  player.setAttribute('construction:house', save);
  const sender = player.getPacketSender(), scripts = [], varbits = new Map(), messages = [];
  t.mock.method(sender, 'sendClientScript', (id, ...args) => { scripts.push([id, ...args]); return sender; });
  t.mock.method(sender, 'sendVarbit', (id, value) => { varbits.set(id, value); return sender; });
  t.mock.method(player, 'sendMessage', (text) => { messages.push(text); });
  t.after(() => {
    try { PluginManager.emitPlayerLogout({ player, username: player.getUsername() }); } finally { core.World.getPlayers().remove(player); }
  });
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  return { player, scripts, varbits, messages, connection };
}

function boardClick(player, clickType) {
  const location = new core.Location(2544, 3096, 0);
  const object = new GameObject(boardId, location, 10, 0, null);
  const definition = ObjectDefinition.forPlayer(boardId, player) ?? ObjectDefinition.forId(boardId);
  assert.equal(PluginManager.emitObjectInteraction({ player, object, definition, objectId: boardId,
    clickType, location: { x: 2544, y: 3096, z: 0 }, handled: false }), true);
}

function boardButton(player, componentName) {
  const uid = core.CacheDefinitions.getComponentId(`poh_board:${componentName}`);
  assert.equal(PluginManager.emitInterfaceActionClick({ player, buttonId: uid, groupId: boardGroup, childId: uid & 0xffff,
    action: 1, slot: -1, itemId: -1, handled: false }), true);
}

function question(player) {
  const current = player.getDialogueManager().getCurrent();
  assert.ok(current instanceof OptionDialogue, 'a question is open');
  return [current.getTitle(), current.getOptions().join('|')];
}

function messageBox(player) {
  const current = player.getDialogueManager().getCurrent();
  assert.ok(current instanceof StatementDialogue, 'a message box is open');
  return current.getText();
}

function advertise(who) {
  boardClick(who.player, 2);
  assert.deepEqual(question(who.player), ['Advertise your house on the board?', 'Yes.|No.']);
  who.player.getDialogueManager().handleOption(1);
}

/** The rows of the last board load: [row, text, board location]. */
function rows(who) {
  const sent = who.scripts.filter(([id]) => id === ROW_SCRIPT);
  return sent.slice(-200).map(([, row, text, location]) => [row, text, location]);
}

test('advertising asks first, then lists the house with the recorded row format', (t) => {
  const owner = actor(t, 'advowner');
  advertise(owner);
  assert.equal(owner.varbits.get(advertisingVarbit), 1);
  assert.deepEqual(owner.messages, ['Your house is now being advertised on the noticeboard.']);
  assert.equal(messageBox(owner.player), 'Your house is now being advertised on the noticeboard for the next 30 minutes. If your house is closed or you log off, your advert will be removed.');
  assert.equal(House.houseFor(owner.player), null, 'advertising does not take the owner into the house');

  const viewer = actor(t, 'advviewer');
  boardClick(viewer.player, 1);
  assert.equal(viewer.player.getInterfaceId(), boardGroup);
  assert.equal(viewer.varbits.get(locationVarbit), YANILLE);
  const listed = rows(viewer);
  assert.equal(listed.length, 200);
  assert.deepEqual(listed.map(([row]) => row), Array.from({ length: 200 }, (_, i) => i + 1));
  assert.match(listed[0][1], /^advowner\|6\|99\|N\|0\|0\|0\|0\|N\|\d+\|$/);
  assert.equal(listed[0][2], YANILLE);
  assert.ok(listed.slice(1).every(([, text, location]) => text === '' && location === YANILLE));
});

test('houses from other towns are listed too', (t) => {
  const owner = actor(t, 'rimowner', { location: 1 });
  advertise(owner);
  const viewer = actor(t, 'rimviewer');
  boardClick(viewer.player, 1);
  assert.ok(rows(viewer).some(([, text]) => text.startsWith('rimowner|1|')));
});

test('advertising again within 30 minutes is refused', (t) => {
  const owner = actor(t, 'advagain');
  advertise(owner);
  boardClick(owner.player, 1);
  boardButton(owner.player, 'addremove');
  owner.player.getDialogueManager().handleOption(1); // Remove your advert? Yes.
  boardClick(owner.player, 2);
  assert.equal(messageBox(owner.player), 'You can only advertise once every 30 minutes. You have 30 minutes(s) before you can advertise again.');
});

test('Add/Remove House removes the advert and reopens the board', (t) => {
  const owner = actor(t, 'advremove');
  advertise(owner);
  boardClick(owner.player, 1);
  assert.ok(rows(owner).some(([, text]) => text.startsWith('advremove|')));
  boardButton(owner.player, 'addremove');
  assert.equal(owner.varbits.get(locationVarbit), 0);
  assert.deepEqual(question(owner.player), ['Remove your advert?', 'Yes.|No.']);
  owner.player.getDialogueManager().handleOption(1);
  assert.equal(owner.varbits.get(advertisingVarbit), 0);
  assert.equal(owner.messages.at(-1), 'Your house is no longer being advertised.');
  assert.equal(owner.player.getInterfaceId(), boardGroup);
  assert.equal(owner.varbits.get(locationVarbit), YANILLE);
  assert.ok(rows(owner).every(([, text]) => !text.startsWith('advremove|')));
});

test('Add/Remove House without an advert asks to advertise', (t) => {
  const owner = actor(t, 'advbutton');
  boardClick(owner.player, 1);
  boardButton(owner.player, 'addremove');
  assert.equal(owner.varbits.get(locationVarbit), 0);
  assert.deepEqual(question(owner.player), ['Advertise your house on the board?', 'Yes.|No.']);
  owner.player.getDialogueManager().handleOption(2);
  assert.equal(owner.varbits.get(advertisingVarbit), undefined);
});

test('a Construction level under 50 cannot advertise', (t) => {
  const owner = actor(t, 'advlow', { level: 49 });
  advertise(owner);
  assert.equal(owner.varbits.get(advertisingVarbit), undefined);
  const viewer = actor(t, 'advlowview');
  boardClick(viewer.player, 1);
  assert.ok(rows(viewer).every(([, text]) => !text.startsWith('advlow|')));
});

test('the advert stays while the owner comes and goes, and ends when they log out', (t) => {
  const owner = actor(t, 'advleave');
  advertise(owner);
  House.enterHouse(owner.player, false);
  assert.ok(House.houseFor(owner.player));
  House.releaseHouse(owner.player, true);
  const viewer = actor(t, 'advleaveview');
  boardClick(viewer.player, 1);
  assert.ok(rows(viewer).some(([, text]) => text.startsWith('advleave|')));
  PluginManager.emitPlayerLogout({ player: owner.player, username: owner.player.getUsername() });
  assert.equal(owner.varbits.get(advertisingVarbit), 0);
  boardButton(viewer.player, 'refresh_button');
  assert.ok(rows(viewer).every(([, text]) => !text.startsWith('advleave|')));
});

test('the advert ends after 30 minutes', (t) => {
  const owner = actor(t, 'advexpire');
  advertise(owner);
  House.enterHouse(owner.player, false); // active at the 15- and 18-minute checks
  for (let tick = 0; tick < 2999; tick++) core.TaskManager.process();
  assert.equal(owner.varbits.get(advertisingVarbit), 1);
  for (let tick = 0; tick < 2; tick++) core.TaskManager.process();
  assert.equal(owner.varbits.get(advertisingVarbit), 0);
});

// Wiki (House Advertisement): the ad checks every 15 minutes whether the house is active; warnings at 3, 2 and 1
// minutes, and only the moment of the check counts. Recorded (rsprox_transcripts/229/911038.txt): the warnings 1500,
// 1600 and 1700 ticks after placing, the removal at 1800.
const warning = (minutes) => `<col=ff0000>Your house advertisement will be removed from the board in ${minutes} minute${minutes === 1 ? '' : 's'} if your house remains inactive or locked.</col>`;
function ticks(n) { for (let tick = 0; tick < n; tick++) core.TaskManager.process(); }

test('an inactive house is warned at 15 minutes and taken off the board at 18', (t) => {
  const owner = actor(t, 'advidle');
  advertise(owner);
  owner.messages.length = 0;
  ticks(1499);
  assert.deepEqual(owner.messages, []);
  ticks(1);
  assert.deepEqual(owner.messages, [warning(3)]);
  ticks(100);
  assert.deepEqual(owner.messages, [warning(3), warning(2)]);
  ticks(100);
  assert.deepEqual(owner.messages, [warning(3), warning(2), warning(1)]);
  ticks(99);
  assert.equal(owner.varbits.get(advertisingVarbit), 1);
  ticks(1);
  assert.equal(owner.varbits.get(advertisingVarbit), 0);
  assert.equal(owner.messages.at(-1), 'Your house is no longer being advertised.');
  const viewer = actor(t, 'advidleview');
  boardClick(viewer.player, 1);
  assert.ok(rows(viewer).every(([, text]) => !text.startsWith('advidle|')));
  ticks(1300);
  assert.equal(owner.messages.length, 4, 'nothing more after the removal');
});

test('a house that is active at the second check keeps its advert, warnings or not', (t) => {
  const owner = actor(t, 'advwake');
  advertise(owner);
  owner.messages.length = 0;
  ticks(1500);
  assert.deepEqual(owner.messages, [warning(3)]);
  House.enterHouse(owner.player, false);
  ticks(300);
  assert.deepEqual(owner.messages, [warning(3), warning(2), warning(1)], 'the warnings still run; only the check counts');
  assert.equal(owner.varbits.get(advertisingVarbit), 1);
  const busy = actor(t, 'advbusy');
  advertise(busy);
  House.enterHouse(busy.player, false);
  busy.messages.length = 0;
  ticks(1800);
  assert.deepEqual(busy.messages, [], 'an active house is not warned');
  assert.equal(busy.varbits.get(advertisingVarbit), 1);
});

test('a locked house is warned and taken off even with its owner inside', (t) => {
  const owner = actor(t, 'advlockidle');
  advertise(owner);
  House.enterHouse(owner.player, false);
  exitPortalClick(owner.player, 2); // Lock
  assert.equal(House.houseFor(owner.player).save.locked, true);
  owner.messages.length = 0;
  ticks(1500);
  assert.deepEqual(owner.messages, [warning(3)]);
  ticks(300);
  assert.equal(owner.varbits.get(advertisingVarbit), 0);
  assert.equal(owner.messages.at(-1), 'Your house is no longer being advertised.');
});

test('a removed and replaced advert is checked on its own clock', (t) => {
  const owner = actor(t, 'advreplace');
  advertise(owner);
  boardClick(owner.player, 1);
  boardButton(owner.player, 'addremove');
  owner.player.getDialogueManager().handleOption(1); // Remove your advert? Yes.
  owner.messages.length = 0;
  ticks(1800);
  assert.deepEqual(owner.messages, [], 'the removed advert is not checked');
});

test('entering from a row visits that house', async (t) => {
  const owner = actor(t, 'advhost');
  advertise(owner);
  House.enterHouse(owner.player, false);
  const house = House.houseFor(owner.player);
  const viewer = actor(t, 'advguest');
  boardClick(viewer.player, 1);
  await viewer.connection.dispatch([{ type: 'dialogue_input', value: 'advhost' }]);
  viewer.connection.processTurnPackets();
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
  assert.equal(House.houseFor(viewer.player), house);
});

test('a guest can enter an advertised house its owner has not opened', async (t) => {
  const owner = actor(t, 'advaway');
  advertise(owner);
  assert.equal(House.houseFor(owner.player), null);
  const guest = actor(t, 'advawayguest');
  await enterRow(guest, 'advaway');
  const house = House.houseFor(guest.player);
  assert.ok(house, 'the guest is in a house');
  assert.equal(house.owner, owner.player);
  assert.equal(House.houseFor(owner.player), null, 'the owner stays where they were');
  assert.deepEqual(guest.messages, []);
});

test('a renamed owner is listed and visited by display name, or by the held earlier one', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'house-names-'));
  const { DisplayNames } = core, before = process.env[DisplayNames.FILE_ENV];
  process.env[DisplayNames.FILE_ENV] = path.join(dir, 'display-names.json');
  DisplayNames.reset();
  t.after(() => {
    if (before === undefined) delete process.env[DisplayNames.FILE_ENV]; else process.env[DisplayNames.FILE_ENV] = before;
    DisplayNames.reset();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const owner = actor(t, 'advlogin');
  const rename = (name, holdMs) => { DisplayNames.set('advlogin', name, Date.now(), holdMs); owner.player.setDisplayName(name); };
  rename('First Name', 0);
  rename('Second Name', 60_000);
  advertise(owner);
  House.enterHouse(owner.player, false);
  const house = House.houseFor(owner.player);
  const visitor = actor(t, 'advvisitor');
  await enterRow(visitor, 'Second Name');
  assert.ok(House.houseFor(visitor.player) === house, 'entered from the row');
  for (const [name, expected] of [['first name', house], ['advlogin', null]]) {
    const friend = actor(t, `adv${expected ? 'held' : 'login'}guest`);
    const id = require('../plugins/skills/construction/Estate.Construction').HOUSE_LOCATIONS.find(place => place.id === YANILLE).portal;
    const location = friend.player.getLocation();
    PluginManager.emitObjectInteraction({ player: friend.player, object: new GameObject(id, location, 10, 0, null),
      definition: ObjectDefinition.forId(id), objectId: id, clickType: 4,
      location: { x: location.getX(), y: location.getY(), z: location.getZ() }, handled: false });
    await friend.connection.dispatch([{ type: 'dialogue_input', value: name }]);
    friend.connection.processTurnPackets();
    for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
    assert.ok(House.houseFor(friend.player) === expected, `${name}: ${friend.messages}`);
  }
});

async function enterRow(who, name) {
  boardClick(who.player, 1);
  assert.ok(rows(who).some(([, text]) => text.startsWith(`${name}|`)), `${name} is listed`);
  await who.connection.dispatch([{ type: 'dialogue_input', value: name }]);
  who.connection.processTurnPackets();
  for (let tick = 0; tick < 3; tick++) core.TaskManager.process();
}

function exitPortalClick(player, clickType) {
  const id = core.CacheDefinitions.getLocId('poh_exit_portal');
  const object = new GameObject(id, player.getLocation(), 10, 0, null);
  const definition = ObjectDefinition.forId(id);
  PluginManager.emitObjectInteraction({ player, object, definition, objectId: id, clickType,
    location: { x: player.getLocation().getX(), y: player.getLocation().getY(), z: player.getLocation().getZ() }, handled: false });
}

test('a locked house stays listed but cannot be entered', async (t) => {
  const owner = actor(t, 'advlocked');
  advertise(owner);
  House.enterHouse(owner.player, false);
  const house = House.houseFor(owner.player);
  exitPortalClick(owner.player, 2); // Lock
  assert.equal(house.save.locked, true);
  assert.equal(owner.varbits.get(advertisingVarbit), 1, 'locking keeps the advert');
  const viewer = actor(t, 'advlockview');
  await enterRow(viewer, 'advlocked');
  assert.equal(House.houseFor(viewer.player), null);
  assert.deepEqual(viewer.messages, ['advlocked has locked his house to visitors.']);
});

test("a house whose owner's privacy shuts the viewer out stays listed but cannot be entered", async (t) => {
  const owner = actor(t, 'advprivate');
  advertise(owner);
  House.enterHouse(owner.player, false);
  owner.player.getRelations().setChatModes(0, 2, 0); // private chat off
  const viewer = actor(t, 'advprivview');
  const typed = [];
  t.mock.method(viewer.player.getPacketSender(), 'sendTypedMessage', (type, text) => { typed.push([type, text]); });
  await enterRow(viewer, 'advprivate');
  assert.equal(House.houseFor(viewer.player), null);
  assert.deepEqual(typed, [[4, 'That player is offline, or has privacy mode enabled.']]);
  assert.deepEqual(viewer.messages, []);
});

// rsprox_transcripts/229/00247.txt: the open board reloads every 50 ticks from opening (hourglass -1, then
// sandtimer_30secs); a Refresh click at 2740 reloaded at once without moving the next reload (2786).
test('the open board reloads its rows every 50 ticks until it closes', (t) => {
  const owner = actor(t, 'advreload');
  advertise(owner);
  const viewer = actor(t, 'advreloadview');
  const sender = viewer.player.getPacketSender(), anims = [];
  t.mock.method(sender, 'sendInterfaceAnimation', (uid, anim) => { anims.push(anim); return sender; });
  const loads = () => viewer.scripts.filter(([id, row]) => id === ROW_SCRIPT && row === 1).length;
  const tick = (n) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };
  boardClick(viewer.player, 1);
  assert.equal(loads(), 1);
  tick(30);
  boardButton(viewer.player, 'refresh_button');
  assert.equal(loads(), 2, 'Refresh reloads at once');
  tick(19);
  assert.equal(loads(), 2);
  tick(1);
  assert.equal(loads(), 3, 'the reload 50 ticks after opening, not after the Refresh');
  const sandtimer = core.CacheDefinitions.getSeqId('sandtimer_30secs');
  assert.deepEqual(anims, [sandtimer, sandtimer, -1, sandtimer]);
  assert.ok(rows(viewer).some(([, text]) => text.startsWith('advreload|')));
  tick(50);
  assert.equal(loads(), 4);
  viewer.player.getPacketSender().sendInterfaceRemoval();
  tick(100);
  assert.equal(loads(), 4, 'no reloads once the board is closed');
  boardClick(viewer.player, 1);
  boardClick(viewer.player, 1);
  assert.equal(loads(), 6);
  tick(50);
  assert.equal(loads(), 7, 'a reopened board runs one reload count');
});

test('Visit-Last before visiting anyone', (t) => {
  const player = actor(t, 'advnolast');
  boardClick(player.player, 3);
  assert.deepEqual(player.messages, ["You haven't visited anyone this session."]);
});

// rsprox captures local 1001005 and local 1001008 (owner), 248 (guest): the exit portal's Lock
// answers in a message box on the click's tick, and sets poh_house_locked.
test("the exit portal's Lock answers in a message box, for the owner only", async (t) => {
  const owner = actor(t, 'advlockbox');
  advertise(owner);
  House.enterHouse(owner.player, false);
  owner.messages.length = 0;
  const lockedVarbit = core.CacheDefinitions.getVarbitId('poh_house_locked');
  const guest = actor(t, 'advlockguest');
  await enterRow(guest, 'advlockbox');
  assert.equal(House.houseFor(guest.player), House.houseFor(owner.player));
  exitPortalClick(guest.player, 2);
  assert.equal(messageBox(guest.player), 'You can only lock your own house.');
  assert.ok(!House.houseFor(owner.player).save.locked, 'still unlocked');
  exitPortalClick(owner.player, 2);
  assert.equal(messageBox(owner.player), 'Your house is now locked to all visitors.');
  assert.equal(owner.varbits.get(lockedVarbit), 1);
  assert.equal(guest.varbits.get(lockedVarbit), 1);
  exitPortalClick(owner.player, 2);
  assert.equal(messageBox(owner.player), 'Visitors can now enter your house.');
  assert.equal(owner.varbits.get(lockedVarbit), 0);
  assert.deepEqual(owner.messages, [], 'nothing in the chat');
});

// rsprox captures local 1001005 ticks 4693-4695 and 4841 (owner), 248 tick 1082 (guest).
test("the exit portal's Remove board advert asks first, and refuses a guest or no advert", async (t) => {
  const owner = actor(t, 'advportal');
  House.enterHouse(owner.player, false);
  exitPortalClick(owner.player, 3);
  assert.deepEqual(owner.messages, ['You are not currently advertising your house.']);
  assert.ok(!owner.player.getDialogueManager().getCurrent(), 'no question');
  advertise(owner);
  const guest = actor(t, 'advportalguest');
  await enterRow(guest, 'advportal');
  assert.equal(House.houseFor(guest.player), House.houseFor(owner.player));
  exitPortalClick(guest.player, 3);
  assert.deepEqual(guest.messages, ['This is not your portal to configure.']);
  exitPortalClick(owner.player, 3);
  assert.deepEqual(question(owner.player), ['Remove your advert?', 'Yes.|No.']);
  owner.player.getDialogueManager().handleOption(2); // No.
  assert.equal(owner.varbits.get(advertisingVarbit), 1, 'No keeps the advert');
  exitPortalClick(owner.player, 3);
  assert.deepEqual(question(owner.player), ['Remove your advert?', 'Yes.|No.']);
  owner.player.getDialogueManager().handleOption(1); // Yes.
  assert.equal(owner.varbits.get(advertisingVarbit), 0);
  assert.equal(owner.messages.at(-1), 'Your house is no longer being advertised.');
});
