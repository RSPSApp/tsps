// Run after `yarn build`: node --test tests/poh-repair-finds.test.cjs
//
// The Dig Site's finds on a house's repair bench and armour repair stand (issue #8240). Recorded (rsprox 2601 rev 229):
// tick 1231 a broken arrow on the bench plays seq 3654 and answers "You repair the arrow and find it is an iron arrow."
// in a message box (the iron arrow replaces it in its slot, 8 Fletching experience); tick 1080 damaged armour on the
// bench: "You need an armour repair stand to repair armour."; tick 884 Torag's hammers: "That can't be repaired.".
// The odds are the Wiki's (Jagex's success charts and drop rates); the whetstone also repairs swords (Wiki, Whetstone),
// the stand swords and armour.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const BENCH = 6800; // poh_repair_1
const WHETSTONE = 6801; // poh_repair_2
const STAND = 6802; // poh_repair_3
const ITEMS = { BROKEN_ARROW: 687, BROKEN_STAFF: 689, RUSTY_SWORD: 686, DAMAGED_ARMOUR: 697, BROKEN_ARMOUR: 698,
  IRON_ARROW: 884, STAFF: 1379, IRON_LONGSWORD: 1293, IRON_PLATEBODY: 1115, IRON_PLATELEGS: 1067, IRON_PLATESKIRT: 1081, TORAGS_HAMMERS: 4958 };

