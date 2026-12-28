// Run after `yarn build`: node --test tests/plague-city-cure.test.cjs
//
// Bravek drinking the hangover cure, as six public rsprox.com recordings on normal worlds show it
// (4d03aefa18874e2e89b6fca6b576a56e ticks 1235-1240 and five more). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BRAVEK = 4252, BRAVEK_DRINKING = 4253, NEED_CURE = 26, HAVE_WARRANT = 27, GROWL = "Grruurgh!";
const AT = [2535, 3314, 0], BRAVEK_AT = [2535, 3315, 0];
const BOX = /^You give Bravek the hangover cure\. Bravek gulps down/, NEXT = /^Ooh that's much better!/;
const I = (name) => h.core.ItemIdentifiers[name];
let CONTINUE;

before(async () => {
  h.key = "plague_city";
  await h.setup([[2535, 3315]], { definitions: true });
  CONTINUE = { type: "dialogue_continue", widgetId: 193 << 16, childIndex: 0 };
});
after(h.teardown);

function meet(t, items = ["HANGOVER_CURE"]) {
  const f = h.actor(t, { stage: NEED_CURE, at: AT, items: items.map(I), done: [] });
  const bravek = h.spawn(f, BRAVEK, BRAVEK_AT);
  f.growls = [];
  const say = bravek.forceChat.bind(bravek);
  bravek.forceChat = (text) => { f.growls.push([f.tick, text]); return say(text); };
  return { f, bravek };
}

async function playTo(f, wanted) {
  for (let i = 0; i < 12; i++) {
    const line = h.shown(f);
    assert.ok(line, `the talk ended before ${wanted}: ${JSON.stringify(f.said.slice(-3))}`);
    if (wanted.test(line.text)) return f.tick;
    await h.continueLine(f);
  }
  assert.fail(`${wanted} was never shown`);
}

const START = {
  "Talk-to": ({ f, bravek }) => h.talk(f, bravek),
  "the cure used on him": async ({ f, bravek }) => {
    const slot = f.player.getInventory().getSlotForItemId(I("HANGOVER_CURE"));
    await h.dispatch(f, { type: "item_on_npc", targetIndex: bravek.getIndex(), itemId: I("HANGOVER_CURE"), slot, widgetId: 149 << 16 });
    for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  },
};

for (const [name, start] of Object.entries(START)) {
  test(`${name}: he growls as the box shows, and his next line answers its continue`, async (t) => {
    const met = meet(t), { f, bravek } = met;
    await start(met);
    await playTo(f, /^Try this\./);
    assert.deepEqual(f.growls, []);
    const box = await playTo(f, BOX);
    assert.deepEqual(f.growls, [[box, GROWL]]);
    assert.deepEqual([h.stage(f), bravek.getNpcTransformationId()], [HAVE_WARRANT, BRAVEK_DRINKING]);
    h.ticks(f, 3);
    assert.equal(bravek.getNpcTransformationId(), -1, "himself again three ticks later");
    await h.continueLine(f);
    assert.match(h.shown(f).text, NEXT, "on the continue's own tick");
    assert.equal(f.growls.length, 1);
  });
}

test("two continues on the box growl once and skip nothing", async (t) => {
  const { f, bravek } = meet(t);
  await h.talk(f, bravek);
  await playTo(f, BOX);
  await f.connection.dispatch([CONTINUE, CONTINUE]);
  h.tick(f);
  assert.match(h.shown(f).text, NEXT);
  assert.equal(f.growls.length, 1);
});

test("walking off the box, a teleport or a death leaves the cure given and nothing more said", async (t) => {
  for (const [how, leave] of [
    ["walking off", (f) => h.dispatch(f, { type: "move", worldX: AT[0], worldY: AT[1] - 1, modifierFlags: 0 })],
    ["a teleport", (f) => { h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType.NORMAL, false); h.ticks(f, 6); }],
    ["a death", (f) => { f.player.appendDeath(); h.ticks(f, 8); }],
  ]) {
    const { f, bravek } = meet(t);
    await h.talk(f, bravek);
    await playTo(f, BOX);
    await leave(f);
    h.ticks(f, 5);
    assert.deepEqual([h.stage(f), f.player.getInventory().getAmount(I("HANGOVER_CURE")), f.growls.length], [HAVE_WARRANT, 0, 1], how);
    assert.equal(h.shown(f), null, how);
    assert.equal(bravek.getNpcTransformationId(), -1, how);
  }
});

test("without the cure he neither drinks nor growls", async (t) => {
  const { f, bravek } = meet(t, []);
  await h.converse(f, () => h.talk(f, bravek));
  assert.deepEqual([h.stage(f), f.growls], [NEED_CURE, []]);
});

test("the cure dropped before or on \"Try this.\": the talk stops there, with no growl and no thanks", async (t) => {
  for (const start of Object.values(START)) for (const [up, next] of [[/^Uurgh! My head/, /^Try this\./], [/^Try this\./, BOX]]) {
    const met = meet(t), { f, bravek } = met;
    await start(met);
    await playTo(f, up);
    f.player.getInventory().deleteNumber(I("HANGOVER_CURE"), 1);
    await h.continueLine(f);
    h.ticks(f, 4);
    assert.equal(h.shown(f), null);
    assert.equal(f.said.some(({ text }) => next.test(text) || NEXT.test(text)), false, `${next}`);
    assert.deepEqual([h.stage(f), f.growls, bravek.getNpcTransformationId()], [NEED_CURE, [], -1]);
  }
});
