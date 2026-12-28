// Run after `yarn build`: node --test tests/observatory-quest-cutscene.test.cjs
// The side tabs and controls around the Observatory Quest's cutscene, against rsprox.com recordings on normal worlds
// (docs/quests/observatory-quest/README.md). Ticks are 6fda120df59944eb819955286a075c63's.
// Real packets, every plugin, the real cache, map and transcripts; what is checked is what the client is sent.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { encodeWidgetCloseSub, encodeWidgetOpenSub } = require("../dist/net/protocol/ClientProtocol");

const STAIRS = { type: "object_option", id: 25429, x: 2335, y: 9351, clickType: 1 };
const FOOT = [2336, 9348, 0];
const EXIT = [2438, 3163, 0];
const TOPLEVEL = 161, FADE = 174;
/** Combat, stats, quests, inventory, worn, prayer, magic, settings, emotes: slots of the fixed gameframe and what they hold. */
const TABS = [[76, 593], [77, 320], [78, 629], [79, 149], [80, 387], [81, 541], [82, 218], [87, 116], [88, 216]];
const STATUS = 542, MINIMAP = 6719, SEEN = 3838;
let core;

h.tick = function turn(f) {
  f.tick++;
  core.World.processCycle++;
  core.TaskManager.process();
  f.player.process();
  h.PM.emitPlayerProcess({ player: f.player });
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
};

before(async () => {
  h.key = "observatory_quest";
  await h.setup([[2335, 9350], [2438, 3163]], { definitions: true });
  core = h.core;
});
after(h.teardown);

function actor(t) {
  const f = h.actor(t, { stage: 6, at: FOOT, done: [] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  const session = f.player.getSession(), send = session.sendClientPacket.bind(session);
  f.tabs = []; // every tab slot's opening and closing, as the client is sent it
  const known = TABS.flatMap(([slot, group]) => {
    const uid = (TOPLEVEL << 16) | slot;
    return [[slot, "closed", encodeWidgetCloseSub(uid)], [slot, "open", encodeWidgetOpenSub(uid, group)], [slot, "open", encodeWidgetOpenSub(uid, group, 1)]];
  });
  session.sendClientPacket = (packet) => {
    const found = known.find(([, , bytes]) => Buffer.from(bytes).equals(Buffer.from(packet)));
    if (found) f.tabs.push({ tick: f.tick, slot: found[0], what: found[1] });
    return send(packet);
  };
  const sender = f.player.getPacketSender(), mount = sender.mountSubInterface.bind(sender);
  f.fades = []; // the fade overlay's script: out (to black) or in
  sender.mountSubInterface = (uid, group, type, options) => {
    if (group === FADE) f.fades.push({ tick: f.tick, to: options.postScripts[0].args[1] === 255 ? "black" : "light" });
    return mount(uid, group, type, options);
  };
  h.ticks(f, 3);
  f.calls.length = f.tabs.length = 0;
  return f;
}
const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()];
const last = (f, id) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === id).at(-1);
const inCopy = (f) => f.player.getLocation().getX() > 6000;
async function begin(f) {
  await f.connection.dispatch([STAIRS]);
  for (let i = 0; i < 20 && !inCopy(f); i++) h.tick(f);
  assert.ok(inCopy(f), "in the copy of the Observatory");
}
async function play(f, until = () => false) {
  for (let i = 0; i < 260 && !until(); i++) {
    if (h.shown(f)) await h.continueLine(f);
    else h.tick(f);
  }
}
const SLOTS = TABS.map(([slot]) => slot).sort((a, b) => a - b);
/** The slots whose last packet since tick `from` says `what`, and the ticks those packets came on. */
function tabs(f, what, from = 0) {
  const state = new Map(f.tabs.filter(({ tick }) => tick >= from).map((entry) => [entry.slot, entry]));
  const found = [...state.values()].filter((entry) => entry.what === what);
  return { slots: found.map(({ slot }) => slot).sort((a, b) => a - b), ticks: [...new Set(found.map(({ tick }) => tick))] };
}

