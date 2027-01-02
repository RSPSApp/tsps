// Run after `yarn build`: node --test tests/darkness-of-hallowvale-vyrewatch-came-over.test.cjs
//
// Darkness of Hallowvale: a player with no way to the vyrewatch's side, whom it came over to, can still walk at its question: a
// click on an NPC does it. The bite is from the next tile all the same. Clicks are client bytes.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { STAGE, VARS_ATTRIBUTE, SAVE_VERSION_ATTRIBUTE, impliedVarbits } = require("../plugins/quests/hallowvale/State.DarknessOfHallowvale");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

before(() => h.setup([[3607, 3199], [3629, 3244], [3593, 3181]], { definitions: true }));
after(() => h.teardown());

const BITE = 4770;
const u8 = (v) => (v & 255).toString(16).padStart(2, "0");
const leAdd = (v) => u8(v >> 8) + u8(v + 128);
const int = (v) => (v >>> 0).toString(16).padStart(8, "0");
const frame = {
  npc: (index) => `4c00${leAdd(index)}`, // the NPC's first option
  proceed: (group) => `3e${leAdd(0xffff)}${int((group << 16) | 5)}`,
  choose: (n) => `3e${leAdd(n)}${int((219 << 16) | 1)}`,
};
const send = (f, hex) => f.connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));
const at = (mobile) => { const l = mobile.getLocation(); return [l.getX(), l.getY()]; };
const apart = ([ax, ay], [bx, by]) => Math.max(Math.abs(ax - bx), Math.abs(ay - by));
const toMenu = async (f) => {
  for (let i = 0; i < 20 && h.shown(f)?.who !== "menu"; i++) {
    const group = f.player.getPacketSender().getChatboxGroupId();
    if (group > 0 && i > 1) await send(f, frame.proceed(group));
    h.tick(f);
  }
  assert.equal(h.shown(f)?.who, "menu");
};

for (const [clicks, where, vyre, citizen] of [
  [1, [3628, 3203], [3629, 3200], [-6, 0]],
  [2, [3601, 3206], [3598, 3204], [6, 0]],
]) {
  test(`${clicks} click(s) on an NPC at the question, then the tithe: the vyre that came over bites from the next tile`, async (t) => {
    h.key = "darkness_of_hallowvale";
    const stage = STAGE.COMPLETE;
    const f = h.actor(t, { at: [...where, 0], stage, done: [], attributes: { [SAVE_VERSION_ATTRIBUTE]: 1, [VARS_ATTRIBUTE]: impliedVarbits(stage) } });
    const npc = h.spawn(f, 3730, [...vyre, 0]);
    const other = h.spawn(f, 1, [where[0] + citizen[0], where[1] + citizen[1], 0]);
    let bitten = null;
    const animate = npc.performAnimation.bind(npc);
    npc.performAnimation = (animation) => { if (animation.getId() === BITE) bitten = [at(npc), at(f.player)]; return animate(animation); };
    const random = Math.random;
    Math.random = () => 0;
    try { AreaManager.process(f.player); AreaManager.process(f.player); } finally { Math.random = random; }
    Math.random = () => 0.5;
    try {
      await toMenu(f);
      assert.notDeepEqual(at(npc), vyre, "it came over");
      for (let i = 0; i < clicks; i++) { await send(f, frame.npc(other.getIndex())); h.ticks(f, 2); await toMenu(f); }
      assert.notDeepEqual(at(f.player), where, "the click walked the player");
      await send(f, frame.choose(1));
      for (let i = 0; i < 30 && !bitten; i++) h.tick(f);
    } finally { Math.random = random; }
    assert.ok(bitten, "bitten");
    assert.equal(apart(...bitten), 1, `the vyre at ${bitten[0]}, the player at ${bitten[1]}`);
  });
}

