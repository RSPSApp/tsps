// The Final Dawn: the locked door inside Janus's house opens to the name on the dog's tag, entered on a combination lock, and
// Captain Vibia is called in through it: rsprox 232/3128 (a normal world) ticks 993-1020, 237/1162 (Leagues) ticks 8572-8592
// and rsprox.com 97fa97e2 (243) ticks 1880-1903.
// From server/: node --test tests/final-dawn-inner-door.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const DOOR = 56513, DOOR_OPEN = 56514, AT_DOOR = [1649, 3093, 0];
const VIBIA_OUT = 14302, VIBIA_IN = 14303;
const LOCK = 809, LOCK_SETUP = 6963, LOCK_ROW = 5195;
const GUS = 40000, WRONG = 41000;
const MINIMAP = 6719, HOUSE_CHAT = 16715, UNLOCK_SOUND = 2419;
const UNLOCKED = "You unlock the door and call in Captain Vibia to join you.";
const DOG_CALMED = { "quest.the_final_dawn.bits": 1 };
const TALK = [
  "Good work. Now that the property is secure, we need to prepare for the return of this Forebearer Janus. I trust you brought supplies?",
  "Er... What kind of supplies?",
  "First, we'll need a way to restrain him.",
  "Hmm... I don't think I have anything suitable on me.",
  "Well, what about something to knock him out with?",
  "I don't think I have anything for that either. Shall I head out and gather some things?",
  "No. This cultist could be back at any moment and we need to make sure we're here when he does. Let's have a look around and see if there's anything in the house we can use instead.",
];

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1648, 3096], [3222, 3218]], { definitions: true });
});
after(() => h.teardown());

function actor(t, { stage = 17, at = [1650, 3093, 0], attributes = DOG_CALMED } = {}) {
  const f = h.actor(t, { stage, at, attributes, done: ["the_heart_of_darkness", "perilous_moons"] });
  Object.assign(f, { fades: [], boxes: [], scripts: [], locs: [] });
  const sender = f.player.getPacketSender();
  const spy = (name, note) => { const own = sender[name].bind(sender); sender[name] = (...args) => { note(args); return own(...args); }; };
  spy("mountSubInterface", ([, group, , options]) => { if (group === 174) f.fades.push([f.tick, options.postScripts[0].args[1] === 255 ? "out" : "in"]); });
  spy("sendInterfaceScript", ([id, args]) => f.scripts.push([id, args]));
  spy("sendObject", ([object]) => f.locs.push([f.tick, object.getId(), object.getLocation().getX(), object.getLocation().getY(), object.getFace()]));
  // The box's words, and whether it has its Continue.
  spy("sendString", ([text, widget]) => {
    if (widget === ((229 << 16) | 3)) f.boxes.push([f.tick, text]);
    if (widget === ((229 << 16) | 4)) f.boxes.at(-1).push(text !== "");
  });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
  return f;
}
const at = (mobile) => { const l = mobile.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const own = (f, id) => [...h.core.World.getNpcs()].find((npc) => npc?.getId() === id && npc.getOwner?.() === f.player && npc.isRegistered());
const varbits = (f, id, from) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id && c.tick >= from).map((c) => [c.tick - from, c.args[1]]);
const openDoor = async (f) => {
  await h.dispatch(f, { type: "object_option", id: DOOR, x: 1649, y: 3093, clickType: 1 });
  for (let i = 0; i < 10 && f.player.getInterfaceId() !== LOCK; i++) h.tick(f);
};
const enter = async (f, amount) => {
  await f.connection.dispatch([{ type: "dialogue_amount", amount }]);
  h.tick(f);
  f.from = f.tick;
};

test("Open shows the door's own three dials, for a player who has not petted the dog", async (t) => {
  const f = actor(t);
  await openDoor(f);
  assert.equal(f.player.getInterfaceId(), LOCK);
  assert.deepEqual(f.scripts.filter(([id]) => id === LOCK_SETUP), [[LOCK_SETUP, [(LOCK << 16) | 1, (LOCK << 16) | 4, 3, LOCK_ROW, 1, -1]]]);
  assert.deepEqual(at(f.player), AT_DOOR);
  assert.equal(h.stage(f), 17, "nothing opens on the click");
  assert.equal(own(f, VIBIA_IN), undefined);
});

