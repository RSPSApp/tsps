// Run after `yarn build`: node --test tests/ascent-of-arceuus-tower-talks.test.cjs
//
// Two talks at the Tower of Magic in The Ascent of Arceuus: the Tower Mage's when the door is clicked, and Asteros'
// when his entranced father is, as rsprox.com c8df92f4cf4b4463ae64a527ce666da5 and
// 521d9861c8cf4d6b88f819b244ae9ee6 (normal worlds) show them. Ticks are the first one's. Real packets, every plugin, the real transcripts, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DOORS = [{ id: 33570, at: [1596, 3820] }, { id: 33572, at: [1596, 3819] }];
const MAGE = 7052, MAGE_TILE = [1597, 3818, 0];
const TRANCE_SPAWN = 8624, TRANCE_TILE = [1577, 3819, 1]; // the map's entranced Lord Trobin, a varbit parent
const ASTEROS_SPAWN = 7016; // the map's Asteros, a varbit parent
const ASK = "Are you sure you want to enter the Tower of Magic?";
const NEED = "I need to speak to Lord Arceuus.", GO_IN = "You'd better go in.";
const PLAYER_HEAD = (217 << 16) | 2, NPC_HEAD = (231 << 16) | 2;
let core;

before(async () => {
  h.key = "the_ascent_of_arceuus";
  await h.setup([MAGE_TILE, [1616, 3668]], { definitions: true });
  core = h.core;
  h.tick = (f) => { // the server's own turn
    f.tick++;
    core.World.process();
    const line = h.shown(f), last = f.said.at(-1);
    if (line && (last?.text !== line.text || last?.who !== line.who)) f.said.push({ tick: f.tick, ...line });
  };
});
after(h.teardown);

function actor(t, at, stage) {
  const f = h.actor(t, { stage, at, done: ["client_of_kourend"] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  const sender = f.player.getPacketSender();
  const animate = sender.sendInterfaceAnimation.bind(sender);
  f.heads = {};
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  h.ticks(f, 2);
  return f;
}
const clickDoor = (f, { id, at: [x, y] }) => h.clickObject(f, id, [x, y]);
const walk = (f, [x, y]) => h.dispatch(f, { type: "move", worldX: x, worldY: y, modifierFlags: 0 });
const question = (f) => (h.shown(f)?.who === "menu" ? h.shown(f).title : null);
async function continueTo(f, text) {
  for (let i = 0; i < 10 && h.shown(f) && !h.shown(f).text.includes(text); i++) await h.continueLine(f);
  assert.ok(h.shown(f)?.text.includes(text), text);
}

// Ticks 717-740; 521d9861 ticks 656-679.
test("a click on either door at stage 3: the mage's talk, and its last continue brings the door's question; yes goes in", async (t) => {
  for (const door of DOORS) {
    const f = actor(t, [1599, 3820, 0], 3);
    await clickDoor(f, door);
    assert.equal(h.shown(f)?.text, NEED);
    await continueTo(f, GO_IN);
    assert.equal(h.stage(f), 4);
    await h.continueLine(f);
    assert.equal(question(f), ASK);
    await h.choose(f, "Yes.");
    h.ticks(f, 2);
    assert.ok(f.player.getPrivateArea(), "in the copy");
  }
});

test("no leaves the player outside, and the door asks again", async (t) => {
  const f = actor(t, [1597, 3820, 0], 3);
  await clickDoor(f, DOORS[0]);
  await continueTo(f, GO_IN);
  await h.continueLine(f);
  await h.choose(f, "No.");
  h.ticks(f, 2);
  assert.deepEqual([f.player.getPrivateArea() ?? null, h.stage(f), h.shown(f)], [null, 4, null]);
  await clickDoor(f, DOORS[0]);
  assert.equal(question(f), ASK);
});

// ec0ac4a8dcc448f7881f9295ec3c5f49 ticks 3521-3542, 58d96786c5ea4535bc5b0f6f51a45e55 ticks 991-1006 and two more.
test("talked to, the mage does not ask, even after a door talk left half-way", async (t) => {
  for (const doorFirst of [false, true]) {
    const f = actor(t, [1597, 3819, 0], 3);
    if (doorFirst) {
      await clickDoor(f, DOORS[1]);
      assert.equal(h.shown(f)?.text, NEED);
      await walk(f, [1597, 3819]);
      h.ticks(f, 2);
      assert.equal(h.shown(f), null);
    }
    const mage = h.spawn(f, MAGE, MAGE_TILE);
    await h.talk(f, mage);
    await continueTo(f, GO_IN);
    await h.continueLine(f);
    h.ticks(f, 2);
    assert.deepEqual([h.shown(f), h.stage(f)], [null, 4]);
  }
});

test("walking off, a teleport or a death on the mage's last line brings no question", async (t) => {
  for (const [name, leave] of [
    ["walking off", (f) => walk(f, [1600, 3819])],
    ["a teleport", (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false)],
    ["a death", (f) => f.player.appendDeath()],
  ]) {
    const f = actor(t, [1597, 3820, 0], 3);
    await clickDoor(f, DOORS[0]);
    await continueTo(f, GO_IN);
    await leave(f);
    await h.continueLine(f);
    h.ticks(f, 8);
    assert.equal(h.shown(f), null, name);
  }
});

// Ticks 865-873; 521d9861 ticks 809-817. At 6 to 12 ours (inferred): he answers for his father the same way, then says what he says then.
test("Lord Trobin in his trance: Asteros answers for him and has his own talk", async (t) => {
  for (const [stage, then] of [[5, "Thank you for helping us out with those souls."], [8, "Please hurry to Mount Karuulm."]]) {
    const f = actor(t, [1579, 3820, 1], stage);
    const trobin = h.spawn(f, TRANCE_SPAWN, TRANCE_TILE);
    await h.talk(f, trobin);
    assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text, f.heads[PLAYER_HEAD]], ["PLAYER", "Lord Arceuus?", 554]);
    await h.continueLine(f);
    assert.deepEqual([h.shown(f).who, h.shown(f).text, f.heads[NPC_HEAD]],
      ["Asteros Arceuus", "I'm afraid my father is deep in concentration and is unable to talk.", 589]);
    await h.continueLine(f);
    assert.equal(h.shown(f).who, "Asteros Arceuus");
    assert.ok(h.shown(f).text.startsWith(then), h.shown(f).text);
  }
});

