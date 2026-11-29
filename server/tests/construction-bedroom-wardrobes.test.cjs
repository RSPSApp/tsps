// Run after `yarn build`: node --test tests/construction-bedroom-wardrobes.test.cjs
//
// #6963: Change-clothes on the bedroom's wardrobe space (docs/construction.md, "Bedroom wardrobes"),
// from rsprox.net rec 2610 (rev 229), the look read from player_info. The click plays the player
// seq, the loc anim and synth 96; next tick the player steps one tile back, the camera moves and
// "Select an option" offers the tier's changes. Each change applies at once, is kept, and
// re-sends the menu; Finish, or a world click, resets the camera.
// Real engine: every plugin loaded, a real Player, a real seeded house with a bedroom, clicks
// through the real dispatcher.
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

const TIERS = {
  SHOE_BOX: 13155, OAK_DRAWERS: 13156, OAK_WARDROBE: 13157, TEAK_DRAWERS: 13158,
  TEAK_WARDROBE: 13159, MAHOGANY_WARDROBE: 13160, GILDED_WARDROBE: 13161,
};
// rec 2610, every tier's first menu (t11014, 14028, 15025, 16374, 16704, 17621, 18053).
const MENUS = {
  SHOE_BOX: ["Change shoes", "Finish"],
  OAK_DRAWERS: ["Change shoes", "Change hands", "Finish"],
  OAK_WARDROBE: ["Change shoes", "Change hands", "Change sleeves", "Finish"],
  TEAK_DRAWERS: ["Change shoes", "Change hands", "Change torso style", "Change sleeves", "Finish"],
  TEAK_WARDROBE: ["Change top", "Change shoes", "Finish"],
  MAHOGANY_WARDROBE: ["Change top", "Change legwear style", "Change shoes", "Finish"],
  GILDED_WARDROBE: ["Change top", "Change legwear", "Finish"],
};
const TOP_MENU = ["Change torso style", "Change sleeves", "Change top colour", "Change hands", "Back"];
const LEGWEAR_MENU = ["Change legwear style", "Change legwear colour", "Change shoes", "Back"];
// The male sleeve cycle rec 2610 steps through twice (t15169-15281).
const SLEEVES = [26, 27, 28, 29, 30, 31, 32, 84, 85, 86, 87, 88, 260, 263, 264];
let core, C, A, House, Instance;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  C = core.CacheDefinitions;
  A = core.Appearance;
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 6963;
function ownerAtWardrobe(t, piece, { female = false } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`dresser${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  if (female) {
    player.getAppearance().getLook()[A.GENDER] = 1;
    player.getAppearance().set();
  }
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { core.TaskManager.cancelTasks(player.getIndex()); House.releaseHouse(player, true); } finally { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); }
  });
  const save = Instance.createDefaultHouseSave();
  save.rooms[1][4][6] = { roomKey: "BEDROOM", rotation: 0, furniture: { WARDROBE: piece } };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, false), true);
  const house = House.houseFor(player);
  const wardrobe = house.furnitureObjects.find((object) => object.getId() === TIERS[piece]);
  assert.ok(wardrobe, `${piece} is drawn`);
  // Stand on an open tile beside it with an open tile behind, as the furniture's user does.
  const w = wardrobe.getLocation();
  const stand = [[0, -1], [0, 1], [-1, 0], [1, 0]].map(([dx, dy]) => ({ dx, dy }))
    .find(({ dx, dy }) => [1, 2].every((n) => !core.RegionManager.blocked(new core.Location(w.getX() + dx * n, w.getY() + dy * n, w.getZ()), house)));
  assert.ok(stand, "an open side");
  player.moveTo(new core.Location(w.getX() + stand.dx, w.getY() + stand.dy, w.getZ()));
  const sent = [];
  const sender = player.getPacketSender();
  const through = (name, record) => {
    const real = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { const entry = record(...args); if (entry) sent.push(entry); return real(...args); });
  };
  through("sendSound", (id) => ({ sound: id }));
  through("sendObjectAnimation", (object, animation) => ({ locSeq: animation.getId() }));
  through("sendCameraMoveTo", (x, y, height, motion) => ({ camera: [x, y, height, motion] }));
  through("sendCameraLookAt", (x, y, height, motion) => ({ look: [x, y, height, motion] }));
  through("sendCameraReset", () => ({ reset: true }));
  through("sendClientScript", (id, ...args) => (id === 58 ? { menu: args[1].split("|") } : null));
  t.mock.method(player, "performAnimation", (animation) => { sent.push({ seq: animation.getId() }); });
  return { player, sent, house, wardrobe, stand };
}

function changeClothes(player, object) {
  const at = object.getLocation();
  const event = { player, object, objectId: object.getId(), clickType: 1, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  PM.emitObjectInteraction(event);
  return event;
}

function ticks(count) {
  for (let i = 0; i < count; i++) { core.World.processCycle++; core.TaskManager.process(); }
}

function choose(player, text) {
  const pending = MultiChatboxPrompt.getPending(player);
  assert.ok(pending, `a menu to choose ${text} from`);
  const slot = pending.options.indexOf(text) + 1;
  assert.ok(slot > 0, `${text} in ${pending.options.join("|")}`);
  return MultiChatboxPrompt.handleInterfaceActionClick({ player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, slot });
}

function opened(t, piece, options) {
  const scene = ownerAtWardrobe(t, piece, options);
  changeClothes(scene.player, scene.wardrobe);
  ticks(1);
  scene.sent.length = 0;
  return scene;
}

const look = (player) => player.getAppearance().getLook();

test("Change-clothes on the shoe box: the open, then a tick later the step back, the camera and the menu (rec 2610 t11013-11014)", (t) => {
  const { player, sent, wardrobe, stand } = ownerAtWardrobe(t, "SHOE_BOX");
  const w = wardrobe.getLocation();
  const click = changeClothes(player, wardrobe);
  assert.equal(click.option, "Change-clothes");
  assert.equal(click.handled, true);
  assert.deepEqual(sent, [{ seq: C.getSeqId("human_openheavychest") }, { locSeq: C.getSeqId("poh_wardrobe_wooden_open") }, { sound: 96 }]);
  assert.equal(MultiChatboxPrompt.getPending(player), null, "no menu on the click tick");
  sent.length = 0;
  ticks(1);
  const at = player.getLocation();
  assert.deepEqual([at.getX(), at.getY()], [w.getX() + 2 * stand.dx, w.getY() + 2 * stand.dy], "one tile further back");
  const rates = { rate: 232, rate2: 232 };
  assert.deepEqual(sent.find((entry) => entry.camera)?.camera, [w.getX() + 2 * stand.dy, w.getY() - 2 * stand.dx, 300, rates]);
  assert.deepEqual(sent.find((entry) => entry.look)?.look, [at.getX(), at.getY(), 250, rates]);
  assert.deepEqual(MultiChatboxPrompt.getPending(player), { title: "Select an option", options: MENUS.SHOE_BOX });
});

for (const [piece, menu] of Object.entries(MENUS)) {
  test(`the ${piece.toLowerCase().replaceAll("_", " ")}'s menu and open animations`, (t) => {
    const { player, sent, wardrobe } = ownerAtWardrobe(t, piece);
    changeClothes(player, wardrobe);
    const wardrobeStyle = piece.endsWith("WARDROBE");
    assert.equal(sent[0]?.seq, C.getSeqId(wardrobeStyle ? "human_openhighcupboard" : "human_openheavychest"));
    const locSeq = piece === "SHOE_BOX" ? "poh_wardrobe_wooden_open" : wardrobeStyle ? "poh_wardrobe_open" : "poh_drawers_open";
    assert.equal(sent[1]?.locSeq, C.getSeqId(locSeq));
    ticks(1);
    assert.deepEqual(MultiChatboxPrompt.getPending(player)?.options, menu);
  });
}

