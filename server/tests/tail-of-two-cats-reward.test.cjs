// Run after `yarn build`: node --test tests/tail-of-two-cats-reward.test.cjs
// A Tail of Two Cats' present and lamps, and the track that comes with the chores: rsprox.com
// 91ccd60ef3f64047adcb3029131b470a t763-829 and f9b30c6f79494ebc8a358e863230864c t944, revision 243.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { h, ITEM, NPC, REGIONS, actor, talkTo, count, varbit, group, kept, WINDOWS } = require("./tail-of-two-cats-harness.cjs");
before(() => h.setup(REGIONS));
after(() => h.teardown());
const GOT_REWARD = 1035, TWO_ITEMS = 11, FILLER = 590, STRANGE_PLACE = 470;
const ids = (f) => f.player.getInventory().getItems().map((item) => item?.getId() ?? -1);
const open = (f, slot) => h.dispatch(f, { type: "inventory_action", itemId: ITEM.PRESENT, slot, widgetId: 3214, option: "Open" });

test("the present opens in its own slot, with a box of what was in it", async (t) => {
  const f = actor(t, 70, { items: [[FILLER, 3], [ITEM.PRESENT]] });
  await open(f, 3);
  assert.deepEqual(ids(f).slice(0, 7), [FILLER, FILLER, FILLER, ITEM.MOUSE_TOY, ITEM.LAMP, ITEM.LAMP, -1]);
  assert.equal(group(f), TWO_ITEMS);
  assert.equal(f.player.getDialogueManager().getCurrent().getText(), "Inside the present was a mouse toy and two antique<br>lamps.");
  await h.continueLine(f);
  assert.equal(group(f), -1);
});

test("it needs two slots more, and a second click on it opens nothing", async (t) => {
  const f = actor(t, 70, { items: [[FILLER, 26], [ITEM.PRESENT]] }), had = kept(f);
  await open(f, 26);
  assert.equal(kept(f), had, "kept with one slot free");
  assert.equal(group(f), -1);
  f.player.getInventory().deleteNumber(FILLER, 1);
  await open(f, 26);
  await open(f, 26);
  assert.deepEqual([count(f, ITEM.PRESENT), count(f, ITEM.MOUSE_TOY), count(f, ITEM.LAMP)], [0, 1, 2]);
});

for (const [name, [openWindow, up]] of Object.entries(WINDOWS)) {
  test(`${name} over the present's box stays, and the box goes`, async (t) => {
    const f = actor(t, 70, { items: [[ITEM.PRESENT]] });
    await open(f, 0);
    openWindow(f);
    h.ticks(f, 2);
    assert.equal(up(f), true);
    if (name !== "a make menu") assert.notEqual(group(f), TWO_ITEMS); // which takes the box's own place
  });
}

test("a lamp's words", async (t) => {
  const f = actor(t, 70, { items: [[ITEM.LAMP]] });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.THIEVING, 40, false);
  let request;
  const emit = h.PM.emitCustomEvent.bind(h.PM);
  t.mock.method(h.PM, "emitCustomEvent", (name, event) => {
    if (name === "xpreward:open") request = event;
    return emit(name, event);
  });
  await h.dispatch(f, { type: "inventory_action", itemId: ITEM.LAMP, slot: 0, widgetId: 3214, option: "Rub" });
  assert.equal(request.onConfirm(h.core.Skill.THIEVING, "Thieving"),
    "<col=0000ff>Your wish has been granted!</col><br>You have been awarded 2,500 Thieving experience!");
});

test("completing the quest marks its reward taken, as a login does", async (t) => {
  const f = actor(t, 60);
  await talkTo(f, NPC.UNFERTH, "Before you go");
  assert.equal(varbit(f, GOT_REWARD), 0);
  await h.continueLine(f);
  assert.deepEqual([h.stage(f), varbit(f, GOT_REWARD), count(f, ITEM.PRESENT)], [70, 1, 1]);
  const back = actor(t, 70);
  back.player.getPacketSender().sendVarbit(GOT_REWARD, 0);
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: back.player });
  assert.equal(varbit(back, GOT_REWARD), 1);
});

test("Strange Place is unlocked with the list of chores", async (t) => {
  const f = actor(t, 6), tracks = [];
  const emit = h.PM.emitCustomEvent.bind(h.PM);
  t.mock.method(h.PM, "emitCustomEvent", (name, event) => {
    if (name === "music:unlock-track" && event.trackId === STRANGE_PLACE) tracks.push([event.trackId, h.stage(f)]);
    return emit(name, event);
  });
  await talkTo(f, NPC.SPHINX, "Bob has given you a list of chores", ["Ask the Sphinx for help for Bob.", "Skip cutscene and view summary."]);
  assert.deepEqual(tracks, [[STRANGE_PLACE, 10]]);
  assert.ok(f.messages.some(({ text }) => /unlocked a new music track: .*Strange Place/.test(text)));
});