// Tick 873: from 1579,3820 to 1580,3820, with Asteros at 1580,3819; 521d9861 tick 817: to 1580,3819, with him at 1580,3818.
test("the player goes up to Asteros for his talk, and the two face each other", async (t) => {
  for (const [stands, reached] of [[[1580, 3819, 1], [1580, 3820]], [[1580, 3818, 1], [1580, 3819]]]) {
    const f = actor(t, [1579, 3820, 1], 5);
    const trobin = h.spawn(f, TRANCE_SPAWN, TRANCE_TILE);
    const asteros = h.spawn(f, ASTEROS_SPAWN, stands);
    h.ticks(f, 2);
    await h.talk(f, trobin);
    await h.continueLine(f);
    const asked = f.tick;
    await h.continueLine(f);
    for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
    assert.ok(h.shown(f)?.text.startsWith("Thank you for helping us out with those souls."), h.shown(f)?.text);
    assert.equal(f.tick - asked, 1, "on the continue's own tick");
    const at = f.player.getLocation();
    assert.deepEqual([at.getX(), at.getY()], reached);
    assert.equal(asteros.getInteractingMobile(), f.player);
    assert.equal(f.player.getInteractingMobile(), asteros);
    core.World.getNpcs().remove(asteros);
  }
});

test("leaving on the way to Asteros brings no talk", async (t) => {
  for (const [name, leave] of [
    ["a walk click", (f) => walk(f, [1576, 3823])],
    ["a teleport", (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false)],
    ["being moved", (f) => f.player.moveTo(new core.Location(3222, 3218, 0))],
    ["a death", (f) => f.player.setHitpoints(0)],
  ]) {
    const f = actor(t, [1577, 3821, 1], 5);
    const trobin = h.spawn(f, TRANCE_SPAWN, TRANCE_TILE);
    h.spawn(f, ASTEROS_SPAWN, [1583, 3816, 1]);
    h.ticks(f, 2);
    await h.talk(f, trobin);
    for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
    await h.continueLine(f);
    await h.continueLine(f);
    assert.equal(h.shown(f), null, "still walking");
    await leave(f);
    h.ticks(f, 10);
    assert.deepEqual([h.shown(f), h.stage(f)], [null, 5], name);
  }
});

