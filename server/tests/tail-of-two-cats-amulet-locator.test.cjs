// Run after `yarn build`: node --test tests/tail-of-two-cats-amulet-locator.test.cjs
//
// The catspeak amulet(e)'s locator, interface 48 bob_locator_amulet (cache rev 243). Wiki (Catspeak amulet(e)): "Open"
// (or "Locate" if equipped) opens a compass; the whiskers turn it "until the eyes are lit and the cat's mouth starts moving".
// Wiki (A Tail of Two Cats): "when facing north, click the left or right whiskers ... point it in the right direction".
// Real plugins, Player and NPCs; no client ran.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { _test: L } = require("../plugins/quests/tailoftwocats/Locator.TailOfTwoCats");

const HERE = [3200, 3400, 0];
const AMULET_E = 6544; // twocats_amuletofcatspeak
const BOB = 4113; // death_growncat_black, the world's Bob
const VARROCK_BOB = 8034; // death_growncat_black_vis, the extra static spawn in npc-spawns.json
const STAGE_AMULET_ENCHANTED = 2;
const STAGE_CHORES = 10;
const NORTH = 0, NORTH_EAST = 1, EAST = 2, SOUTH_WEST = 5, NORTH_WEST = 7;
h.key = "a_tail_of_two_cats";
before(() => h.setup([HERE]));
after(() => h.teardown());

function finder(t, { stage = STAGE_AMULET_ENCHANTED, bob, done = [], worn = false } = {}) {
  const f = h.actor(t, { stage, at: HERE, done: ["gertrudes_cat", "ictlharins_little_helper", ...done] });
  if (worn) f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(AMULET_E, 1));
  else f.player.getInventory().add(new h.core.Item(AMULET_E, 1), false);
  if (bob) f.bob = h.spawn(f, BOB, bob);
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  f.widgetAnims = new Map();
  sender.sendInterfaceAnimation = (uid, id) => { f.widgetAnims.set(uid, id); return animate(uid, id); };
  return f;
}

function open(f, worn = false) {
  const { player } = f;
  const item = worn ? player.getEquipment().get(h.core.Equipment.AMULET_SLOT) : player.getInventory().getItems().find((i) => i?.getId() === AMULET_E);
  const slot = worn ? h.core.Equipment.AMULET_SLOT : player.getInventory().getItems().indexOf(item);
  return h.PM.emitItemAction({ player, item, itemId: AMULET_E, slot, handled: false,
    interfaceId: worn ? h.core.Equipment.INVENTORY_INTERFACE_ID : h.core.CacheDefinitions.getComponentId("inventory:items"),
    clickType: worn ? 2 : 3 });
}
const whisker = (f, buttonId) => h.PM.emitInterfaceActionClick({ player: f.player, buttonId, action: 1, handled: false });
const heading = (f) => L.NOSE_SEQS.indexOf(f.widgetAnims.get(L.NOSE));
const lit = (f) => L.LIT.every((uid) => f.widgetAnims.get(uid) === L.EYES_SEQ);
const still = (f) => L.LIT.every((uid) => f.widgetAnims.get(uid) === -1);

/** Turns clockwise all the way round, returning the headings that lit the eyes and mouth. */
function sweep(f) {
  const lights = [];
  for (let turn = 0; turn < L.NOSE_SEQS.length; turn++) {
    if (lit(f)) lights.push(heading(f));
    else assert.ok(still(f), `heading ${heading(f)}: eyes and mouth still`);
    assert.equal(whisker(f, L.CLOCKWISE_BUTTON), true);
  }
  return lights;
}

test("the amulet points at Bob from different places: only his heading lights the eyes and mouth", (t) => {
  for (const [bob, want] of [
    [[3230, 3400, 0], EAST], [[3200, 3460, 0], NORTH], [[3170, 3370, 0], SOUTH_WEST],
    [[3190, 3415, 0], NORTH_WEST], [[3260, 3470, 0], NORTH_EAST],
  ]) {
    const f = finder(t, { bob });
    assert.equal(open(f), true, "Open is the amulet's");
    assert.equal(f.player.getInterfaceId(), L.GROUP, "interface 48 opens");
    assert.equal(heading(f), NORTH, "it opens facing north");
    assert.deepEqual(sweep(f), [want], `Bob at ${bob}`);
    // The next finder's nearest Bob must be their own: this one leaves the world now, not when the test ends.
    h.core.World.getNpcs().remove(f.bob);
    f.npcs.splice(f.npcs.indexOf(f.bob), 1);
  }
});

test("the left whisker turns anti-clockwise, the right clockwise; the player's own spot decides the heading", (t) => {
  const f = finder(t, { bob: [3200, 3460, 0] });
  open(f);
  assert.ok(lit(f), "Bob is due north");
  whisker(f, L.ANTICLOCKWISE_BUTTON);
  assert.equal(heading(f), NORTH_WEST);
  assert.ok(still(f));
  whisker(f, L.CLOCKWISE_BUTTON);
  whisker(f, L.CLOCKWISE_BUTTON);
  assert.equal(heading(f), NORTH_EAST);
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.setLocation(new h.core.Location(3260, 3460, 0));
  open(f);
  assert.equal(heading(f), NORTH, "reopened, it faces north again");
  assert.deepEqual(sweep(f), [6], "from the east, Bob is due west");
});

test("worn, the amulet's Locate opens the same compass", (t) => {
  const f = finder(t, { bob: [3230, 3400, 0], worn: true });
  assert.equal(open(f, true), true);
  assert.equal(f.player.getInterfaceId(), L.GROUP);
  assert.deepEqual(sweep(f), [EAST]);
});

test("open, the eyes follow Bob as he moves, and the plain Varrock 8034 is not him", (t) => {
  t.mock.method(Math, "random", () => 0.99); // no leg starts while the test moves him
  const f = finder(t, { bob: [3200, 3460, 0] });
  h.spawn(f, VARROCK_BOB, [3200, 3405, 0]); // npc-spawns.json has it at 3186,3423; here 5 tiles north of the finder
  open(f);
  assert.ok(lit(f), "the roaming Bob is due north; the nearer 8034 is ignored");
  f.bob.moveTo(new h.core.Location(3260, 3400, 0));
  h.tick(f);
  assert.ok(still(f), "he is east now: the eyes stop on the next tick");
  whisker(f, L.CLOCKWISE_BUTTON);
  whisker(f, L.CLOCKWISE_BUTTON);
  assert.ok(lit(f), "turned east, they light again");
});

test("with Bob away with Neite nothing lights, and after Dragon Slayer II the amulet only remembers him", (t) => {
  const away = finder(t, { stage: STAGE_CHORES, bob: [3230, 3400, 0] });
  open(away);
  assert.deepEqual(sweep(away), []);
  const after = finder(t, { stage: STAGE_AMULET_ENCHANTED, bob: [3230, 3400, 0], done: ["dragon_slayer_ii"] });
  assert.equal(open(after), true);
  assert.notEqual(after.player.getInterfaceId(), L.GROUP, "no compass");
  assert.ok(after.messages.some((m) => m.text === L.REMEMBER_MESSAGE), JSON.stringify(after.messages));
});

test("a whisker click without the compass open does nothing", (t) => {
  const f = finder(t, { bob: [3230, 3400, 0] });
  assert.equal(whisker(f, L.CLOCKWISE_BUTTON), false);
  assert.equal(f.widgetAnims.size, 0);
});
