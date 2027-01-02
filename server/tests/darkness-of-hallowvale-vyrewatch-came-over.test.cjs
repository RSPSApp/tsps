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