let core, House, next = 9900;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  House = require("../plugins/skills/construction/House.Construction");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function fixture(t, { inHouse = true } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("pohrep" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3232, 3202, 0)); p.needsPlacement = false;
  const messages = [];
  const sendMessage = p.sendMessage.bind(p);
  t.mock.method(p, "sendMessage", (text, ...rest) => { messages.push(String(text)); return sendMessage(text, ...rest); });
  const boxes = [];
  const origStart = p.getDialogueManager().startDialogues.bind(p.getDialogueManager());
  t.mock.method(p.getDialogueManager(), "startDialogues", (chain, ...rest) => { boxes.push(chain); return origStart(chain, ...rest); });
  const animations = [];
  t.mock.method(p, "performAnimation", (animation) => { animations.push(animation.getId()); });
  t.mock.method(House, "houseFor", () => (inHouse ? { buildingMode: false, getFurnitureAt: () => null } : null));
  for (const skill of [core.Skill.FLETCHING, core.Skill.CRAFTING, core.Skill.SMITHING]) {
    p.getSkillManager().setMaxLevel(skill, 1);
    p.getSkillManager().setCurrentLevel(skill, 1);
  }
  t.after(() => { core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  const use = (objectId, itemId, slot = 3) => {
    p.getInventory().setItem(slot, new core.Item(itemId, 1));
    const object = { getId: () => objectId, getType: () => 10, getLocation: () => new core.Location(3232, 3203, 0), getDefinition: () => core.ObjectDefinition.forId(objectId) };
    const event = { player: p, object, objectId, item: p.getInventory().getItems()[slot], itemId, itemSlot: slot, interfaceType: 3214, location: { x: 0, y: 0, z: 0 }, handled: false };
    return PM.emitItemOnObject(event);
  };
  const xp = (skill) => p.getSkillManager().getExperience(skill);
  return { p, messages, boxes, animations, use, xp, slot: (n = 3) => p.getInventory().getItems()[n].getId() };
}

/** Math.random answers these in turn (the break roll, then the result roll), then 0.5. */
function rolls(t, ...values) {
  const queue = [...values];
  t.mock.method(Math, "random", () => (queue.length ? queue.shift() : 0.5));
}

test("a broken arrow on the bench becomes an iron arrow in its slot: seq 3654, 8 Fletching experience, a message box", (t) => {
  const f = fixture(t);
  rolls(t, 0, 0); // repaired, then the first result (iron, 57%)
  assert.equal(f.use(BENCH, ITEMS.BROKEN_ARROW), true);
  assert.equal(f.slot(), ITEMS.IRON_ARROW);
  assert.equal(f.xp(core.Skill.FLETCHING), 8);
  assert.deepEqual(f.animations, [3654]);
  assert.equal(f.boxes.length, 1);
});

test("a broken staff on the bench: 14.5 Crafting experience (the half carries to the next one), an ordinary staff", (t) => {
  const f = fixture(t);
  rolls(t, 0, 0, 0, 0);
  assert.equal(f.use(BENCH, ITEMS.BROKEN_STAFF), true);
  assert.equal(f.slot(), ITEMS.STAFF);
  assert.equal(f.use(BENCH, ITEMS.BROKEN_STAFF, 4), true);
  assert.equal(f.xp(core.Skill.CRAFTING), 29);
});

test("the break chance follows the chart: a broken arrow at level 1 mends below 181/256 and breaks above", (t) => {
  const mended = fixture(t);
  rolls(t, 180 / 256, 0.99);
  mended.use(BENCH, ITEMS.BROKEN_ARROW);
  assert.notEqual(mended.slot(), ITEMS.BROKEN_ARROW);
  assert.ok(mended.xp(core.Skill.FLETCHING) > 0);
});

test("a broken arrow that fails the roll is destroyed, with no experience", (t) => {
  const f = fixture(t);
  rolls(t, 0.99);
  f.use(BENCH, ITEMS.BROKEN_ARROW);
  assert.equal(f.p.getInventory().getItems()[3]?.getId?.() ?? -1, -1);
  assert.equal(f.xp(core.Skill.FLETCHING), 0);
  assert.equal(f.boxes.length, 1, "the break line is said");
});

test("the result roll follows the weights: the last 4% of an arrow roll is a mithril arrow", (t) => {
  const f = fixture(t);
  rolls(t, 0, 0.99);
  f.use(BENCH, ITEMS.BROKEN_ARROW);
  assert.equal(f.slot(), 888);
});

test("damaged armour on the bench is sent to the stand (rsprox 2601 tick 1080) and is not used up", (t) => {
  const f = fixture(t);
  assert.equal(f.use(BENCH, ITEMS.DAMAGED_ARMOUR), true);
  assert.deepEqual(f.messages, ["You need an armour repair stand to repair armour."]);
  assert.equal(f.slot(), ITEMS.DAMAGED_ARMOUR);
});

test("anything else on the bench cannot be repaired (rsprox 2601 tick 884: Torag's hammers)", (t) => {
  const f = fixture(t);
  assert.equal(f.use(BENCH, ITEMS.TORAGS_HAMMERS), true);
  assert.deepEqual(f.messages, ["That can't be repaired."]);
  assert.equal(f.slot(), ITEMS.TORAGS_HAMMERS);
});

test("a rusty sword on the stand: 25 Smithing experience; the bench leaves it alone", (t) => {
  const f = fixture(t);
  assert.equal(f.use(BENCH, ITEMS.RUSTY_SWORD), true);
  assert.equal(f.slot(), ITEMS.RUSTY_SWORD, "still a rusty sword after the bench");
  rolls(t, 0, 0); // repaired, then the first row: the iron longsword
  assert.equal(f.use(STAND, ITEMS.RUSTY_SWORD), true);
  assert.equal(f.xp(core.Skill.SMITHING), 25);
  assert.equal(f.slot(), ITEMS.IRON_LONGSWORD);
});

test("the whetstone mends arrows, staves and swords with the same chances, results and experience", (t) => {
  const f = fixture(t);
  rolls(t, 0, 0);
  assert.equal(f.use(WHETSTONE, ITEMS.BROKEN_ARROW), true);
  assert.equal(f.slot(), ITEMS.IRON_ARROW);
  assert.equal(f.xp(core.Skill.FLETCHING), 8);
  rolls(t, 0, 0);
  assert.equal(f.use(WHETSTONE, ITEMS.BROKEN_STAFF, 4), true);
  assert.equal(f.slot(4), ITEMS.STAFF);
  assert.equal(f.xp(core.Skill.CRAFTING), 14);
  rolls(t, 100 / 256, 0); // the sword's chart at level 1: mends below 101/256
  assert.equal(f.use(WHETSTONE, ITEMS.RUSTY_SWORD, 5), true);
  assert.equal(f.slot(5), ITEMS.IRON_LONGSWORD);
  assert.equal(f.xp(core.Skill.SMITHING), 25);
  rolls(t, 101 / 256);
  assert.equal(f.use(WHETSTONE, ITEMS.RUSTY_SWORD, 6), true);
  assert.equal(f.p.getInventory().getItems()[6]?.getId?.() ?? -1, -1, "broken");
  assert.equal(f.xp(core.Skill.SMITHING), 25);
  assert.equal(f.boxes.length, 4);
});

test("the whetstone leaves armour alone", (t) => {
  const f = fixture(t);
  f.use(WHETSTONE, ITEMS.DAMAGED_ARMOUR);
  f.use(WHETSTONE, ITEMS.BROKEN_ARMOUR, 4);
  assert.equal(f.slot(), ITEMS.DAMAGED_ARMOUR);
  assert.equal(f.slot(4), ITEMS.BROKEN_ARMOUR);
  assert.equal(f.xp(core.Skill.SMITHING), 0);
});

test("damaged armour on the stand becomes a platebody; broken armour becomes legs or a skirt", (t) => {
  const f = fixture(t);
  rolls(t, 0, 0);
  f.use(STAND, ITEMS.DAMAGED_ARMOUR);
  assert.equal(f.slot(), ITEMS.IRON_PLATEBODY);
  rolls(t, 0, 0); // the first row of broken armour is the iron legs
  f.use(STAND, ITEMS.BROKEN_ARMOUR, 4);
  assert.equal(f.slot(4), ITEMS.IRON_PLATELEGS);
  rolls(t, 0, 0.3); // 0.3 of 200 is 60, past the legs' 57: the skirt
  f.use(STAND, ITEMS.BROKEN_ARMOUR, 5);
  assert.equal(f.slot(5), ITEMS.IRON_PLATESKIRT);
  assert.equal(f.xp(core.Skill.SMITHING), 75);
});

test("outside a house the bench, whetstone and stand do nothing", (t) => {
  const f = fixture(t, { inHouse: false });
  f.use(BENCH, ITEMS.BROKEN_ARROW);
  f.use(STAND, ITEMS.RUSTY_SWORD, 4);
  f.use(WHETSTONE, ITEMS.RUSTY_SWORD, 5);
  assert.equal(f.slot(), ITEMS.BROKEN_ARROW);
  assert.equal(f.slot(4), ITEMS.RUSTY_SWORD);
  assert.equal(f.slot(5), ITEMS.RUSTY_SWORD);
  assert.deepEqual(f.messages, []);
});
