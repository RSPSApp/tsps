// Run after `yarn build`: node --test tests/darkness-of-hallowvale-door-timing.test.cjs
// The ghetto's locked door, the Myreque hideout's wall and the two reward doors (hallowvale/Ghetto.DarknessOfHallowvale.js),
// clicked from a few tiles away: the door opens on the tick the player steps through, two after they arrived, and shuts two
// later (rsprox 395 at 13250-13254, 15744-15748, 19651-19655 and 21143-21147; 975926 at 2851-2855 for the eastern reward
// door). Real packets, plugins, map and world ticks.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const INVISWALL = 38848, DOOR_OPEN = 62;
const DOORS = [
  { name: "the ghetto's locked door", from: [3604, 3221], id: 18091, open: 18092, at: [3608, 3221], near: "3608,3221", far: "3609,3221", text: "You swing the door open." },
  { name: "the locked door from the east", from: [3613, 3221], id: 18091, open: 18092, at: [3608, 3221], near: "3609,3221", far: "3608,3221", text: "You swing the door open." },
  { name: "the hideout's wall", from: [3640, 3256], id: 17980, open: 17981, at: [3640, 3253], near: "3640,3253", far: "3640,3252", text: "You push the door to one side." },
  { name: "the western reward door", from: [3594, 3223], id: 18057, open: 18058, at: [3594, 3219], near: "3594,3219", far: "3594,3218" },
  { name: "the eastern reward door", from: [3625, 3226], id: 18057, open: 18058, at: [3625, 3223], near: "3625,3224", far: "3625,3223" },
];
let core;

before(async () => {
  h.key = "darkness_of_hallowvale";
  await h.setup(DOORS.map(({ at }) => at));
  core = h.core;
});
after(() => h.teardown());

function actor(t, { from }, { stage = 320, varbits = { 2578: 1 }, items = [] } = {}) {
  const f = h.actor(t, { stage, items, at: [...from, 0], done: [],
    attributes: { "darkness-of-hallowvale:varbits": varbits, "darkness-of-hallowvale:save-version": 1 } });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  for (let i = 0; i < 2; i++) core.World.process();
  f.log = [];
  f.now = 0;
  const sender = f.player.getPacketSender();
  const spy = (method, note) => {
    const original = sender[method].bind(sender);
    t.mock.method(sender, method, (...args) => { f.log.push([f.now, note(...args)]); return original(...args); });
  };
  spy("sendObject", (object) => object.getId());
  spy("sendSoundEffect", (id) => `sound ${id}`);
  t.mock.method(f.player, "sendMessage", (text) => { f.log.push([f.now, text]); return f.player; });
  return f;
}

function tick(f) {
  f.now += 1;
  const before = f.player.getLocation();
  const from = `${before.getX()},${before.getY()}`;
  core.World.process();
  const now = f.player.getLocation();
  const to = `${now.getX()},${now.getY()}`;
  if (to !== from) f.log.push([f.now, to]);
}

const click = (f, door) => f.connection.dispatch([{ type: "object_option", id: door.id, x: door.at[0], y: door.at[1], clickType: 1 }]);
const when = (f, what) => f.log.filter(([, entry]) => entry === what).map(([at]) => at);

for (const door of DOORS) {
  test(`${door.name} opens on the tick of the step through`, async (t) => {
    const f = actor(t, door);
    await click(f, door);
    for (let i = 0; i < 10; i++) tick(f);
    const [arrived] = when(f, door.near);
    assert.ok(arrived, JSON.stringify(f.log));
    assert.deepEqual(when(f, door.far), [arrived + 2], "the step");
    assert.deepEqual(when(f, INVISWALL), [arrived + 2], "the doorway");
    assert.deepEqual(when(f, door.open), [arrived + 2], "the open leaf");
    assert.deepEqual(when(f, `sound ${DOOR_OPEN}`), [arrived + 2], "door_open");
    if (door.text) assert.deepEqual(when(f, door.text), [arrived + 2], "the line");
    assert.deepEqual(when(f, door.id), [arrived + 4], "shut");
  });
}

test("a player moved off before the door opens leaves it shut, and can open it afterwards", async (t) => {
  const [door] = DOORS;
  const f = actor(t, door);
  await click(f, door);
  for (let i = 0; i < 8 && !when(f, door.near).length; i++) tick(f);
  tick(f); // the click is handled; the door opens with the next tick
  f.player.moveTo(new core.Location(...door.from, 0));
  for (let i = 0; i < 4; i++) tick(f);
  assert.deepEqual([...when(f, INVISWALL), ...when(f, door.far)], []);
  await click(f, door);
  for (let i = 0; i < 8; i++) tick(f);
  assert.equal(when(f, door.far).length, 1);
  assert.equal(when(f, INVISWALL).length, 1);
});

test("the first unlock with the key opens on the tick of the continue, and shuts two ticks later (rev 242, t2437-2439)", async (t) => {
  const door = DOORS[0];
  const f = actor(t, door, { stage: 65, varbits: {}, items: [9654] });
  await click(f, door);
  for (let i = 0; i < 8 && !when(f, door.near).length; i++) tick(f);
  const [arrived] = when(f, door.near);
  assert.ok(arrived, JSON.stringify(f.log));
  for (let i = 0; i < 3; i++) tick(f); // the key box waits for the player's click
  assert.deepEqual(when(f, "The door seems to be locked.").length, 1, JSON.stringify(f.log));
  assert.deepEqual(when(f, door.far), [], "nothing opens before the continue");
  assert.deepEqual(when(f, INVISWALL), []);
  const at = f.now + 1;
  const group = f.player.getPacketSender().getChatboxGroupId();
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 2, childIndex: -1 }]); // the continue click
  tick(f); // handled with the player's packets: everything on that very tick
  assert.deepEqual(when(f, door.text), [at], "the line");
  assert.deepEqual(when(f, INVISWALL), [at], "the doorway");
  assert.deepEqual(when(f, door.open), [at], "the open leaf");
  assert.deepEqual(when(f, `sound ${DOOR_OPEN}`), [at], "door_open");
  assert.deepEqual(when(f, door.far), [at], "the step");
  for (let i = 0; i < 4; i++) tick(f);
  assert.deepEqual(when(f, door.id), [at + 2], "shut");
});