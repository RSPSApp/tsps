// Run after `yarn build`: node --test tests/plague-city-warrant.test.cjs
//
// The plague house's door with the warrant, as six public rsprox.com recordings on normal worlds show it: the mourner's
// last line is continued, the chat closes, and the two mourners talk overhead two and four ticks later, the player
// slipping in with the second (4d03aefa18874e2e89b6fca6b576a56e t1322-1326, b5689ba08ebc4fa2befc5ef3fda06876 t1690-1694,
// ff5de9cad3df470bb9277e9d9d091ce1 t1360-1364, 9fc75a7e293e46fba628daa8d19911e8 t6402-6406, ece7460bb26a43fa997f550bff4bd456
// t9674-9678, 46bc97e1a44c43adb87f487620a1d30c t20534-20538). Real packets, every plugin, the real transcript, doors and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const MOURNER = 7382, DOOR = 37321, HAVE_WARRANT = 27;
const DOORWAY = [2540, 3273], INSIDE = [2540, 3272];
const ASKS = "Hey... I've got someone here with a warrant from Bravek, what should we do?", ANSWERS = "Well you can't let them in...";
const LAST = /^This is highly irregular\. Please wait/, BOX = /^You wait until the mourner's back is turned/;

before(async () => {
  h.key = "plague_city";
  await h.setup([[2540, 3273], [3222, 3218]], { definitions: true });
});
after(h.teardown);

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];

const boxes = (f) => f.calls.filter((c) => c.name === "sendString" && BOX.test(String(c.args[0]).replace(/<br>/g, " "))).map((c) => c.tick);

const teleport = (type) => (f) => h.core.TeleportHandler.teleport(f.player, new h.core.Location(3222, 3218, 0), h.core.TeleportType[type], false);
const dropWarrant = (f) => f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.WARRANT, 1);

/** A player at the door, or beside the mourner, on the mourner's last line. */
async function meet(t, start, { where = DOORWAY, line = LAST } = {}) {
  const f = h.actor(t, { stage: HAVE_WARRANT, at: [...where, 0], items: [h.core.ItemIdentifiers.WARRANT], done: [] });
  const byDoor = h.spawn(f, MOURNER, [2539, 3273, 0]), other = h.spawn(f, MOURNER, [2534, 3273, 0]);
  f.overheads = [];
  for (const [name, npc] of [["by the door", byDoor], ["the other", other]]) {
    const say = npc.forceChat.bind(npc);
    npc.forceChat = (text) => { f.overheads.push([f.tick, name, text]); return say(text); };
  }
  // The mourners in view, as the client's NPC update would list them.
  const seen = f.player.getLocalNpcs();
  for (const npc of [byDoor, other]) typeof seen.push === "function" ? seen.push(npc) : seen.set(npc.getIndex(), npc);
  if (start === "door") await h.clickObject(f, DOOR, DOORWAY);
  else await h.talk(f, byDoor);
  for (let i = 0; i < 8 && !line.test(h.shown(f)?.text); i++) await h.continueLine(f);
  assert.match(h.shown(f)?.text ?? "", line);
  return f;
}

for (const start of ["door", "mourner"]) {
  test(`${start}: the chat closes, the mourners talk two and four ticks later, and the player is in`, async (t) => {
    const f = await meet(t, start);
    await h.continueLine(f);
    const from = f.tick;
    assert.deepEqual([h.shown(f), f.player.getPacketSender().getChatboxGroupId(), f.overheads], [null, -1, []]);
    h.ticks(f, 3);
    assert.deepEqual([at(f), h.shown(f)], [DOORWAY, null]);
    h.tick(f);
    assert.deepEqual(f.overheads, [[from + 2, "by the door", ASKS], [from + 4, "the other", ANSWERS]]);
    assert.deepEqual(boxes(f), [from + 4]);
    assert.deepEqual(at(f), INSIDE);
    assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.WARRANT), 1);
  });
}

test("a player who dies, leaves, logs out or drops the warrant while they talk stays out, with no box", async (t) => {
  const { core } = h;
  for (const start of ["door", "mourner"]) for (const wait of [0, 1, 2, 3]) for (const [how, act] of [
    ["death", (f) => f.player.appendDeath()], ["spell", teleport("NORMAL")], ["tablet", teleport("TELE_TAB")],
    ["moved", (f) => f.player.moveTo(new core.Location(3222, 3218, 0))],
    ["walk", (f) => f.connection.dispatch([{ type: "move", worldX: 2540, worldY: 3276, modifierFlags: 0 }])],
    ["warrant", (f) => f.player.getInventory().deleteNumber(core.ItemIdentifiers.WARRANT, 1)],
    ["logout", (f) => { core.World.getPlayers().remove(f.player); f.player.setRegistered(false); }],
  ]) {
    if (how === "walk" && wait === 3) continue; // that click is read on the tick the player is already let in
    const f = await meet(t, start);
    await h.continueLine(f);
    h.ticks(f, wait);
    await act(f);
    h.ticks(f, 12);
    assert.deepEqual([boxes(f).length, at(f).join() === INSIDE.join()], [0, false], `${start}, ${how} at ${wait}`);
  }
});

test("cancelled tasks do not strand the player, and a second click on the door lets them in once", async (t) => {
  const f = await meet(t, "door");
  await h.continueLine(f);
  h.core.TaskManager.cancelTasks(f.player);
  h.core.TaskManager.cancelTasks(f.player.getIndex());
  await h.dispatch(f, { type: "object_option", id: DOOR, x: DOORWAY[0], y: DOORWAY[1], clickType: 1 });
  h.ticks(f, 8);
  assert.deepEqual(at(f), INSIDE);
  assert.equal(f.overheads.length, 2);
});

test("the warrant dropped before or on \"This is highly irregular...\" ends the talk: no overheads, no box, no way in", async (t) => {
  for (const start of ["door", "mourner"]) for (const line of [/^I have a warrant from Bravek/, LAST]) {
    const f = await meet(t, start, { line });
    dropWarrant(f);
    await h.continueLine(f);
    assert.equal(h.shown(f), null, `${start}, ${line}`);
    h.ticks(f, 10);
    assert.deepEqual([h.shown(f), f.overheads, boxes(f), at(f)], [null, [], [], DOORWAY], `${start}, ${line}`);
  }
});

test("from beside the doorway: let in, but not one who dies, leaves or drops the warrant on the way to the door", async (t) => {
  const BESIDE = [2538, 3273];
  const walk = ([worldX, worldY]) => (f) => f.connection.dispatch([{ type: "move", worldX, worldY, modifierFlags: 0 }]);
  for (const [how, act] of [["nothing", () => {}], ["warrant", dropWarrant], ["death", (f) => f.player.appendDeath()],
    ["spell", teleport("NORMAL")], ["tablet", teleport("TELE_TAB")],
    ["moved", (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0))], ["walk", walk([2536, 3276])],
    ["logout", (f) => { h.core.World.getPlayers().remove(f.player); f.player.setRegistered(false); }]]) {
    const f = await meet(t, "mourner", { where: BESIDE });
    await h.continueLine(f);
    h.ticks(f, 4);
    assert.equal(boxes(f).length, 1, how);
    assert.notDeepEqual(at(f), INSIDE, how);
    await act(f);
    let inside = false;
    for (let i = 0; i < 12; i++) { h.tick(f); inside ||= at(f)[1] <= INSIDE[1] && at(f)[1] > 3260; }
    assert.equal(inside, how === "nothing", how);
  }
});