test("before the souls are dealt with Lord Trobin keeps the talk he has on main", async (t) => {
  const f = actor(t, [1579, 3820, 1], 4);
  await h.talk(f, h.spawn(f, TRANCE_SPAWN, TRANCE_TILE));
  assert.equal(h.shown(f)?.text, "Good day friend.");
});

// A lost A Dark Disposition: Lord Trobin, and after A Kingdom Divided his son at the castle (Wiki, A Dark Disposition).
const COMPLETE = 14, FILLER = 1925;
const page = (f) => f.player.getInventory().getAmount(core.ItemIdentifiers.A_DARK_DISPOSITION);
function meetAt(t, id, [x, y, z], items = []) {
  const f = actor(t, [x, y - 1, z], COMPLETE);
  for (const itemId of items) f.player.getInventory().add(new core.Item(itemId, 1), false);
  return { f, npc: h.spawn(f, id, [x, y, z]) };
}
/** Every line of one talk, its menu answered with the option that ends it. */
async function says({ f, npc }) {
  const lines = [];
  await h.talk(f, npc);
  for (let i = 0; i < 30 && h.shown(f); i++) {
    const line = h.shown(f);
    lines.push(line.text);
    if (line.who === "menu") await h.choose(f, line.text.split("|").at(-1));
    else await h.continueLine(f);
  }
  assert.equal(h.shown(f), null, "the talk is over");
  return lines;
}

test("Lord Trobin replaces a lost page for a worn Book or worn memoirs", async (t) => {
  for (const book of [core.ItemIdentifiers.BOOK_OF_THE_DEAD, core.ItemIdentifiers.KHAREDSTS_MEMOIRS]) {
    const lost = meetAt(t, 8505, [1578, 3820, 1]);
    lost.f.player.getEquipment().setItem(core.Equipment.SHIELD_SLOT, new core.Item(book, 1));
    const said = await says(lost);
    assert.ok(said.some((line) => line.startsWith("Thank you for helping our people.")), JSON.stringify(said));
    assert.equal(page(lost.f), 1, String(book));
  }
});

test("Asteros gives A Dark Disposition only while it is neither added nor the player's anywhere", async (t) => {
  const PAGE = core.ItemIdentifiers.A_DARK_DISPOSITION, BOOK = core.ItemIdentifiers.BOOK_OF_THE_DEAD;
  const GIVES = "Ah, I believe you are looking for this.";
  const meet = (items = [BOOK]) => {
    const m = meetAt(t, 11138, [1616, 3668, 1], items);
    const kingdom = h.quest("a_kingdom_divided");
    kingdom.setStage(m.f.player, kingdom.completionValue);
    m.f.player.setAttribute("quest.a_kingdom_divided.asteros-met", 1);
    return m;
  };
  const gives = async (m) => (await says(m)).includes(GIVES);

  const lost = meet();
  assert.deepEqual([await gives(lost), page(lost.f)], [true, 1]);
  assert.deepEqual([await gives(lost), page(lost.f)], [false, 1], "carried");
  lost.f.player.getInventory().deleteNumber(PAGE, 1);
  lost.f.player.getBank(0).add(new core.Item(PAGE, 1), false);
  assert.deepEqual([await gives(lost), page(lost.f)], [false, 0], "banked");

  // Added through the item-on-item packet, as a player does it.
  const added = meet([BOOK, PAGE]);
  require("../dist/net/packet/impl/UseItemPacketListener").UseItemPacketListener.itemOnItem(added.f.player, 1, 0);
  assert.equal(page(added.f), 0, "in the book");
  assert.deepEqual([await gives(added), page(added.f)], [false, 0], "already added");

  const dropped = meet([BOOK, ...Array(27).fill(FILLER)]);
  dropped.f.player.getInventory().forceAdd(dropped.f.player, new core.Item(PAGE, 1));
  dropped.f.player.getInventory().deleteNumber(FILLER, 1);
  assert.deepEqual([await gives(dropped), page(dropped.f)], [false, 0], "on the floor");

  const full = meet([BOOK, ...Array(27).fill(FILLER)]);
  assert.deepEqual([await gives(full), page(full.f)], [true, 0]);
  assert.ok(full.f.messages.some(({ text }) => text === "You need a free inventory space."));
  full.f.player.getInventory().deleteNumber(FILLER, 1);
  assert.deepEqual([await gives(full), page(full.f)], [true, 1], "with room, later");
});
