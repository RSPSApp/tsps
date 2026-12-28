// Run after `yarn build`: node --test tests/getting-ahead-inspection.test.cjs
//
// The client's side of Gordon's inspection of the mounted head, as the public recordings on
// docs/quests/getting-ahead/README.md show it. Real packets, every plugin, the real transcript, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GORDON_TILE = [1248, 3687, 0];
const FLOATER = (161 << 16) | 1;
const CUTSCENE_STATUS = 542, GRAVESTONE_HIDE = 12139, MINIMAP = 6719;
const BOX_TEXT = (229 << 16) | 3, BOX_CONTINUE = (229 << 16) | 4;
let core;

before(async () => {
  h.key = "getting_ahead";
  await h.setup([GORDON_TILE], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

/** Gordon's last talk continued to the fade; `f.from` is the tick it starts. */
async function inspect(t) {
  const f = h.actor(t, { stage: 32, at: [1248, 3686, 0], done: [] });
  f.ops = [];
  const sender = f.player.getPacketSender();
  const watch = (name, note) => {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { note(args); return send(...args); };
  };
  watch("sendHideNpcOps", ([on]) => f.ops.push([f.tick, "npc", on]));
  watch("sendHideObjOps", ([on]) => f.ops.push([f.tick, "obj", on]));
  watch("mountSubInterface", ([uid, , , options]) => { if (uid === FLOATER && options?.postScripts?.[0]?.args[1] === 255) f.from ??= f.tick; });
  await h.talk(f, h.spawn(f, core.NpcIdentifiers.GORDON, GORDON_TILE));
  for (let i = 0; i < 20 && h.shown(f); i++) await h.continueLine(f);
  assert.notEqual(f.from, undefined, "the screen fades");
  return f;
}
const until = (f, tick) => { while (f.tick < f.from + tick) h.tick(f); };
const varbit = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id && c.tick >= f.from).map((c) => [c.tick - f.from, c.args[1]]);

test("the minimap and the menus of NPCs and ground items go two ticks in and come back as the player leaves", async (t) => {
  const f = await inspect(t);
  until(f, 24);
  assert.deepEqual([CUTSCENE_STATUS, GRAVESTONE_HIDE, MINIMAP].map((id) => varbit(f, id)), [
    [[2, 1], [19, 0]], [[2, 1], [19, 0]], [[2, 2], [19, 0]],
  ]);
  assert.deepEqual(f.ops.map(([tick, ...rest]) => [tick - f.from, ...rest]), [[2, "npc", true], [2, "obj", true], [19, "npc", false], [19, "obj", false]]);
});

test("the player faces north in the scene and south-east as they leave it", async (t) => {
  const f = await inspect(t);
  const facing = () => { const at = f.player.getLocation(), to = f.player.getPositionToFace(); return [to.getX() - at.getX(), to.getY() - at.getY()]; };
  until(f, 3);
  assert.deepEqual(facing(), [0, 10]);
  until(f, 19);
  assert.deepEqual(facing(), [10, -10]);
});

test("an empty message box covers the chat from the fade to the reward", async (t) => {
  const f = await inspect(t);
  const box = f.calls.filter((c) => c.name === "sendString" && [BOX_TEXT, BOX_CONTINUE].includes(c.args[1]) && c.tick === f.from).map((c) => c.args[0]);
  assert.deepEqual(box, ["", ""]);
  const group = () => f.player.getPacketSender().getChatboxGroupId();
  until(f, 23);
  assert.deepEqual([group(), h.quest().isComplete(f.player)], [229, false]);
  until(f, 24);
  assert.equal(h.quest().isComplete(f.player), true);
  assert.notEqual(group(), 229);
});

test("a logout in the scene keeps the reward for the next talk", async (t) => {
  const f = await inspect(t);
  until(f, 10);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 30);
  assert.equal(h.stage(f), 32);
  const at = f.player.getLocation();
  assert.deepEqual([at.getX(), at.getY(), f.player.getPrivateArea()], [1249, 3684, null]);
});