test("Change shoes swaps the two shoe kits and picks one of the six shoe colours, with synth 942 and the menu again", (t) => {
  const { player, sent } = opened(t, "SHOE_BOX");
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    const before = look(player)[A.FEET];
    sent.length = 0;
    assert.equal(choose(player, "Change shoes"), true);
    assert.equal(look(player)[A.FEET], before === 42 ? 43 : 42);
    const colour = look(player)[A.FEET_COLOUR];
    assert.ok(colour >= 0 && colour < 6, `colour ${colour}`);
    seen.add(colour);
    assert.deepEqual(sent.filter((entry) => entry.sound || entry.menu), [{ sound: 942 }, { menu: MENUS.SHOE_BOX }]);
  }
  assert.ok(seen.size > 1, "the colour varies");
});

test("Change sleeves steps through the recorded male cycle and wraps (rec 2610 t15169-15281)", (t) => {
  const { player } = opened(t, "OAK_WARDROBE");
  player.getAppearance().setLook(A.ARMS, 26);
  const steps = [];
  for (let i = 0; i < SLEEVES.length; i++) {
    choose(player, "Change sleeves");
    steps.push(look(player)[A.ARMS]);
  }
  assert.deepEqual(steps, [...SLEEVES.slice(1), 26]);
});

test("Change hands toggles the two hand kits; Change torso style steps up (rec 2610 t14254, t16458)", (t) => {
  const { player } = opened(t, "TEAK_DRAWERS");
  player.getAppearance().setLook(A.HANDS, 34);
  choose(player, "Change hands");
  assert.equal(look(player)[A.HANDS], 33);
  choose(player, "Change hands");
  assert.equal(look(player)[A.HANDS], 34);
  player.getAppearance().setLook(A.CHEST, 18);
  for (const expected of [19, 20, 21, 22]) {
    choose(player, "Change torso style");
    assert.equal(look(player)[A.CHEST], expected);
  }
});