test("the dials spell GUS", () => {
  const { CacheDefinitions } = h.core;
  const dials = CacheDefinitions.getDbRow(LOCK_ROW).columns.get(3).map((row) => CacheDefinitions.getDbRow(row).columns.get(0));
  assert.equal([0, 4, 0].map((place, dial) => dials[dial][place]).join(""), "GUS");
});

test("GUS: the sound and a held box in the dark, the door and Vibia three ticks on, the screen and her talk on the fourth", async (t) => {
  const f = actor(t);
  await openDoor(f);
  await enter(f, GUS);
  assert.equal(f.player.getInterfaceId() === LOCK, false);
  assert.deepEqual(f.boxes, [[f.from, UNLOCKED, false]]);
  assert.deepEqual(f.fades, [[f.from, "out"]]);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendSoundEffect").map((c) => [c.tick - f.from, c.args[0]]), [[0, UNLOCK_SOUND], [0, UNLOCK_SOUND]]);
  h.ticks(f, 2);
  assert.deepEqual([h.stage(f), own(f, VIBIA_IN), f.player.getMovementQueue().isMovementBlocked()], [17, undefined, true]);
  h.tick(f);
  assert.equal(h.stage(f), 18);
  assert.equal(own(f, VIBIA_OUT), undefined);
  assert.equal(own(f, VIBIA_IN).getPrivateArea(), f.player.getPrivateArea(), "the player sees her");
  assert.deepEqual([at(own(f, VIBIA_IN)), own(f, VIBIA_IN).getFace().getDirection().getId()], [[1651, 3093, 0], 3]);
  const leaves = f.locs.filter(([, id]) => id === DOOR_OPEN).map((loc) => loc.join());
  assert.deepEqual([...new Set(leaves)], [[f.from + 3, DOOR_OPEN, 1648, 3093, 3].join()]);
  assert.equal(f.boxes.length, 1);
  h.tick(f);
  assert.deepEqual(f.boxes.slice(1), [[f.from + 4, UNLOCKED, true]]);
  assert.deepEqual(f.fades.slice(1), [[f.from + 4, "in"]]);
  assert.deepEqual(varbits(f, MINIMAP, f.from).filter(([, value], i, all) => i === 0 || all[i - 1][1] !== value), [[1, 2], [4, 0]]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.deepEqual(at(f.player), AT_DOOR, "the player stays where they are");
  assert.equal(f.messages.filter((message) => message.text === UNLOCKED && message.type === undefined).length, 0, "not a plain chat line");
  const said = [];
  for (let i = 0; i < TALK.length; i++) {
    assert.deepEqual(varbits(f, HOUSE_CHAT, f.from).some(([, value]) => value === 1), false);
    await h.continueLine(f);
    said.push(h.shown(f)?.text);
  }
  assert.deepEqual(said, TALK);
  assert.equal(varbits(f, HOUSE_CHAT, f.from).at(-1)[1], 1, "with her last line");
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "So you're a Knight of Varlamore?|I'll get searching.");
});

test("another name does not open it, and the lock can be tried again", async (t) => {
  const f = actor(t);
  await openDoor(f);
  await enter(f, WRONG);
  h.ticks(f, 6);
  assert.deepEqual([h.stage(f), f.boxes, f.fades], [17, [], []]);
  await openDoor(f);
  await enter(f, GUS);
  h.ticks(f, 4);
  assert.equal(h.stage(f), 18);
});

test("a closed lock takes no name", async (t) => {
  const f = actor(t);
  await openDoor(f);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.tick(f);
  await enter(f, GUS);
  h.ticks(f, 5);
  assert.deepEqual([h.stage(f), f.boxes], [17, []]);
});

