// Run after `yarn build`: node --test tests/construction-heraldry-stands.test.cjs
//
// #6965: the workshop's heraldry stands (docs/construction.md, "Heraldry stands"), from rsprox.net
// rec 2599 (rev 229). Each stand opens "What would you like to make?" with the seven heraldic
// items, the ones it can't make struck through. A pick swaps the plain item for the crest's
// version with the recorded pose and Crafting xp, then a tick later the message and synth.
// Real engine: every plugin loaded (Sir Renitee answers `sir-renitee:crest`), a real Player, a
// real seeded house with a workshop, clicks through the real dispatcher.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const STANDS = { PLUMING_STAND: 6803, SHIELD_EASEL: 6804, BANNER_EASEL: 6805 };
const LABELS = ["Plumed steel helmet", "Plumed adamant helmet", "Plumed rune helmet",
  "Steel heraldic shield", "Adamant heraldic shield", "Rune heraldic shield", "Heraldic banner"];
const OPEN_ROWS = { PLUMING_STAND: 3, SHIELD_EASEL: 6, BANNER_EASEL: 7 };
const MENU_GROUP = 187;
let core, C, House, Instance, Skill;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  C = core.CacheDefinitions;
  Skill = core.Skill;
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
});
after(() => PM.emitServerShutdown({}));

const obj = (name) => C.getObjId(name);

let nextIndex = 6965;
function ownerAtStand(t, piece, { crest = "Money", crafting = 99 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`herald${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  if (crest) player.setAttribute("heraldry:crest", crest);
  player.getSkillManager().setCurrentLevel(Skill.CRAFTING, crafting, false).setMaxLevel(Skill.CRAFTING, crafting, false);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { core.TaskManager.cancelTasks(player.getIndex()); House.releaseHouse(player, true); } finally { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); }
  });
  const save = Instance.createDefaultHouseSave();
  save.rooms[1][4][6] = { roomKey: "WORKSHOP", rotation: 0, furniture: { HERALDRY_STAND: piece } };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, false), true);
  const house = House.houseFor(player);
  const stand = house.furnitureObjects.find((object) => object.getId() === STANDS[piece]);
  assert.ok(stand, `${piece} is drawn`);
  const sent = [];
  const sender = player.getPacketSender();
  const through = (name, record) => {
    const real = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { const entry = record(...args); if (entry) sent.push(entry); return real(...args); });
  };
  through("sendClientScript", (id, ...args) => (id === 217 ? { menu: args[1], labels: args[2].split("|") } : null));
  through("sendSound", (id) => ({ sound: id }));
  through("sendMessage", (text) => ({ message: text }));
  through("sendString", (text) => (/You (need|can't|must)/.test(text) ? { box: text } : null));
  t.mock.method(player, "performAnimation", (animation) => { sent.push({ seq: animation.getId() }); });
  return { player, sent, stand };
}

function useStand(player, object) {
  const at = object.getLocation();
  const event = { player, object, objectId: object.getId(), clickType: 1, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
  PM.emitObjectInteraction(event);
  return event;
}

function pick(player, index) {
  const event = { player, groupId: MENU_GROUP, childId: 3, slot: index, action: index, buttonId: (MENU_GROUP << 16) | 3, handled: false };
  PM.emitInterfaceActionClick(event);
  return event;
}

function ticks(count) {
  for (let i = 0; i < count; i++) { core.World.processCycle++; core.TaskManager.process(); }
}

const count = (player, name) => player.getInventory().getAmount(obj(name));
// The stored experience, tenths and all (getExperience gives whole points, as the client shows).
const craftingXp = (player) => player.getSkillManager().skills.experience[Skill.CRAFTING.getIndex()];

for (const [piece, rows] of Object.entries(OPEN_ROWS)) {
  test(`the ${piece.toLowerCase().replaceAll("_", " ")} lists all seven, striking what it can't make (rec 2599 t489, t4071)`, (t) => {
    const { player, sent, stand } = ownerAtStand(t, piece);
    const click = useStand(player, stand);
    assert.equal(click.option, piece === "PLUMING_STAND" ? "Make-helmet" : "Use");
    assert.equal(click.handled, true);
    const menu = sent.find((entry) => entry.labels);
    assert.equal(menu?.menu, "What would you like to make?");
    assert.deepEqual(menu.labels, LABELS.map((label, index) => (index < rows ? label : `<str>${label}</str>`)));
  });
}

