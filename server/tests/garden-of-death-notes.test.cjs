// Run after `yarn build`: node --test tests/garden-of-death-notes.test.cjs
// The Garden of Death: the box between a finished tablet and "Take the note?", against public rsprox.com recordings.
// Real packets, plugins, cache and map (tests/quest-capture-harness.cjs).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { worldTick } = require("./capture-diff.cjs");
const { ChatType } = require("../dist/net/protocol/ClientProtocol");

const RUIN = [1309, 9871, 0];
const ROPE = { id: 46327, x: 1309, y: 9867 }, CAMP = [1308, 3466];
const TABLET = 748, ITEM_BOX = 193, ITEM_ZOOM = 400;
const MENU = { who: "menu", text: "Yes.|No.", title: "Take the note?" };
let I, NOTES;

before(async () => {
  h.key = "the_garden_of_death";
  await h.setup([RUIN, CAMP]);
  h.tick = (f) => worldTick(h, f);
  I = h.core.ItemIdentifiers;
  NOTES = {
    // 4dfe341f t1630-1635, 55232d01 t521-526, cb452112 t1986, 25ba13c3 t3641, e17a0b04 t4159.
    first: { tablet: I.STONE_TABLET_6, note: I.WORD_TRANSLATIONS, from: 8, read: 10, taken: 12, items: [], text: "As you finish reading, you spot a note stuck to the back of the tablet." },
    // 4dfe341f t2482-2488, cb452112 t2826-2830, 25ba13c3 t4536, e17a0b04 t5037.
    last: { tablet: I.STONE_TABLET_9, note: I.WARNING_NOTE, from: 50, read: 52, taken: 54, items: [I.WORD_TRANSLATIONS], text: "As you finish reading, you spot a note on the floor." },
  };
});
after(() => h.teardown());

const amount = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
async function send(f, packet) { await f.connection.dispatch([packet]); h.tick(f); }
const read = (f, id) => send(f, { type: "inventory_action", slot: slotOf(f, id), itemId: id, widgetId: 3214, option: "Read" });

async function finishTablet(f, { tablet, text }) {
  await read(f, tablet);
  assert.equal(f.player.getInterfaceId(), TABLET);
  await send(f, { type: "interface_close" });
  assert.equal(h.shown(f)?.text, text);
}
function actor(t, { tablet, from, items }) {
  const f = h.actor(t, { stage: from, at: RUIN, done: [], items: [tablet, ...items] });
  // The harness hides calls made inside another packet call, and the tablet's close opens the box.
  f.boxItems = [];
  const sender = f.player.getPacketSender(), item = sender.sendItemOnInterfaces.bind(sender);
  sender.sendItemOnInterfaces = (...args) => { f.boxItems.push(args); return item(...args); };
  h.ticks(f, 6);
  return f;
}

for (const name of ["first", "last"]) {
  test(`the ${name} tablet closed shows its note in an item box, and the menu waits for Continue`, async (t) => {
    const scene = NOTES[name], f = actor(t, scene);
    await finishTablet(f, scene);
    assert.equal(h.shown(f).who, "ItemStatementDialogue");
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), ITEM_BOX);
    assert.deepEqual(f.boxItems, [[(ITEM_BOX << 16) | 1, scene.note, ITEM_ZOOM]]);
    assert.deepEqual(f.messages.filter(({ text }) => /finish reading/.test(text)).map(({ text, type }) => [text, type]), [[scene.text, ChatType.MESBOX]]);
    h.ticks(f, 5);
    assert.equal(h.shown(f).text, scene.text, "the box waits");
    assert.equal(h.stage(f), scene.read);
    await h.continueLine(f);
    assert.deepEqual(h.shown(f), MENU);
    await h.choose(f, "Yes.");
    assert.equal(amount(f, scene.note), 1);
    assert.equal(h.stage(f), scene.taken);
  });

  test(`the ${name} tablet's box left open gives no note, and reading again offers it`, async (t) => {
    const scene = NOTES[name];
    const leave = {
      walk: (f) => f.connection.dispatch([{ type: "move", worldX: RUIN[0], worldY: RUIN[1] + 2, modifierFlags: 0 }]),
      // The ruins block teleports, so the rope is the way out.
      rope: (f) => f.connection.dispatch([{ type: "object_option", id: ROPE.id, x: ROPE.x, y: ROPE.y, clickType: 1 }]),
      death: (f) => f.player.appendDeath(),
      logout: (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
    };
    for (const [how, run] of Object.entries(leave)) {
      const f = actor(t, scene);
      await finishTablet(f, scene);
      await run(f);
      h.ticks(f, 8);
      assert.equal(amount(f, scene.note), 0, how);
      assert.equal(h.stage(f), scene.read, how);
      if (how === "logout" || how === "death") continue;
      assert.equal(h.shown(f), null, how);
      if (how === "rope") assert.ok(f.player.getLocation().getY() < 4000, "out of the ruin");
      await finishTablet(f, scene);
      await h.continueLine(f);
      assert.deepEqual(h.shown(f), MENU, how);
    }
  });

  test(`two Continues of the ${name} tablet's box in one tick open the menu and answer nothing`, async (t) => {
    const scene = NOTES[name], f = actor(t, scene);
    await finishTablet(f, scene);
    const packet = { type: "dialogue_continue", widgetId: ITEM_BOX << 16, childIndex: -1 };
    await f.connection.dispatch([packet, packet]);
    h.tick(f);
    assert.deepEqual(h.shown(f), MENU);
    assert.equal(amount(f, scene.note), 0);
  });
}