test("clicks in the dark neither end it nor start it again", async (t) => {
  const f = actor(t);
  await openDoor(f);
  await enter(f, GUS);
  await f.connection.dispatch([
    { type: "object_option", id: DOOR, x: 1649, y: 3093, clickType: 1 },
    { type: "move", worldX: 1651, worldY: 3094, modifierFlags: 0 },
    { type: "interface_close" },
    { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 },
  ]);
  h.ticks(f, 4);
  assert.deepEqual(f.boxes.map(([tick, , continues]) => [tick - f.from, continues]), [[0, false], [4, true]]);
  assert.deepEqual([h.stage(f), at(f.player)], [18, AT_DOOR]);
});

test("a player who is moved away in the dark gets the screen and the controls back, and the door stays locked", async (t) => {
  const f = actor(t);
  await openDoor(f);
  await enter(f, GUS);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 5);
  assert.deepEqual([h.stage(f), h.shown(f), f.player.getMovementQueue().isMovementBlocked(), f.fades.at(-1)[1]], [17, null, false, "in"]);
  assert.equal(f.player.getPacketSender().getChatboxGroupId() === 229, false);
});

for (const [when, ticks, stage] of [["before the door opens", 0, 17], ["a tick later", 1, 17], ["as it stands open", 3, 18]]) {
  test(`a player who dies in the dark, ${when}, is not talked to, and the death keeps its hold on them`, async (t) => {
    const f = actor(t);
    await openDoor(f);
    await enter(f, GUS);
    h.ticks(f, ticks);
    f.player.setHitpoints(0);
    f.player.appendDeath();
    h.ticks(f, 4 - ticks);
    assert.deepEqual([h.stage(f), h.shown(f), f.boxes.length, f.fades.at(-1)[1]], [stage, null, 1, "in"]);
    assert.equal(varbits(f, MINIMAP, f.from).at(-1)?.[1] ?? 0, 0);
    if (ticks < 3) assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "the death's own hold");
    for (let i = 0; i < 15 && at(f.player)[0] === AT_DOOR[0]; i++) h.tick(f);
    assert.notDeepEqual(at(f.player), AT_DOOR);
    h.ticks(f, 3);
    assert.deepEqual([h.shown(f), f.boxes.length, f.player.getMovementQueue().isMovementBlocked()], [null, 1, false]);
  });
}

test("a player who is moved away as the door stands open hears nothing of it where they are", async (t) => {
  const f = actor(t);
  await openDoor(f);
  await enter(f, GUS);
  h.ticks(f, 3);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 3);
  assert.deepEqual([h.stage(f), h.shown(f), f.boxes.length, f.player.getMovementQueue().isMovementBlocked()], [18, null, 1, false]);
  assert.equal(f.player.getPacketSender().getChatboxGroupId() === 229, false);
});

test("a player who is gone before the door opens finds it still locked", async (t) => {
  const f = actor(t);
  await openDoor(f);
  await enter(f, GUS);
  h.core.World.getPlayers().remove(f.player);
  for (let i = 0; i < 5; i++) { h.core.World.processCycle++; h.core.TaskManager.process(); }
  assert.deepEqual([h.stage(f), f.boxes.length, own(f, VIBIA_IN)], [17, 1, undefined]);
  h.core.World.getPlayers().add(f.player);
});

test("one who left before her talk hears it from her without the box; one who heard it is asked to keep looking", async (t) => {
  const f = actor(t, { stage: 18, at: AT_DOOR });
  await h.talk(f, own(f, VIBIA_IN));
  assert.equal(h.shown(f)?.text, TALK[0]);
  assert.deepEqual(f.boxes, []);
  for (let i = 1; i < TALK.length; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, TALK.at(-1));
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 2);
  await h.talk(f, own(f, VIBIA_IN));
  assert.match(h.shown(f)?.text ?? "", /^We need to prepare for the return of this Forebearer Janus\./);
});

test("the door has no lock to show before the dog is calmed", async (t) => {
  const f = actor(t, { stage: 16, attributes: {} });
  await openDoor(f);
  assert.notEqual(f.player.getInterfaceId(), LOCK);
  assert.equal(h.stage(f), 16);
});
