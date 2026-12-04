// Run after `yarn build`: node --test tests/construction-bedroom-mirrors.test.cjs
//
// #6962: the bedroom's shaving stands and dressers (docs/construction.md, "Bedroom mirrors"), from
// rsprox.net rec 2610 (rev 229): Haircut on the oak stand opens the makeover interface on hair
// (makeover_interface_type 0, interface 516); Preen on the oak stand and every dresser plays
// poh_pose_at_dresser and a held player line from five, then three ticks later "Select an option":
// "Change hair|Change facial hair|Finish", whose first two open that category; Preen on the plain
// stand is "Looking good!" only. Shave opening facial hair is ours (no Shave click is recorded).
// Real engine: every plugin loaded (Makeover answers `makeover:open`), a real Player, a real seeded
// house with a bedroom, clicks through the real dispatcher.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const PLAIN_STAND = 13162, OAK_STAND = 13163;
const DRESSERS = { OAK_DRESSER: 13164, TEAK_DRESSER: 13165, FANCY_TEAK_DRESSER: 13166, MAHOGANY_DRESSER: 13167, GILDED_DRESSER: 13168 };
const LINES = new Map([["Looking good!", 567], ["Do I look okay?", 575], ["How about this?", 554], ["Hmm, how do I look?", 588], ["Hmm...", 592]]);
const MAKEOVER = 516;
let core, C, House, Instance, TYPE_VARBIT;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  C = core.CacheDefinitions;
  TYPE_VARBIT = C.getVarbitId("makeover_interface_type");
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 6962;
function ownerInBedroom(t, piece) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`preener${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { core.TaskManager.cancelTasks(player.getIndex()); House.releaseHouse(player, true); } finally { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); }
  });
  const save = Instance.createDefaultHouseSave();
  save.rooms[1][4][6] = { roomKey: "BEDROOM", rotation: 0, furniture: { DRESSER: piece } };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, false), true);
  // Recorded from here on, passing through to the real sender so its interface tracking holds.
  const sent = [];
  const sender = player.getPacketSender();
  const through = (name, record) => {
    const real = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { const entry = record(...args); if (entry) sent.push(entry); return real(...args); });
  };
  through("sendInterface", (id) => ({ modal: id }));
  through("sendVarbit", (id, value) => (id === TYPE_VARBIT ? { makeoverType: value } : null));
  through("sendClientScript", (id, ...args) => (id === 58 ? { menu: args } : null));
  through("sendString", (text, uid) => {
    if (uid === ((217 << 16) | 6)) return { line: text };
    if (uid === ((217 << 16) | 5)) return { continue: text };
    return /take off your hat/.test(text) ? { refusal: text } : null;
  });
  through("sendInterfaceAnimation", (uid, anim) => (uid === ((217 << 16) | 2) ? { head: anim } : null));
  t.mock.method(player, "performAnimation", (animation) => { sent.push({ seq: animation.getId() }); });
  return { player, sent, house: House.houseFor(player) };
}

// As the network does (NetworkBuilder.dispatch): a world click during a content-held full stall is
// dropped before anything sees it or closes the chatbox.
function worldInput(player) {
  return !player.getCombat().isHeldStall();
}

function click(player, object, clickType) {
  const at = object.getLocation();
  const event = { player, object, objectId: object.getId(), clickType, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false, dropped: false };
  if (!worldInput(player)) return { ...event, dropped: true };
  PM.emitObjectInteraction(event);
  return event;
}

function drawn(house, id) {
  const found = house.furnitureObjects.find((object) => object.getId() === id);
  assert.ok(found, `furniture ${id} is drawn`);
  return found;
}

function ticks(count) {
  for (let i = 0; i < count; i++) { core.World.processCycle++; core.TaskManager.process(); }
}

function choose(player, option) {
  return MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot: option });
}

test("Haircut on the oak shaving stand opens the makeover on hair (rec 2610 t7527)", (t) => {
  const { player, sent, house } = ownerInBedroom(t, "OAK_SHAVING_STAND");
  const haircut = click(player, drawn(house, OAK_STAND), 2);
  assert.equal(haircut.option, "Haircut");
  assert.equal(haircut.handled, true);
  assert.deepEqual(sent.filter((entry) => "makeoverType" in entry || "modal" in entry), [{ makeoverType: 0 }, { modal: MAKEOVER }]);
});

test("Shave on a dresser opens the makeover on facial hair", (t) => {
  const { player, sent, house } = ownerInBedroom(t, "GILDED_DRESSER");
  const shave = click(player, drawn(house, DRESSERS.GILDED_DRESSER), 3);
  assert.equal(shave.option, "Shave");
  assert.equal(shave.handled, true);
  assert.deepEqual(sent.filter((entry) => "makeoverType" in entry || "modal" in entry), [{ makeoverType: 1 }, { modal: MAKEOVER }]);
});

test("a worn hat gets the hairdressers' refusal instead of the interface", (t) => {
  const { player, sent, house } = ownerInBedroom(t, "OAK_DRESSER");
  player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(core.ItemIdentifiers.BRONZE_FULL_HELM, 1));
  assert.equal(click(player, drawn(house, DRESSERS.OAK_DRESSER), 2).handled, true);
  assert.equal(sent.some((entry) => entry.modal === MAKEOVER), false);
  assert.deepEqual(sent.filter((entry) => "refusal" in entry), [{ refusal: "You should take off your hat if you want to get a haircut!" }]);
});

for (const [key, id] of Object.entries({ OAK_SHAVING_STAND: OAK_STAND, ...DRESSERS })) {
  test(`Preen on the ${key.toLowerCase().replaceAll("_", " ")}: the pose and a held line, then the menu three ticks later`, (t) => {
    const { player, sent, house } = ownerInBedroom(t, key);
    const preen = click(player, drawn(house, id), 1);
    assert.equal(preen.option, "Preen");
    assert.equal(preen.handled, true);
    assert.equal(sent[0]?.seq, C.getSeqId("poh_pose_at_dresser"));
    const line = sent.find((entry) => "line" in entry)?.line;
    assert.ok(LINES.has(line), `a recorded line, got ${line}`);
    assert.deepEqual(sent.find((entry) => "head" in entry), { head: LINES.get(line) });
    assert.equal(sent.filter((entry) => "continue" in entry).at(-1)?.continue, "", "the line holds its continue back");
    ticks(2);
    assert.equal(MultiChatboxPrompt.getPending(player), null, "no menu before the third tick");
    ticks(1);
    assert.deepEqual(MultiChatboxPrompt.getPending(player), { title: "Select an option", options: ["Change hair", "Change facial hair", "Finish"] });
  });
}

test("Preen's Change hair and Change facial hair open those categories; Finish opens nothing", (t) => {
  for (const [option, type] of [[1, 0], [2, 1], [3, null]]) {
    const { player, sent, house } = ownerInBedroom(t, "TEAK_DRESSER");
    click(player, drawn(house, DRESSERS.TEAK_DRESSER), 1);
    ticks(3);
    sent.length = 0;
    assert.equal(choose(player, option), true);
    const opened = sent.filter((entry) => "makeoverType" in entry || "modal" in entry);
    assert.deepEqual(opened, type === null ? [] : [{ makeoverType: type }, { modal: MAKEOVER }], `option ${option}`);
    House.releaseHouse(player, true);
  }
});

test("a second Preen during the held line is dropped; the menu still opens three ticks after the first (rec 2610 t7387-7390)", (t) => {
  const { player, sent, house } = ownerInBedroom(t, "OAK_DRESSER");
  const dresser = drawn(house, DRESSERS.OAK_DRESSER);
  click(player, dresser, 1);
  ticks(2);
  assert.equal(click(player, dresser, 1).dropped, true);
  assert.equal(sent.filter((entry) => "line" in entry).length, 1, "one line");
  assert.equal(sent.filter((entry) => "seq" in entry).length, 1, "one pose");
  ticks(1);
  assert.deepEqual(MultiChatboxPrompt.getPending(player)?.options, ["Change hair", "Change facial hair", "Finish"]);
  sent.length = 0;
  click(player, dresser, 1); // the menu is up: answered, as t7391 is
  assert.equal(sent.filter((entry) => "line" in entry).length, 1);
});

test("Haircut during the held line is dropped: no makeover under the Preen menu", (t) => {
  const { player, sent, house } = ownerInBedroom(t, "FANCY_TEAK_DRESSER");
  const dresser = drawn(house, DRESSERS.FANCY_TEAK_DRESSER);
  click(player, dresser, 1);
  ticks(1);
  assert.equal(click(player, dresser, 2).dropped, true);
  ticks(2);
  assert.equal(sent.some((entry) => entry.modal === MAKEOVER), false);
  assert.ok(MultiChatboxPrompt.getPending(player), "the Preen menu");
});

test("a walk click during the held line is dropped too (ours): the menu still opens, then the mirror answers again", (t) => {
  const { player, sent, house } = ownerInBedroom(t, "MAHOGANY_DRESSER");
  const dresser = drawn(house, DRESSERS.MAHOGANY_DRESSER);
  click(player, dresser, 1);
  ticks(1);
  assert.equal(worldInput(player), false, "the walk is dropped");
  ticks(2);
  assert.ok(MultiChatboxPrompt.getPending(player), "the Preen menu");
  assert.equal(worldInput(player), true, "walking works once the menu is up");
  sent.length = 0;
  click(player, dresser, 2);
  assert.ok(sent.some((entry) => entry.modal === MAKEOVER), "Haircut answers after the wait");
});

test("Preen on the plain shaving stand is only 'Looking good!' with a continue: no pose, no menu", (t) => {
  const { player, sent, house } = ownerInBedroom(t, "SHAVING_STAND");
  const preen = click(player, drawn(house, PLAIN_STAND), 1);
  assert.equal(preen.handled, true);
  assert.equal(sent.some((entry) => "seq" in entry), false);
  assert.deepEqual(sent.filter((entry) => "line" in entry || "head" in entry), [{ head: 567 }, { line: "Looking good!" }]);
  assert.equal(sent.filter((entry) => "continue" in entry).at(-1)?.continue, "Click here to continue");
  ticks(4);
  assert.equal(MultiChatboxPrompt.getPending(player), null);
});