test("Change legwear style steps 38-41, 100-104 and wraps to 36 (rec 2610 t17717-17739)", (t) => {
  const { player } = opened(t, "MAHOGANY_WARDROBE");
  player.getAppearance().setLook(A.LEGS, 38);
  const steps = [];
  for (let i = 0; i < 9; i++) {
    choose(player, "Change legwear style");
    steps.push(look(player)[A.LEGS]);
  }
  assert.deepEqual(steps, [39, 40, 41, 100, 101, 102, 103, 104, 36]);
});

test("Change top opens its submenu; Change top colour steps a tick later, silently, and wraps 28 to 0 (rec 2610 t16721, t17108-17113)", (t) => {
  const { player, sent } = opened(t, "TEAK_WARDROBE");
  choose(player, "Change top");
  assert.deepEqual(MultiChatboxPrompt.getPending(player)?.options, TOP_MENU);
  player.getAppearance().setLook(A.TORSO_COLOUR, 27);
  sent.length = 0;
  choose(player, "Change top colour");
  assert.equal(look(player)[A.TORSO_COLOUR], 27, "not yet");
  assert.equal(MultiChatboxPrompt.getPending(player), null);
  ticks(1);
  assert.equal(look(player)[A.TORSO_COLOUR], 28);
  assert.deepEqual(MultiChatboxPrompt.getPending(player)?.options, TOP_MENU);
  choose(player, "Change top colour");
  ticks(1);
  assert.equal(look(player)[A.TORSO_COLOUR], 0);
  assert.equal(sent.some((entry) => entry.sound), false, "no sound");
  choose(player, "Back");
  assert.deepEqual(MultiChatboxPrompt.getPending(player)?.options, MENUS.TEAK_WARDROBE);
});