test("a struck entry: \"You can't do that here.\" (rec 2599 t1114, t1133)", (t) => {
  const { player, sent, stand } = ownerAtStand(t, "PLUMING_STAND");
  player.getInventory().adds(obj("steel_kiteshield"), 1);
  useStand(player, stand);
  pick(player, 3);
  assert.ok(sent.some((entry) => entry.box === "You can't do that here."));
  assert.equal(count(player, "steel_kiteshield"), 1);
});

test("a steel helmet: the full helm becomes the crest's helm with the pose and 37.5 xp; the message and synth a tick later (rec 2599 t1185-1186)", (t) => {
  const { player, sent, stand } = ownerAtStand(t, "PLUMING_STAND");
  player.getInventory().adds(obj("steel_full_helm"), 1);
  const before = craftingXp(player);
  useStand(player, stand);
  sent.length = 0;
  pick(player, 0);
  assert.equal(count(player, "steel_full_helm"), 0);
  assert.equal(player.getInventory().getAmount(8704), 1, "poh_helmet_money is 8704 in the recording");
  assert.equal(craftingXp(player) - before, 37.5);
  assert.deepEqual(sent.filter((entry) => entry.seq || entry.message || entry.sound), [{ seq: C.getSeqId("human_use_armour_repair_stand") }]);
  ticks(1);
  assert.deepEqual(sent.filter((entry) => entry.message || entry.sound), [{ message: "You make a helmet in your colours." }, { sound: 2103 }]);
});

test("adamant and rune helmets give the crest's adamant and rune helms (rec 2599 t3940 22181, t3951 8486)", (t) => {
  const { player, stand } = ownerAtStand(t, "PLUMING_STAND");
  player.getInventory().adds(obj("adamant_full_helm"), 1).adds(obj("rune_full_helm"), 1);
  useStand(player, stand);
  pick(player, 1);
  useStand(player, stand);
  pick(player, 2);
  assert.equal(player.getInventory().getAmount(22181), 1);
  assert.equal(player.getInventory().getAmount(8486), 1);
  assert.equal(count(player, "adamant_full_helm") + count(player, "rune_full_helm"), 0);
});

test("no full helm: an item box with the helm, \"You need a steel full helm.\" (rec 2599 t1210)", (t) => {
  const { player, sent, stand } = ownerAtStand(t, "PLUMING_STAND");
  useStand(player, stand);
  pick(player, 0);
  assert.ok(sent.some((entry) => entry.box === "You need a steel full helm."));
  assert.equal(player.getInventory().getAmount(8704), 0);
});

test("no adamant full helm or kiteshield: the box says \"an adamant ...\"; steel and rune keep \"a\" (#6988 audit; only steel is recorded)", (t) => {
  const helm = ownerAtStand(t, "PLUMING_STAND");
  useStand(helm.player, helm.stand);
  pick(helm.player, 1);
  assert.ok(helm.sent.some((entry) => entry.box === "You need an adamant full helm."));
  useStand(helm.player, helm.stand);
  pick(helm.player, 2);
  assert.ok(helm.sent.some((entry) => entry.box === "You need a rune full helm."));
  const shield = ownerAtStand(t, "SHIELD_EASEL");
  useStand(shield.player, shield.stand);
  pick(shield.player, 4);
  assert.ok(shield.sent.some((entry) => entry.box === "You need an adamant kiteshield."));
});

