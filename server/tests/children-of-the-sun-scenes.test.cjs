// Run after `yarn build`: node --test tests/children-of-the-sun-scenes.test.cjs
//
// The eavesdrop and the cell of Children of the Sun as the public recordings listed in
// docs/quests/children-of-the-sun/README.md show them, read slowly. Real packets, plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const HOUSE_DOOR = 50048, WINDOW = [3259, 3398, 0], ROOF = [3203, 3474, 2];
let core, N;

before(async () => {
  h.key = "children_of_the_sun";
  await h.setup([WINDOW, ROOF, [3224, 3426]], { definitions: true });
  ({ core } = h);
  N = core.NpcIdentifiers;
});
after(() => h.teardown());

const own = (f) => [...core.World.getNpcs()].filter((npc) => npc && npc.isRegistered() && npc.getOwner?.() === f.player);
const tick = (f) => h.tick(f);

/** Logged in at `stage`, with what the scenes send kept as [tick, what, ...]. */
function actor(t, stage, at) {
  const f = h.actor(t, { stage, at, done: [], attributes: { "children-of-the-sun:schema": 2 } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  f.sent = [];
  const sender = f.player.getPacketSender();
  for (const [name, keep] of [
    ["sendCameraMoveTo", 3], ["sendCameraReset", 0], ["sendSong", 2], ["sendSoundEffect", 1], ["sendVarbit", 2],
    ["closeSubInterface", 1], ["sendTabInterface", 2], ["sendHideNpcOps", 1], ["sendObject", 1],
  ]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { f.sent.push([f.tick, name, ...args.slice(0, keep)]); return send(...args); };
  }
  return f;
}

const only = (f, name, from = 0) => f.sent.filter(([at, what]) => what === name && at >= from);

/** The scenes' own songs and the silence, not the area's. */
const songs = (f) => only(f, "sendSong").filter(([, , id]) => [774, 775, 147].includes(id));

/** Reads on, `slow` ticks a line, until `text` is up; the tick it came up on. */
async function readTo(f, text, slow = 1) {
  for (let i = 0; i < 400; i++) {
    const line = h.shown(f);
    if (line?.text === text) return f.tick;
    if (line && line.text !== "") {
      for (let wait = 1; wait < slow; wait++) tick(f);
      await h.continueLine(f);
    } else tick(f);
  }
  return assert.fail(`never said: ${text}; ${JSON.stringify([f.tick, f.scene, h.stage(f), String(f.player.getLocation()), f.said.slice(-3), f.sent.slice(-6).map(String)])}`);
}

/** Stage 8 with the guard inside: the door starts the eavesdrop. */
async function eavesdrop(t, run = true) {
  const f = actor(t, 8, [3259, 3400, 0]);
  f.player.setRunning(run);
  await h.dispatch(f, { type: "object_option", id: HOUSE_DOOR, x: 3259, y: 3400, clickType: 1 });
  for (let i = 0; i < 20 && !songs(f).length; i++) tick(f);
  assert.ok(songs(f).length);
  f.scene = songs(f)[0][0];
  return f;
}

test("the player walks to the window a tile a tick, whatever their run setting (t367-372)", async (t) => {
  for (const run of [true, false]) {
    const f = await eavesdrop(t, run);
    const walk = [];
    for (let i = 0; i < 6; i++) {
      tick(f);
      walk.push(`${f.player.getLocation().getX()},${f.player.getLocation().getY()}`);
    }
    assert.deepEqual(walk, ["3255,3397", "3256,3397", "3257,3398", "3258,3398", "3259,3398", "3259,3398"], `running ${run}`);
    assert.ok(h.shown(f).text.startsWith("What are you up to"));
  }
});

test("the eavesdrop's shots change with its lines and hold however slowly they are read", async (t) => {
  const f = await eavesdrop(t);
  const shots = () => only(f, "sendCameraMoveTo").map(([at, , x, y]) => [at, x, y]);
  const late = await readTo(f, "You're late.", 5);
  assert.deepEqual(shots(), [[f.scene + 1, 3252, 3396], [late, 3263, 3395]]);
  const last = await readTo(f, "This doesn't sound good. I'd better let that sergeant know.", 5);
  assert.ok(last - f.scene > 40, "slowly");
  assert.deepEqual(shots().slice(2), [[last, 3252, 3396]]);
  assert.deepEqual(only(f, "sendCameraReset", f.scene + 1), [], "no reset while they talk");
  for (let i = 0; i < 6; i++) tick(f);
  assert.deepEqual(only(f, "sendCameraReset", f.scene + 1), []);
  await h.continueLine(f);
  for (let i = 0; i < 8; i++) tick(f);
  assert.equal(h.stage(f), 10);
  assert.ok(only(f, "sendCameraReset", last).length > 0);
});

test("its song breaks off for two ticks, and not once the talk is over", async (t) => {
  const f = await eavesdrop(t);
  await readTo(f, "This doesn't sound good. I'd better let that sergeant know.", 4);
  assert.deepEqual(songs(f).map(([at, , id]) => [at - f.scene, id]), [[0, 774], [23, 147], [25, 774]]);

  const quick = await eavesdrop(t);
  await readTo(quick, "This doesn't sound good. I'd better let that sergeant know.");
  await h.continueLine(quick);
  for (let i = 0; i < 30; i++) tick(quick);
  assert.equal(h.stage(quick), 10);
  if (quick.tick - quick.scene > 23) {
    const ended = only(quick, "sendCameraReset", quick.scene + 1)[0][0];
    assert.deepEqual(only(quick, "sendSong", Math.max(ended, quick.scene + 1)).filter(([, , id]) => id === 147), []);
  }
});

test("in the cell the gate opens for Itzla and closes behind him, and the shot holds to the end", async (t) => {
  const f = actor(t, 16, ROOF);
  await h.talk(f, own(f).find((npc) => npc.getId() === N.PRINCE_ITZLA_ARKAN));
  await readTo(f, "Excellent! Let's get started then.");
  await h.continueLine(f);
  for (let i = 0; i < 20 && !songs(f).length; i++) tick(f);
  const scene = songs(f)[0][0];
  const itzla = () => own(f).find((npc) => npc.getId() === N.PRINCE_ITZLA_ARKAN_2);
  const gates = () => [3472, 3471].map((y) => f.sent.filter(([, what, object]) => what === "sendObject"
    && object.getLocation().getX() === 3205 && object.getLocation().getY() === y && object.getType() === 0).at(-1)?.[2].getId());
  const GATE = 50053, CUTAWAY = 44066;
  const walk = [];
  for (let i = 0; i <= 8; i++) {
    walk.push(`${itzla().getLocation().getX()},${itzla().getLocation().getY()}`);
    if (i === 3) assert.deepEqual(gates(), [GATE, CUTAWAY], "the gate stands open");
    if (i === 7) assert.deepEqual(gates(), [CUTAWAY, GATE], "and is closed again");
    tick(f);
  }
  assert.deepEqual(walk.slice(0, 6), ["3205,3473", "3205,3473", "3205,3473", "3205,3471", "3204,3470", "3204,3470"]);
  assert.deepEqual(only(f, "sendSoundEffect").map(([at, , id]) => [at - scene, id]), [[3, 71], [7, 70]]);
  const end = await readTo(f, `Well I think we're done here. Come, ${f.player.getUsername()}.`, 2);
  assert.ok(end - scene > 40);
  assert.deepEqual(only(f, "sendCameraMoveTo").map(([at, , x, y]) => [at - scene, x, y]), [[1, 3207, 3471]]);
  assert.deepEqual(only(f, "sendCameraReset", scene + 1), []);
  await h.continueLine(f);
  h.ticks(f, 8);
  const [back] = only(f, "sendCameraReset", scene + 1)[0];
  const area = only(f, "sendSong", end).filter(([, , id]) => ![774, 775, 147].includes(id));
  assert.deepEqual(area.map(([at]) => at - back), [2], "the area's song comes with the fade in (t778-781)");
});

test("the house's south wall is cut away with the shot inside and is back after the scene (t377-419)", async (t) => {
  const f = await eavesdrop(t);
  const wall = () => f.sent.filter(([, what, object]) => what === "sendObject" && object.getLocation().getY() === 3396
    && object.getLocation().getX() === 3262 && object.getType() === 0).map(([at, , object]) => [at, object.getId()]);
  const late = await readTo(f, "You're late.");
  assert.deepEqual(wall(), [[late, 44066]]);
  await readTo(f, "This doesn't sound good. I'd better let that sergeant know.");
  await h.continueLine(f);
  h.ticks(f, 6);
  assert.equal(wall().at(-1)[1], 444);
});