test("the gilded wardrobe's Change legwear submenu: legwear colour steps and wraps 28 to 0, with synth 942 (rec 2610 t18145-18286)", (t) => {
  const { player, sent } = opened(t, "GILDED_WARDROBE");
  choose(player, "Change legwear");
  assert.deepEqual(MultiChatboxPrompt.getPending(player)?.options, LEGWEAR_MENU);
  player.getAppearance().setLook(A.LEG_COLOUR, 28);
  sent.length = 0;
  choose(player, "Change legwear colour");
  assert.equal(look(player)[A.LEG_COLOUR], 0);
  assert.deepEqual(sent.filter((entry) => entry.sound || entry.menu), [{ sound: 942 }, { menu: LEGWEAR_MENU }]);
  choose(player, "Back");
  assert.deepEqual(MultiChatboxPrompt.getPending(player)?.options, MENUS.GILDED_WARDROBE);
});

test("Finish resets the camera and keeps the new look (rec 2610 t11411)", (t) => {
  const { player, sent } = opened(t, "OAK_DRAWERS");
  player.getAppearance().setLook(A.HANDS, 33);
  choose(player, "Change hands");
  sent.length = 0;
  choose(player, "Finish");
  assert.deepEqual(sent, [{ reset: true }]);
  assert.equal(MultiChatboxPrompt.getPending(player), null);
  assert.equal(look(player)[A.HANDS], 34);
});

test("a world click with the menu up resets the camera once (rec 2610 t12005: walking off)", (t) => {
  const { player, sent } = opened(t, "SHOE_BOX");
  const input = { player, packet: { type: "move" }, handled: false };
  PM.emitCustomEvent("player:world-input", input);
  PM.emitCustomEvent("player:world-input", input);
  assert.equal(input.handled, false, "the walk goes ahead");
  assert.deepEqual(sent, [{ reset: true }]);
});

test("a female player steps through the female kits (ours: rec 2610 has no female player)", (t) => {
  const { player } = opened(t, "OAK_WARDROBE", { female: true });
  player.getAppearance().setLook(A.HANDS, 67);
  choose(player, "Change hands");
  assert.equal(look(player)[A.HANDS], 68);
  player.getAppearance().setLook(A.ARMS, 61);
  choose(player, "Change sleeves");
  assert.equal(look(player)[A.ARMS], 62);
});

test("a teleport with the menu up resets the camera once (review: the menu closes, so live's walk-off reset applies)", (t) => {
  const { player, sent } = opened(t, "SHOE_BOX");
  core.TeleportHandler.teleport(player, new core.Location(3213, 3424, 0), core.TeleportType.NORMAL, false);
  ticks(8);
  assert.deepEqual(sent.filter((entry) => entry.reset), [{ reset: true }]);
});

test("the chatbox closed some other way (Escape, another dialogue) resets the camera", (t) => {
  const { player, sent } = opened(t, "OAK_DRAWERS");
  player.getPacketSender().sendInterfaceRemoval();
  ticks(1);
  assert.deepEqual(sent.filter((entry) => entry.reset), [{ reset: true }]);
  assert.equal(MultiChatboxPrompt.getPending(player), null);
});

test("changes, submenus and Back keep the camera; only Finish resets it", (t) => {
  const { player, sent } = opened(t, "GILDED_WARDROBE");
  choose(player, "Change top");
  ticks(1);
  choose(player, "Change sleeves");
  ticks(1);
  choose(player, "Change top colour");
  ticks(2);
  choose(player, "Back");
  ticks(1);
  choose(player, "Change legwear");
  choose(player, "Change legwear colour");
  ticks(2);
  assert.equal(sent.some((entry) => entry.reset), false, "no reset while dressing");
  choose(player, "Back");
  choose(player, "Finish");
  ticks(1);
  assert.deepEqual(sent.filter((entry) => entry.reset), [{ reset: true }]);
});
