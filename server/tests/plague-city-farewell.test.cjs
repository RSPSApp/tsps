// Run after `yarn build`: node --test tests/plague-city-farewell.test.cjs
//
// Elena leaving her cell, as six public rsprox.com recordings on normal worlds show it
// (4d03aefa18874e2e89b6fca6b576a56e ticks 1387-1396 and five more). Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const ELENA = 6206, HAVE_WARRANT = 27, FREED = 28;
const FADE = 174, FADE_SCRIPT = 948, OUT = [0, 255, 0, 0, 50], IN = [0, 0, 0, 255, 50];
const EDMOND_UP_TOP = 1783, ELENA_AT_HOME = 1784;
const AT = [2541, 9671, 0], ELENA_AT = [2542, 9671, 0], LAST = /^Go and see my father/;
const CONTINUE = { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 };

before(async () => {
  h.key = "plague_city";
  await h.setup([[2541, 9671], [3222, 3218]], { definitions: true });
});
after(h.teardown);

/** A player on Elena's last line, with the fades and varbits sent from there on. */
async function hearHerOut(t) {
  const f = h.actor(t, { stage: HAVE_WARRANT, at: AT, done: [] });
  const elena = h.spawn(f, ELENA, ELENA_AT);
  await h.talk(f, elena);
  for (let i = 0; i < 12 && !LAST.test(h.shown(f)?.text); i++) await h.continueLine(f);
  assert.match(h.shown(f).text, LAST);
  assert.equal(h.stage(f), HAVE_WARRANT);
  f.fades = [];
  const sender = f.player.getPacketSender(), mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (uid, group, type, options) => {
    const script = options?.postScripts?.find(({ scriptId }) => scriptId === FADE_SCRIPT);
    if (group === FADE) f.fades.push([f.tick, script.args]);
    return mount(uid, group, type, options);
  };
  f.calls.length = 0;
  return { f, elena };
}
const varbit = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).map((c) => [c.tick, c.args[1]]).at(-1);
const runs = (f, count) => { for (let i = 0; i < count; i++) h.tick(f); };

test("the screen fades out as her last line is continued; three ticks later she is gone and it fades in", async (t) => {
  const { f } = await hearHerOut(t);
  await h.continueLine(f);
  const from = f.tick;
  assert.equal(h.shown(f), null, "the chat is closed");
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
  assert.deepEqual([h.stage(f), f.fades], [HAVE_WARRANT, [[from, OUT]]]);
  runs(f, 2);
  assert.equal(h.stage(f), HAVE_WARRANT);
  h.tick(f);
  assert.equal(h.stage(f), FREED);
  assert.deepEqual(f.fades, [[from, OUT], [from + 3, IN]]);
  assert.deepEqual([varbit(f, ELENA_AT_HOME), varbit(f, EDMOND_UP_TOP)], [[from + 3, 1], [from + 3, 0]]);
});

test("two continues at once, or a click on her on any tick of the dark, fade once and start no second talk", async (t) => {
  for (const wait of [0, 1, 2]) {
    const { f, elena } = await hearHerOut(t);
    await f.connection.dispatch([CONTINUE, CONTINUE]);
    h.tick(f);
    const said = f.said.length;
    runs(f, wait);
    await f.connection.dispatch([{ type: "npc_option", index: elena.getIndex(), clickType: 1 }]);
    for (let i = 0; i < 8; i++) {
      h.tick(f);
      assert.equal(h.shown(f), null, `clicked ${wait} ticks in, tick ${i}`);
    }
    assert.deepEqual([h.stage(f), f.fades.map(([, args]) => args), f.said.length], [FREED, [OUT, IN], said]);
  }
});

test("leaving on her last line frees nobody, and she can be heard again", async (t) => {
  const { f, elena } = await hearHerOut(t);
  await h.dispatch(f, { type: "move", worldX: AT[0], worldY: AT[1] - 1, modifierFlags: 0 });
  runs(f, 6);
  assert.deepEqual([h.stage(f), f.fades], [HAVE_WARRANT, []]);
  await h.converse(f, () => h.talk(f, elena));
  runs(f, 4);
  assert.equal(h.stage(f), FREED);
});

test("once she is heard out, nothing done in the dark keeps the screen black or her in the cell", async (t) => {
  const { core } = h;
  for (const [how, act] of [
    ["walking off", (f) => h.dispatch(f, { type: "move", worldX: AT[0], worldY: AT[1] - 1, modifierFlags: 0 })],
    ["a teleport", (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.NORMAL, false)],
    ["a tablet's or an Ectophial's teleport", (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType.TELE_TAB, false)],
    ["a death", (f) => f.player.appendDeath()],
    ["cancelled tasks", (f) => { core.TaskManager.cancelTasks(f.player); core.TaskManager.cancelTasks(f.player.getIndex()); }],
  ]) {
    const { f } = await hearHerOut(t);
    await h.continueLine(f);
    await act(f);
    runs(f, 10);
    assert.deepEqual([h.stage(f), f.fades.map(([, args]) => args)], [FREED, [OUT, IN]], how);
  }
});

test("a logout in the dark leaves the stage for the next login", async (t) => {
  const { f } = await hearHerOut(t);
  await h.continueLine(f);
  h.core.World.getPlayers().remove(f.player);
  f.player.setRegistered?.(false);
  assert.equal(f.player.isRegistered(), false);
  for (let i = 0; i < 6; i++) h.core.TaskManager.process();
  assert.deepEqual([h.stage(f), f.fades.map(([, args]) => args)], [HAVE_WARRANT, [OUT]]);
});