test("kiteshields on the easel: 40 xp and \"You make a shield with your symbol on.\" (rec 2599 t4082-4102)", (t) => {
  const { player, sent, stand } = ownerAtStand(t, "SHIELD_EASEL");
  const shields = [["steel_kiteshield", 8768], ["adamant_kiteshield", 22149], ["rune_kiteshield", 8736]];
  for (const [name] of shields) player.getInventory().adds(obj(name), 1);
  const before = craftingXp(player);
  shields.forEach(([, made], index) => {
    useStand(player, stand);
    pick(player, 3 + index);
    assert.equal(player.getInventory().getAmount(made), 1, `item ${made}`);
  });
  assert.equal(craftingXp(player) - before, 120);
  ticks(1);
  assert.ok(sent.some((entry) => entry.message === "You make a shield with your symbol on."));
});

test("a banner: a tick after the pick, the painting pose, plank and cloth used, 42.5 xp; the message and synth 2104 a tick later (rec 2599 t4573-4575)", (t) => {
  const { player, sent, stand } = ownerAtStand(t, "BANNER_EASEL");
  player.getInventory().adds(obj("woodplank"), 1).adds(obj("cloth"), 1);
  const before = craftingXp(player);
  useStand(player, stand);
  sent.length = 0;
  pick(player, 6);
  assert.equal(sent.some((entry) => entry.seq), false, "nothing on the pick tick");
  ticks(1);
  assert.deepEqual(sent.filter((entry) => entry.seq), [{ seq: C.getSeqId("human_use_painting_stand") }]);
  assert.equal(player.getInventory().getAmount(8672), 1, "poh_banner_money is 8672 in the recording");
  assert.equal(count(player, "woodplank") + count(player, "cloth"), 0);
  assert.equal(craftingXp(player) - before, 42.5);
  ticks(1);
  assert.deepEqual(sent.filter((entry) => entry.message || entry.sound), [{ message: "You make a banner with your symbol on." }, { sound: 2104 }]);
});

test("a banner without the cloth: \"You need a wooden plank and a piece of cloth.\" (rec 2599 t4433)", (t) => {
  const { player, sent, stand } = ownerAtStand(t, "BANNER_EASEL");
  player.getInventory().adds(obj("woodplank"), 1);
  useStand(player, stand);
  pick(player, 6);
  ticks(1);
  assert.ok(sent.some((entry) => entry.box === "You need a wooden plank and a piece of cloth."));
  assert.equal(count(player, "woodplank"), 1);
});

test("no crest yet: the Wiki's chief herald line, nothing made (ours: not recorded)", (t) => {
  const { player, sent, stand } = ownerAtStand(t, "PLUMING_STAND", { crest: null });
  player.getInventory().adds(obj("steel_full_helm"), 1);
  useStand(player, stand);
  pick(player, 0);
  assert.ok(sent.some((entry) => entry.box === "You must speak to the chief herald of Falador before you can make heraldic items."));
  assert.equal(count(player, "steel_full_helm"), 1);
});

test("below the Crafting level: helms 38, shields 43 (ours: the refusal's wording is not recorded)", (t) => {
  const { player, sent, stand } = ownerAtStand(t, "SHIELD_EASEL", { crafting: 40 });
  player.getInventory().adds(obj("steel_full_helm"), 1).adds(obj("steel_kiteshield"), 1);
  useStand(player, stand);
  pick(player, 3);
  assert.ok(sent.some((entry) => entry.box === "You need a Crafting level of 43 to make that."));
  assert.equal(count(player, "steel_kiteshield"), 1);
  useStand(player, stand);
  pick(player, 0);
  assert.equal(player.getInventory().getAmount(8704), 1, "38 is enough for a helm");
});

test("another crest paints its own items: Saradomin", (t) => {
  const { player, stand } = ownerAtStand(t, "PLUMING_STAND", { crest: "Saradomin" });
  player.getInventory().adds(obj("rune_full_helm"), 1);
  useStand(player, stand);
  pick(player, 2);
  assert.equal(count(player, "poh_helmet_saradomin_rune"), 1);
});