/** The vyre comes over to a player at 3628,3203; then `moved` happens at the question and the tithe is chosen. Where both are at the bite. */
async function bittenAfter(t, moved) {
  h.key = "darkness_of_hallowvale";
  const stage = STAGE.COMPLETE;
  const f = h.actor(t, { at: [3628, 3203, 0], stage, done: [], attributes: { [SAVE_VERSION_ATTRIBUTE]: 1, [VARS_ATTRIBUTE]: impliedVarbits(stage) } });
  const npc = h.spawn(f, 3730, [3629, 3200, 0]);
  let bitten = null;
  const animate = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => { if (animation.getId() === BITE) bitten = { vyre: at(npc), player: at(f.player) }; return animate(animation); };
  const random = Math.random;
  Math.random = () => 0;
  try { AreaManager.process(f.player); AreaManager.process(f.player); } finally { Math.random = random; }
  Math.random = () => 0.5;
  try {
    await toMenu(f);
    const came = at(npc);
    assert.equal(apart(came, [3628, 3203]), 1, "it came over");
    const before = await moved(f, came);
    await toMenu(f); // it asks again
    await send(f, frame.choose(1));
    for (let i = 0; i < 30 && !bitten; i++) h.tick(f);
    assert.ok(bitten, "bitten");
    return { ...bitten, came, before };
  } finally { Math.random = random; }
}
const put = (f, [x, y]) => { f.player.moveTo(new h.core.Location(x, y, 0)); h.tick(f); return [x, y]; };
const freeze = (f) => f.player.getTimers().registers(h.core.TimerKey.FREEZE, 100);

test("moved and back on the tile it came over to: the player stays, as if they had not moved", async (t) => {
  const end = await bittenAfter(t, (f) => { put(f, [3626, 3203]); return put(f, [3628, 3203]); });
  assert.deepEqual(end.player, [3628, 3203]);
  assert.deepEqual(end.vyre, end.came);
});

test("a tile on and still beside the vyre: bitten from the next tile", async (t) => {
  const end = await bittenAfter(t, (f, [x, y]) => put(f, [3628, y === 3202 ? 3201 : 3202]));
  assert.equal(apart(end.vyre, end.player), 1, JSON.stringify(end));
});

test("on the vyre's own tile: the player steps off it for the bite", async (t) => {
  const end = await bittenAfter(t, (f, came) => put(f, came));
  assert.equal(apart(end.vyre, end.player), 1, JSON.stringify(end));
});

for (const to of [[3624, 3203], [3628, 3208], [3631, 3203], [3633, 3203]]) test(`frozen after moving to ${to}: the vyre comes to the next tile`, async (t) => {
  const end = await bittenAfter(t, (f) => { const where = put(f, to); freeze(f); return where; });
  assert.deepEqual(end.player, to);
  assert.equal(apart(end.vyre, end.player), 1, JSON.stringify(end));
});

test("frozen on the vyre's own tile: it moves to the next one", async (t) => {
  const end = await bittenAfter(t, (f, came) => { const where = put(f, came); freeze(f); return where; });
  assert.deepEqual(end.player, end.came);
  assert.equal(apart(end.vyre, end.player), 1, JSON.stringify(end));
});

/** Clicks that walk the player at the question, each at something six tiles west. */
const CLICKS = {
  "an item on the ground": (f, [x, y]) => {
    const item = h.core.ItemOnGroundManager.registerLocation(f.player, new h.core.Item(h.core.ItemIdentifiers.BONES, 1), new h.core.Location(x, y, 0));
    f.t.after(() => item && h.core.ItemOnGroundManager.deregister(item));
    return { type: "ground_item_action", itemId: h.core.ItemIdentifiers.BONES, x, y, option: "Take" };
  },
  "a player": (f, [x, y]) => {
    const other = h.actor(f.t, { at: [x, y, 0], done: [] });
    return { type: "player_option", index: other.player.getIndex(), option: 3 };
  },
  "an item used on an object": (f, [x, y]) => {
    const tree = new h.core.GameObject(h.core.ObjectIdentifiers.TREE, new h.core.Location(x, y, 0), 10, 0, null);
    h.core.ObjectManager.register(tree, true);
    f.t.after(() => h.core.ObjectManager.deregister(tree, true));
    f.player.getInventory().add(new h.core.Item(h.core.ItemIdentifiers.BRONZE_AXE, 1), true);
    return { type: "item_on_object", objectId: h.core.ObjectIdentifiers.TREE, x, y, itemId: h.core.ItemIdentifiers.BRONZE_AXE, slot: 0, widgetId: 149 << 16 };
  },
};
for (const [name, click] of Object.entries(CLICKS)) test(`${name} clicked at the question, which comes again, then the tithe: bitten from the next tile`, async (t) => {
  const end = await bittenAfter(t, async (f) => {
    await f.connection.dispatch([click(f, [3622, 3203])]);
    h.ticks(f, 2);
    assert.notDeepEqual(at(f.player), [3628, 3203], "the click walked the player");
    await toMenu(f);
    assert.notDeepEqual(at(f.player), [3628, 3203], "asked again where they are now");
    return at(f.player);
  });
  assert.equal(apart(end.vyre, end.player), 1, JSON.stringify(end));
});