test("the side tabs close as the scene opens and come back on the tick it ends, with the menus and the minimap (t1551, t1711)", async (t) => {
  const f = actor(t);
  await begin(f);
  assert.deepEqual(tabs(f, "closed"), { slots: SLOTS, ticks: [f.tick] }, "on the rebuild's tick");
  const opened = f.tick;
  assert.deepEqual([last(f, STATUS).args[1], last(f, MINIMAP).args[1]], [1, 2]);
  await play(f, () => !inCopy(f));
  assert.deepEqual(at(f), EXIT);
  assert.ok(f.tabs.every(({ tick }) => tick === opened || tick === f.tick), "nothing in between");
  assert.deepEqual(tabs(f, "open"), { slots: SLOTS, ticks: [f.tick] });
  assert.deepEqual([last(f, STATUS).args[1], last(f, MINIMAP).args[1]], [0, 0], "none of it waits for the fade");
  assert.equal(last(f, SEEN).args[1], 1);
  await f.connection.dispatch([{ type: "move", worldX: 2438, worldY: 3166, modifierFlags: 0, run: false }]);
  h.tick(f);
  assert.deepEqual(at(f), EXIT, "held while the screen is dark");
  h.ticks(f, 5);
  assert.equal(f.player.getPacketSender().subInterfaceTargets.has(FADE), false);
  await f.connection.dispatch([{ type: "move", worldX: 2438, worldY: 3166, modifierFlags: 0, run: false }]);
  h.ticks(f, 3);
  assert.notDeepEqual(at(f), EXIT, "then free to walk");
});

test("moved out of the scene, the player has the tabs back and the scene is still to come", async (t) => {
  const f = actor(t);
  await begin(f);
  f.player.moveTo(new core.Location(3222, 3218, 0));
  h.ticks(f, 3);
  assert.deepEqual(tabs(f, "open").slots, SLOTS);
  assert.equal(last(f, STATUS).args[1], 0);
  assert.notEqual(last(f, SEEN)?.args[1], 1);
  await f.connection.dispatch([{ type: "move", worldX: 3225, worldY: 3218, modifierFlags: 0, run: false }]);
  h.ticks(f, 3);
  assert.notDeepEqual(at(f), [3222, 3218, 0], "and can walk");
});

test("Escape on each of its lines does not leave the player stuck", async (t) => {
  const f = actor(t);
  await begin(f);
  for (let i = 0; i < 400 && inCopy(f); i++) {
    if (h.shown(f)) {
      const { text } = h.shown(f);
      await f.connection.dispatch([{ type: "interface_close" }]);
      h.ticks(f, 2);
      assert.equal(h.shown(f)?.text, text, "the line stays up");
      await h.continueLine(f);
    } else h.tick(f);
  }
  assert.deepEqual(at(f), EXIT);
});

// Live waits for the client's map. The six recordings take 4 to 6 ticks to the first light and 2 to 5 to the second; the
// fewest are 76224f498a3f477ba7cd59ff7be580f8's (t13214-13218, t13382-13384-13387).
test("the light comes four ticks after the copy opens and two after the return, and the player is free three later", async (t) => {
  const f = actor(t);
  await begin(f);
  const opened = f.tick;
  h.ticks(f, 3);
  assert.equal(h.shown(f), null, "still dark, and no box");
  h.tick(f);
  assert.deepEqual(f.fades.at(-1), { tick: opened + 4, to: "light" });
  assert.match(h.shown(f).text, /The Observatory/);
  await play(f, () => !inCopy(f));
  const back = f.tick, overlay = () => f.player.getPacketSender().subInterfaceTargets.has(FADE);
  assert.equal(f.fades.at(-1).to, "black");
  h.tick(f);
  assert.equal(f.fades.at(-1).to, "black");
  h.tick(f);
  assert.deepEqual(f.fades.at(-1), { tick: back + 2, to: "light" });
  h.ticks(f, 2);
  assert.equal(overlay(), true);
  h.tick(f);
  assert.equal(overlay(), false);
  await f.connection.dispatch([{ type: "move", worldX: 2438, worldY: 3166, modifierFlags: 0, run: false }]);
  h.tick(f);
  assert.notDeepEqual(at(f), EXIT);
});

for (const ticks of [0, 1, 2, 3, 4]) {
  test(`the player's tasks cancelled ${ticks} ticks after the return: the light comes and they are free`, async (t) => {
    const f = actor(t);
    await begin(f);
    await play(f, () => !inCopy(f));
    h.ticks(f, ticks);
    core.TaskManager.cancelTasks(f.player);
    h.ticks(f, 6 - ticks);
    assert.equal(f.fades.at(-1).to, "light");
    assert.equal(f.player.getPacketSender().subInterfaceTargets.has(FADE), false);
    await f.connection.dispatch([{ type: "move", worldX: 2438, worldY: 3166, modifierFlags: 0, run: false }]);
    h.ticks(f, 2);
    assert.notDeepEqual(at(f), EXIT);
  });
}
